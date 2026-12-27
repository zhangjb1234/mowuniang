/**
 * [MVU] 魔典后台校验与自转守护引擎 (v500)
 * 职责（0 Token 后台运行，不侵入自由开放世界剧情）：
 *  1. 数值与槽位钳制（体力/法力不超过上限、资产非负、资质/魔化/声望/好感/开发度/碎晶守界）；
 *  2. 十一阶标尺自动对齐（等级 1~220 与阶层名严格一致，防止 AI 升级忘改阶层）；
 *  3. 30日沙盒历法月相自动校对（1~3新月 / 4~13上弦 / 14~16满月 / 17~29下弦 / 30晦夜）；
 *  4. 占位脏键清洗（清除误写的“无/待定/NPC名字”等骨架键、移除数量<=0物品、数组去重）；
 *  5. 扮演模式挂起行动队列（mge_rp_queue_v1）双阶段自动核销（发信后回复落地自动清空，杜绝重放死循环）。
 * 工程守卫：单例锁 + isInternalUpdating 防重入锁 + Dirty Tracking 零多余写盘 + chatId 切聊复位。
 */
(function (root) {
  'use strict';

  const SCRIPT_NAME = '魔典后台守护';
  const RP_QUEUE_VAR = 'mge_rp_queue_v1';
  const PULSE_VAR = 'mge_world_pulse_v1';
  const NGPLUS_VAR = 'mge_ngplus_echo_v1';

  /** 超规格存在豁免表：神明、古魔王与未记名神域存在不强套常规等级/阶层自动覆写 */
  const EXEMPT_ENTITY_RE = /(?:主神|堕落之神|海神波塞冬|生死女神赫尔|邪神|古神|外神|古代魔王|诅咒之剑魔王|未记名|初代魔王|现任魔王|魅魔魔王|天界神)/;

  const TIER_NAMES = [
    '第一阶·平民阶',
    '第二阶·正规阶',
    '第三阶·精锐阶',
    '第四阶·英杰阶',
    '第五阶·英雄阶',
    '第六阶·传说阶',
    '第七阶·神话阶',
    '第八阶·权柄阶',
    '第九阶·半神阶',
    '第十阶·神阶',
    '第十一阶·神王阶',
  ];

  const JUNK_KEYS = new Set([
    '', '无', '暂无', '待定', '未知', '示例', '例', 'null', 'undefined',
    'NPC名字', 'npc名字', '任务名称', '物品名称', '区域键', '势力键', '事件键', '技能名称', 'Buff名称',
  ]);

  function isPlainObj(v) {
    return Boolean(v && typeof v === 'object' && !Array.isArray(v));
  }

  function clampNum(v, min, max, fallback) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function tierNameOf(level) {
    const lv = Math.round(clampNum(level, 1, 220, 1));
    const idx = Math.min(TIER_NAMES.length - 1, Math.max(0, Math.floor((lv - 1) / 20)));
    return TIER_NAMES[idx];
  }

  function expectedLunarOf(timeStr) {
    const m = String(timeStr || '').match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
    if (!m) return null;
    const day = parseInt(m[2], 10);
    if (!Number.isFinite(day) || day < 1 || day > 30) return null;
    if (day <= 3) return { bucket: '新月', dayInWin: day, canonical: `新月·第${day}日` };
    if (day <= 13) return { bucket: '上弦', dayInWin: 0, canonical: '上弦' };
    if (day <= 16) return { bucket: '满月', dayInWin: day - 13, canonical: `满月·第${day - 13}日` };
    if (day <= 29) return { bucket: '下弦', dayInWin: 0, canonical: '下弦' };
    return { bucket: '晦夜', dayInWin: 0, canonical: '晦夜' };
  }

  function dedupStrArr(arr) {
    if (!Array.isArray(arr)) return null;
    const seen = new Set();
    const out = [];
    let changed = false;
    for (let i = 0; i < arr.length; i++) {
      const s = String(arr[i] == null ? '' : arr[i]).trim();
      if (!s || JUNK_KEYS.has(s)) { changed = true; continue; }
      if (seen.has(s)) { changed = true; continue; }
      seen.add(s);
      out.push(s);
      if (s !== arr[i]) changed = true;
    }
    return changed ? out : null;
  }

  function setIfDiff(obj, key, val, fixes, label) {
    if (obj[key] !== val) {
      obj[key] = val;
      fixes.push(label || key);
      return true;
    }
    return false;
  }

  /**
   * 纯函数校验器（可在浏览器/酒馆与 Node 回归测试双端运行）
   * @param {object} sd stat_data 本体（就地修正）
   * @returns {{ dirty: boolean, fixes: string[] }}
   */
  function sanitizeMgeStatData(sd) {
    const fixes = [];
    if (!isPlainObj(sd)) return { dirty: false, fixes };

    // 1. 世界 · 30日历法月相校对
    if (isPlainObj(sd.世界)) {
      const w = sd.世界;
      const exp = expectedLunarOf(w.时间);
      if (exp) {
        const curMoon = String(w.月相 || '').trim();
        let mismatch = !curMoon.includes(exp.bucket);
        if (!mismatch && exp.dayInWin > 0) {
          const dm = curMoon.match(/第\s*(\d+)\s*日/);
          if (dm && parseInt(dm[1], 10) !== exp.dayInWin) mismatch = true;
        }
        if (mismatch) setIfDiff(w, '月相', exp.canonical, fixes, `世界.月相->${exp.canonical}`);
      }
    }

    // 2. 主角 · 槽位钳制、十一阶对齐、资质守界
    if (isPlainObj(sd.主角)) {
      const p = sd.主角;
      if (p.等级 !== undefined) {
        const lv = Math.round(clampNum(p.等级, 1, 220, 1));
        setIfDiff(p, '等级', lv, fixes, '主角.等级');
        const expectTier = tierNameOf(lv);
        if (String(p.阶层 || '').trim() !== expectTier) {
          setIfDiff(p, '阶层', expectTier, fixes, `主角.阶层->${expectTier}`);
        }
      }
      if (p.历练值 !== undefined) setIfDiff(p, '历练值', Math.round(clampNum(p.历练值, 0, 100, 0)), fixes, '主角.历练值');
      if (p.体力上限 !== undefined) {
        const hpMax = Math.max(1, Math.round(clampNum(p.体力上限, 1, 1e10, 200)));
        setIfDiff(p, '体力上限', hpMax, fixes, '主角.体力上限');
        if (p.当前体力 !== undefined) {
          setIfDiff(p, '当前体力', Math.round(clampNum(p.当前体力, 0, hpMax, hpMax)), fixes, '主角.当前体力');
        }
      }
      if (p.法力上限 !== undefined) {
        const mpMax = Math.max(0, Math.round(clampNum(p.法力上限, 0, 1e10, 120)));
        setIfDiff(p, '法力上限', mpMax, fixes, '主角.法力上限');
        if (p.当前法力 !== undefined) {
          setIfDiff(p, '当前法力', Math.round(clampNum(p.当前法力, 0, mpMax, mpMax)), fixes, '主角.当前法力');
        }
      }
      if (p.幸运 !== undefined) setIfDiff(p, '幸运', Math.round(clampNum(p.幸运, 1, 20, 10)), fixes, '主角.幸运');
      if (p.魔化度 !== undefined) setIfDiff(p, '魔化度', Math.round(clampNum(p.魔化度, 0, 100, 0)), fixes, '主角.魔化度');
      if (isPlainObj(p.资质)) {
        const q = p.资质;
        if (q.灵感 !== undefined) setIfDiff(q, '灵感', Math.round(clampNum(q.灵感, 1, 20, 10)), fixes, '主角.资质.灵感');
        if (q.魅力 !== undefined) setIfDiff(q, '魅力', Math.round(clampNum(q.魅力, 1, 20, 10)), fixes, '主角.资质.魅力');
        if (q.体质 !== undefined) setIfDiff(q, '体质', Math.round(clampNum(q.体质, 1, 20, 10)), fixes, '主角.资质.体质');
        if (q.信仰 !== undefined) setIfDiff(q, '信仰', Math.round(clampNum(q.信仰, 0, 20, 0)), fixes, '主角.资质.信仰');
      }
    }

    // 3. 资产 · 非负守界
    if (isPlainObj(sd.资产)) {
      for (const ck of ['金币', '银币', '铜币', '魔晶']) {
        if (sd.资产[ck] !== undefined) {
          const val = Math.max(0, Math.round(clampNum(sd.资产[ck], 0, 1e12, 0)));
          setIfDiff(sd.资产, ck, val, fixes, `资产.${ck}`);
        }
      }
    }

    // 4. 阵营声望 · 钳制
    if (isPlainObj(sd.阵营声望)) {
      const r = sd.阵营声望;
      if (r.魔界友好度 !== undefined) setIfDiff(r, '魔界友好度', Math.round(clampNum(r.魔界友好度, -100, 100, 0)), fixes, '阵营声望.魔界友好度');
      if (r.教团信任度 !== undefined) setIfDiff(r, '教团信任度', Math.round(clampNum(r.教团信任度, -100, 100, 0)), fixes, '阵营声望.教团信任度');
      if (r.佳婿风评 !== undefined) setIfDiff(r, '佳婿风评', Math.round(clampNum(r.佳婿风评, 0, 100, 0)), fixes, '阵营声望.佳婿风评');
    }

    // 5. 心界住民 · 好感与碎晶守界
    if (isPlainObj(sd.心界住民)) {
      const m = sd.心界住民;
      if (m.好感度 !== undefined) setIfDiff(m, '好感度', Math.round(clampNum(m.好感度, 0, 100, 0)), fixes, '心界住民.好感度');
      if (m.碎晶数 !== undefined) setIfDiff(m, '碎晶数', Math.round(clampNum(m.碎晶数, 0, 11, 0)), fixes, '心界住民.碎晶数');
    }

    // 6. 羁绊 · 脏键清理 + 数值钳制 + 阶层对齐
    if (isPlainObj(sd.羁绊)) {
      for (const k of Object.keys(sd.羁绊)) {
        if (k.startsWith('$')) continue;
        if (JUNK_KEYS.has(k.trim()) || !isPlainObj(sd.羁绊[k])) {
          delete sd.羁绊[k];
          fixes.push(`羁绊.清理脏键(${k})`);
          continue;
        }
        const b = sd.羁绊[k];
        if (b.好感度 !== undefined) setIfDiff(b, '好感度', Math.round(clampNum(b.好感度, -100, 100, 0)), fixes, `羁绊.${k}.好感度`);
        if (b.开发度 !== undefined) setIfDiff(b, '开发度', Math.round(clampNum(b.开发度, 0, 100, 0)), fixes, `羁绊.${k}.开发度`);
        if (b.魔化度 !== undefined) setIfDiff(b, '魔化度', Math.round(clampNum(b.魔化度, 0, 100, 50)), fixes, `羁绊.${k}.魔化度`);
        const isExempt = EXEMPT_ENTITY_RE.test(k) || EXEMPT_ENTITY_RE.test(String(b.种族 || '')) || EXEMPT_ENTITY_RE.test(String(b.阶层 || ''));
        if (!isExempt && b.等级 !== undefined) {
          const blv = Math.round(clampNum(b.等级, 1, 220, 1));
          setIfDiff(b, '等级', blv, fixes, `羁绊.${k}.等级`);
          const bt = tierNameOf(blv);
          if (String(b.阶层 || '').trim() !== bt) {
            setIfDiff(b, '阶层', bt, fixes, `羁绊.${k}.阶层->${bt}`);
          }
        }
      }
    }

    // 7. 行囊.背包 / 据点.仓储 · 脏键与数量<=0清理
    const cleanBagMap = (bagObj, prefix) => {
      if (!isPlainObj(bagObj)) return;
      for (const k of Object.keys(bagObj)) {
        if (k.startsWith('$')) continue;
        const item = bagObj[k];
        if (JUNK_KEYS.has(k.trim()) || !isPlainObj(item)) {
          delete bagObj[k];
          fixes.push(`${prefix}.清理脏键(${k})`);
          continue;
        }
        if (item.数量 !== undefined) {
          const qty = Math.round(clampNum(item.数量, 0, 1e9, 1));
          if (qty <= 0) {
            delete bagObj[k];
            fixes.push(`${prefix}.移除零库存(${k})`);
          } else if (item.数量 !== qty) {
            item.数量 = qty;
            fixes.push(`${prefix}.${k}.数量`);
          }
        }
      }
    };
    if (isPlainObj(sd.行囊)) cleanBagMap(sd.行囊.背包, '行囊.背包');
    if (isPlainObj(sd.据点)) cleanBagMap(sd.据点.仓储, '据点.仓储');

    // 8. 任务 / 区域状态 / 势力 · 脏键清理
    for (const mapKey of ['任务', '区域状态', '势力']) {
      if (!isPlainObj(sd[mapKey])) continue;
      for (const k of Object.keys(sd[mapKey])) {
        if (k.startsWith('$')) continue;
        if (JUNK_KEYS.has(k.trim()) || !isPlainObj(sd[mapKey][k])) {
          delete sd[mapKey][k];
          fixes.push(`${mapKey}.清理脏键(${k})`);
        }
      }
    }

    // 9. 数组去重
    const arrTargets = [
      [sd.旅行, '已探知区域', '旅行.已探知区域'],
      [sd.旅行, '已知路线', '旅行.已知路线'],
      [sd.图鉴, '已遭遇种族', '图鉴.已遭遇种族'],
      [sd.图鉴, '结缘对象', '图鉴.结缘对象'],
      [sd.主线, '已开始阶段事件', '主线.已开始阶段事件'],
      [sd.主线, '已触发阶段事件', '主线.已触发阶段事件'],
    ];
    for (const [parent, key, label] of arrTargets) {
      if (!isPlainObj(parent) || !Array.isArray(parent[key])) continue;
      const cleaned = dedupStrArr(parent[key]);
      if (cleaned) {
        parent[key] = cleaned;
        fixes.push(`${label}.去重`);
      }
    }

    return { dirty: fixes.length > 0, fixes };
  }

  // Node / 回归门禁导出
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { sanitizeMgeStatData, tierNameOf, expectedLunarOf, TIER_NAMES, EXEMPT_ENTITY_RE };
  }
  if (typeof window === 'undefined') return;

  // ── 酒馆宿主后台引擎挂载（单例防重入） ──
  if (window.__mgeGuardianEngine && window.__mgeGuardianEngine.version === '503') return;

  let isInternalUpdating = false;
  let lastChatId = '';

  function currentChatId() {
    try {
      const ctx = typeof SillyTavern !== 'undefined' && SillyTavern.getContext ? SillyTavern.getContext() : null;
      return String((ctx && (ctx.chatId || (ctx.getCurrentChatId && ctx.getCurrentChatId()))) || '');
    } catch (e) { return ''; }
  }

  function currentLastMsgId() {
    try {
      if (typeof getLastMessageId === 'function') {
        const n = getLastMessageId();
        if (Number.isFinite(n)) return n;
      }
    } catch (e) {}
    return -1;
  }

  async function markRpQueueDispatched() {
    try {
      if (typeof getVariables !== 'function' || typeof updateVariablesWith !== 'function') return;
      const cv = getVariables({ type: 'chat' }) || {};
      const q = cv[RP_QUEUE_VAR];
      if (!isPlainObj(q) || !Array.isArray(q.items) || q.items.length === 0 || q.dispatched) return;
      await updateVariablesWith((vars) => {
        vars = vars || {};
        if (isPlainObj(vars[RP_QUEUE_VAR]) && Array.isArray(vars[RP_QUEUE_VAR].items) && vars[RP_QUEUE_VAR].items.length > 0) {
          vars[RP_QUEUE_VAR] = Object.assign({}, vars[RP_QUEUE_VAR], { dispatched: true });
        }
        return vars;
      }, { type: 'chat' });
    } catch (e) {}
  }

  async function clearConsumedRpQueue(forceByAdvance) {
    try {
      if (typeof getVariables !== 'function' || typeof updateVariablesWith !== 'function') return;
      const cv = getVariables({ type: 'chat' }) || {};
      const q = cv[RP_QUEUE_VAR];
      if (!isPlainObj(q) || !Array.isArray(q.items) || q.items.length === 0) return;
      const curId = currentLastMsgId();
      const advanced = forceByAdvance && Number.isFinite(q.queuedAtMsgId) && curId > q.queuedAtMsgId;
      if (!q.dispatched && !advanced) return;
      await updateVariablesWith((vars) => {
        vars = vars || {};
        const prev = isPlainObj(vars[RP_QUEUE_VAR]) ? vars[RP_QUEUE_VAR] : {};
        vars[RP_QUEUE_VAR] = {
          v: 1,
          mode: prev.mode || 'rp',
          items: [],
          dispatched: false,
          queuedAtMsgId: curId,
          lastClearedAt: Date.now(),
        };
        return vars;
      }, { type: 'chat' });
      try {
        window.dispatchEvent(new CustomEvent('mge-rp-queue-updated', { detail: { cleared: true } }));
      } catch (eEv) {}
      console.log(`[${SCRIPT_NAME}] 已自动核销扮演模式挂起行动队列`);
    } catch (e) {}
  }

  async function runGuardianTick(varsPayload) {
    if (isInternalUpdating) return;
    try {
      const cid = currentChatId();
      if (cid && cid !== lastChatId) lastChatId = cid;

      let mvuWrapper = varsPayload;
      const hasMvu = typeof Mvu !== 'undefined' && typeof Mvu.getMvuData === 'function' && typeof Mvu.replaceMvuData === 'function';
      if (!mvuWrapper && hasMvu) {
        try { mvuWrapper = Mvu.getMvuData({ type: 'message', message_id: 'latest' }); } catch (e0) { mvuWrapper = null; }
      }
      const sd = isPlainObj(mvuWrapper && mvuWrapper.stat_data) ? mvuWrapper.stat_data : (isPlainObj(mvuWrapper) && mvuWrapper.主角 ? mvuWrapper : null);
      if (sd && hasMvu) {
        const res = sanitizeMgeStatData(sd);
        if (res.dirty) {
          isInternalUpdating = true;
          try {
            const payload = isPlainObj(mvuWrapper && mvuWrapper.stat_data) ? mvuWrapper : { stat_data: sd };
            await Mvu.replaceMvuData(payload, { type: 'message', message_id: 'latest' });
            console.log(`[${SCRIPT_NAME}] 自动校验修正 ${res.fixes.length} 项:`, res.fixes.join(', '));
          } finally {
            setTimeout(() => { isInternalUpdating = false; }, 120);
          }
        }
      }
      // 同步核销已消费的扮演挂起队列（仅当消息已发送或楼层前进）
      await clearConsumedRpQueue(true);
    } catch (e) {
      isInternalUpdating = false;
      console.warn(`[${SCRIPT_NAME}] 校验跳过:`, e);
    }
  }

  function registerDynamicMacros() {
    try {
      const reg = (typeof registerMacroLike === 'function')
        ? registerMacroLike
        : (typeof TavernHelper !== 'undefined' && typeof TavernHelper.registerMacroLike === 'function' ? TavernHelper.registerMacroLike.bind(TavernHelper) : null);
      if (!reg) return;
      const readChat = (key) => {
        try {
          if (typeof getVariables !== 'function') return null;
          const cv = getVariables({ type: 'chat' }) || {};
          const v = cv[key];
          return typeof v === 'string' ? JSON.parse(v) : v;
        } catch (e) { return null; }
      };
      reg(/^\{\{七洲氛围\}\}$/, () => {
        const p = readChat(PULSE_VAR);
        return (isPlainObj(p) && p.atmosphere) ? String(p.atmosphere) : '';
      });
      reg(/^\{\{七洲暗流\}\}$/, () => {
        const p = readChat(PULSE_VAR);
        if (!isPlainObj(p) || !Array.isArray(p.undercurrents) || !p.undercurrents.length) return '';
        return p.undercurrents.filter(u => u && u.name).map(u => `${u.name}(${u.status} ${u.maturity}%)`).join('；');
      });
      reg(/^\{\{前世轮回\}\}$/, () => {
        const ng = readChat(NGPLUS_VAR);
        if (!isPlainObj(ng) || !ng.active) return '';
        return `第${ng.cycle || 2}周目｜前世「${ng.prevHero || '旅人'}」(Lv.${ng.prevLevel || 1})${Array.isArray(ng.prevBonded) && ng.prevBonded.length ? '｜前世结缘：' + ng.prevBonded.slice(0, 6).join('、') : ''}`;
      });
    } catch (e) {}
  }

  const boot = () => {
    lastChatId = currentChatId();
    registerDynamicMacros();
    if (typeof eventOn === 'function') {
      if (typeof Mvu !== 'undefined' && Mvu.events && Mvu.events.VARIABLE_UPDATE_ENDED) {
        eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, (vars) => { runGuardianTick(vars); });
      }
      if (typeof tavern_events !== 'undefined') {
        if (tavern_events.MESSAGE_SENT) {
          eventOn(tavern_events.MESSAGE_SENT, () => { markRpQueueDispatched(); });
        }
        if (tavern_events.MESSAGE_RECEIVED) {
          eventOn(tavern_events.MESSAGE_RECEIVED, () => {
            setTimeout(() => { clearConsumedRpQueue(true); }, 350);
          });
        }
        if (tavern_events.CHAT_CHANGED) {
          eventOn(tavern_events.CHAT_CHANGED, () => {
            lastChatId = currentChatId();
            isInternalUpdating = false;
          });
        }
      }
    }
    window.__mgeGuardianEngine = {
      version: '503',
      sanitizeMgeStatData,
      tierNameOf,
      expectedLunarOf,
      runNow: () => runGuardianTick(null),
    };
    console.log(`[${SCRIPT_NAME}] v503 已就绪（0 Token 后台校验 + 超规格豁免 + 动态宏 + 扮演队列自动核销）`);
  };

  if (typeof $ === 'function') $(boot);
  else if (typeof document !== 'undefined' && document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(typeof globalThis !== 'undefined' ? globalThis : this);
