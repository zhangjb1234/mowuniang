/* [修改 96 · UI v1227h] 魔典-存档迁移与二周目传承（嵌入「卷册」插页）
 * 功能：
 *  1. 一键导出当前魔典完整存档（stat_data + 掌中魔镜 mge_mirror_v1 + 七洲暗流 mge_world_pulse_v1 + 二周目印记），支持复制剪贴板与下载 .json；
 *  2. 跨版本无损续档：兼容本系统完整存档与 418~503 任意旧版裸 stat_data JSON，自动清洗缺字段并写回最新楼层 MVU 与聊天变量，同步刷新聊天世界书；
 *  3. 二周目「宿命轮回」传承：可自由勾选继承「237 图鉴进度 / 结缘前世印记 / 资产行囊」，写入 0-Token 条件变量 mge_ngplus_echo_v1，不破坏新开局时间线；
 *  4. 零浮动 DOM，绝不在 body 下新增直接 div（严守智绘姬 st-chatu8 DOM 扫描链路）。
 * 对外：window.__mdxSave */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.__mdxSave) return;

  const MAGIC = 'MGE_MODIAN_SAVE';
  const SAVE_VER = 515;
  const NGPLUS_VAR = 'mge_ngplus_echo_v1';

  function hostFn(name) {
    try { if (typeof window[name] === 'function') return window[name]; } catch (e) {}
    try { const th = window.TavernHelper; if (th && typeof th[name] === 'function') return th[name].bind(th); } catch (e) {}
    try {
      const p = window.parent;
      if (p && p !== window) {
        if (typeof p[name] === 'function') return p[name];
        if (p.TavernHelper && typeof p.TavernHelper[name] === 'function') return p.TavernHelper[name].bind(p.TavernHelper);
      }
    } catch (e) {}
    return null;
  }
  function hostObj(name) {
    try { if (window[name] != null) return window[name]; } catch (e) {}
    try { if (window.parent && window.parent !== window && window.parent[name] != null) return window.parent[name]; } catch (e) {}
    try { if (window.top && window.top !== window && window.top[name] != null) return window.top[name]; } catch (e) {}
    return null;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function toast(msg, kind, ms) {
    try { if (typeof notify === 'function') { notify(msg, kind || 'gild', ms || 3000); return; } } catch (e) {}
    console.info('[魔典·存档]', msg);
  }
  function isObj(v) { return Boolean(v && typeof v === 'object' && !Array.isArray(v)); }

  function readCurrentStatData() {
    const mvu = hostObj('Mvu');
    if (mvu && typeof mvu.getMvuData === 'function') {
      try {
        const w = mvu.getMvuData({ type: 'message', message_id: 'latest' });
        if (isObj(w && w.stat_data)) return JSON.parse(JSON.stringify(w.stat_data));
      } catch (e0) {}
      try {
        const w = mvu.getMvuData({ type: 'message', message_id: -1 });
        if (isObj(w && w.stat_data)) return JSON.parse(JSON.stringify(w.stat_data));
      } catch (e1) {}
    }
    try {
      if (typeof Stat !== 'undefined' && typeof Stat.get === 'function') {
        const root = Stat.get('', null);
        if (isObj(root)) return JSON.parse(JSON.stringify(root));
      }
    } catch (e2) {}
    return {};
  }

  function readChatVars() {
    try {
      const gv = hostFn('getVariables');
      if (gv) return gv({ type: 'chat' }) || {};
    } catch (e) {}
    return {};
  }

  async function writeChatVar(key, value) {
    try {
      const uv = hostFn('updateVariablesWith');
      if (uv) {
        await uv(v => { v = v || {}; v[key] = value; return v; }, { type: 'chat' });
        return true;
      }
      const ins = hostFn('insertOrAssignVariables');
      if (ins) {
        await ins({ [key]: value }, { type: 'chat' });
        return true;
      }
    } catch (e) {}
    return false;
  }

  async function writeStatDataToMvu(nextSd) {
    const mvu = hostObj('Mvu');
    if (!mvu || typeof mvu.replaceMvuData !== 'function') {
      throw new Error('未检测到酒馆 MVU 接口，无法写入存档（请确认已启用 MVU 变量框架）');
    }
    let wrapper = null;
    try { wrapper = mvu.getMvuData({ type: 'message', message_id: 'latest' }); } catch (e0) {}
    if (!isObj(wrapper)) {
      try { wrapper = mvu.getMvuData({ type: 'message', message_id: -1 }); } catch (e1) {}
    }
    const payload = isObj(wrapper) ? Object.assign({}, wrapper, { stat_data: nextSd }) : { stat_data: nextSd };
    // 若后台守护已就绪，先过一遍幂等守界清洗
    try {
      const ge = hostObj('__mgeGuardianEngine');
      if (ge && typeof ge.sanitizeMgeStatData === 'function') ge.sanitizeMgeStatData(payload.stat_data);
    } catch (eG) {}
    try {
      await mvu.replaceMvuData(payload, { type: 'message', message_id: 'latest' });
    } catch (e2) {
      await mvu.replaceMvuData(payload, { type: 'message', message_id: -1 });
    }
    return payload.stat_data;
  }

  function buildSummary(sd) {
    const p = isObj(sd && sd.主角) ? sd.主角 : {};
    const w = isObj(sd && sd.世界) ? sd.世界 : {};
    const bonds = isObj(sd && sd.羁绊) ? Object.keys(sd.羁绊).filter(k => !k.startsWith('$')) : [];
    const dex = isObj(sd && sd.图鉴) ? sd.图鉴 : {};
    const seen = Array.isArray(dex.已遭遇种族) ? dex.已遭遇种族 : [];
    const bonded = Array.isArray(dex.结缘对象) ? dex.结缘对象 : [];
    return {
      heroName: String(p.姓名 || '无名旅人'),
      gender: String(p.性别 || '男性'),
      race: String(p.种族 || '人类'),
      level: Number(p.等级) || 1,
      tier: String(p.阶层 || '第一阶·平民阶'),
      worldTime: String(w.时间 || '未知纪年'),
      location: String(w.地点 || '未知之地'),
      bondCount: bonds.length,
      dexSeenCount: seen.length,
      bondedList: bonded.slice(0, 24)
    };
  }

  function exportSavePayload() {
    const sd = readCurrentStatData();
    const cv = readChatVars();
    const prevEcho = isObj(cv[NGPLUS_VAR]) ? cv[NGPLUS_VAR] : null;
    const summary = buildSummary(sd);
    return {
      magic: MAGIC,
      schemaVer: SAVE_VER,
      exportedAt: new Date().toISOString(),
      cycle: Number(prevEcho && prevEcho.cycle) || 1,
      summary,
      stat_data: sd,
      extras: {
        mge_mirror_v1: cv.mge_mirror_v1 || null,
        mge_world_pulse_v1: cv.mge_world_pulse_v1 || null,
        mge_ngplus_echo_v1: prevEcho
      }
    };
  }

  /**
   * 兼容解析：
   *  1) 标准魔典导出包 { magic: 'MGE_MODIAN_SAVE', stat_data, extras }
   *  2) 酒馆 MVU 变量对象 { stat_data: { 主角, 世界, ... } }
   *  3) 旧版裸 stat_data JSON { 主角, 世界, 羁绊, ... }
   */
  function parseIncomingSave(rawText) {
    const txt = String(rawText || '').trim();
    if (!txt) throw new Error('请先粘贴存档 JSON 或选择存档文件');
    let obj;
    try {
      obj = JSON.parse(txt);
    } catch (e) {
      throw new Error('JSON 格式无效：' + (e.message || e));
    }
    if (!isObj(obj)) throw new Error('存档内容必须是 JSON 对象');

    if (obj.magic === MAGIC && isObj(obj.stat_data)) {
      return {
        sourceType: 'modian_bundle',
        schemaVer: Number(obj.schemaVer) || 500,
        cycle: Number(obj.cycle) || 1,
        stat_data: JSON.parse(JSON.stringify(obj.stat_data)),
        extras: isObj(obj.extras) ? obj.extras : {},
        summary: isObj(obj.summary) ? obj.summary : buildSummary(obj.stat_data)
      };
    }
    if (isObj(obj.stat_data) && (isObj(obj.stat_data.主角) || isObj(obj.stat_data.世界))) {
      return {
        sourceType: 'mvu_wrapper',
        schemaVer: 499,
        cycle: 1,
        stat_data: JSON.parse(JSON.stringify(obj.stat_data)),
        extras: {},
        summary: buildSummary(obj.stat_data)
      };
    }
    if (isObj(obj.主角) || isObj(obj.世界) || isObj(obj.羁绊) || isObj(obj.图鉴)) {
      return {
        sourceType: 'raw_stat_data',
        schemaVer: 490,
        cycle: 1,
        stat_data: JSON.parse(JSON.stringify(obj)),
        extras: {},
        summary: buildSummary(obj)
      };
    }
    throw new Error('未识别到有效的《魔物娘图鉴世界》存档结构（缺少 主角 / 世界 / stat_data 字段）');
  }

  function normalizeStatDataForV503(sd) {
    const base = JSON.parse(JSON.stringify(isObj(sd) ? sd : {}));
    if (!isObj(base.世界)) base.世界 = {};
    if (!isObj(base.主角)) base.主角 = {};
    if (base.主角.未分配点数 === undefined) base.主角.未分配点数 = 0;
    if (!isObj(base.资产)) base.资产 = { 金币: 0, 银币: 0, 铜币: 0, 魔晶: 0 };
    if (!isObj(base.行囊)) base.行囊 = { 背包: {} };
    if (!isObj(base.行囊.背包)) base.行囊.背包 = {};
    if (!isObj(base.羁绊)) base.羁绊 = {};
    if (!isObj(base.阵营声望)) base.阵营声望 = { 魔界友好度: 0, 教团信任度: 0, 个人名望: 0, 地方声望: {} };
    if (base.阵营声望.佳婿风评 !== undefined) {
      if (base.阵营声望.个人名望 === undefined || (Number(base.阵营声望.个人名望) === 0 && Number(base.阵营声望.佳婿风评) > 0)) {
        base.阵营声望.个人名望 = Number(base.阵营声望.佳婿风评) || 0;
      }
      delete base.阵营声望.佳婿风评;
    }
    if (base.阵营声望.个人名望 === undefined) base.阵营声望.个人名望 = 0;
    if (!isObj(base.图鉴)) base.图鉴 = { 已遭遇种族: [], 结缘对象: [] };
    if (!isObj(base.旅行)) base.旅行 = { 已探知区域: [], 已知路线: [], 当前行程: { 状态: '空闲', 起点: '无', 终点: '无', 路线: '无', 交通方式: '无', 出发时间: '无', 预计耗时: '无' } };
    if (!isObj(base.主线)) base.主线 = { 已开始阶段事件: [], 已触发阶段事件: [] };
    if (!isObj(base.任务)) base.任务 = {};
    if (!isObj(base.事件记录)) base.事件记录 = { 进行中: {}, 冷却: {} };
    if (!isObj(base.心界住民)) base.心界住民 = { 名字: '未选定', 好感度: 0, 碎晶数: 0, 种族: '无', 设定: '无' };
    try {
      const ge = hostObj('__mgeGuardianEngine');
      if (ge && typeof ge.sanitizeMgeStatData === 'function') ge.sanitizeMgeStatData(base);
      else if (typeof window !== 'undefined' && typeof window.__mdxMigrateHero515 === 'function') window.__mdxMigrateHero515(base.主角);
    } catch (eM) {}
    return base;
  }

  function buildNgPlusEcho(parsed, opts) {
    const sum = parsed.summary || buildSummary(parsed.stat_data);
    const oldBonds = isObj(parsed.stat_data && parsed.stat_data.羁绊) ? parsed.stat_data.羁绊 : {};
    const topBonds = Object.entries(oldBonds)
      .filter(([k, v]) => !k.startsWith('$') && isObj(v) && Number(v.好感度 || 0) >= 60)
      .sort((a, b) => (Number(b[1].好感度) || 0) - (Number(a[1].好感度) || 0))
      .slice(0, 8)
      .map(([k, v]) => `${k}（${v.关系 || '故人'} · 好感${v.好感度}）`);
    const nextCycle = (Number(parsed.cycle) || 1) + 1;
    return {
      v: 1,
      active: true,
      cycle: nextCycle,
      prevHero: sum.heroName,
      prevRace: sum.race,
      prevLevel: sum.level,
      prevTier: sum.tier,
      prevTime: sum.worldTime,
      prevDexCount: sum.dexSeenCount,
      prevBonded: (sum.bondedList || []).slice(0, 12),
      prevCloseBonds: topBonds,
      keepDex: Boolean(opts && opts.keepDex),
      keepAssets: Boolean(opts && opts.keepAssets),
      note: String((opts && opts.customNote) || '').trim().slice(0, 160),
      createdAt: Date.now()
    };
  }

  async function applySaveImport(parsed, mode, opts) {
    const o = opts || {};
    if (mode === 'continue') {
      const nextSd = normalizeStatDataForV503(parsed.stat_data);
      await writeStatDataToMvu(nextSd);
      if (parsed.extras && parsed.extras.mge_mirror_v1) {
        await writeChatVar('mge_mirror_v1', parsed.extras.mge_mirror_v1);
        try { if (window.__mdxMirror && window.__mdxMirror.syncChatWorldbook) await window.__mdxMirror.syncChatWorldbook(); } catch (eM) {}
      }
      if (parsed.extras && parsed.extras.mge_world_pulse_v1) {
        await writeChatVar('mge_world_pulse_v1', parsed.extras.mge_world_pulse_v1);
        try { if (window.__mdxPulse && window.__mdxPulse.syncWorldbookNow) await window.__mdxPulse.syncWorldbookNow(); } catch (eP) {}
      }
      if (parsed.extras && parsed.extras.mge_ngplus_echo_v1) {
        await writeChatVar(NGPLUS_VAR, parsed.extras.mge_ngplus_echo_v1);
      }
      try { if (typeof syncFloors === 'function') syncFloors(); } catch (eS) {}
      return { mode: 'continue', summary: buildSummary(nextSd) };
    }

    // mode === 'ngplus'：二周目宿命轮回传承（不破坏新开局时间线，仅按勾选合并传承资产/图鉴 + 写入轮回印记）
    const echo = buildNgPlusEcho(parsed, o);
    await writeChatVar(NGPLUS_VAR, echo);
    if (o.keepDex || o.keepAssets) {
      const curSd = normalizeStatDataForV503(readCurrentStatData());
      const srcSd = normalizeStatDataForV503(parsed.stat_data);
      if (o.keepDex) {
        const seen = new Set([...(curSd.图鉴.已遭遇种族 || []), ...(srcSd.图鉴.已遭遇种族 || [])]);
        const bonded = new Set([...(curSd.图鉴.结缘对象 || []), ...(srcSd.图鉴.结缘对象 || [])]);
        curSd.图鉴.已遭遇种族 = [...seen].filter(Boolean);
        curSd.图鉴.结缘对象 = [...bonded].filter(Boolean);
      }
      if (o.keepAssets) {
        curSd.资产 = Object.assign({}, curSd.资产, srcSd.资产);
        curSd.行囊.背包 = Object.assign({}, curSd.行囊.背包, srcSd.行囊.背包);
      }
      try { await writeStatDataToMvu(curSd); } catch (eW) { /* 开局 0 楼尚无 MVU 时仅保留聊天变量轮回印记 */ }
    }
    try { if (typeof syncFloors === 'function') syncFloors(); } catch (eS) {}
    return { mode: 'ngplus', echo };
  }

  /* ---------- UI（挂载于「卷册删改」下方，共享羊皮纸/夜间双主题） ---------- */
  const uiState = { rawInput: '', preview: null, mode: 'continue', keepDex: true, keepAssets: false, customNote: '' };

  function readActiveNgEcho() {
    const cv = readChatVars();
    return isObj(cv[NGPLUS_VAR]) && cv[NGPLUS_VAR].active ? cv[NGPLUS_VAR] : null;
  }

  function renderSection() {
    const curSum = buildSummary(readCurrentStatData());
    const activeEcho = readActiveNgEcho();
    const pv = uiState.preview;
    return `
    <div class="sec-title" style="margin-top:18px">卷册 · 跨版本存档迁移与二周目传承</div>
    <div class="mdx-save-wrap" id="mdx-save-sec">
      <div class="sc-card">
        <div class="sc-lab">导出当前魔典存档 <em>跨卡升级 / 备份 / 开二周目</em></div>
        <div class="mdx-sv-meta">
          <span><b>主角</b> ${esc(curSum.heroName)} · Lv.${curSum.level}</span>
          <span><b>羁绊</b> ${curSum.bondCount} 位</span>
          <span><b>图鉴</b> ${curSum.dexSeenCount} 种 / 结缘 ${curSum.bondedList.length}</span>
          <span><b>时空</b> ${esc(curSum.worldTime)} · ${esc(curSum.location)}</span>
        </div>
        <div class="mdx-sv-btns">
          <button type="button" class="sc-go" data-sv-act="copy">复制存档 JSON</button>
          <button type="button" class="mdx-sv-btn" data-sv-act="download">下载 .json 存档</button>
        </div>
        <p class="sc-hint">打包内容含完整 stat_data（主角/羁绊/行囊/图鉴/任务/声望）+ 掌中魔镜传音茶话坛 + 七洲暗流状态；单机本地导出，绝不上传任何服务器。</p>
      </div>

      ${activeEcho ? `<div class="sc-card mdx-sv-echo">
        <div class="sc-lab">✦ 当前聊天已激活 · 第 ${activeEcho.cycle} 周目宿命印记 <em>0-Token 条件注入</em></div>
        <div class="p-desc">前世旅人：${esc(activeEcho.prevHero)}（Lv.${activeEcho.prevLevel} · ${esc(activeEcho.prevTier)}）｜前世图鉴 ${activeEcho.prevDexCount} 种${activeEcho.prevBonded.length ? `｜前世结缘：${esc(activeEcho.prevBonded.join('、'))}` : ''}${activeEcho.note ? `<br>前世寄语：${esc(activeEcho.note)}` : ''}</div>
        <div class="mdx-sv-btns" style="margin-top:8px"><button type="button" class="mdx-sv-btn" data-sv-act="clear-echo">解除本局轮回印记</button></div>
      </div>` : ''}

      <div class="sc-card">
        <div class="sc-lab">迁入旧档 / 开启二周目 <em>兼容 418~503 旧档与裸 stat_data</em></div>
        <div class="mdx-sv-btns" style="margin-bottom:8px">
          <label class="mdx-sv-btn" style="cursor:pointer">📂 选择 .json 文件<input type="file" accept=".json,application/json" id="mdx-sv-file" style="display:none"></label>
          <button type="button" class="mdx-sv-btn" data-sv-act="parse">解析校验预览</button>
          <button type="button" class="mdx-sv-btn" data-sv-act="clear-in">清空</button>
        </div>
        <textarea class="mdx-sv-ta" id="mdx-sv-in" rows="4" placeholder="在此粘贴导出的魔典存档 JSON（或直接粘贴旧版酒馆变量面板里的 stat_data JSON）…">${esc(uiState.rawInput)}</textarea>
        ${pv ? `<div class="mdx-sv-preview">
          <b>✓ 校验通过（${pv.sourceType === 'modian_bundle' ? '魔典完整存档 v' + pv.schemaVer : '旧版 stat_data 自动兼容迁移'}）</b>
          <div>主角：${esc(pv.summary.heroName)}（${esc(pv.summary.gender)}/${esc(pv.summary.race)} · Lv.${pv.summary.level} ${esc(pv.summary.tier)}）</div>
          <div>时空：${esc(pv.summary.worldTime)} · ${esc(pv.summary.location)}｜羁绊 ${pv.summary.bondCount} 位｜图鉴 ${pv.summary.dexSeenCount} 种</div>
          <div class="mdx-sv-modes">
            <label><input type="radio" name="mdx-sv-mode" value="continue"${uiState.mode === 'continue' ? ' checked' : ''}> <b>跨版本无损续档</b>（原样迁入全部变量、魔镜与暗流）</label>
            <label><input type="radio" name="mdx-sv-mode" value="ngplus"${uiState.mode === 'ngplus' ? ' checked' : ''}> <b>二周目 · 宿命轮回传承</b>（新开剧情，写入前世印记既视感）</label>
          </div>
          ${uiState.mode === 'ngplus' ? `<div class="mdx-sv-ngopts">
            <label><input type="checkbox" id="mdx-sv-kdex"${uiState.keepDex ? ' checked' : ''}> 继承 237 图鉴遭遇与结缘收集度</label>
            <label><input type="checkbox" id="mdx-sv-kass"${uiState.keepAssets ? ' checked' : ''}> 继承前世四币资产与行囊背包</label>
            <input type="text" class="mdx-sv-note" id="mdx-sv-note" maxlength="120" value="${esc(uiState.customNote)}" placeholder="可选：留给新周目的一句前世记忆碎片（如：忘不了雷斯卡特耶那夜的红茶香）">
          </div>` : ''}
          <div class="mdx-sv-btns" style="margin-top:8px">
            <button type="button" class="sc-go" data-sv-act="apply">${uiState.mode === 'continue' ? '确认无损迁入当前聊天' : '确认镌刻二周目传承'}</button>
          </div>
        </div>` : ''}
      </div>
    </div>`;
  }

  function rerender() {
    if (typeof openInsert === 'function' && typeof insertOpen !== 'undefined' && insertOpen === 'scroll') {
      openInsert('scroll');
    }
  }

  function bindSection(root) {
    const sec = root && root.querySelector('#mdx-save-sec');
    if (!sec) return;
    const ta = sec.querySelector('#mdx-sv-in');
    if (ta) ta.addEventListener('input', () => { uiState.rawInput = ta.value; });
    const fileIn = sec.querySelector('#mdx-sv-file');
    if (fileIn) {
      fileIn.addEventListener('change', () => {
        const f = fileIn.files && fileIn.files[0];
        if (!f) return;
        const rd = new FileReader();
        rd.onload = () => {
          uiState.rawInput = String(rd.result || '');
          try {
            uiState.preview = parseIncomingSave(uiState.rawInput);
            toast('存档文件解析通过，请确认迁入方式。', 'gild');
          } catch (e) {
            uiState.preview = null;
            toast(e.message || String(e), 'warn', 4000);
          }
          rerender();
        };
        rd.readAsText(f, 'utf8');
      });
    }
    sec.querySelectorAll('input[name="mdx-sv-mode"]').forEach(r => r.addEventListener('change', () => {
      uiState.mode = r.value;
      rerender();
    }));
    const kd = sec.querySelector('#mdx-sv-kdex');
    if (kd) kd.addEventListener('change', () => { uiState.keepDex = kd.checked; });
    const ka = sec.querySelector('#mdx-sv-kass');
    if (ka) ka.addEventListener('change', () => { uiState.keepAssets = ka.checked; });
    const nt = sec.querySelector('#mdx-sv-note');
    if (nt) nt.addEventListener('input', () => { uiState.customNote = nt.value; });

    sec.querySelectorAll('[data-sv-act]').forEach(btn => btn.addEventListener('click', async () => {
      const act = btn.dataset.svAct;
      if (act === 'copy') {
        const str = JSON.stringify(exportSavePayload(), null, 2);
        try {
          await navigator.clipboard.writeText(str);
          toast(`完整存档已复制（${(str.length / 1024).toFixed(1)} KB）`, 'gild');
        } catch (e) {
          uiState.rawInput = str;
          toast('剪贴板受限，已将导出的存档填入下方文本框，可全选复制。', 'gild', 3600);
          rerender();
        }
        return;
      }
      if (act === 'download') {
        const payload = exportSavePayload();
        const str = JSON.stringify(payload, null, 2);
        const blob = new Blob([str], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const safeName = String(payload.summary.heroName || '旅人').replace(/[\\/:*?"<>|]/g, '_');
        a.href = url;
        a.download = `魔典存档_${safeName}_Lv${payload.summary.level}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast('已导出魔典存档 .json 文件', 'gild');
        return;
      }
      if (act === 'parse') {
        try {
          uiState.preview = parseIncomingSave(uiState.rawInput);
          toast('存档结构校验通过！', 'gild');
        } catch (e) {
          uiState.preview = null;
          toast(e.message || String(e), 'warn', 4200);
        }
        rerender();
        return;
      }
      if (act === 'clear-in') {
        uiState.rawInput = '';
        uiState.preview = null;
        rerender();
        return;
      }
      if (act === 'clear-echo') {
        await writeChatVar(NGPLUS_VAR, { v: 1, active: false });
        toast('已解除当前聊天的二周目轮回印记。', 'gild');
        rerender();
        return;
      }
      if (act === 'apply') {
        if (!uiState.preview) { toast('请先解析存档', 'warn'); return; }
        try {
          const res = await applySaveImport(uiState.preview, uiState.mode, {
            keepDex: uiState.keepDex,
            keepAssets: uiState.keepAssets,
            customNote: uiState.customNote
          });
          if (res.mode === 'continue') {
            toast(`跨版本续档成功！已迁入「${res.summary.heroName}」(Lv.${res.summary.level} · 羁绊 ${res.summary.bondCount} 位)`, 'gild', 4200);
          } else {
            toast(`第 ${res.echo.cycle} 周目宿命印记已镌刻！开局后将自动呈现前世既视感。`, 'gild', 4200);
          }
          uiState.rawInput = '';
          uiState.preview = null;
          rerender();
        } catch (e) {
          toast('迁入失败：' + ((e && e.message) || e), 'warn', 4500);
        }
      }
    }));
  }

  const CSS = `
.mdx-save-wrap{display:flex;flex-direction:column;gap:12px}
.mdx-sv-meta{display:flex;flex-wrap:wrap;gap:6px 12px;margin:6px 0 10px;font-size:12px;color:var(--ink-soft)}
.mdx-sv-meta b{color:var(--gilt-dim);margin-right:3px}
.mdx-sv-btns{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.mdx-sv-btn{display:inline-flex;align-items:center;gap:4px;padding:6px 12px;border-radius:6px;border:1px solid rgba(120,96,56,.42);background:rgba(255,252,244,.52);color:var(--ink-soft);font-family:var(--font-sans);font-size:12px;cursor:pointer;transition:all .16s}
.mdx-sv-btn:hover{border-color:var(--cinnabar);color:var(--cinnabar)}
.mdx-sv-ta{width:100%;box-sizing:border-box;padding:8px 10px;border-radius:6px;border:1px solid rgba(120,96,56,.36);background:rgba(255,253,247,.72);color:var(--ink);font-family:ui-monospace,Consolas,monospace;font-size:11.5px;line-height:1.45;resize:vertical}
.mdx-sv-preview{margin-top:10px;padding:10px 12px;border-radius:6px;border:1px solid rgba(138,112,64,.45);background:rgba(201,174,109,.1);font-size:12px;line-height:1.65;color:var(--ink)}
.mdx-sv-modes{display:flex;flex-direction:column;gap:6px;margin-top:8px;padding-top:8px;border-top:1px dashed rgba(120,96,56,.28)}
.mdx-sv-modes label,.mdx-sv-ngopts label{display:flex;align-items:center;gap:6px;cursor:pointer}
.mdx-sv-ngopts{display:flex;flex-direction:column;gap:6px;margin-top:8px;padding:8px 10px;border-radius:6px;background:rgba(255,252,244,.48)}
.mdx-sv-note{width:100%;box-sizing:border-box;padding:5px 8px;border-radius:5px;border:1px solid rgba(120,96,56,.34);background:rgba(255,253,247,.82);color:var(--ink);font-family:var(--font-serif);font-size:12px}
.mdx-sv-echo{border-color:rgba(150,55,46,.48)}
html[data-mdx-theme="night"] .mdx-sv-btn{background:rgba(180,120,255,.08);border-color:rgba(180,120,255,.3);color:var(--ink-soft)}
html[data-mdx-theme="night"] .mdx-sv-ta,html[data-mdx-theme="night"] .mdx-sv-note{background:rgba(7,4,14,.72);border-color:rgba(180,120,255,.3);color:var(--ink)}
html[data-mdx-theme="night"] .mdx-sv-preview,html[data-mdx-theme="night"] .mdx-sv-ngopts{background:rgba(32,18,54,.62);border-color:rgba(232,195,133,.36)}
`;
  function mountCss() {
    if (document.getElementById('mdx-save-css')) return;
    const st = document.createElement('style');
    st.id = 'mdx-save-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountCss);
  else mountCss();

  window.__mdxSave = {
    version: '503',
    MAGIC,
    exportSavePayload,
    parseIncomingSave,
    normalizeStatDataForV503,
    buildNgPlusEcho,
    applySaveImport,
    renderSection,
    bindSection
  };
})();
