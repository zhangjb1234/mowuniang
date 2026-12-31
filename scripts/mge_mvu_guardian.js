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

  function tierIndexOf(level) {
    const lv = Math.round(clampNum(level, 1, 220, 1));
    return Math.min(11, Math.max(1, Math.ceil(lv / 20)));
  }

  function tierNameOf(level) {
    return TIER_NAMES[tierIndexOf(level) - 1];
  }

  /**
   * 魂系紧凑数值制 · 零加点纯阶位保底底盘（Lv1 起步 100/60/12，跨入 T2~T6 与 T7~T11 自动获跨大阶微涨保底）
   */
  function echoFloorOf(level) {
    const t = tierIndexOf(level);
    const mortalSteps = Math.max(0, Math.min(t, 6) - 1);
    const divineSteps = Math.max(0, t - 6);
    return {
      hp: 100 + mortalSteps * 40 + divineSteps * 80,
      mp: 60 + mortalSteps * 25 + divineSteps * 50,
      atk: 12 + mortalSteps * 6 + divineSteps * 12,
      agi: 12 + mortalSteps * 6 + divineSteps * 12,
      def: 12 + mortalSteps * 6 + divineSteps * 12,
    };
  }

  /** 单点回响潜能投入五维时的边际收益（单项投入满 60 点后触发魂系软上限衰减） */
  function echoStepGain(statKey, curVal, level) {
    const fl = echoFloorOf(level);
    const v = Math.round(Number(curVal) || 0);
    if (statKey === 'hp') return (v - fl.hp) < 1200 ? 20 : 12;
    if (statKey === 'mp') return (v - fl.mp) < 900 ? 15 : 10;
    const base = fl[statKey] !== undefined ? fl[statKey] : fl.atk;
    return (v - base) < 180 ? 3 : 2;
  }

  /** 由当前五维反推等效已投入回响点数（严格单调分段线性双射，供洗点重塑零误差退点） */
  function echoInvestedPtsOf(statKey, curVal, level) {
    const fl = echoFloorOf(level);
    const v = Math.round(Number(curVal) || 0);
    if (statKey === 'hp') {
      const d = Math.max(0, v - fl.hp);
      return d <= 1200 ? Math.floor(d / 20) : (60 + Math.floor((d - 1200) / 12));
    }
    if (statKey === 'mp') {
      const d = Math.max(0, v - fl.mp);
      return d <= 900 ? Math.floor(d / 15) : (60 + Math.floor((d - 900) / 10));
    }
    const base = fl[statKey] !== undefined ? fl[statKey] : fl.atk;
    const d = Math.max(0, v - base);
    return d <= 180 ? Math.floor(d / 3) : (60 + Math.floor((d - 180) / 2));
  }

  /** 四维资质（灵感/魅力/体质/信仰）每提升 1 点所需回响潜能：1~14 耗 1，15~19 耗 2，20~29 耗 3，硬上限 30 */
  function echoAptCost(curVal) {
    const v = Math.round(Number(curVal) || 0);
    if (v >= 30) return Infinity;
    return v < 15 ? 1 : (v < 20 ? 2 : 3);
  }

  const ECHO_TENDENCY_WEIGHTS = {
    balanced: [0.24, 0.16, 0.22, 0.19, 0.19],
    martial:  [0.26, 0.06, 0.35, 0.20, 0.13],
    arcane:   [0.18, 0.42, 0.10, 0.15, 0.15],
    guardian: [0.36, 0.10, 0.18, 0.10, 0.26],
  };

  /** 按等级与流派倾向生成确定性魂系初始面板（亦用于旧版千万级膨胀存档无损平滑迁移） */
  function echoPresetStats(level, tendency) {
    const lv = Math.round(clampNum(level, 1, 220, 1));
    const fl = echoFloorOf(lv);
    const totalPts = Math.max(0, lv - 1);
    const keys = ['hp', 'mp', 'atk', 'agi', 'def'];
    const cur = { hp: fl.hp, mp: fl.mp, atk: fl.atk, agi: fl.agi, def: fl.def };
    if (tendency === 'free' || totalPts === 0) {
      return {
        等级: lv,
        阶层: tierNameOf(lv),
        体力上限: cur.hp,
        当前体力: cur.hp,
        法力上限: cur.mp,
        当前法力: cur.mp,
        战斗力基础: cur.atk,
        敏捷基础: cur.agi,
        防御基础: cur.def,
        未分配点数: tendency === 'free' ? totalPts : 0,
      };
    }
    const w = ECHO_TENDENCY_WEIGHTS[tendency] || ECHO_TENDENCY_WEIGHTS.balanced;
    const raw = w.map(x => x * totalPts);
    const alloc = raw.map(x => Math.floor(x));
    let rem = totalPts - alloc.reduce((a, b) => a + b, 0);
    const order = raw.map((x, idx) => ({ idx, frac: x - Math.floor(x) })).sort((a, b) => b.frac - a.frac || a.idx - b.idx);
    for (let i = 0; i < rem; i++) alloc[order[i % order.length].idx]++;
    for (let ki = 0; ki < keys.length; ki++) {
      const k = keys[ki];
      for (let step = 0; step < alloc[ki]; step++) {
        cur[k] += echoStepGain(k, cur[k], lv);
      }
    }
    return {
      等级: lv,
      阶层: tierNameOf(lv),
      体力上限: cur.hp,
      当前体力: cur.hp,
      法力上限: cur.mp,
      当前法力: cur.mp,
      战斗力基础: cur.atk,
      敏捷基础: cur.agi,
      防御基础: cur.def,
      未分配点数: 0,
    };
  }

  /** 识别 514 及更早版本的指数膨胀面板（新制 Lv220 单属性极限全点仅 3808 HP / 600 战力，与旧版零重叠） */
  function isLegacyInflatedHero(p) {
    if (!isPlainObj(p)) return false;
    const lv = Math.round(clampNum(p.等级, 1, 220, 1));
    const hp = Number(p.体力上限);
    const mp = Number(p.法力上限);
    const atk = Number(p.战斗力基础);
    const agi = Number(p.敏捷基础);
    const def = Number(p.防御基础);
    if (hp > 5000 || mp > 3500 || atk > 800 || agi > 800 || def > 800) return true;
    if (lv <= 20 && atk >= 100 && agi >= 60 && def >= 60) return true;
    if (lv >= 21 && lv <= 40 && atk >= 350 && agi >= 200) return true;
    return false;
  }

  function migrateLegacyHeroStats(p, fixes) {
    const lv = Math.round(clampNum(p.等级, 1, 220, 1));
    const oldHpMax = Math.max(1, Number(p.体力上限) || 200);
    const oldMpMax = Math.max(1, Number(p.法力上限) || 120);
    const hpRatio = p.当前体力 !== undefined ? clampNum(Number(p.当前体力) / oldHpMax, 0, 1, 1) : 1;
    const mpRatio = p.当前法力 !== undefined ? clampNum(Number(p.当前法力) / oldMpMax, 0, 1, 1) : 1;
    const oldAtk = Math.max(1, Number(p.战斗力基础) || 100);
    const oldAgi = Math.max(1, Number(p.敏捷基础) || 60);
    const oldDef = Math.max(1, Number(p.防御基础) || 60);
    const target = echoPresetStats(lv, 'balanced');
    p.体力上限 = target.体力上限;
    p.当前体力 = Math.round(target.体力上限 * hpRatio);
    p.法力上限 = target.法力上限;
    p.当前法力 = Math.round(target.法力上限 * mpRatio);
    p.战斗力基础 = target.战斗力基础;
    p.敏捷基础 = target.敏捷基础;
    p.防御基础 = target.防御基础;
    if (Number(p.战斗力加成) > 0) {
      p.战斗力加成 = Math.min(Math.round(target.战斗力基础 * 0.8), Math.max(1, Math.round((Number(p.战斗力加成) / oldAtk) * target.战斗力基础)));
    }
    if (Number(p.敏捷加成) > 0) {
      p.敏捷加成 = Math.min(Math.round(target.敏捷基础 * 0.8), Math.max(1, Math.round((Number(p.敏捷加成) / oldAgi) * target.敏捷基础)));
    }
    if (Number(p.防御加成) > 0) {
      p.防御加成 = Math.min(Math.round(target.防御基础 * 0.8), Math.max(1, Math.round((Number(p.防御加成) / oldDef) * target.防御基础)));
    }
    if (p.未分配点数 === undefined || !Number.isFinite(Number(p.未分配点数))) p.未分配点数 = 0;
    if (Array.isArray(fixes)) fixes.push(`主角.旧版膨胀面板迁移->Lv.${lv}魂系紧凑基准`);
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

    // 2. 主角 · 旧版膨胀面板自动迁移、槽位钳制、十一阶对齐、资质守界（上限30）与回响点数守界
    if (isPlainObj(sd.主角)) {
      const p = sd.主角;
      if (isLegacyInflatedHero(p)) {
        migrateLegacyHeroStats(p, fixes);
      }
      if (p.等级 !== undefined) {
        const lv = Math.round(clampNum(p.等级, 1, 220, 1));
        setIfDiff(p, '等级', lv, fixes, '主角.等级');
        const expectTier = tierNameOf(lv);
        if (String(p.阶层 || '').trim() !== expectTier) {
          setIfDiff(p, '阶层', expectTier, fixes, `主角.阶层->${expectTier}`);
        }
      }
      if (p.历练值 !== undefined) setIfDiff(p, '历练值', Math.round(clampNum(p.历练值, 0, 100, 0)), fixes, '主角.历练值');
      if (p.未分配点数 !== undefined) setIfDiff(p, '未分配点数', Math.round(clampNum(p.未分配点数, 0, 999, 0)), fixes, '主角.未分配点数');
      if (p.体力上限 !== undefined) {
        const hpMax = Math.max(1, Math.round(clampNum(p.体力上限, 1, 1e10, 100)));
        setIfDiff(p, '体力上限', hpMax, fixes, '主角.体力上限');
        if (p.当前体力 !== undefined) {
          setIfDiff(p, '当前体力', Math.round(clampNum(p.当前体力, 0, hpMax, hpMax)), fixes, '主角.当前体力');
        }
      }
      if (p.法力上限 !== undefined) {
        const mpMax = Math.max(0, Math.round(clampNum(p.法力上限, 0, 1e10, 60)));
        setIfDiff(p, '法力上限', mpMax, fixes, '主角.法力上限');
        if (p.当前法力 !== undefined) {
          setIfDiff(p, '当前法力', Math.round(clampNum(p.当前法力, 0, mpMax, mpMax)), fixes, '主角.当前法力');
        }
      }
      if (p.幸运 !== undefined) setIfDiff(p, '幸运', Math.round(clampNum(p.幸运, 1, 20, 10)), fixes, '主角.幸运');
      if (p.魔化度 !== undefined) setIfDiff(p, '魔化度', Math.round(clampNum(p.魔化度, 0, 100, 0)), fixes, '主角.魔化度');
      if (isPlainObj(p.资质)) {
        const q = p.资质;
        if (q.灵感 !== undefined) setIfDiff(q, '灵感', Math.round(clampNum(q.灵感, 1, 30, 10)), fixes, '主角.资质.灵感');
        if (q.魅力 !== undefined) setIfDiff(q, '魅力', Math.round(clampNum(q.魅力, 1, 30, 10)), fixes, '主角.资质.魅力');
        if (q.体质 !== undefined) setIfDiff(q, '体质', Math.round(clampNum(q.体质, 1, 30, 10)), fixes, '主角.资质.体质');
        if (q.信仰 !== undefined) setIfDiff(q, '信仰', Math.round(clampNum(q.信仰, 0, 30, 0)), fixes, '主角.资质.信仰');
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

    // 4. 阵营声望 · 钳制与旧档「佳婿风评 -> 个人名望」无损迁移
    if (isPlainObj(sd.阵营声望)) {
      const r = sd.阵营声望;
      if (r.佳婿风评 !== undefined) {
        const legacyVal = Math.round(clampNum(r.佳婿风评, 0, 100, 0));
        if (r.个人名望 === undefined || (Number(r.个人名望) === 0 && legacyVal > 0)) {
          r.个人名望 = legacyVal;
        }
        delete r.佳婿风评;
        fixes.push('阵营声望.佳婿风评->个人名望');
      }
      if (r.魔界友好度 !== undefined) setIfDiff(r, '魔界友好度', Math.round(clampNum(r.魔界友好度, -100, 100, 0)), fixes, '阵营声望.魔界友好度');
      if (r.教团信任度 !== undefined) setIfDiff(r, '教团信任度', Math.round(clampNum(r.教团信任度, -100, 100, 0)), fixes, '阵营声望.教团信任度');
      if (r.个人名望 !== undefined) setIfDiff(r, '个人名望', Math.round(clampNum(r.个人名望, 0, 100, 0)), fixes, '阵营声望.个人名望');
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
    module.exports = {
      sanitizeMgeStatData, tierIndexOf, tierNameOf, expectedLunarOf,
      echoFloorOf, echoStepGain, echoInvestedPtsOf, echoAptCost, echoPresetStats,
      isLegacyInflatedHero, migrateLegacyHeroStats,
      TIER_NAMES, EXEMPT_ENTITY_RE
    };
  }
  if (typeof window === 'undefined') return;

  // ── 酒馆宿主后台引擎挂载（单例防重入） ──
  if (window.__mgeGuardianEngine && window.__mgeGuardianEngine.version === '515') return;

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
      version: '515',
      sanitizeMgeStatData,
      tierIndexOf,
      tierNameOf,
      expectedLunarOf,
      echoFloorOf,
      echoStepGain,
      echoInvestedPtsOf,
      echoAptCost,
      echoPresetStats,
      isLegacyInflatedHero,
      migrateLegacyHeroStats,
      runNow: () => runGuardianTick(null),
    };
    console.log(`[${SCRIPT_NAME}] v515 已就绪（0 Token 后台校验 + 魂系紧凑数值平滑迁移 + 超规格豁免 + 动态宏）`);
  };

  if (typeof $ === 'function') $(boot);
  else if (typeof document !== 'undefined' && document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(typeof globalThis !== 'undefined' ? globalThis : this);
