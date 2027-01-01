/* [修改 92 · UI v1227g] 掌中魔镜（Speculum Arcanum）—— 萨巴斯/泊罗维魔导传音晶镜
 * 架构与存储双轨设计：
 *  1. 副 API 独立驱动（支持自填 OpenAI 兼容副 API，亦支持零配置降级走酒馆助手 generateRaw 静默生成），绝不抢主剧情 AI 字数；
 *  2. 双轨存储：结构化底账存于当前聊天变量 mge_mirror_v1（不进 stat_data、按聊天隔离），主线记忆优先通过酒馆助手 API
 *     getOrCreateChatWorldbook('current') 自动写入「当前聊天绑定世界书」为独立绿灯条目（魔镜·传音-* / 魔镜·群聊-* / 魔镜·茶话-* / 魔镜·镜影-*），
 *     真正做到提及才耗 Token 且可在酒馆世界书面板直接查看/开关/编辑；压缩、取关、清空双向同步删改；
 *     写入成功后标记 chatWbSynced=true 使卡内 [ejs]掌中魔镜同步器自动静默（0 Token 不重复注入），若宿主无聊天世界书 API 则无缝回退 EJS 兜底；
 *  3. 四大高价值无重复模块：传音私笺与群聊（联动暂不出场远方故人与心界住民） / 镜影动态墙 / 性别自适应「镜界文库·七洲茶话坛」（关注帖变支线）/ 绘卷画匣；
 *  4. 收编于魔典左缘第 7 书签「魔镜」，在原生 #insert 插页内展开，绝不干扰 智绘姬(st-chatu8) 的 body > div#stage 扫描链路。
 * 对外：window.__mdxMirror */
(function () {
  'use strict';
  if (window.__mdxMirror) return;

  const CFG_LS_KEY = 'mge_mirror_cfg_v1';
  const DATA_VAR_KEY = 'mge_mirror_v1';
  const MAX_LIVE_MSGS = 28;
  const MAX_MOMENTS = 18;
  const MAX_POSTS_PER_BOARD = 12;

  /* ---------- 宿主工具 ---------- */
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
    try { if (typeof notify === 'function') { notify(msg, kind || 'gild', ms || 2800); return; } } catch (e) {}
    console.info('[魔镜]', msg);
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
  function statGet(path, fb) {
    try { if (typeof Stat !== 'undefined' && typeof Stat.get === 'function') return Stat.get(path, fb); } catch (e) {}
    return fb;
  }
  function heroGenderInfo() {
    try { if (typeof modianHeroGenderInfo === 'function') return modianHeroGenderInfo(); } catch (e) {}
    const p = statGet('主角', {}) || {};
    const gd = String(p.性别 || '').trim();
    const rc = String(p.种族 || '').trim();
    const bf = p.Buff栏 ? JSON.stringify(p.Buff栏) : '';
    const isFuta = /(扶她|双性|futa)/i.test(gd + ' ' + bf);
    const isExplicitMale = !isFuta && /^(男|男性|人类男性|少年|青年|男人)$/.test(gd);
    const isMamono = /(魔物娘|新生)/.test(gd + ' ' + String(p.魔化段位 || '')) || (!!rc && !/(人类|夜魔|未知|无)/.test(rc) && !isExplicitMale);
    const isFemaleOrMamono = isFuta || /(女|魔物娘|少女|娘|雌)/.test(gd) || isMamono;
    return {
      isFemaleOrMamono,
      isMamono,
      isFuta,
      fameLabel: '个人名望'
    };
  }

  /* ---------- 性别自适应论坛板块定义 ---------- */
  function getForumBoards(gInfo) {
    const g = gInfo || heroGenderInfo();
    const teaSub = g.isFuta
      ? '双界风尚茶话刊 · 个人名望与奇闻热议'
      : (g.isFemaleOrMamono
        ? '《魔界芳华茶话》姐妹刊 · 个人名望与风尚热议'
        : '《月刊大哥哥》特约茶话 · 个人名望与风闻热议');
    const teaPromptName = g.isFuta
      ? '双界风尚茶话刊'
      : (g.isFemaleOrMamono ? '《魔界芳华茶话》（面向魔物娘与女性旅人的姐妹风尚茶话刊，严禁把主角称作大哥哥）' : '《月刊大哥哥》魔界闲谈版');
    return [
      { id: 'tea', name: '魔界茶话 · 风尚刊', short: '魔界茶话', sub: teaSub, promptName: teaPromptName, ico: '🍵' },
      { id: 'guild', name: '冒险者公会 · 悬赏委托板', short: '公会委托', sub: '七洲委托悬赏 · 点「关注」即转为支线线索', promptName: '七洲冒险者公会悬赏委托板', ico: '⚔️' },
      { id: 'sabbath', name: '萨巴斯 · 秘术与奇物市集', short: '萨巴斯市集', sub: '魔道具、奇药、法术心得与移动魔导商队动向', promptName: '萨巴斯秘术交流与奇物市集版', ico: '🔮' },
      { id: 'order', name: '七洲驿报 · 列国与教团风声', short: '七洲驿报', sub: '雷斯卡特耶近况、各国节庆、商路与教团公告', promptName: '七洲驿报与列国风闻公告板', ico: '🕊️' }
    ];
  }

  /* ---------- 配置与持久化 ---------- */
  function defaultCfg() {
    return {
      apiMode: 'auto', // 'auto' (优先副API，未填降级主通道 generateRaw) | 'sub' (仅副API) | 'main' (仅主通道 generateRaw)
      baseUrl: '',
      apiKey: '',
      model: '',
      temperature: 0.85,
      autoProactive: false,
      syncToMain: true,
      useChatWorldbook: true,
      penName: ''
    };
  }
  function loadCfg() {
    let cfg = defaultCfg();
    try {
      const raw = localStorage.getItem(CFG_LS_KEY);
      if (raw) cfg = Object.assign(cfg, JSON.parse(raw));
    } catch (e) {}
    try {
      const gv = hostFn('getVariables');
      if (gv) {
        const gvars = gv({ type: 'global' }) || {};
        if (gvars.mge_mirror_cfg && typeof gvars.mge_mirror_cfg === 'object') {
          cfg = Object.assign(cfg, gvars.mge_mirror_cfg);
        }
      }
    } catch (e) {}
    cfg.temperature = Math.max(0, Math.min(1.5, Number(cfg.temperature) || 0.85));
    return cfg;
  }
  async function saveCfg(cfg) {
    try { localStorage.setItem(CFG_LS_KEY, JSON.stringify(cfg)); } catch (e) {}
    try {
      const uv = hostFn('updateVariablesWith');
      if (uv) await uv(v => { v = v || {}; v.mge_mirror_cfg = cfg; return v; }, { type: 'global' });
    } catch (e) {}
  }

  function blankData() {
    return {
      v: 1,
      chats: {},       // { [id]: { id, name, isGroup, members:[name], race, loc, summary:'', messages:[{role:'user'|'npc', sender, text, ts}], unread:0, sync:true } }
      moments: [],     // [{ id, author, race, loc, text, time, liked:false, likes:3, comments:[{author, text}], pinned:false }]
      boards: { tea: [], guild: [], sabbath: [], order: [] },
      followed: [],    // [{ id, boardId, boardName, title, author, summary, body, ts }]
      lastProactiveFloor: 0
    };
  }
  function normData(d) {
    const base = blankData();
    if (!d || typeof d !== 'object') return base;
    if (d.chats && typeof d.chats === 'object') base.chats = d.chats;
    if (Array.isArray(d.moments)) base.moments = d.moments;
    if (d.boards && typeof d.boards === 'object') {
      ['tea', 'guild', 'sabbath', 'order'].forEach(k => {
        base.boards[k] = Array.isArray(d.boards[k]) ? d.boards[k] : [];
      });
    }
    if (Array.isArray(d.followed)) base.followed = d.followed;
    if (Number.isFinite(Number(d.lastProactiveFloor))) base.lastProactiveFloor = Number(d.lastProactiveFloor);
    return base;
  }
  function lsDataKey() { return 'mge_mirror_data_' + getChatId(); }
  function loadData() {
    const hydrateWb = (parsed) => {
      lastWbStatus = {
        synced: Boolean(parsed && parsed.chatWbSynced),
        wbName: String((parsed && parsed.chatWbName) || ''),
        count: Number((parsed && parsed.chatWbCount) || 0),
        supported: hasChatWorldbookApi()
      };
    };
    try {
      const gv = hostFn('getVariables');
      if (gv) {
        const cv = gv({ type: 'chat' }) || {};
        if (cv[DATA_VAR_KEY]) {
          const parsed = typeof cv[DATA_VAR_KEY] === 'string' ? JSON.parse(cv[DATA_VAR_KEY]) : cv[DATA_VAR_KEY];
          if (parsed && typeof parsed === 'object') { hydrateWb(parsed); return normData(parsed); }
        }
      }
    } catch (e) {}
    try {
      const raw = localStorage.getItem(lsDataKey());
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') { hydrateWb(parsed); return normData(parsed); }
      }
    } catch (e) {}
    hydrateWb(null);
    return blankData();
  }
  const WB_PREFIX = '魔镜·';
  let wbSyncTail = Promise.resolve();
  let lastWbStatus = { synced: false, wbName: '', count: 0, supported: false };

  function shortAliasOf(name) {
    const s = String(name || '').trim();
    if (!s) return '';
    const head = s.split(/[·・（(\s]/)[0].trim();
    return (head && head.length >= 2 && head !== s) ? head : '';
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
  function buildMirrorWorldbookEntries(data, cfg, heroNameOverride) {
    if (!data || typeof data !== 'object' || cfg?.syncToMain === false) return [];
    const heroName = String(heroNameOverride || statGet('主角.姓名', '主角') || '主角').trim();
    const entries = [];
    const usedNames = new Set();
    const pickEntryName = (base) => {
      let nm = base;
      let idx = 2;
      while (usedNames.has(nm)) { nm = `${base}#${idx++}`; }
      usedNames.add(nm);
      return nm;
    };

    // 1. 私笺与群聊记录（每个活跃且开启同步的会话独立一条绿灯）
    Object.values(data.chats || {}).forEach(c => {
      if (!c || c.sync === false || !c.name) return;
      const msgs = Array.isArray(c.messages) ? c.messages : [];
      const sum = String(c.summary || '').trim();
      if (!sum && !msgs.length) return;
      const recent = msgs.slice(-12).map(m => `  - ${m.role === 'user' ? heroName : (m.sender || c.name)}：${String(m.text || '').trim()}`);
      if (c.isGroup) {
        const mems = Array.isArray(c.members) ? c.members : [];
        const keys = uniqKeys([c.name, shortAliasOf(c.name), ...mems, ...mems.map(shortAliasOf)]);
        const lines = [
          `【掌中魔镜 · 茶室群聊记忆（群名：${c.name}｜成员：${mems.join('、') || '群友'}）】`,
          `（注：此为${heroName}通过魔导传音晶镜进行的异步群聊记录，仅群成员知晓；主线自然承接，严禁无视地理距离强行瞬移。）`
        ];
        if (sum) lines.push(`过往压缩摘要：${sum}`);
        if (recent.length) lines.push('近期传音记录：\n' + recent.join('\n'));
        entries.push({
          name: pickEntryName(`${WB_PREFIX}群聊-${String(c.name).slice(0, 22)}`),
          enabled: true,
          strategy: { type: 'selective', keys: keys.length ? keys : [c.name], keys_secondary: { logic: 'and_any', keys: [] } },
          position: { type: 'after_character_definition', order: 102 },
          recursion: { prevent_incoming: true, prevent_outgoing: true, delay_until: null },
          content: lines.join('\n'),
          probability: 100
        });
      } else {
        const keys = uniqKeys([c.name, shortAliasOf(c.name)]);
        const lines = [
          `【掌中魔镜 · 远方传音私笺（对象：${c.name}${c.loc ? '｜驻地：' + c.loc : ''}）】`,
          `（注：此为${heroName}与${c.name}之间的私密传音记忆，仅双方知晓；其他角色不应知情，主线承接时严禁无视地理距离强行瞬移。）`
        ];
        if (sum) lines.push(`过往压缩摘要：${sum}`);
        if (recent.length) lines.push('近期传音记录：\n' + recent.join('\n'));
        entries.push({
          name: pickEntryName(`${WB_PREFIX}传音-${String(c.name).slice(0, 22)}`),
          enabled: true,
          strategy: { type: 'selective', keys: keys.length ? keys : [c.name], keys_secondary: { logic: 'and_any', keys: [] } },
          position: { type: 'after_character_definition', order: 100 },
          recursion: { prevent_incoming: true, prevent_outgoing: true, delay_until: null },
          content: lines.join('\n'),
          probability: 100
        });
      }
    });

    // 2. 关注的茶话坛支线帖（每条关注帖独立一条绿灯）
    (data.followed || []).slice(0, 12).forEach(p => {
      if (!p || !p.title) return;
      const tHead = String(p.title).replace(/[《》【】\[\]「」『』]/g, '').trim().slice(0, 6);
      const keys = uniqKeys([tHead, p.title.slice(0, 12), p.author, shortAliasOf(p.author), p.boardName, '茶话坛', '悬赏', '传闻']);
      const lines = [
        `【掌中魔镜 · 七洲茶话坛关注线索（${p.boardName || '茶话坛'}）】`,
        `标题：${p.title}`,
        `发帖人：${p.author || '匿名旅人'}`,
        p.summary ? `摘要：${p.summary}` : '',
        p.body ? `正文：${String(p.body).slice(0, 360)}` : '',
        '（注：玩家已对此帖点选★关注，作为可选支线线索，在旅途行经相关地域或主动调查时可自然展开。）'
      ].filter(Boolean);
      entries.push({
        name: pickEntryName(`${WB_PREFIX}茶话-${String(p.title).slice(0, 18)}`),
        enabled: true,
        strategy: { type: 'selective', keys: keys.length ? keys : ['茶话坛'], keys_secondary: { logic: 'and_any', keys: [] } },
        position: { type: 'after_character_definition', order: 104 },
        recursion: { prevent_incoming: true, prevent_outgoing: true, delay_until: null },
        content: lines.join('\n'),
        probability: 100
      });
    });

    // 3. 钉选记入主线的镜影动态（每条按发布者独立绿灯）
    (data.moments || []).filter(m => m && m.pinned && m.text).slice(0, 8).forEach(m => {
      const keys = uniqKeys([m.author, shortAliasOf(m.author), m.loc]);
      const cmts = (m.comments || []).slice(-4).map(x => `  - ${x.author}：${x.text}`);
      const lines = [
        `【掌中魔镜 · 镜影动态留影（${m.author}${m.loc ? ' · ' + m.loc : ''}）】`,
        `正文：${m.text}`,
        cmts.length ? ('互动评论：\n' + cmts.join('\n')) : '',
        '（注：此为玩家在镜影动态墙主动记入主线的近况互动，仅在合适对话或重逢时自然提及。）'
      ].filter(Boolean);
      entries.push({
        name: pickEntryName(`${WB_PREFIX}镜影-${String(m.author || '动态').slice(0, 12)}-${String(m.id || '').slice(-4)}`),
        enabled: true,
        strategy: { type: 'selective', keys: keys.length ? keys : [String(m.author || '镜影')], keys_secondary: { logic: 'and_any', keys: [] } },
        position: { type: 'after_character_definition', order: 106 },
        recursion: { prevent_incoming: true, prevent_outgoing: true, delay_until: null },
        content: lines.join('\n'),
        probability: 100
      });
    });

    return entries;
  }

  function hasChatWorldbookApi() {
    return Boolean(
      hostFn('getOrCreateChatWorldbook') &&
      hostFn('getWorldbook') &&
      hostFn('createWorldbookEntries') &&
      hostFn('updateWorldbookWith') &&
      hostFn('deleteWorldbookEntries')
    );
  }

  async function syncChatWorldbookImpl(data, cfg) {
    const supported = hasChatWorldbookApi();
    if (!supported) {
      lastWbStatus = { synced: false, wbName: '', count: 0, supported: false };
      return lastWbStatus;
    }
    const useWb = cfg?.useChatWorldbook !== false;
    const desired = useWb ? buildMirrorWorldbookEntries(data, cfg) : [];
    const getCurWbName = hostFn('getChatWorldbookName');
    const getOrCreate = hostFn('getOrCreateChatWorldbook');
    const getWb = hostFn('getWorldbook');
    const createEnts = hostFn('createWorldbookEntries');
    const updateWb = hostFn('updateWorldbookWith');
    const deleteEnts = hostFn('deleteWorldbookEntries');

    try {
      let wbName = '';
      if (!desired.length) {
        // 零记录或关闭世界书同步时：绝不为未用魔镜的聊天新建空世界书；仅在已存在绑定世界书时清理过期的 魔镜·* 条目
        if (getCurWbName) {
          try { wbName = String(await getCurWbName('current') || ''); } catch (e0) { wbName = ''; }
        }
        if (wbName) {
          const existing = (await getWb(wbName)) || [];
          const hasManaged = existing.some(e => e && typeof e.name === 'string' && e.name.startsWith(WB_PREFIX));
          if (hasManaged) {
            await deleteEnts(wbName, e => Boolean(e && typeof e.name === 'string' && e.name.startsWith(WB_PREFIX)), { render: 'immediate' });
          }
        }
        lastWbStatus = { synced: useWb, wbName, count: 0, supported: true };
        return lastWbStatus;
      }

      wbName = String(await getOrCreate('current') || '');
      if (!wbName) {
        lastWbStatus = { synced: false, wbName: '', count: 0, supported: true };
        return lastWbStatus;
      }

      const existing = (await getWb(wbName)) || [];
      const desiredMap = new Map(desired.map(e => [e.name, e]));
      const existingManagedMap = new Map();
      const obsoleteNames = new Set();

      existing.forEach(e => {
        if (!e || typeof e.name !== 'string' || !e.name.startsWith(WB_PREFIX)) return;
        if (desiredMap.has(e.name)) existingManagedMap.set(e.name, e);
        else obsoleteNames.add(e.name);
      });

      if (obsoleteNames.size > 0) {
        await deleteEnts(wbName, e => Boolean(e && obsoleteNames.has(e.name)), { render: 'immediate' });
      }

      const toUpdate = new Map();
      const toCreate = [];
      desired.forEach(d => {
        const prev = existingManagedMap.get(d.name);
        if (!prev) {
          toCreate.push(d);
        } else {
          const prevKeys = JSON.stringify((prev.strategy && prev.strategy.keys) || []);
          const nextKeys = JSON.stringify((d.strategy && d.strategy.keys) || []);
          if (prev.content !== d.content || prevKeys !== nextKeys) {
            toUpdate.set(d.name, d);
          }
        }
      });

      if (toUpdate.size > 0) {
        await updateWb(wbName, list => list.map(e => {
          const upd = e && toUpdate.get(e.name);
          if (!upd) return e;
          return Object.assign({}, e, {
            content: upd.content,
            strategy: Object.assign({}, e.strategy || {}, upd.strategy)
          });
        }), { render: 'immediate' });
      }

      if (toCreate.length > 0) {
        await createEnts(wbName, toCreate, { render: 'immediate' });
      }

      lastWbStatus = { synced: true, wbName, count: desired.length, supported: true };
      return lastWbStatus;
    } catch (e) {
      console.warn('[掌中魔镜] 聊天世界书同步降级为 EJS 变量兜底:', e);
      lastWbStatus = { synced: false, wbName: '', count: 0, supported };
      return lastWbStatus;
    }
  }

  function syncChatWorldbook(data, cfg) {
    wbSyncTail = wbSyncTail.then(() => syncChatWorldbookImpl(data, cfg), () => syncChatWorldbookImpl(data, cfg));
    return wbSyncTail;
  }

  function buildSyncPayload(data, cfg, wbStatus) {
    const syncOn = cfg.syncToMain !== false;
    const wb = wbStatus || lastWbStatus;
    const chatWbSynced = Boolean(syncOn && cfg.useChatWorldbook !== false && wb && wb.synced);
    const chatSummaries = [];
    if (syncOn) {
      Object.values(data.chats || {}).forEach(c => {
        if (!c || c.sync === false) return;
        const msgs = Array.isArray(c.messages) ? c.messages : [];
        if (!c.summary && !msgs.length) return;
        const recent = msgs.slice(-4).map(m => `${m.role === 'user' ? '主角' : (m.sender || c.name)}：${String(m.text || '').slice(0, 90)}`);
        chatSummaries.push({
          name: c.name,
          isGroup: !!c.isGroup,
          summary: String(c.summary || '').slice(0, 260),
          recent
        });
      });
    }
    const followed = syncOn ? (data.followed || []).slice(0, 8).map(p => ({
      board: p.boardName || p.boardId,
      title: p.title,
      author: p.author,
      summary: String(p.summary || p.body || '').slice(0, 180)
    })) : [];
    const pinnedMoments = syncOn ? (data.moments || []).filter(m => m && m.pinned).slice(0, 5).map(m => ({
      author: m.author,
      text: String(m.text || '').slice(0, 140),
      comments: (m.comments || []).slice(-2).map(x => `${x.author}：${String(x.text || '').slice(0, 60)}`)
    })) : [];
    return {
      v: 2,
      syncEnabled: syncOn,
      chatWbSynced: chatWbSynced,
      chatWbName: wb && wb.wbName ? wb.wbName : '',
      chatWbCount: wb && Number.isFinite(wb.count) ? wb.count : 0,
      chats: data.chats,
      moments: data.moments,
      boards: data.boards,
      followed: data.followed,
      lastProactiveFloor: data.lastProactiveFloor,
      // 仅当宿主不支持聊天世界书或手动关闭世界书同步时，由 [ejs]掌中魔镜同步器 兜底读取
      ejsView: {
        chats: chatSummaries.slice(0, 6),
        followed,
        pinnedMoments
      }
    };
  }
  async function persistData(data, cfg) {
    const wbStatus = await syncChatWorldbook(data, cfg);
    const payload = buildSyncPayload(data, cfg, wbStatus);
    try { localStorage.setItem(lsDataKey(), JSON.stringify(payload)); } catch (e) {}
    try { if (typeof window !== 'undefined' && typeof window.__mdxCheckAchievements === 'function') window.__mdxCheckAchievements({ allowToast: true }); } catch (e) {}
    try {
      const uv = hostFn('updateVariablesWith');
      if (uv) {
        await uv(v => { v = v || {}; v[DATA_VAR_KEY] = payload; return v; }, { type: 'chat' });
        return;
      }
      const gv = hostFn('getVariables'), rv = hostFn('replaceVariables');
      if (gv && rv) {
        const v = gv({ type: 'chat' }) || {};
        v[DATA_VAR_KEY] = payload;
        await rv(v, { type: 'chat' });
      }
    } catch (e) {}
  }

  /* ---------- 世界与角色上下文组装 ---------- */
  function worldContextSummary() {
    const w = statGet('世界', {}) || {};
    const p = statGet('主角', {}) || {};
    const f = statGet('阵营声望', {}) || {};
    const xj = statGet('心界住民', {}) || {};
    const g = heroGenderInfo();
    const bonds = statGet('羁绊', {}) || {};
    const bondBriefs = Object.entries(bonds).slice(0, 14).map(([k, b]) => {
      b = b || {};
      return `${k}（${b.种族 || '未知'}｜好感${b.好感度 ?? 0}｜关系:${b.关系 || '相识'}｜驻地:${b.所在地 || '未知'}｜近况:${String(b.当前状态 || b.最近动向 || '').slice(0, 28)}）`;
    });
    let recentStory = '';
    try {
      if (typeof FLOORS !== 'undefined' && Array.isArray(FLOORS) && FLOORS.length > 1) {
        const last = FLOORS[FLOORS.length - 1];
        if (last && last.raw) {
          recentStory = String(last.raw).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(-500);
        }
      }
    } catch (e) {}
    const genderRule = g.isFuta
      ? '主角性别为扶她（双性），声望口径为「个人名望」，兼具女性感官与产精供能；绝对尊重主角性别，勿强行改写。'
      : (g.isFemaleOrMamono
        ? '主角为女性/魔物娘（' + (g.isMamono ? ('当前已是魔物娘·' + (p.种族 || '魔物娘')) : '人类女性') + '），声望口径为「个人名望」；严禁把主角称作「大哥哥/丈夫/小伙子」，请自然使用「姐姐/妹妹/小姐/姑娘/亲爱的」等贴合女性或魔物娘的称谓。'
        : '主角为男性，声望口径为「个人名望」。');
    return [
      `【当前世界实况】时间：${w.时间 || '魔王历1200年前后'}（${w.季节 || '春'} · ${w.时段 || '白昼'} · 月相:${w.月相 || '上弦'} · 天气:${w.天气 || '晴'}）｜地点：${w.地点 || '雷斯卡特耶'}｜雷斯卡特耶状态：${w.雷斯卡特耶沦陷 || '未沦陷'}｜大陆动态：${w.世界动态 || '平稳'}`,
      `【主角档案】姓名：${p.姓名 || '旅人'}｜性别：${p.性别 || '未知'}｜种族：${p.种族 || '人类'}｜身份：${p.身份 || '冒险者'}｜等级：Lv.${p.等级 || 1}（${p.阶层 || ''}）｜${g.fameLabel}：${f.个人名望 ?? f.佳婿风评 ?? 0}｜魔界友好：${f.魔界友好度 ?? 0}｜教团信任：${f.教团信任度 ?? 0}`,
      `【性别与称谓硬约束】${genderRule}`,
      (xj && xj.名字 && xj.名字 !== '未选定') ? `【心界住民】${xj.名字}（好感${xj.好感度 ?? 0}｜碎晶${xj.碎晶数 ?? 0}/11）` : '',
      bondBriefs.length ? `【已建档羁绊】${bondBriefs.join('；')}` : '【已建档羁绊】暂无（可出现世界观原著常见魔物娘、冒险者或旅人）',
      recentStory ? `【最近剧情节选】${recentStory}` : ''
    ].filter(Boolean).join('\n');
  }

  /* ---------- 自动同步联系人池（stat_data.羁绊 + 心界住民） ---------- */
  function syncContactsFromStat(data) {
    const bonds = statGet('羁绊', {}) || {};
    Object.entries(bonds).forEach(([name, b]) => {
      if (!name || !b || typeof b !== 'object') return;
      const cid = 'c:' + name;
      if (!data.chats[cid]) {
        data.chats[cid] = {
          id: cid, name, isGroup: false, members: [name],
          race: b.种族 || '', loc: b.所在地 || '', rel: b.关系 || '', fav: Number(b.好感度) || 0,
          status: b.当前状态 || '', summary: '', messages: [], unread: 0, sync: true
        };
      } else {
        const c = data.chats[cid];
        if (b.种族) c.race = b.种族;
        if (b.所在地) c.loc = b.所在地;
        if (b.关系) c.rel = b.关系;
        if (b.好感度 != null) c.fav = Number(b.好感度) || 0;
        if (b.当前状态) c.status = b.当前状态;
      }
    });
    const xj = statGet('心界住民', {}) || {};
    if (xj && xj.名字 && xj.名字 !== '未选定' && xj.名字 !== '无') {
      const cid = 'c:' + xj.名字;
      if (!data.chats[cid]) {
        data.chats[cid] = {
          id: cid, name: xj.名字, isGroup: false, members: [xj.名字],
          race: xj.种族 && xj.种族 !== '无' ? xj.种族 : '心界住民', loc: '心界共生', rel: '心界住民', fav: Number(xj.好感度) || 0,
          status: '心界守望', summary: '', messages: [], unread: 0, sync: true
        };
      } else {
        data.chats[cid].fav = Number(xj.好感度) || 0;
      }
    }
  }

  /* ---------- 副 API / 主通道统一调用引擎 ---------- */
  function normalizeChatEndpoint(baseUrl) {
    let u = String(baseUrl || '').trim().replace(/\/+$/, '');
    if (!u) return '';
    if (/\/chat\/completions$/i.test(u)) return u;
    if (/\/v1$/i.test(u)) return u + '/chat/completions';
    return u + '/v1/chat/completions';
  }
  function normalizeModelsEndpoint(baseUrl) {
    let u = String(baseUrl || '').trim().replace(/\/+$/, '');
    if (!u) return '';
    u = u.replace(/\/chat\/completions$/i, '');
    if (/\/models$/i.test(u)) return u;
    if (/\/v1$/i.test(u)) return u + '/models';
    return u + '/v1/models';
  }
  async function callMirrorLLM(sysPrompt, userPrompt, opts) {
    opts = opts || {};
    const cfg = state.cfg;
    const temp = opts.temperature != null ? opts.temperature : cfg.temperature;
    const hasSub = !!(cfg.baseUrl && cfg.baseUrl.trim() && cfg.model && cfg.model.trim());
    const useSub = (cfg.apiMode === 'sub') || (cfg.apiMode === 'auto' && hasSub);

    if (useSub) {
      if (!hasSub) throw new Error('请先在「晶核」页填写副 API 地址与模型名，或将模式切为「自动/主通道兜底」');
      const endpoint = normalizeChatEndpoint(cfg.baseUrl);
      const headers = { 'Content-Type': 'application/json' };
      if (cfg.apiKey && cfg.apiKey.trim()) headers['Authorization'] = 'Bearer ' + cfg.apiKey.trim();
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: cfg.model.trim(),
          temperature: temp,
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: userPrompt }
          ]
        })
      });
      if (!resp.ok) {
        const errTxt = await resp.text().catch(() => '');
        throw new Error(`副 API 请求失败 (${resp.status})：${errTxt.slice(0, 140) || resp.statusText}`);
      }
      const json = await resp.json();
      const text = json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
      if (!text) throw new Error('副 API 返回内容为空');
      return String(text);
    }

    const gr = hostFn('generateRaw');
    if (!gr) throw new Error('未检测到副 API 配置，也未找到酒馆助手 generateRaw（请在酒馆内使用或在「晶核」页配置副 API）');
    const raw = await gr({
      ordered_prompts: [
        { role: 'system', content: sysPrompt },
        { role: 'user', content: userPrompt }
      ],
      should_silence: true,
      generation_id: 'mdx-mir-' + Date.now().toString(36)
    });
    const out = raw == null ? '' : (typeof raw === 'object' && raw.content != null ? raw.content : String(raw));
    if (!out.trim()) throw new Error('主通道静默返回为空');
    return out;
  }
  function extractJson(raw) {
    let s = String(raw || '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').trim();
    const mFence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (mFence) s = mFence[1].trim();
    const firstObj = s.indexOf('{'), firstArr = s.indexOf('[');
    let start = -1, end = -1;
    if (firstArr >= 0 && (firstObj < 0 || firstArr < firstObj)) {
      start = firstArr; end = s.lastIndexOf(']');
    } else if (firstObj >= 0) {
      start = firstObj; end = s.lastIndexOf('}');
    }
    if (start >= 0 && end > start) s = s.slice(start, end + 1);
    return JSON.parse(s);
  }

  /* ---------- 四大业务动作（传音 / 镜影 / 茶话坛 / 留影画匣） ---------- */
  const SYS_BASE = '你是《魔物娘图鉴》（MGE）奇幻开放世界「掌中魔镜（萨巴斯/泊罗维魔导传音晶镜）」的独立世界观生成内核。严格遵守 MGE 纯爱、温柔、无死亡残虐、无 NTR 的世界观与中世纪奇幻魔导语境，严禁出现现代微信/手机/网络热梗出戏词汇（可用「传音符/魔镜/茶话刊/驿报/留影」自然表达）。文风必须口语化、有活人感、讲具体日常小事，严禁写AI套话（禁「不是…而是…」「命运的齿轮」「某种难以言喻」「嘴角勾起弧度」「眼底闪过一丝」及文末鸡汤升华），非东方区域角色严禁说「奴家/夫君/郎君」古言。只输出严格合法的 JSON，不要任何多余解释。';

  async function sendChatReply(chatId, userText) {
    const c = state.data.chats[chatId];
    if (!c) return;
    const isProactive = !userText;
    if (!isProactive) {
      c.messages.push({ role: 'user', sender: '我', text: userText, ts: Date.now() });
      if (c.messages.length > MAX_LIVE_MSGS) c.messages = c.messages.slice(-MAX_LIVE_MSGS);
      render();
    }
    const hist = c.messages.slice(-10).map(m => `${m.role === 'user' ? '主角' : (m.sender || c.name)}：${m.text}`).join('\n');
    const prompt = [
      worldContextSummary(),
      '',
      c.isGroup
        ? `【当前传音群聊】群名：${c.name}｜成员：${(c.members || []).join('、')}`
        : `【当前传音对象】${c.name}（种族:${c.race || '未知'}｜关系:${c.rel || '相识'}｜好感:${c.fav ?? 0}｜驻地:${c.loc || '远方'}｜状态:${c.status || '日常'}）`,
      c.summary ? `【过往已压缩聊天记忆】${c.summary}` : '',
      hist ? `【近期传音记录】\n${hist}` : '【近期传音记录】（尚无记录，这是首次通过魔镜传音）',
      '',
      isProactive
        ? `请让${c.isGroup ? '群内 1~2 位成员' : c.name}结合当前时间、驻地与好感度，主动通过掌中魔镜给主角发 1~2 条简短自然、有活人感的传音短讯（可关心近况、分享当地小事、撒娇或轻微吃醋，每条 15~65 字）。`
        : `主角刚刚发来传音，请让${c.isGroup ? '群内 1~3 位最适合接话的成员' : c.name}自然回复 1~2 条简短传音短讯（每条 15~80 字，贴合性格、好感与当前距离；若对方在远方未见面，严禁瞬移到主角眼前）。`,
      '严格返回 JSON：{"replies":[{"sender":"发言角色名","text":"传音内容"}]}'
    ].filter(Boolean).join('\n');

    const raw = await callMirrorLLM(SYS_BASE, prompt);
    const parsed = extractJson(raw);
    const list = Array.isArray(parsed && parsed.replies) ? parsed.replies : [];
    if (!list.length) throw new Error('未解析出有效回复');
    list.slice(0, 3).forEach(r => {
      const txt = String((r && r.text) || '').trim();
      if (!txt) return;
      c.messages.push({ role: 'npc', sender: String((r && r.sender) || c.name).trim(), text: txt, ts: Date.now() });
    });
    if (c.messages.length > MAX_LIVE_MSGS) c.messages = c.messages.slice(-MAX_LIVE_MSGS);
    if (!state.open || state.tab !== 'chat' || state.activeChatId !== chatId) c.unread = (c.unread || 0) + list.length;
    await persistData(state.data, state.cfg);
  }

  async function compressChat(chatId) {
    const c = state.data.chats[chatId];
    if (!c || (c.messages || []).length < 4) {
      toast('记录少于 4 条，暂无需压缩', 'warn', 2400);
      return;
    }
    const keep = c.messages.slice(-4);
    const older = c.messages.slice(0, -4).map(m => `${m.role === 'user' ? '主角' : (m.sender || c.name)}：${m.text}`).join('\n');
    const prompt = [
      `请将以下「掌中魔镜」与【${c.name}】的过往传音记录压缩为一段 120 字以内的客观记忆摘要（保留约定、情报、情感进展与未决事项，供主线 AI 承接）。`,
      c.summary ? `【原有摘要】${c.summary}` : '',
      `【待压缩记录】\n${older}`,
      '严格返回 JSON：{"summary":"压缩后的精简摘要"}'
    ].filter(Boolean).join('\n');
    const raw = await callMirrorLLM(SYS_BASE, prompt, { temperature: 0.3 });
    const parsed = extractJson(raw);
    const sum = String((parsed && parsed.summary) || '').trim();
    if (!sum) throw new Error('压缩摘要为空');
    c.summary = sum;
    c.messages = keep;
    await persistData(state.data, state.cfg);
    toast('已压缩过往传音并同步主线记忆', 'gild', 2600);
  }

  async function refreshMoments() {
    const prompt = [
      worldContextSummary(),
      '',
      '请为「掌中魔镜 · 镜影动态墙」生成 3 条最新动态（由主角已建档羁绊、心界住民或当前地区的原著人物发布，展现她们此刻的鲜活日常、思念、吐槽或各地风物；若羁绊很少则补 1~2 位当地魔物娘或著名角色）。',
      '每条附带 1~2 条来自其他认识角色的简短评论（活人感、可互相打趣或吃醋），不要剧透任何未揭晓的暗域机密。',
      '严格返回 JSON：{"moments":[{"author":"发布者名","race":"种族","loc":"发布地点","text":"动态正文(30~110字)","likes":6,"comments":[{"author":"评论者","text":"评论内容"}]}]}'
    ].join('\n');
    const raw = await callMirrorLLM(SYS_BASE, prompt);
    const parsed = extractJson(raw);
    const arr = Array.isArray(parsed && parsed.moments) ? parsed.moments : [];
    if (!arr.length) throw new Error('未解析出动态');
    const nowTime = String(statGet('世界.时段', '') || '刚刚');
    arr.slice(0, 4).reverse().forEach((m, i) => {
      if (!m || !m.text) return;
      state.data.moments.unshift({
        id: 'm_' + Date.now().toString(36) + '_' + i,
        author: String(m.author || '旅人').trim(),
        race: String(m.race || '').trim(),
        loc: String(m.loc || '').trim(),
        text: String(m.text || '').trim(),
        time: nowTime,
        liked: false,
        likes: Math.max(0, Number(m.likes) || 3),
        comments: Array.isArray(m.comments) ? m.comments.filter(x => x && x.text).slice(0, 4).map(x => ({ author: String(x.author || '路人'), text: String(x.text) })) : [],
        pinned: false
      });
    });
    if (state.data.moments.length > MAX_MOMENTS) state.data.moments = state.data.moments.slice(0, MAX_MOMENTS);
    await persistData(state.data, state.cfg);
  }

  async function commentMoment(momId, text) {
    const m = state.data.moments.find(x => x.id === momId);
    if (!m || !text.trim()) return;
    const myName = (state.cfg.penName || '').trim() || String(statGet('主角.姓名', '我') || '我');
    m.comments.push({ author: myName, text: text.trim() });
    render();
    const prompt = [
      worldContextSummary(),
      '',
      `【镜影动态】发布者：${m.author}（${m.race || ''} · ${m.loc || ''}）\n正文：${m.text}`,
      `【现有评论】\n${m.comments.map(c => `${c.author}：${c.text}`).join('\n')}`,
      '',
      `主角「${myName}」刚刚留了评论，请生成 1~2 条简短鲜活的回复（首先是发布者 ${m.author} 的回复，可选附 1 条旁观姐妹的打趣/吃醋回复，每条 12~55 字）。`,
      '严格返回 JSON：{"replies":[{"author":"回复者名","text":"回复内容"}]}'
    ].join('\n');
    const raw = await callMirrorLLM(SYS_BASE, prompt);
    const parsed = extractJson(raw);
    const reps = Array.isArray(parsed && parsed.replies) ? parsed.replies : [];
    reps.slice(0, 2).forEach(r => {
      if (r && r.text) m.comments.push({ author: String(r.author || m.author), text: String(r.text).trim() });
    });
    await persistData(state.data, state.cfg);
  }

  async function refreshBoard(boardId) {
    const boards = getForumBoards();
    const b = boards.find(x => x.id === boardId) || boards[0];
    const prompt = [
      worldContextSummary(),
      '',
      `请为「镜界文库 · 七洲茶话坛」的【${b.name}】（定位：${b.promptName}）生成 4 条最新帖子。`,
      '要求：内容紧密贴合当前时代（雷斯卡特耶未沦陷/已沦陷）、主角所在地域风物、声望风评与 MGE 正典设定；包含 1 条可作为玩家后续支线探索线索的有趣见闻或委托；每条帖子附带完整的正文（60~160字）以及 3 条鲜活楼层回复（匿名魔物娘/冒险者/魔女/商旅的口语化讨论）。严禁出戏现代网络用语。',
      '严格返回 JSON：{"posts":[{"title":"标题","tag":"小标签(2~4字)","author":"发帖人署名","race":"身份/种族","summary":"一句话摘要(30字内)","body":"帖子正文","replies":[{"author":"回帖人","text":"回复内容"}]}]}'
    ].join('\n');
    const raw = await callMirrorLLM(SYS_BASE, prompt);
    const parsed = extractJson(raw);
    const arr = Array.isArray(parsed && parsed.posts) ? parsed.posts : [];
    if (!arr.length) throw new Error('未解析出板块帖子');
    const list = state.data.boards[b.id] || [];
    arr.slice(0, 5).reverse().forEach((p, i) => {
      if (!p || !p.title) return;
      list.unshift({
        id: 'p_' + b.id + '_' + Date.now().toString(36) + '_' + i,
        boardId: b.id,
        boardName: b.short,
        title: String(p.title || '').trim(),
        tag: String(p.tag || b.short).trim(),
        author: String(p.author || '匿名旅人').trim(),
        race: String(p.race || '').trim(),
        summary: String(p.summary || String(p.body || '').slice(0, 48)).trim(),
        body: String(p.body || '').trim(),
        replies: Array.isArray(p.replies) ? p.replies.filter(x => x && x.text).slice(0, 6).map(x => ({ author: String(x.author || '路人'), text: String(x.text) })) : [],
        ts: Date.now()
      });
    });
    state.data.boards[b.id] = list.slice(0, MAX_POSTS_PER_BOARD);
    await persistData(state.data, state.cfg);
  }

  async function replyThread(boardId, postId, text) {
    const list = state.data.boards[boardId] || [];
    const p = list.find(x => x.id === postId);
    if (!p || !text.trim()) return;
    const myName = (state.cfg.penName || '').trim() || String(statGet('主角.姓名', '无名旅人') || '无名旅人');
    p.replies.push({ author: myName, text: text.trim(), isMe: true });
    render();
    const prompt = [
      worldContextSummary(),
      '',
      `【茶话坛帖子】板块：${p.boardName}｜标题：${p.title}｜楼主：${p.author}（${p.race}）\n正文：${p.body}`,
      `【现有楼层】\n${p.replies.slice(-6).map((r, i) => `${i + 1}L ${r.author}：${r.text}`).join('\n')}`,
      '',
      `主角以署名「${myName}」回复了本帖，请生成 1~2 条帖子内楼主或围观群众的鲜活跟帖回复（每条 15~70 字）。`,
      '严格返回 JSON：{"replies":[{"author":"跟帖人署名","text":"回复内容"}]}'
    ].join('\n');
    const raw = await callMirrorLLM(SYS_BASE, prompt);
    const parsed = extractJson(raw);
    const reps = Array.isArray(parsed && parsed.replies) ? parsed.replies : [];
    reps.slice(0, 2).forEach(r => {
      if (r && r.text) p.replies.push({ author: String(r.author || p.author), text: String(r.text).trim() });
    });
    await persistData(state.data, state.cfg);
  }

  function toggleFollowPost(post) {
    if (!post) return;
    const idx = state.data.followed.findIndex(x => x.id === post.id);
    if (idx >= 0) {
      state.data.followed.splice(idx, 1);
      toast('已取消关注（同步从主线支线线索移除）', 'gild', 2200);
    } else {
      state.data.followed.unshift({
        id: post.id,
        boardId: post.boardId,
        boardName: post.boardName,
        title: post.title,
        author: post.author,
        summary: post.summary,
        body: post.body,
        ts: Date.now()
      });
      toast('已关注！该帖已同步写入主线记忆，可在剧情中顺藤摸瓜', 'gild', 3000);
    }
    persistData(state.data, state.cfg);
    render();
  }

  /* ---------- 画匣：零成本汇总全聊天已生成插画 ---------- */
  function collectGalleryItems() {
    const out = [], seen = new Set();
    const add = (src, label, floorIdx) => {
      const s = String(src || '').trim();
      if (!s || seen.has(s) || !/^(?:https?:\/\/|\/|\.\/|\.\.\/|data:image\/|blob:)/i.test(s)) return;
      seen.add(s);
      out.push({ src: s, label: label || ('第 ' + floorIdx + ' 页'), floorIdx });
    };
    try {
      const st = hostObj('SillyTavern');
      const ctx = st && typeof st.getContext === 'function' ? st.getContext() : null;
      const chatArr = ctx && Array.isArray(ctx.chat) ? ctx.chat : [];
      chatArr.forEach((m, i) => {
        if (!m || m.is_user) return;
        const ex = m.extra || {};
        if (Array.isArray(ex.rbq_images)) ex.rbq_images.forEach(it => add(it && (it.serverOriginalUrl || it.serverUrl || it.url || it.displayUrl), 'RBQ · 楼层 ' + i, i));
        if (ex.rbq_image) add(ex.rbq_image.serverOriginalUrl || ex.rbq_image.serverUrl || ex.rbq_image.url || ex.rbq_image.displayUrl, 'RBQ · 楼层 ' + i, i);
        if (Array.isArray(ex.media)) ex.media.forEach(it => { if (it && it.url && (!it.type || it.type === 'image')) add(it.url, it.title || ('插画 · 楼层 ' + i), i); });
        if (typeof ex.image === 'string') add(ex.image, '插画 · 楼层 ' + i, i);
        const raw = String(m.mes || '');
        for (const mm of raw.matchAll(/!\[([^\]\n]{0,60})\]\(\s*((?:https?:\/\/|\/|\.\/|data:image\/)[^\s)\n]+)\s*\)/gi)) add(mm[2], mm[1] || ('楼层 ' + i), i);
      });
    } catch (e) {}
    try {
      document.querySelectorAll('.mdx-draw-res img, .mdx-chatu8-slot img, .mdx-img-fig img').forEach(im => {
        if (im.src) add(im.src, im.alt || '当前页插画', typeof cur === 'number' ? cur : 0);
      });
    } catch (e) {}
    try {
      if (window.parent && window.parent !== window && window.parent.document) {
        window.parent.document.querySelectorAll('.mes .st-chatu8-image-span img, .mes .mes_media_list_wrapper img, .mes .st-baibai-img, .mes .baibai-image-card img').forEach(im => {
          const mes = im.closest && im.closest('.mes[mesid]');
          const mid = mes ? Number(mes.getAttribute('mesid')) : 0;
          const src = im.getAttribute('src') || im.src;
          if (src) add(src, '绘卷 · 楼层 ' + mid, mid);
        });
      }
    } catch (e) {}
    return out;
  }

  /* ---------- UI 状态 ---------- */
  const state = {
    open: false,
    tab: 'chat', // chat | moments | forum | gallery | settings
    activeChatId: null,
    activeBoard: 'tea',
    activePostId: null,
    addingGroup: false,
    groupName: '',
    groupPicked: new Set(),
    addingContact: false,
    newContactName: '',
    newContactRace: '',
    busy: '',
    models: [],
    cfg: loadCfg(),
    data: blankData(),
    chatIdLoaded: ''
  };

  function ensureFreshChatData() {
    const cid = getChatId();
    if (state.chatIdLoaded !== cid) {
      state.data = loadData();
      state.chatIdLoaded = cid;
      state.activeChatId = null;
      state.activePostId = null;
    }
    syncContactsFromStat(state.data);
  }
  function totalUnread() {
    return Object.values(state.data.chats || {}).reduce((s, c) => s + (Number(c && c.unread) || 0), 0);
  }

  /* ---------- 样式注入（原生嵌入魔典 #insert 插页 · 羊皮纸日间 + 紫曜夜读双主题 · 零悬浮遮挡） ---------- */
  const CSS = `
.thumb-tab[data-mod="mirror"]{position:relative}
.thumb-tab[data-mod="mirror"] .mm-tab-dot{position:absolute;top:4px;right:4px;min-width:14px;height:14px;padding:0 3px;border-radius:999px;background:#B04A3E;color:#fff;font-size:9.5px;line-height:14px;text-align:center;font-weight:700;display:none;pointer-events:none}
.thumb-tab[data-mod="mirror"] .mm-tab-dot.on{display:inline-block}
.mm-panel{display:flex;flex-direction:column;gap:10px;color:var(--ink,#2C221A);font-family:var(--font-sans,system-ui,sans-serif)}
.mm-subbar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;padding:7px 11px;border-radius:8px;border:1px solid rgba(138,112,64,.32);background:rgba(169,138,70,.09);font-size:11.5px;color:#7A6648}
.mm-nav{display:grid;grid-template-columns:repeat(5,1fr);gap:5px;padding:4px;border-radius:10px;border:1px solid rgba(138,112,64,.32);background:rgba(244,236,216,.72)}
.mm-tab{border:1px solid transparent;background:none;color:#7A6648;font:inherit;font-size:12px;display:flex;align-items:center;justify-content:center;gap:4px;padding:7px 4px;cursor:pointer;border-radius:7px;position:relative;transition:background-color .15s,border-color .15s,color .15s}
.mm-tab:hover{color:#96372E}
.mm-tab.on{color:#96372E;font-weight:700;background:rgba(150,55,46,.12);border-color:rgba(150,55,46,.38)}
.mm-tab .mm-tbadge{min-width:15px;height:15px;padding:0 4px;border-radius:999px;background:#B04A3E;color:#fff;font-size:10px;line-height:15px;text-align:center}
.mm-body{display:flex;flex-direction:column;gap:10px;min-height:240px}

.mm-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.mm-btn{padding:5px 11px;border-radius:7px;border:1px solid rgba(138,112,64,.52);background:rgba(255,252,244,.75);color:#4A3520;font:inherit;font-size:12px;cursor:pointer;transition:background-color .15s,border-color .15s}
.mm-btn:hover:not(:disabled){border-color:#96372E;color:#96372E}
.mm-btn.pri{border-color:#96372E;background:rgba(150,55,46,.12);color:#8C2D24;font-weight:600}
.mm-btn.pri:hover:not(:disabled){background:rgba(150,55,46,.22)}
.mm-btn:disabled{opacity:.5;cursor:wait}
.mm-btn.sm{padding:3px 8px;font-size:11px}
.mm-hint{font-size:11.5px;color:#7B684E;line-height:1.55;margin:0}
.mm-card{padding:10px 12px;border-radius:10px;border:1px solid rgba(138,112,64,.35);background:rgba(255,252,245,.72)}
.mm-contact{display:flex;align-items:center;gap:10px;padding:9px 11px;border-radius:10px;border:1px solid rgba(138,112,64,.3);background:rgba(255,252,245,.68);cursor:pointer;text-align:left;width:100%;font:inherit;color:inherit;transition:border-color .15s}
.mm-contact:hover{border-color:#96372E}
.mm-av{flex:none;width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px;
  background:linear-gradient(155deg,#D8BE86,#A68443);color:#FFFBF0;border:1px solid rgba(120,88,36,.45)}
.mm-av.grp{background:linear-gradient(155deg,#96372E,#6D231C)}
.mm-cinfo{flex:1;min-width:0}
.mm-cname{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:13.5px;font-weight:700}
.mm-ctag{font-size:10px;font-weight:400;padding:0 6px;border-radius:8px;border:1px solid rgba(138,112,64,.4);color:#7B684E}
.mm-cprev{font-size:11.5px;color:#7A6852;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
.mm-unread{flex:none;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:#B04A3E;color:#fff;font-size:10.5px;line-height:18px;text-align:center}

.mm-chat-hd{display:flex;align-items:center;gap:6px;padding-bottom:8px;border-bottom:1px dashed rgba(138,112,64,.32)}
.mm-chat-title{flex:1;min-width:0}
.mm-chat-title b{display:block;font-size:14px}
.mm-chat-title span{display:block;font-size:10.5px;color:#7A6852;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mm-sum-box{padding:7px 9px;border-radius:7px;background:rgba(169,138,70,.12);border:1px dashed rgba(138,112,64,.42);font-size:11.5px;color:#5D4A30}
.mm-sum-box summary{cursor:pointer;font-weight:600}
.mm-msgs{display:flex;flex-direction:column;gap:8px;min-height:180px;max-height:46vh;overflow-y:auto;padding:4px 2px}
.mm-msg{display:flex;flex-direction:column;max-width:86%}
.mm-msg.me{align-self:flex-end;align-items:flex-end}
.mm-msg.npc{align-self:flex-start;align-items:flex-start}
.mm-msender{font-size:10.5px;color:#7B684E;margin:0 4px 2px}
.mm-bubble{padding:8px 11px;border-radius:12px;font-size:13px;line-height:1.58;white-space:pre-wrap;word-break:break-word;border:1px solid rgba(138,112,64,.3);background:rgba(255,253,248,.92)}
.mm-msg.me .mm-bubble{background:linear-gradient(160deg,rgba(150,55,46,.14),rgba(176,74,62,.08));border-color:rgba(150,55,46,.38)}
.mm-compose{display:flex;gap:6px;padding-top:8px;border-top:1px solid rgba(138,112,64,.25)}
.mm-compose input,.mm-compose textarea,.mm-in{flex:1;min-width:0;padding:7px 10px;border-radius:8px;border:1px solid rgba(138,112,64,.45);background:rgba(255,253,247,.88);color:inherit;font:inherit;font-size:13px;outline:none;box-sizing:border-box}
.mm-compose input:focus,.mm-in:focus{border-color:#96372E}

.mm-mom-hd{display:flex;align-items:center;gap:8px;margin-bottom:6px}
.mm-mom-txt{font-size:13px;line-height:1.65;white-space:pre-wrap;margin:4px 0 8px}
.mm-mom-acts{display:flex;align-items:center;gap:8px;font-size:11.5px;color:#7B684E}
.mm-mom-cmts{margin-top:7px;padding:7px 9px;border-radius:7px;background:rgba(138,112,64,.09);display:flex;flex-direction:column;gap:4px;font-size:12px;line-height:1.5}
.mm-mom-cmts b{color:#7A2C22;margin-right:4px}

.mm-boards{display:grid;grid-template-columns:repeat(2,1fr);gap:6px}
.mm-bchip{padding:7px 9px;border-radius:8px;border:1px solid rgba(138,112,64,.38);background:rgba(255,252,245,.65);color:inherit;font:inherit;font-size:12px;text-align:left;cursor:pointer}
.mm-bchip.on{border-color:#96372E;background:rgba(150,55,46,.12);color:#8C2D24;font-weight:700}
.mm-post-item{padding:10px 12px;border-radius:9px;border:1px solid rgba(138,112,64,.32);background:rgba(255,252,245,.75);cursor:pointer;transition:border-color .15s}
.mm-post-item:hover{border-color:#96372E}
.mm-post-title{font-size:13.5px;font-weight:700;line-height:1.4;margin-bottom:4px}
.mm-post-meta{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:11px;color:#7B684E}
.mm-post-tag{padding:0 6px;border-radius:6px;background:rgba(150,55,46,.12);color:#8C2D24;font-size:10.5px}
.mm-post-star{color:#B8860B;font-weight:700}

.mm-gal-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px}
.mm-gal-item{border-radius:8px;overflow:hidden;border:1px solid rgba(138,112,64,.38);background:rgba(255,252,245,.7);cursor:pointer}
.mm-gal-item img{display:block;width:100%;height:145px;object-fit:cover}
.mm-gal-cap{padding:5px 7px;font-size:11px;color:#6A563C;display:flex;justify-content:space-between;align-items:center;gap:4px}

.mm-form{display:flex;flex-direction:column;gap:8px}
.mm-form label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:#5A4632}
.mm-chk{display:flex !important;flex-direction:row !important;align-items:center;gap:7px;cursor:pointer}
.mm-busy{padding:10px 12px;border-radius:8px;background:rgba(47,74,94,.1);border:1px dashed rgba(47,74,94,.38);font-size:12px;color:#2F4A5E;text-align:center}

html[data-mdx-theme="night"] .mm-panel{color:#ECE2F8}
html[data-mdx-theme="night"] .mm-subbar{background:rgba(122,63,209,.14);border-color:rgba(180,120,255,.24);color:#C4B2DC}
html[data-mdx-theme="night"] .mm-hint,html[data-mdx-theme="night"] .mm-cprev,html[data-mdx-theme="night"] .mm-post-meta,html[data-mdx-theme="night"] .mm-msender{color:#B3A2CC}
html[data-mdx-theme="night"] .mm-nav{background:rgba(18,10,32,.86);border-color:rgba(180,120,255,.24)}
html[data-mdx-theme="night"] .mm-tab{color:#A593C0}
html[data-mdx-theme="night"] .mm-tab.on{color:#F2D79B;background:rgba(201,174,109,.15);border-color:rgba(201,174,109,.45)}
html[data-mdx-theme="night"] .mm-card,html[data-mdx-theme="night"] .mm-contact,html[data-mdx-theme="night"] .mm-post-item,html[data-mdx-theme="night"] .mm-bchip,html[data-mdx-theme="night"] .mm-gal-item{background:rgba(28,16,46,.76);border-color:rgba(180,120,255,.24)}
html[data-mdx-theme="night"] .mm-bchip.on{border-color:#D8B46A;background:rgba(201,174,109,.18);color:#F6E0AF}
html[data-mdx-theme="night"] .mm-btn{background:rgba(24,14,42,.82);border-color:rgba(180,120,255,.32);color:#E5D9F8}
html[data-mdx-theme="night"] .mm-btn.pri{border-color:#D8B46A;background:rgba(201,174,109,.18);color:#F6E0AF}
html[data-mdx-theme="night"] .mm-bubble{background:rgba(32,19,54,.92);border-color:rgba(180,120,255,.26)}
html[data-mdx-theme="night"] .mm-msg.me .mm-bubble{background:linear-gradient(155deg,rgba(122,63,209,.34),rgba(180,120,255,.16));border-color:rgba(201,174,109,.45)}
html[data-mdx-theme="night"] .mm-compose input,html[data-mdx-theme="night"] .mm-in{background:rgba(10,5,20,.78);border-color:rgba(180,120,255,.28);color:#F0E8FC}
html[data-mdx-theme="night"] .mm-mom-cmts{background:rgba(180,120,255,.1)}
html[data-mdx-theme="night"] .mm-mom-cmts b{color:#F2D79B}
html[data-mdx-theme="night"] .mm-post-tag{background:rgba(180,120,255,.2);color:#E8D3FF}
html[data-mdx-theme="night"] .mm-form label{color:#CDBCE4}
html[data-mdx-theme="night"] .mm-busy{background:rgba(122,63,209,.18);border-color:rgba(180,120,255,.38);color:#DEC8FF}
html[data-mdx-theme="night"] .mm-sum-box{background:rgba(201,174,109,.1);border-color:rgba(201,174,109,.36);color:#DFC896}
`;

  function injectCss() {
    if (document.getElementById('mdx-mirror-css')) return;
    const st = document.createElement('style');
    st.id = 'mdx-mirror-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* ---------- 原生插页宿主挂载（左缘第 7 书签「魔镜」，零悬浮遮挡） ---------- */
  let rootEl = null;
  function updateBadge() {
    const tabBtn = document.querySelector('.thumb-tab[data-mod="mirror"]');
    if (!tabBtn) return;
    let dot = tabBtn.querySelector('.mm-tab-dot');
    if (!dot) {
      dot = document.createElement('span');
      dot.className = 'mm-tab-dot';
      tabBtn.appendChild(dot);
    }
    const n = totalUnread();
    dot.textContent = n > 9 ? '9+' : String(n);
    dot.classList.toggle('on', n > 0);
  }
  function openMirror(tab) {
    if (tab) state.tab = tab;
    try { if (typeof openInsert === 'function') { openInsert('mirror'); return; } } catch (e) {}
    const btn = document.querySelector('.thumb-tab[data-mod="mirror"]');
    if (btn) btn.click();
  }
  function closeMirror() {
    try { if (typeof closeInsert === 'function') closeInsert(); } catch (e) {}
    state.open = false;
    updateBadge();
  }
  function buildPanelInnerHtml() {
    const w = statGet('世界', {}) || {};
    const g = heroGenderInfo();
    const f = statGet('阵营声望', {}) || {};
    const subInfo = [w.地点 || '七洲旅途', w.月相 ? ('月相·' + w.月相) : '', `${g.fameLabel} ${f.个人名望 ?? f.佳婿风评 ?? 0}`].filter(Boolean).join(' · ');
    const unread = totalUnread();

    let bodyHtml = '';
    if (state.tab === 'chat') bodyHtml = renderChatTab();
    else if (state.tab === 'moments') bodyHtml = renderMomentsTab();
    else if (state.tab === 'forum') bodyHtml = renderForumTab();
    else if (state.tab === 'gallery') bodyHtml = renderGalleryTab();
    else bodyHtml = renderSettingsTab();

    return `
      <div class="mm-subbar"><span>✦ 萨巴斯 / 泊罗维魔导传音晶镜</span><span>${esc(subInfo)}</span></div>
      <nav class="mm-nav" aria-label="魔镜功能栏">
        <button type="button" class="mm-tab${state.tab === 'chat' ? ' on' : ''}" data-mm-tab="chat"><span>传音</span>${unread ? `<span class="mm-tbadge">${unread > 9 ? '9+' : unread}</span>` : ''}</button>
        <button type="button" class="mm-tab${state.tab === 'moments' ? ' on' : ''}" data-mm-tab="moments"><span>镜影</span></button>
        <button type="button" class="mm-tab${state.tab === 'forum' ? ' on' : ''}" data-mm-tab="forum"><span>茶话坛</span></button>
        <button type="button" class="mm-tab${state.tab === 'gallery' ? ' on' : ''}" data-mm-tab="gallery"><span>画匣</span></button>
        <button type="button" class="mm-tab${state.tab === 'settings' ? ' on' : ''}" data-mm-tab="settings"><span>晶核</span></button>
      </nav>
      <div class="mm-body" id="mm-scroll-body">${bodyHtml}</div>`;
  }
  function renderPanel() {
    injectCss();
    ensureFreshChatData();
    state.open = true;
    return `<div class="mm-panel" id="mm-panel-root">${buildPanelInnerHtml()}</div>`;
  }
  function bindPanel(hostRoot) {
    rootEl = (hostRoot && hostRoot.querySelector('#mm-panel-root')) || document.getElementById('mm-panel-root');
    if (!rootEl) return;
    state.open = true;
    bindEvents();
    updateBadge();
    if (state.tab === 'chat' && state.activeChatId) {
      const box = rootEl.querySelector('#mm-msgs-box');
      if (box) box.scrollTop = box.scrollHeight;
    }
  }

  /* ---------- 视图渲染 ---------- */
  function renderChatTab() {
    const chats = Object.values(state.data.chats || {});
    if (state.activeChatId && state.data.chats[state.activeChatId]) {
      const c = state.data.chats[state.activeChatId];
      c.unread = 0;
      const msgs = c.messages || [];
      return `
        <div class="mm-chat-hd">
          <button type="button" class="mm-btn sm" data-mm-act="chat-back">‹ 返回</button>
          <div class="mm-chat-title">
            <b>${esc(c.name)}</b>
            <span>${esc(c.isGroup ? ('群聊 · ' + (c.members || []).join('、')) : [c.race, c.rel, c.loc ? ('📍' + c.loc) : '', c.fav ? ('好感' + c.fav) : ''].filter(Boolean).join(' · ') || '魔导传音')}</span>
          </div>
          <button type="button" class="mm-btn sm" data-mm-act="chat-proactive" title="让对方主动发来一条传音" ${state.busy ? 'disabled' : ''}>✨ 来信</button>
        </div>
        <div class="mm-bar">
          <button type="button" class="mm-btn sm" data-mm-act="chat-compress" title="将较早聊天压缩为摘要，省 Token 且保留主线记忆" ${state.busy ? 'disabled' : ''}>📦 压缩摘要</button>
          <button type="button" class="mm-btn sm${c.sync !== false ? ' pri' : ''}" data-mm-act="chat-sync" title="切换是否将本对话同步进主剧情 AI 记忆">${c.sync !== false ? '🔗 已同步主线' : '⛓️ 未同步主线'}</button>
          <button type="button" class="mm-btn sm" data-mm-act="chat-clear">🗑 清空</button>
        </div>
        ${c.summary ? `<details class="mm-sum-box"><summary>已压缩的过往传音记忆（已同步主线）</summary><div style="margin-top:5px;line-height:1.55">${esc(c.summary)}</div></details>` : ''}
        <div class="mm-msgs" id="mm-msgs-box">
          ${msgs.length ? msgs.map(m => `
            <div class="mm-msg ${m.role === 'user' ? 'me' : 'npc'}">
              ${(c.isGroup || m.role !== 'user') ? `<span class="mm-msender">${esc(m.role === 'user' ? '我' : (m.sender || c.name))}</span>` : ''}
              <div class="mm-bubble">${esc(m.text)}</div>
            </div>`).join('') : `<p class="mm-hint" style="text-align:center;margin:28px 0">镜面微漾，尚未传音。<br>可直接发一条消息，或点右上角「✨ 来信」让对方主动联系你。</p>`}
          ${state.busy ? `<div class="mm-busy">${esc(state.busy)}</div>` : ''}
        </div>
        <div class="mm-compose">
          <input type="text" id="mm-chat-in" placeholder="注入魔力写下传音……" ${state.busy ? 'disabled' : ''}>
          <button type="button" class="mm-btn pri" data-mm-act="chat-send" ${state.busy ? 'disabled' : ''}>传音</button>
        </div>`;
    }

    const soloContacts = chats.filter(c => !c.isGroup);
    return `
      <div class="mm-bar">
        <button type="button" class="mm-btn sm pri" data-mm-act="toggle-add-contact">＋ 添加传音对象</button>
        <button type="button" class="mm-btn sm" data-mm-act="toggle-add-group">👥 新建茶室群聊</button>
      </div>
      ${state.addingContact ? `<div class="mm-card mm-form">
        <label>角色名（可填任意原著女主、NPC 或自创名字）<input class="mm-in" id="mm-new-cname" value="${esc(state.newContactName)}" placeholder="例：威尔玛丽娜 / 莉莉姆·堤露埃拉"></label>
        <label>种族 / 身份线索（可选）<input class="mm-in" id="mm-new-crace" value="${esc(state.newContactRace)}" placeholder="例：魅魔 · 圣冰华骑士团"></label>
        <div class="mm-bar"><button type="button" class="mm-btn pri sm" data-mm-act="save-contact">缔结子镜</button><button type="button" class="mm-btn sm" data-mm-act="toggle-add-contact">取消</button></div>
      </div>` : ''}
      ${state.addingGroup ? `<div class="mm-card mm-form">
        <label>群聊名<input class="mm-in" id="mm-new-gname" value="${esc(state.groupName)}" placeholder="例：雷斯卡特耶故人茶室 / 魔界姐妹群"></label>
        <div class="mm-hint">勾选入群成员（至少 2 人）：</div>
        <div class="mm-bar">${soloContacts.length ? soloContacts.map(c => `<button type="button" class="mm-btn sm${state.groupPicked.has(c.name) ? ' pri' : ''}" data-mm-gpick="${esc(c.name)}">${state.groupPicked.has(c.name) ? '✓ ' : ''}${esc(c.name)}</button>`).join('') : '<span class="mm-hint">先添加至少 2 位联系人</span>'}</div>
        <div class="mm-bar"><button type="button" class="mm-btn pri sm" data-mm-act="save-group">创建群聊</button><button type="button" class="mm-btn sm" data-mm-act="toggle-add-group">取消</button></div>
      </div>` : ''}
      ${chats.length ? chats.map(c => {
        const last = (c.messages || []).slice(-1)[0];
        const prev = last ? `${last.role === 'user' ? '我' : (last.sender || c.name)}：${last.text}` : (c.status || (c.loc ? ('驻地：' + c.loc) : '点击开启魔导传音'));
        return `<button type="button" class="mm-contact" data-mm-openchat="${esc(c.id)}">
          <span class="mm-av${c.isGroup ? ' grp' : ''}">${esc(c.isGroup ? '群' : Array.from(c.name || '镜')[0])}</span>
          <span class="mm-cinfo">
            <span class="mm-cname"><span>${esc(c.name)}</span>${c.loc ? `<span class="mm-ctag">${esc(c.loc.slice(0, 10))}</span>` : ''}${c.fav ? `<span class="mm-ctag">♥${c.fav}</span>` : ''}</span>
            <span class="mm-cprev">${esc(prev)}</span>
          </span>
          ${c.unread ? `<span class="mm-unread">${c.unread}</span>` : ''}
        </button>`;
      }).join('') : `<div class="mm-card"><p class="mm-hint">尚未建立羁绊或心界住民。进入剧情结识角色（或点上方「＋ 添加传音对象」手动缔结子镜）即可随时千里传音。</p></div>`}`;
  }

  function renderMomentsTab() {
    const list = state.data.moments || [];
    return `
      <div class="mm-bar">
        <button type="button" class="mm-btn pri sm" data-mm-act="refresh-moments" ${state.busy ? 'disabled' : ''}>✨ 刷新今日镜影动态</button>
        <span class="mm-hint" style="margin-left:auto">羁绊与女主们的近况留影</span>
      </div>
      ${state.busy ? `<div class="mm-busy">${esc(state.busy)}</div>` : ''}
      ${list.length ? list.map(m => `
        <article class="mm-card">
          <div class="mm-mom-hd">
            <span class="mm-av">${esc(Array.from(m.author || '影')[0])}</span>
            <div class="mm-cinfo">
              <div class="mm-cname"><span>${esc(m.author)}</span>${m.race ? `<span class="mm-ctag">${esc(m.race)}</span>` : ''}</div>
              <div class="mm-cprev">${esc([m.loc, m.time].filter(Boolean).join(' · '))}</div>
            </div>
          </div>
          <div class="mm-mom-txt">${esc(m.text)}</div>
          <div class="mm-mom-acts">
            <button type="button" class="mm-btn sm${m.liked ? ' pri' : ''}" data-mm-like="${esc(m.id)}">${m.liked ? '❤️' : '🤍'} ${m.likes}</button>
            <button type="button" class="mm-btn sm${m.pinned ? ' pri' : ''}" data-mm-pin="${esc(m.id)}" title="同步给主线 AI 使其能在剧情中提及">${m.pinned ? '📌 已记入主线' : '📌 记入主线'}</button>
          </div>
          ${(m.comments || []).length ? `<div class="mm-mom-cmts">${m.comments.map(cm => `<div><b>${esc(cm.author)}：</b><span>${esc(cm.text)}</span></div>`).join('')}</div>` : ''}
          <div class="mm-compose" style="margin-top:8px;padding-top:6px">
            <input type="text" data-mm-mcmt-in="${esc(m.id)}" placeholder="留言互动……" ${state.busy ? 'disabled' : ''}>
            <button type="button" class="mm-btn sm pri" data-mm-mcmt-send="${esc(m.id)}" ${state.busy ? 'disabled' : ''}>回复</button>
          </div>
        </article>`).join('') : `<div class="mm-card"><p class="mm-hint" style="text-align:center;padding:18px 0">镜影墙尚为空白，点击上方「✨ 刷新今日镜影动态」窥见伙伴们的日常。</p></div>`}`;
  }

  function renderForumTab() {
    const boards = getForumBoards();
    const curB = boards.find(x => x.id === state.activeBoard) || boards[0];
    const posts = state.data.boards[curB.id] || [];
    const followedSet = new Set((state.data.followed || []).map(x => x.id));

    if (state.activePostId) {
      const post = posts.find(x => x.id === state.activePostId) || (state.data.followed || []).find(x => x.id === state.activePostId);
      if (post) {
        const isFol = followedSet.has(post.id);
        return `
          <div class="mm-bar">
            <button type="button" class="mm-btn sm" data-mm-act="forum-back">‹ 返回板块</button>
            <button type="button" class="mm-btn sm${isFol ? ' pri' : ''}" data-mm-follow="${esc(post.id)}" style="margin-left:auto">${isFol ? '★ 已关注（主线支线）' : '☆ 关注转为支线'}</button>
          </div>
          <article class="mm-card">
            <div class="mm-post-title">${esc(post.title)}</div>
            <div class="mm-post-meta"><span class="mm-post-tag">${esc(post.tag || curB.short)}</span><span>${esc(post.author)}</span>${post.race ? `<span>· ${esc(post.race)}</span>` : ''}</div>
            <div class="mm-mom-txt" style="margin-top:10px">${esc(post.body)}</div>
          </article>
          <div class="mm-card" style="display:flex;flex-direction:column;gap:8px">
            <b style="font-size:12px">楼层讨论（${(post.replies || []).length}）</b>
            ${(post.replies || []).length ? post.replies.map((r, i) => `
              <div style="padding-top:6px;border-top:1px dashed rgba(138,112,64,.25);font-size:12.5px;line-height:1.55">
                <div style="font-size:11px;opacity:.76;margin-bottom:2px">${i + 1}L · <b>${esc(r.author)}</b>${r.isMe ? '（我）' : ''}</div>
                <div>${esc(r.text)}</div>
              </div>`).join('') : '<p class="mm-hint">尚无回复，来抢个沙发吧。</p>'}
            ${state.busy ? `<div class="mm-busy">${esc(state.busy)}</div>` : ''}
          </div>
          <div class="mm-compose">
            <input type="text" id="mm-thread-in" placeholder="写下你的跟帖回复……" ${state.busy ? 'disabled' : ''}>
            <button type="button" class="mm-btn pri" data-mm-act="thread-reply" ${state.busy ? 'disabled' : ''}>跟帖</button>
          </div>`;
      }
    }

    const folList = state.data.followed || [];
    return `
      <div class="mm-boards">
        ${boards.map(b => `<button type="button" class="mm-bchip${b.id === curB.id ? ' on' : ''}" data-mm-board="${esc(b.id)}">${b.ico} ${esc(b.short)}</button>`).join('')}
      </div>
      <div class="mm-card" style="padding:8px 11px">
        <div class="mm-bar">
          <div style="flex:1;min-width:0"><b style="font-size:13px">${curB.ico} ${esc(curB.name)}</b><div class="mm-hint">${esc(curB.sub)}</div></div>
          <button type="button" class="mm-btn pri sm" data-mm-act="refresh-board" ${state.busy ? 'disabled' : ''}>🔄 刷新</button>
        </div>
      </div>
      ${folList.length ? `<details class="mm-sum-box"><summary>★ 已关注支线线索（${folList.length} 条 · 已同步主线 AI）</summary><div style="display:flex;flex-direction:column;gap:5px;margin-top:6px">${folList.map(fp => `<div style="display:flex;align-items:center;gap:6px"><span style="flex:1">[${esc(fp.boardName)}] ${esc(fp.title)}</span><button type="button" class="mm-btn sm" data-mm-unfollow="${esc(fp.id)}">取关</button></div>`).join('')}</div></details>` : ''}
      ${state.busy ? `<div class="mm-busy">${esc(state.busy)}</div>` : ''}
      ${posts.length ? posts.map(p => `
        <div class="mm-post-item" data-mm-openpost="${esc(p.id)}">
          <div class="mm-post-title">${followedSet.has(p.id) ? '<span class="mm-post-star">★ </span>' : ''}${esc(p.title)}</div>
          <div class="mm-hint" style="margin-bottom:5px">${esc(p.summary)}</div>
          <div class="mm-post-meta"><span class="mm-post-tag">${esc(p.tag || curB.short)}</span><span>${esc(p.author)}</span><span style="margin-left:auto">💬 ${(p.replies || []).length}</span></div>
        </div>`).join('') : `<div class="mm-card"><p class="mm-hint" style="text-align:center;padding:18px 0">该板块尚未载入刊讯，点击上方「🔄 刷新」由副 AI 即时编印七洲最新风闻。</p></div>`}`;
  }

  function renderGalleryTab() {
    const items = collectGalleryItems();
    return `
      <div class="mm-bar">
        <b style="font-size:13px">🖼️ 本局绘卷留影（${items.length} 张）</b>
        <button type="button" class="mm-btn sm" data-mm-act="refresh-gallery" style="margin-left:auto">🔄 扫描</button>
      </div>
      <p class="mm-hint">自动汇总本局通过智绘姬（st-chatu8）、RBQ 生图、柏宝绘与正文插图生成的画面；点击查看大图。</p>
      ${items.length ? `<div class="mm-gal-grid">${items.map((it, idx) => `
        <div class="mm-gal-item" data-mm-gal="${idx}">
          <img src="${esc(it.src)}" alt="${esc(it.label)}" loading="lazy">
          <div class="mm-gal-cap"><span>${esc(it.label)}</span></div>
        </div>`).join('')}</div>` : `<div class="mm-card"><p class="mm-hint" style="text-align:center;padding:24px 0">暂未收集到已生成的剧情插画。<br>在正文里使用智绘姬 / RBQ 生成插画后，会自动归档于此。</p></div>`}`;
  }

  function renderSettingsTab() {
    const cfg = state.cfg;
    return `
      <div class="mm-card mm-form">
        <b style="font-size:13.5px">⚙️ 魔镜晶核 · 副 API 配置</b>
        <p class="mm-hint">副 API 专供魔镜私笺、镜影动态与茶话坛使用，完全不干扰主剧情生成；不填副 API 时选「自动兜底」即可零配置借用酒馆主通道静默生成。配置全局保存，切换聊天不丢失。</p>
        <label>调用模式
          <select class="mm-in" id="mm-cfg-mode">
            <option value="auto"${cfg.apiMode === 'auto' ? ' selected' : ''}>自动（优先独立副 API，未填则降级走酒馆主通道）</option>
            <option value="sub"${cfg.apiMode === 'sub' ? ' selected' : ''}>仅使用独立副 API（推荐便宜快速模型）</option>
            <option value="main"${cfg.apiMode === 'main' ? ' selected' : ''}>仅使用酒馆主通道（generateRaw 静默）</option>
          </select>
        </label>
        <label>副 API Base URL（OpenAI 兼容接口）
          <input class="mm-in" id="mm-cfg-url" type="url" value="${esc(cfg.baseUrl)}" placeholder="例：https://api.openai.com/v1 或你的中转地址">
        </label>
        <label>副 API Key
          <input class="mm-in" id="mm-cfg-key" type="password" value="${esc(cfg.apiKey)}" placeholder="sk-...">
        </label>
        <label>副 API 模型名
          <div style="display:flex;gap:6px">
            <input class="mm-in" id="mm-cfg-model" value="${esc(cfg.model)}" placeholder="例：gemini-2.5-flash / deepseek-chat / gpt-4o-mini">
            <button type="button" class="mm-btn sm" data-mm-act="fetch-models" ${state.busy ? 'disabled' : ''}>拉取</button>
          </div>
        </label>
        ${state.models.length ? `<label>已拉取模型（点选填入）<select class="mm-in" id="mm-cfg-model-pick"><option value="">— 选择模型 —</option>${state.models.map(m => `<option value="${esc(m)}"${m === cfg.model ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select></label>` : ''}
        <label>推演温度：<b id="mm-temp-v">${Number(cfg.temperature).toFixed(2)}</b>（压缩摘要固定 0.30）
          <input type="range" id="mm-cfg-temp" min="0" max="1.5" step="0.05" value="${Number(cfg.temperature).toFixed(2)}">
        </label>
        <label>茶话坛发帖署名（留空默认用主角姓名）
          <input class="mm-in" id="mm-cfg-pen" value="${esc(cfg.penName)}" placeholder="例：路过剑士 / 雾夜旅人">
        </label>
        <label class="mm-chk"><input type="checkbox" id="mm-cfg-sync"${cfg.syncToMain !== false ? ' checked' : ''}><span>将魔镜传音摘要、关注帖与钉选动态同步给主线 AI（推荐开）</span></label>
        <label class="mm-chk"><input type="checkbox" id="mm-cfg-wb"${cfg.useChatWorldbook !== false ? ' checked' : ''}><span>优先写入「当前聊天世界书」独立绿灯条目（提及才耗 Token，可在酒馆世界书面板直接编辑；不支持时自动回退 EJS）</span></label>
        <div class="mm-hint" style="padding:6px 9px;border-radius:6px;background:rgba(138,112,64,.09)">${(() => {
          const sup = hasChatWorldbookApi();
          if (cfg.syncToMain === false) return '主线同步已关闭（不会写入聊天世界书，也不会通过 EJS 注入）。';
          if (cfg.useChatWorldbook !== false && sup) {
            return lastWbStatus.wbName
              ? `📚 当前同步通道：聊天世界书绿灯（${esc(lastWbStatus.wbName)} · 已管理 ${lastWbStatus.count} 条 魔镜·* 绿灯，EJS 兜底已静默）`
              : '📚 当前同步通道：聊天世界书绿灯已就绪（产生传音/关注帖/钉选动态后自动创建并按需同步，空态不建空书）';
          }
          return sup
            ? '📜 当前同步通道：EJS 聊天变量同步（你已关闭聊天世界书写入）'
            : '📜 当前同步通道：EJS 聊天变量自动兜底（当前宿主未检测到聊天世界书 API）';
        })()}</div>
        <label class="mm-chk"><input type="checkbox" id="mm-cfg-pro"${cfg.autoProactive ? ' checked' : ''}><span>推进主线剧情时允许角色低频主动来信（每 3 轮）</span></label>
        <div class="mm-bar" style="margin-top:4px">
          <button type="button" class="mm-btn pri" data-mm-act="save-cfg">保存配置</button>
          <button type="button" class="mm-btn" data-mm-act="sync-wb-now" ${state.busy ? 'disabled' : ''}>📚 立即同步世界书</button>
          <button type="button" class="mm-btn" data-mm-act="test-cfg" ${state.busy ? 'disabled' : ''}>🧪 测试连通</button>
        </div>
        ${state.busy ? `<div class="mm-busy">${esc(state.busy)}</div>` : ''}
      </div>`;
  }

  function render() {
    rootEl = document.getElementById('mm-panel-root');
    if (!rootEl) return;
    rootEl.innerHTML = buildPanelInnerHtml();
    bindEvents();
    updateBadge();
    if (state.tab === 'chat' && state.activeChatId) {
      const box = rootEl.querySelector('#mm-msgs-box');
      if (box) box.scrollTop = box.scrollHeight;
    }
  }

  function bindEvents() {
    if (!rootEl) return;
    rootEl.querySelectorAll('[data-mm-tab]').forEach(b => b.addEventListener('click', () => {
      state.tab = b.dataset.mmTab;
      state.activePostId = null;
      render();
    }));
    rootEl.querySelectorAll('[data-mm-openchat]').forEach(b => b.addEventListener('click', () => {
      state.activeChatId = b.dataset.mmOpenchat;
      if (state.data.chats[state.activeChatId]) state.data.chats[state.activeChatId].unread = 0;
      persistData(state.data, state.cfg);
      render();
    }));
    rootEl.querySelectorAll('[data-mm-gpick]').forEach(b => b.addEventListener('click', () => {
      const nm = b.dataset.mmGpick;
      const gn = rootEl.querySelector('#mm-new-gname');
      if (gn) state.groupName = gn.value;
      if (state.groupPicked.has(nm)) state.groupPicked.delete(nm); else state.groupPicked.add(nm);
      render();
    }));
    rootEl.querySelectorAll('[data-mm-like]').forEach(b => b.addEventListener('click', () => {
      const m = state.data.moments.find(x => x.id === b.dataset.mmLike);
      if (!m) return;
      m.liked = !m.liked;
      m.likes = Math.max(0, (m.likes || 0) + (m.liked ? 1 : -1));
      persistData(state.data, state.cfg);
      render();
    }));
    rootEl.querySelectorAll('[data-mm-pin]').forEach(b => b.addEventListener('click', () => {
      const m = state.data.moments.find(x => x.id === b.dataset.mmPin);
      if (!m) return;
      m.pinned = !m.pinned;
      persistData(state.data, state.cfg);
      toast(m.pinned ? '已记入主线记忆' : '已取消主线同步', 'gild', 2000);
      render();
    }));
    rootEl.querySelectorAll('[data-mm-mcmt-send]').forEach(b => b.addEventListener('click', async () => {
      const mid = b.dataset.mmMcmtSend;
      const inp = rootEl.querySelector(`[data-mm-mcmt-in="${CSS.escape(mid)}"]`);
      const txt = inp ? inp.value.trim() : '';
      if (!txt || state.busy) return;
      state.busy = '对方正在镜面另一端回复…';
      render();
      try { await commentMoment(mid, txt); } catch (e) { toast(e.message || String(e), 'warn', 3600); }
      finally { state.busy = ''; render(); }
    }));
    rootEl.querySelectorAll('[data-mm-board]').forEach(b => b.addEventListener('click', () => {
      state.activeBoard = b.dataset.mmBoard;
      state.activePostId = null;
      render();
    }));
    rootEl.querySelectorAll('[data-mm-openpost]').forEach(el => el.addEventListener('click', () => {
      state.activePostId = el.dataset.mmOpenpost;
      render();
    }));
    rootEl.querySelectorAll('[data-mm-follow]').forEach(b => b.addEventListener('click', () => {
      const pid = b.dataset.mmFollow;
      const all = Object.values(state.data.boards).flat().concat(state.data.followed || []);
      const post = all.find(x => x.id === pid);
      if (post) toggleFollowPost(post);
    }));
    rootEl.querySelectorAll('[data-mm-unfollow]').forEach(b => b.addEventListener('click', () => {
      const post = (state.data.followed || []).find(x => x.id === b.dataset.mmUnfollow);
      if (post) toggleFollowPost(post);
    }));
    rootEl.querySelectorAll('[data-mm-gal]').forEach(el => el.addEventListener('click', () => {
      const items = collectGalleryItems();
      const it = items[Number(el.dataset.mmGal)];
      if (it && typeof mdxOpenLightbox === 'function') mdxOpenLightbox(it.src, it.label, it.floorIdx, '');
    }));

    const chatIn = rootEl.querySelector('#mm-chat-in');
    if (chatIn) chatIn.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); rootEl.querySelector('[data-mm-act="chat-send"]')?.click(); } });
    const thrIn = rootEl.querySelector('#mm-thread-in');
    if (thrIn) thrIn.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); rootEl.querySelector('[data-mm-act="thread-reply"]')?.click(); } });
    const tempIn = rootEl.querySelector('#mm-cfg-temp');
    if (tempIn) tempIn.addEventListener('input', () => { const tv = rootEl.querySelector('#mm-temp-v'); if (tv) tv.textContent = Number(tempIn.value).toFixed(2); });
    const mPick = rootEl.querySelector('#mm-cfg-model-pick');
    if (mPick) mPick.addEventListener('change', () => { const mi = rootEl.querySelector('#mm-cfg-model'); if (mi && mPick.value) mi.value = mPick.value; });

    rootEl.querySelectorAll('[data-mm-act]').forEach(b => b.addEventListener('click', async () => {
      const act = b.dataset.mmAct;
      if (act === 'close') { closeMirror(); return; }
      if (act === 'chat-back') { state.activeChatId = null; render(); return; }
      if (act === 'forum-back') { state.activePostId = null; render(); return; }
      if (act === 'refresh-gallery') { render(); return; }
      if (act === 'toggle-add-contact') { state.addingContact = !state.addingContact; state.addingGroup = false; render(); return; }
      if (act === 'toggle-add-group') { state.addingGroup = !state.addingGroup; state.addingContact = false; state.groupPicked.clear(); render(); return; }
      if (act === 'save-contact') {
        const nm = (rootEl.querySelector('#mm-new-cname')?.value || '').trim();
        const rc = (rootEl.querySelector('#mm-new-crace')?.value || '').trim();
        if (!nm) { toast('请先填写角色名', 'warn', 2200); return; }
        const cid = 'c:' + nm;
        if (!state.data.chats[cid]) {
          state.data.chats[cid] = { id: cid, name: nm, isGroup: false, members: [nm], race: rc, loc: '', rel: '传音旧识', fav: 0, status: '', summary: '', messages: [], unread: 0, sync: true };
        }
        state.addingContact = false; state.newContactName = ''; state.newContactRace = '';
        await persistData(state.data, state.cfg);
        state.activeChatId = cid;
        render();
        return;
      }
      if (act === 'save-group') {
        const gn = (rootEl.querySelector('#mm-new-gname')?.value || '').trim();
        const mems = [...state.groupPicked];
        if (!gn || mems.length < 2) { toast('请填写群名并至少选择 2 位成员', 'warn', 2600); return; }
        const gid = 'g:' + Date.now().toString(36);
        state.data.chats[gid] = { id: gid, name: gn, isGroup: true, members: mems, race: '群聊', loc: '', rel: '茶室群聊', fav: 0, status: '', summary: '', messages: [], unread: 0, sync: true };
        state.addingGroup = false; state.groupName = ''; state.groupPicked.clear();
        await persistData(state.data, state.cfg);
        state.activeChatId = gid;
        render();
        return;
      }
      if (act === 'chat-sync' && state.activeChatId) {
        const c = state.data.chats[state.activeChatId];
        c.sync = (c.sync === false);
        await persistData(state.data, state.cfg);
        render();
        return;
      }
      if (act === 'chat-clear' && state.activeChatId) {
        const c = state.data.chats[state.activeChatId];
        if (!confirm(`确定清空与「${c.name}」的传音记录与压缩摘要吗？（会同步从主线记忆移除）`)) return;
        c.messages = []; c.summary = ''; c.unread = 0;
        await persistData(state.data, state.cfg);
        toast('已清空传音记录', 'gild', 2200);
        render();
        return;
      }
      if (act === 'chat-send' && state.activeChatId && !state.busy) {
        const txt = (rootEl.querySelector('#mm-chat-in')?.value || '').trim();
        if (!txt) return;
        state.busy = '魔力传音中，等待对方回应…';
        render();
        try { await sendChatReply(state.activeChatId, txt); } catch (e) { toast(e.message || String(e), 'warn', 4200); }
        finally { state.busy = ''; render(); }
        return;
      }
      if (act === 'chat-proactive' && state.activeChatId && !state.busy) {
        state.busy = '正在感应远方传音…';
        render();
        try { await sendChatReply(state.activeChatId, ''); } catch (e) { toast(e.message || String(e), 'warn', 4200); }
        finally { state.busy = ''; render(); }
        return;
      }
      if (act === 'chat-compress' && state.activeChatId && !state.busy) {
        state.busy = '正在凝练过往传音摘要…';
        render();
        try { await compressChat(state.activeChatId); } catch (e) { toast(e.message || String(e), 'warn', 4200); }
        finally { state.busy = ''; render(); }
        return;
      }
      if (act === 'refresh-moments' && !state.busy) {
        state.busy = '魔镜正在映出今日伙伴近况…';
        render();
        try { await refreshMoments(); } catch (e) { toast(e.message || String(e), 'warn', 4200); }
        finally { state.busy = ''; render(); }
        return;
      }
      if (act === 'refresh-board' && !state.busy) {
        state.busy = '正在编印七洲茶话坛最新刊讯…';
        render();
        try { await refreshBoard(state.activeBoard); } catch (e) { toast(e.message || String(e), 'warn', 4200); }
        finally { state.busy = ''; render(); }
        return;
      }
      if (act === 'thread-reply' && state.activePostId && !state.busy) {
        const txt = (rootEl.querySelector('#mm-thread-in')?.value || '').trim();
        if (!txt) return;
        state.busy = '正在发送跟帖并等待回音…';
        render();
        try { await replyThread(state.activeBoard, state.activePostId, txt); } catch (e) { toast(e.message || String(e), 'warn', 4200); }
        finally { state.busy = ''; render(); }
        return;
      }
      if (act === 'sync-wb-now') {
        await persistData(state.data, state.cfg);
        if (lastWbStatus.synced && lastWbStatus.wbName) {
          toast(`已同步 ${lastWbStatus.count} 条绿灯至聊天世界书「${lastWbStatus.wbName}」`, 'gild', 2800);
        } else if (lastWbStatus.supported && lastWbStatus.count === 0) {
          toast('当前暂无需要同步的传音/关注帖/钉选动态（已保持洁净）', 'gild', 2600);
        } else {
          toast('当前环境未检测到聊天世界书 API，已走 EJS 变量兜底同步', 'warn', 3000);
        }
        render();
        return;
      }
      if (act === 'save-cfg' || act === 'test-cfg' || act === 'fetch-models') {
        const nextCfg = {
          apiMode: rootEl.querySelector('#mm-cfg-mode')?.value || 'auto',
          baseUrl: (rootEl.querySelector('#mm-cfg-url')?.value || '').trim(),
          apiKey: (rootEl.querySelector('#mm-cfg-key')?.value || '').trim(),
          model: (rootEl.querySelector('#mm-cfg-model')?.value || '').trim(),
          temperature: Number(rootEl.querySelector('#mm-cfg-temp')?.value || 0.85),
          penName: (rootEl.querySelector('#mm-cfg-pen')?.value || '').trim(),
          syncToMain: !!rootEl.querySelector('#mm-cfg-sync')?.checked,
          useChatWorldbook: !!rootEl.querySelector('#mm-cfg-wb')?.checked,
          autoProactive: !!rootEl.querySelector('#mm-cfg-pro')?.checked
        };
        state.cfg = nextCfg;
        await saveCfg(nextCfg);
        await persistData(state.data, state.cfg);
        if (act === 'save-cfg') { toast('魔镜晶核配置已保存', 'gild', 2400); render(); return; }
        if (act === 'fetch-models') {
          if (!nextCfg.baseUrl) { toast('请先填写副 API Base URL', 'warn', 2600); return; }
          state.busy = '正在拉取副 API 模型列表…'; render();
          try {
            const headers = {};
            if (nextCfg.apiKey) headers['Authorization'] = 'Bearer ' + nextCfg.apiKey;
            const resp = await fetch(normalizeModelsEndpoint(nextCfg.baseUrl), { headers });
            if (!resp.ok) throw new Error('HTTP ' + resp.status);
            const j = await resp.json();
            state.models = (Array.isArray(j.data) ? j.data : []).map(x => x && x.id).filter(Boolean).sort();
            toast(`已拉取 ${state.models.length} 个模型`, 'gild', 2600);
          } catch (e) { toast('拉取失败：' + (e.message || e), 'warn', 3800); }
          finally { state.busy = ''; render(); }
          return;
        }
        if (act === 'test-cfg') {
          state.busy = '正在测试魔镜共鸣连通性…'; render();
          try {
            const res = await callMirrorLLM('回复 OK 即可。', '测试连通，请只回复 {"ok":true}', { temperature: 0.1 });
            toast('魔镜共鸣连通正常！返回：' + String(res).slice(0, 40), 'gild', 3200);
          } catch (e) { toast('连通失败：' + (e.message || e), 'warn', 4500); }
          finally { state.busy = ''; render(); }
          return;
        }
      }
    }));
  }

  /* ---------- 低频主动来信钩子（仅当用户主动开启 autoProactive 时每 3 楼触发一次） ---------- */
  function maybeProactiveOnFloor(floorCount) {
    if (!state.cfg.autoProactive || state.busy || floorCount < 3) return;
    ensureFreshChatData();
    if (floorCount - (state.data.lastProactiveFloor || 0) < 3) return;
    const pool = Object.values(state.data.chats || {}).filter(c => !c.isGroup);
    if (!pool.length) return;
    state.data.lastProactiveFloor = floorCount;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    sendChatReply(picked.id, '').then(() => {
      updateBadge();
      toast(`✦ 掌中魔镜亮起微光：${picked.name} 发来了一条传音`, 'gild', 3400);
    }).catch(() => {});
  }

  function boot() {
    injectCss();
    ensureFreshChatData();
    updateBadge();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.__mdxMirror = {
    version: 3,
    open: openMirror,
    close: closeMirror,
    renderPanel: renderPanel,
    bindPanel: bindPanel,
    getForumBoards: getForumBoards,
    buildMirrorWorldbookEntries: buildMirrorWorldbookEntries,
    syncChatWorldbook: () => persistData(state.data, state.cfg),
    getWorldbookStatus: () => Object.assign({}, lastWbStatus),
    maybeProactiveOnFloor: maybeProactiveOnFloor,
    refreshUnread: () => { ensureFreshChatData(); updateBadge(); }
  };
})();
