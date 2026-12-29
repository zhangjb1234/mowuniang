/* [修改 97 · UI v1227h] 魔典-七洲暗流后台演化仪（嵌入「事件档案」插页）
 * 架构设计：
 *  1. 复用「掌中魔镜」已配置的独立副 API（mge_mirror_cfg；未配副 API 时自动降级走酒馆助手 generateRaw 静默生成），零额外配置、绝不抢主剧情 AI 字数；
 *  2. 后台推演全大陆当下气象、2~4 条带成熟度的跨地域暗流、远方地域风声与离屏羁绊动向，存于当前聊天变量 mge_world_pulse_v1（不进 stat_data）；
 *  3. 双轨零冗余同步：
 *     · 优先写入当前聊天绑定世界书为独立绿灯条目（前缀 暗流·，关键词仅挂对应地域名/角色名/势力名，提及才耗 Token）；
 *     · 同时由卡内 0-Token 条件条目 [ejs]七洲暗流氛围 与后台守护宏 {{七洲氛围}} / {{七洲暗流}} 仅注入 1~2 行宏观气象（未使用时严格 0 Token）；
 *  4. 严守正典与防剧透红线：严禁提前泄露任何未揭晓的暗域机密，严禁把远方角色无因果瞬移至主角身旁。
 * 对外：window.__mdxPulse */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.__mdxPulse) return;

  const PULSE_VAR_KEY = 'mge_world_pulse_v1';
  const CFG_LS_KEY = 'mge_mirror_cfg_v1';
  const AUTO_LS_KEY = 'mge_pulse_auto_v1';
  const PULSE_LS_PREFIX = 'mge_pulse_data_';
  const WB_PREFIX = '暗流·';

  let busy = '';
  let wbSyncTail = Promise.resolve();
  let lastWbStatus = { synced: false, wbName: '', count: 0 };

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
    console.info('[魔典·七洲暗流]', msg);
  }
  function isObj(v) { return Boolean(v && typeof v === 'object' && !Array.isArray(v)); }
  function statGet(path, fb) {
    try { if (typeof Stat !== 'undefined' && typeof Stat.get === 'function') return Stat.get(path, fb); } catch (e) {}
    return fb;
  }
  function getChatId() {
    try {
      const st = hostObj('SillyTavern');
      const ctx = st && typeof st.getContext === 'function' ? st.getContext() : null;
      const id = ctx && (ctx.chatId || (typeof ctx.getCurrentChatId === 'function' && ctx.getCurrentChatId()));
      if (id) return String(id);
    } catch (e) {}
    return 'local';
  }
  function isAutoOn() {
    try { return localStorage.getItem(AUTO_LS_KEY) === '1'; } catch (e) { return false; }
  }
  function setAutoOn(v) {
    try { localStorage.setItem(AUTO_LS_KEY, v ? '1' : '0'); } catch (e) {}
  }

  function blankPulse() {
    return {
      v: 1,
      atmosphere: '',
      undercurrents: [],    // [{ name, regions:[], factions:[], maturity:0..100, status:'潜伏'|'发酵'|'爆发', brief }]
      regions: {},          // { [地域名]: { mood, rumor, event } }
      offscreenBonds: {},   // { [羁绊名]: { loc, activity, mood } }
      chatWbSynced: false,
      chatWbName: '',
      chatWbCount: 0,
      lastFloor: 0,
      updatedAt: 0
    };
  }

  function normPulse(raw) {
    const b = blankPulse();
    if (!isObj(raw)) return b;
    b.atmosphere = String(raw.atmosphere || '').trim().slice(0, 120);
    b.undercurrents = Array.isArray(raw.undercurrents)
      ? raw.undercurrents.filter(x => isObj(x) && x.name).slice(0, 5).map(x => ({
          name: String(x.name).trim().slice(0, 26),
          regions: Array.isArray(x.regions) ? x.regions.map(r => String(r || '').trim()).filter(Boolean).slice(0, 4) : [],
          factions: Array.isArray(x.factions) ? x.factions.map(f => String(f || '').trim()).filter(Boolean).slice(0, 4) : [],
          maturity: Math.max(0, Math.min(100, Math.round(Number(x.maturity) || 25))),
          status: /^(潜伏|发酵|爆发)$/.test(String(x.status || '')) ? String(x.status) : (Number(x.maturity) >= 80 ? '爆发' : (Number(x.maturity) >= 45 ? '发酵' : '潜伏')),
          brief: String(x.brief || '').trim().slice(0, 140)
        }))
      : [];
    if (isObj(raw.regions)) {
      Object.entries(raw.regions).slice(0, 8).forEach(([k, v]) => {
        if (!k || !isObj(v)) return;
        b.regions[String(k).trim()] = {
          mood: String(v.mood || '').trim().slice(0, 24),
          rumor: String(v.rumor || '').trim().slice(0, 120),
          event: String(v.event || '').trim().slice(0, 120)
        };
      });
    }
    if (isObj(raw.offscreenBonds)) {
      Object.entries(raw.offscreenBonds).slice(0, 6).forEach(([k, v]) => {
        if (!k || !isObj(v)) return;
        b.offscreenBonds[String(k).trim()] = {
          loc: String(v.loc || '').trim().slice(0, 32),
          activity: String(v.activity || '').trim().slice(0, 120),
          mood: String(v.mood || '').trim().slice(0, 36)
        };
      });
    }
    b.chatWbSynced = Boolean(raw.chatWbSynced);
    b.chatWbName = String(raw.chatWbName || '');
    b.chatWbCount = Number(raw.chatWbCount) || 0;
    b.lastFloor = Number(raw.lastFloor) || 0;
    b.updatedAt = Number(raw.updatedAt) || 0;
    lastWbStatus = { synced: b.chatWbSynced, wbName: b.chatWbName, count: b.chatWbCount };
    return b;
  }

  function loadPulse() {
    try {
      const gv = hostFn('getVariables');
      if (gv) {
        const cv = gv({ type: 'chat' }) || {};
        if (cv[PULSE_VAR_KEY]) {
          const p = typeof cv[PULSE_VAR_KEY] === 'string' ? JSON.parse(cv[PULSE_VAR_KEY]) : cv[PULSE_VAR_KEY];
          if (isObj(p)) return normPulse(p);
        }
      }
    } catch (e) {}
    try {
      const raw = localStorage.getItem(PULSE_LS_PREFIX + getChatId());
      if (raw) return normPulse(JSON.parse(raw));
    } catch (e) {}
    return blankPulse();
  }

  function uniqKeys(arr) {
    const out = [], seen = new Set();
    for (let i = 0; i < arr.length; i++) {
      const s = String(arr[i] || '').trim();
      if (!s || s.length < 2 || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
    }
    return out;
  }
  function shortAlias(name) {
    const head = String(name || '').split(/[·・（(\s]/)[0].trim();
    return (head && head.length >= 2 && head !== name) ? head : '';
  }

  /**
   * 纯函数：把七洲暗流结构拆解为独立的聊天世界书绿灯条目（前缀 暗流·）
   */
  function buildPulseWorldbookEntries(pulse) {
    if (!isObj(pulse)) return [];
    const entries = [];
    const used = new Set();
    const pickName = (base) => {
      let n = base, i = 2;
      while (used.has(n)) n = `${base}#${i++}`;
      used.add(n);
      return n;
    };

    (pulse.undercurrents || []).forEach(u => {
      if (!u || !u.name) return;
      const keys = uniqKeys([u.name, ...(u.regions || []), ...(u.factions || [])]);
      if (!keys.length) return;
      entries.push({
        name: pickName(`${WB_PREFIX}风闻-${u.name.slice(0, 18)}`),
        enabled: true,
        strategy: { type: 'selective', keys, keys_secondary: { logic: 'and_any', keys: [] } },
        position: { type: 'after_character_definition', order: 112 },
        recursion: { prevent_incoming: true, prevent_outgoing: true, delay_until: null },
        content: `【七洲暗流 · ${u.name}（${u.status} · 成熟度 ${u.maturity}%）】\n涉及地域：${(u.regions || []).join('、') || '多地'}｜涉及势力：${(u.factions || []).join('、') || '民间风闻'}\n局势摘要：${u.brief}\n（注：此为大陆后台自然演化的背景风声，仅在主角踏足相关地域、打听消息或卷入相关势力时自然浮现，勿强行跳戏。）`,
        probability: 100
      });
    });

    Object.entries(pulse.regions || {}).forEach(([reg, r]) => {
      if (!reg || !isObj(r) || (!r.rumor && !r.event)) return;
      const keys = uniqKeys([reg, shortAlias(reg)]);
      if (!keys.length) return;
      entries.push({
        name: pickName(`${WB_PREFIX}地域-${reg.slice(0, 18)}`),
        enabled: true,
        strategy: { type: 'selective', keys, keys_secondary: { logic: 'and_any', keys: [] } },
        position: { type: 'after_character_definition', order: 114 },
        recursion: { prevent_incoming: true, prevent_outgoing: true, delay_until: null },
        content: `【七洲地域近况 · ${reg}${r.mood ? '（' + r.mood + '）' : ''}】\n${r.event ? '当地动向：' + r.event + '\n' : ''}${r.rumor ? '坊间传闻：' + r.rumor : ''}`,
        probability: 100
      });
    });

    Object.entries(pulse.offscreenBonds || {}).forEach(([bn, b]) => {
      if (!bn || !isObj(b) || !b.activity) return;
      const keys = uniqKeys([bn, shortAlias(bn)]);
      if (!keys.length) return;
      entries.push({
        name: pickName(`${WB_PREFIX}故人-${bn.slice(0, 18)}`),
        enabled: true,
        strategy: { type: 'selective', keys, keys_secondary: { logic: 'and_any', keys: [] } },
        position: { type: 'after_character_definition', order: 116 },
        recursion: { prevent_incoming: true, prevent_outgoing: true, delay_until: null },
        content: `【远方故人离屏动向 · ${bn}】\n所在：${b.loc || '原驻地'}${b.mood ? '｜心境：' + b.mood : ''}\n近期近况：${b.activity}\n（注：仅在主角提及、远程传音或前往重逢时作为背景衔接，严禁无因果瞬移到场。）`,
        probability: 100
      });
    });

    return entries;
  }

  function hasChatWbApi() {
    return Boolean(
      hostFn('getOrCreateChatWorldbook') &&
      hostFn('getWorldbook') &&
      hostFn('createWorldbookEntries') &&
      hostFn('updateWorldbookWith') &&
      hostFn('deleteWorldbookEntries')
    );
  }

  async function syncPulseWorldbookImpl(pulse) {
    if (!hasChatWbApi()) {
      lastWbStatus = { synced: false, wbName: '', count: 0 };
      return lastWbStatus;
    }
    const desired = buildPulseWorldbookEntries(pulse);
    const getCurWb = hostFn('getChatWorldbookName');
    const getOrCreate = hostFn('getOrCreateChatWorldbook');
    const getWb = hostFn('getWorldbook');
    const createEnts = hostFn('createWorldbookEntries');
    const updateWb = hostFn('updateWorldbookWith');
    const deleteEnts = hostFn('deleteWorldbookEntries');
    try {
      let wbName = '';
      if (!desired.length) {
        if (getCurWb) { try { wbName = String(await getCurWb('current') || ''); } catch (e0) {} }
        if (wbName) {
          const ex = (await getWb(wbName)) || [];
          if (ex.some(e => e && typeof e.name === 'string' && e.name.startsWith(WB_PREFIX))) {
            await deleteEnts(wbName, e => Boolean(e && typeof e.name === 'string' && e.name.startsWith(WB_PREFIX)), { render: 'immediate' });
          }
        }
        lastWbStatus = { synced: true, wbName, count: 0 };
        return lastWbStatus;
      }
      wbName = String(await getOrCreate('current') || '');
      if (!wbName) { lastWbStatus = { synced: false, wbName: '', count: 0 }; return lastWbStatus; }

      const existing = (await getWb(wbName)) || [];
      const desiredMap = new Map(desired.map(e => [e.name, e]));
      const exMap = new Map();
      const obsolete = new Set();
      existing.forEach(e => {
        if (!e || typeof e.name !== 'string' || !e.name.startsWith(WB_PREFIX)) return;
        if (desiredMap.has(e.name)) exMap.set(e.name, e);
        else obsolete.add(e.name);
      });
      if (obsolete.size > 0) {
        await deleteEnts(wbName, e => Boolean(e && obsolete.has(e.name)), { render: 'immediate' });
      }
      const toUpd = new Map(), toAdd = [];
      desired.forEach(d => {
        const prev = exMap.get(d.name);
        if (!prev) toAdd.push(d);
        else if (prev.content !== d.content || JSON.stringify(prev.strategy?.keys || []) !== JSON.stringify(d.strategy.keys)) toUpd.set(d.name, d);
      });
      if (toUpd.size > 0) {
        await updateWb(wbName, list => list.map(e => {
          const u = e && toUpd.get(e.name);
          return u ? Object.assign({}, e, { content: u.content, strategy: Object.assign({}, e.strategy || {}, u.strategy) }) : e;
        }), { render: 'immediate' });
      }
      if (toAdd.length > 0) {
        await createEnts(wbName, toAdd, { render: 'immediate' });
      }
      lastWbStatus = { synced: true, wbName, count: desired.length };
      return lastWbStatus;
    } catch (e) {
      console.warn('[魔典·七洲暗流] 聊天世界书同步失败，自动退回 EJS 兜底:', e);
      lastWbStatus = { synced: false, wbName: '', count: 0 };
      return lastWbStatus;
    }
  }

  function syncPulseWorldbook(pulse) {
    wbSyncTail = wbSyncTail.then(() => syncPulseWorldbookImpl(pulse), () => syncPulseWorldbookImpl(pulse));
    return wbSyncTail;
  }

  async function savePulse(pulse) {
    const wbSt = await syncPulseWorldbook(pulse);
    pulse.chatWbSynced = wbSt.synced;
    pulse.chatWbName = wbSt.wbName;
    pulse.chatWbCount = wbSt.count;
    try { localStorage.setItem(PULSE_LS_PREFIX + getChatId(), JSON.stringify(pulse)); } catch (e) {}
    try {
      const uv = hostFn('updateVariablesWith');
      if (uv) {
        await uv(v => { v = v || {}; v[PULSE_VAR_KEY] = pulse; return v; }, { type: 'chat' });
        return;
      }
      const ins = hostFn('insertOrAssignVariables');
      if (ins) await ins({ [PULSE_VAR_KEY]: pulse }, { type: 'chat' });
    } catch (e) {}
  }

  /* ---------- 复用掌中魔镜副 API（零配置降级 generateRaw） ---------- */
  function loadSubApiCfg() {
    let cfg = { apiMode: 'auto', baseUrl: '', apiKey: '', model: '', temperature: 0.75 };
    try { const raw = localStorage.getItem(CFG_LS_KEY); if (raw) cfg = Object.assign(cfg, JSON.parse(raw)); } catch (e) {}
    try {
      const gv = hostFn('getVariables');
      if (gv) {
        const g = gv({ type: 'global' }) || {};
        if (isObj(g.mge_mirror_cfg)) cfg = Object.assign(cfg, g.mge_mirror_cfg);
      }
    } catch (e) {}
    return cfg;
  }
  function normChatUrl(base) {
    const u = String(base || '').trim().replace(/\/+$/, '');
    if (!u) return '';
    return /\/chat\/completions$/i.test(u) ? u : (u + '/chat/completions');
  }
  async function callPulseLLM(sysPrompt, userPrompt) {
    const cfg = loadSubApiCfg();
    const hasSub = Boolean(cfg.baseUrl && cfg.model);
    if ((cfg.apiMode === 'sub' || (cfg.apiMode !== 'main' && hasSub)) && hasSub) {
      const headers = { 'Content-Type': 'application/json' };
      if (cfg.apiKey) headers['Authorization'] = 'Bearer ' + cfg.apiKey;
      const resp = await fetch(normChatUrl(cfg.baseUrl), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: cfg.model,
          temperature: 0.7,
          messages: [{ role: 'system', content: sysPrompt }, { role: 'user', content: userPrompt }]
        })
      });
      if (!resp.ok) throw new Error('副 API HTTP ' + resp.status);
      const j = await resp.json();
      const txt = j?.choices?.[0]?.message?.content;
      if (txt) return String(txt);
    }
    const genRaw = hostFn('generateRaw');
    if (genRaw) {
      const r = await genRaw({
        ordered_prompts: [{ role: 'system', content: sysPrompt }, { role: 'user', content: userPrompt }],
        should_stream: false
      });
      if (typeof r === 'string' && r.trim()) return r;
    }
    throw new Error('未检测到可用副 API 或酒馆 generateRaw（请先在「掌中魔镜 → 晶核」配置副 API）');
  }

  function extractJson(raw) {
    const s = String(raw || '').replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('演化结果未包含合法 JSON');
    return JSON.parse(s.slice(a, b + 1));
  }

  async function evolvePulseNow() {
    const curPulse = loadPulse();
    const w = statGet('世界', {}) || {};
    const p = statGet('主角', {}) || {};
    const bonds = statGet('羁绊', {}) || {};
    const curLoc = String(w.地点 || '未知之地');
    const curReg = curLoc.split(/[·・\/\-—\s（(]/)[0].trim();
    const offscreen = Object.entries(bonds)
      .filter(([k, b]) => !k.startsWith('$') && isObj(b) && String(b.所在地 || '').indexOf(curReg || '__') < 0)
      .slice(0, 6)
      .map(([k, b]) => `${k}（${b.种族 || '未知'}｜驻地:${b.所在地 || '未知'}｜关系:${b.关系 || '相识'}｜近况:${b.当前状态 || b.最近动向 || '如常'}）`);

    const sysPrompt = '你是《魔物娘图鉴》大世界后台演化器。严守纯爱共存与正典地域设定：禁止血腥屠杀、禁止剧透未揭晓的暗域机密、禁止把远方角色瞬移到主角身边。措辞用直白克制的现代白话写具体动向和坊间实情，严禁AI八股、空洞抒情与「仿佛/宛如/悄然/交织/不是…而是…」套话，非东方区域禁用古言腔。只输出严格合法的 JSON，不加任何解释。';
    const userPrompt = [
      `【当前世界】时间：${w.时间 || '未定'}｜季节：${w.季节 || '春'}｜月相：${w.月相 || '上弦'}｜雷斯卡特耶状态：${w.雷斯卡特耶沦陷 || '未沦陷'}｜主角所在：${curLoc}（Lv.${p.等级 || 1}）`,
      `【当前世界动态】${w.世界动态 || '总体平稳'}`,
      offscreen.length ? `【离屏远方故人】\n${offscreen.join('\n')}` : '【离屏远方故人】暂无',
      curPulse.undercurrents.length ? `【上期发酵中的暗流（可自然推进成熟度或收束换新）】\n${curPulse.undercurrents.map(u => `- ${u.name}(${u.status} ${u.maturity}%): ${u.brief}`).join('\n')}` : '',
      '',
      '请推演新一期「七洲暗流」并返回严格 JSON：',
      '{"atmosphere":"30~55字一句话大陆气象","undercurrents":[{"name":"暗流短标题","regions":["地域1"],"factions":["势力1"],"maturity":45,"status":"潜伏|发酵|爆发","brief":"60~100字风声摘要"}],"regions":{"地域名":{"mood":"气象短词","event":"当地新动向","rumor":"坊间传闻"}},"offscreenBonds":{"远方故人名":{"loc":"驻地","mood":"心境","activity":"40~80字合理离屏近况"}}}',
      '要求：undercurrents 2~3 条，regions 3~4 个（涵盖当前大区外邻境风声），offscreenBonds 仅限上方列出的远方故人（没有则留 {}）。'
    ].filter(Boolean).join('\n');

    const raw = await callPulseLLM(sysPrompt, userPrompt);
    const parsed = extractJson(raw);
    const next = normPulse({
      atmosphere: parsed.atmosphere,
      undercurrents: parsed.undercurrents,
      regions: parsed.regions,
      offscreenBonds: parsed.offscreenBonds,
      lastFloor: (typeof FLOORS !== 'undefined' && Array.isArray(FLOORS)) ? FLOORS.length : (curPulse.lastFloor + 1),
      updatedAt: Date.now()
    });
    await savePulse(next);
    return next;
  }

  function maybeAutoPulseOnFloor(floorCount) {
    if (!isAutoOn() || busy || floorCount < 4) return;
    const p = loadPulse();
    if (floorCount - (p.lastFloor || 0) < 4) return;
    busy = '七洲暗流静默推演中…';
    evolvePulseNow().then(() => {
      toast('🌊 七洲暗流已静默推演一期（按需绿灯已更新）', 'gild', 2800);
    }).catch(() => {}).finally(() => { busy = ''; });
  }

  /* ---------- UI（挂载于「事件档案」顶部） ---------- */
  function renderSection() {
    const pulse = loadPulse();
    const autoOn = isAutoOn();
    const uList = pulse.undercurrents || [];
    const rList = Object.entries(pulse.regions || {});
    const bList = Object.entries(pulse.offscreenBonds || {});
    const hasAny = Boolean(pulse.atmosphere || uList.length || rList.length || bList.length);
    return `
    <div class="sec-title">七洲暗流 · 后台演化仪</div>
    <div class="plaque mdx-pulse-box" id="mdx-pulse-sec">
      <div class="mdx-pl-head">
        <div>
          <h4 style="margin:0">大陆暗流与离屏动态<span class="k-latin">Motvs Mvndi</span></h4>
          <div class="mdx-pl-sub">${pulse.chatWbSynced && pulse.chatWbName ? `📚 已写入聊天世界书绿灯「${esc(pulse.chatWbName)}」（${pulse.chatWbCount} 条 · 提及才耗 Token）` : '复用「掌中魔镜」副 API 静默推演 · 平时 0 Token，提及相关地域/故人按需浮现'}</div>
        </div>
        <div class="mdx-pl-acts">
          <button type="button" class="mdx-pact${busy ? '' : ' armed'}" data-pl-act="evolve" ${busy ? 'disabled' : ''}>${busy ? '推演中…' : '🌊 推演一期暗流'}</button>
          ${hasAny ? `<button type="button" class="mdx-pact" data-pl-act="clear" ${busy ? 'disabled' : ''}>清空</button>` : ''}
        </div>
      </div>
      <label class="mdx-pl-auto"><input type="checkbox" id="mdx-pl-auto"${autoOn ? ' checked' : ''}><span>每推进 4 楼在后台静默推演一期（默认关，零额外开销）</span></label>
      ${busy ? `<div class="p-desc" style="margin-top:6px;color:var(--cinnabar)">${esc(busy)}</div>` : ''}
      ${pulse.atmosphere ? `<div class="mdx-pl-atmo"><b>大陆气象 · </b>${esc(pulse.atmosphere)}</div>` : ''}
      ${uList.length ? `<div class="mdx-pl-list">${uList.map(u => `
        <div class="mdx-pl-item">
          <div class="mdx-pl-it-hd"><b>${esc(u.name)}</b><span class="init-badge">${esc(u.status)} · ${u.maturity}%</span></div>
          <div class="mdx-pl-bar"><i style="width:${u.maturity}%"></i></div>
          <div class="p-desc">${esc(u.brief)}${(u.regions.length || u.factions.length) ? `<br><span style="opacity:.78">关联：${esc([...u.regions, ...u.factions].join(' · '))}</span>` : ''}</div>
        </div>`).join('')}</div>` : ''}
      ${rList.length ? `<details class="mdx-pl-fold"><summary>七洲地域风声（${rList.length} 处 · 独立绿灯）</summary><div class="mdx-pl-sublist">${rList.map(([k, r]) => `<div><b>${esc(k)}</b>${r.mood ? `（${esc(r.mood)}）` : ''}：${esc(r.event || r.rumor)}${r.event && r.rumor ? `｜传闻：${esc(r.rumor)}` : ''}</div>`).join('')}</div></details>` : ''}
      ${bList.length ? `<details class="mdx-pl-fold"><summary>远方故人离屏近况（${bList.length} 位 · 独立绿灯）</summary><div class="mdx-pl-sublist">${bList.map(([k, b]) => `<div><b>${esc(k)}</b>（${esc(b.loc || '原驻地')}${b.mood ? ' · ' + esc(b.mood) : ''}）：${esc(b.activity)}</div>`).join('')}</div></details>` : ''}
      ${!hasAny && !busy ? `<div class="p-desc" style="margin-top:6px;opacity:.8">尚未推演后台暗流。点击「🌊 推演一期暗流」即可用副 API 生成当前纪元的跨地域风闻与远方故人动态，并自动沉淀为聊天世界书绿灯。</div>` : ''}
    </div>`;
  }

  function rerenderFiles() {
    if (typeof openInsert === 'function' && typeof insertOpen !== 'undefined' && insertOpen === 'files') {
      openInsert('files');
    }
  }

  function bindSection(root) {
    const sec = root && root.querySelector('#mdx-pulse-sec');
    if (!sec) return;
    const autoChk = sec.querySelector('#mdx-pl-auto');
    if (autoChk) {
      autoChk.addEventListener('change', () => {
        setAutoOn(autoChk.checked);
        toast(autoChk.checked ? '已开启七洲暗流低频后台演化（每 4 楼）' : '已关闭七洲暗流自动演化', 'gild');
      });
    }
    sec.querySelectorAll('[data-pl-act]').forEach(btn => btn.addEventListener('click', async () => {
      const act = btn.dataset.plAct;
      if (act === 'clear') {
        await savePulse(blankPulse());
        toast('已清空七洲暗流并同步移除暗流绿灯条目。', 'gild');
        rerenderFiles();
        return;
      }
      if (act === 'evolve' && !busy) {
        busy = '正在推演新一期七洲暗流与远方动向…';
        rerenderFiles();
        try {
          const p = await evolvePulseNow();
          toast(p.chatWbSynced ? `推演完成！已写入 ${p.chatWbCount} 条暗流绿灯` : '推演完成！已同步至氛围条与 EJS 兜底', 'gild', 3400);
        } catch (e) {
          toast('推演失败：' + ((e && e.message) || e), 'warn', 4200);
        } finally {
          busy = '';
          rerenderFiles();
        }
      }
    }));
  }

  const CSS = `
.mdx-pulse-box{margin-bottom:14px}
.mdx-pl-head{display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:8px}
.mdx-pl-sub{font-size:11px;color:var(--ink-faint);margin-top:2px}
.mdx-pl-acts{display:flex;gap:6px;flex-wrap:wrap}
.mdx-pl-auto{display:inline-flex;align-items:center;gap:6px;margin-top:8px;font-size:11.5px;color:var(--ink-soft);cursor:pointer}
.mdx-pl-atmo{margin-top:9px;padding:7px 10px;border-radius:6px;border-left:3px solid var(--cinnabar);background:rgba(150,55,46,.07);font-size:12.5px;line-height:1.6;color:var(--ink)}
.mdx-pl-list{display:flex;flex-direction:column;gap:8px;margin-top:9px}
.mdx-pl-item{padding:8px 10px;border-radius:6px;border:1px solid rgba(120,96,56,.28);background:rgba(255,252,244,.46)}
.mdx-pl-it-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.5px}
.mdx-pl-bar{height:4px;border-radius:3px;background:rgba(120,96,56,.2);margin:6px 0;overflow:hidden}
.mdx-pl-bar i{display:block;height:100%;background:linear-gradient(90deg,#b45309,#96372E)}
.mdx-pl-fold{margin-top:8px;font-size:12px}
.mdx-pl-fold>summary{cursor:pointer;color:var(--gilt-dim);font-weight:600}
.mdx-pl-sublist{display:flex;flex-direction:column;gap:5px;margin-top:6px;padding-left:8px;border-left:2px solid rgba(138,112,64,.35);line-height:1.55;color:var(--ink-soft)}
html[data-mdx-theme="night"] .mdx-pl-atmo{background:rgba(180,120,255,.12);border-left-color:var(--gilt)}
html[data-mdx-theme="night"] .mdx-pl-item{background:rgba(18,10,32,.62);border-color:rgba(180,120,255,.26)}
html[data-mdx-theme="night"] .mdx-pl-bar{background:rgba(180,120,255,.16)}
html[data-mdx-theme="night"] .mdx-pl-bar i{background:linear-gradient(90deg,#9b5de5,#e8c385)}
`;
  function mountCss() {
    if (document.getElementById('mdx-pulse-css')) return;
    const st = document.createElement('style');
    st.id = 'mdx-pulse-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountCss);
  else mountCss();

  window.__mdxPulse = {
    version: '503',
    WB_PREFIX,
    loadPulse,
    buildPulseWorldbookEntries,
    syncWorldbookNow: () => savePulse(loadPulse()),
    evolvePulseNow,
    maybeAutoPulseOnFloor,
    renderSection,
    bindSection
  };
})();
