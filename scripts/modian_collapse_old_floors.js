/**
 * 魔典-旧楼收纳 (v504 防失联加固版)
 * 只让最新「已就绪」AI 楼层保留魔典 iframe，更早楼层收成轻卡片；并彻底根治“最新楼失败/删楼重发/重生成期间看不了前面楼层”的顽疾：
 *  1. 【先新后旧守卫】：新 AI 楼正在生成、空楼或生成失败（尚未挂出有效魔典 iframe）时，严禁提前收掉上一层仍在正常显示的魔典！
 *  2. 【重复删楼可反复恢复】：每次收纳旧楼都会清掉 restored 标记，无论连续删楼重发几次，上一层 AI 楼都能重新恢复成完整魔典；
 *  3. 【深度容错配合】：配合 魔典-界面(maxDepth:2) / 魔典-旧楼收纳(minDepth:3)，连发两条玩家消息或夹杂空楼也不会把最新 AI 楼误压进收纳正则；
 *  4. 【每张旧楼卡自带「看本楼」保底直读】：点「看本楼」可原地展开/收起该楼干净正文；若点击整张卡片跳转时最新楼无可用魔典，自动展开本楼正文绝不让人干瞪眼。
 */
$(() => {
  const doc = window.parent.document;
  const TEMPLATE = "<div class=\"modian-slip\" title=\"已收入魔典，点击翻至最新一页；点右侧「看本楼」可原地展开原文\" style=\"display:flex;align-items:center;gap:10px;max-width:600px;margin:2px 0;padding:9px 12px 9px 10px;border:1px solid rgba(169,138,70,.55);border-left:3px solid #96372E;border-radius:3px 9px 9px 3px;background:linear-gradient(168deg,#F3EDDD,#E4D9BF);color:#2C221A;font-family:'Noto Serif SC','Songti SC',serif;line-height:1.5;box-shadow:inset 0 1px 0 rgba(255,252,242,.6),0 6px 16px -8px rgba(30,18,8,.55);cursor:pointer;user-select:none\"><span class=\"modian-slip-seal\" style=\"flex:none;width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 35% 30%,#B04A3E,#96372E 55%,#6D231C);color:#F6F0DE;font-size:14px;font-weight:700;box-shadow:0 0 0 2px rgba(246,240,222,.8),0 1px 3px rgba(0,0,0,.4)\">典</span><span style=\"flex:1;min-width:0;display:block\"><span class=\"modian-slip-label\" style=\"display:block;font-size:11px;letter-spacing:.22em;color:#8A7040\">已收入魔典</span><span class=\"modian-slip-title\" style=\"display:block;font-size:14px;font-weight:600;letter-spacing:.05em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis\">$1</span><span class=\"modian-slip-summary\" style=\"display:block;font-size:12.5px;color:#6E5E4C;white-space:nowrap;overflow:hidden;text-overflow:ellipsis\">$2</span></span><span class=\"modian-slip-go\" style=\"flex:none;font-size:11px;letter-spacing:.14em;color:#96372E;white-space:nowrap\">翻至最新 ›</span></div>";
  const tried = new Set();
  const restored = new Set();
  let debounce = null;
  let retry = null;
  let retryCount = 0;

  const THEME_KEY = 'modian_theme_v1';
  const theme = () => {
    try { return window.parent.localStorage.getItem(THEME_KEY) === 'night' ? 'night' : 'vellum'; } catch (e) { return 'vellum'; }
  };

  // 注入双主题 + 「看本楼」保底阅读器样式
  const oldSt = doc.getElementById('modian-slip-night');
  if (oldSt) oldSt.remove();
  {
    const st = doc.createElement('style');
    st.id = 'modian-slip-night';
    st.textContent = [
      '.modian-slip-peek{flex:none;padding:3px 9px;border-radius:999px;border:1px solid rgba(150,55,46,.42);background:rgba(255,252,244,.65);color:#96372E;font:600 11px/1.35 "Noto Serif SC",sans-serif;cursor:pointer;white-space:nowrap;transition:all .16s}',
      '.modian-slip-peek:hover,.modian-slip-peek.on{background:#96372E;border-color:#96372E;color:#fff8ee}',
      '.modian-slip-reader{max-width:680px;margin:6px 0 8px;padding:14px 18px;border:1px solid rgba(169,138,70,.5);border-left:3px solid #96372E;border-radius:4px 8px 8px 4px;background:linear-gradient(172deg,#F8F3E6,#EFE6D0);color:#2C221A;font-family:"Noto Serif SC","Songti SC",serif;font-size:14.5px;line-height:1.85;box-shadow:0 8px 22px -12px rgba(30,18,8,.55)}',
      '.modian-slip-reader-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:8px;margin-bottom:10px;border-bottom:1px dashed rgba(138,112,64,.35);font-size:12px;color:#8A7040}',
      '.modian-slip-reader p{margin:0 0 .85em;text-indent:2em;white-space:pre-wrap;word-break:break-word}',
      '.modian-slip-reader p:last-child{margin-bottom:0}',
      '.modian-slip[data-theme="night"]{background:linear-gradient(168deg,#211234,#0f0817)!important;border-color:rgba(233,201,140,.45)!important;border-left-color:#ff5e8a!important;color:#f4eee1!important;box-shadow:inset 0 1px 0 rgba(200,160,255,.12),0 8px 22px -10px rgba(0,0,0,.8),0 0 14px -6px rgba(180,120,255,.45)!important}',
      '.modian-slip[data-theme="night"] .modian-slip-seal{background:radial-gradient(circle at 38% 32%,#dcb8ff,#9a4dff 50%,#4a1c8a)!important;color:#f7ecff!important;box-shadow:0 0 0 2px rgba(233,201,140,.55),0 0 12px rgba(180,120,255,.55)!important}',
      '.modian-slip[data-theme="night"] .modian-slip-label{color:#e8c385!important}',
      '.modian-slip[data-theme="night"] .modian-slip-summary{color:#c9bdd6!important}',
      '.modian-slip[data-theme="night"] .modian-slip-go{color:#ff8fae!important}',
      '.modian-slip[data-theme="night"] .modian-slip-peek{background:rgba(180,120,255,.14)!important;border-color:rgba(233,201,140,.48)!important;color:#f4e3c1!important}',
      '.modian-slip[data-theme="night"] .modian-slip-peek:hover,.modian-slip[data-theme="night"] .modian-slip-peek.on{background:#9a4dff!important;border-color:#e8c385!important;color:#fff!important}',
      '.modian-slip-reader[data-theme="night"]{background:linear-gradient(172deg,#1c102d,#10081c)!important;border-color:rgba(233,201,140,.42)!important;border-left-color:#ff5e8a!important;color:#f2ecf8!important}',
      '.modian-slip-reader[data-theme="night"] .modian-slip-reader-hd{color:#e8c385!important;border-bottom-color:rgba(180,120,255,.28)!important}'
    ].join('\n');
    doc.head.appendChild(st);
  }

  const syncTheme = () => {
    const t = theme();
    for (const s of doc.querySelectorAll('#chat .modian-slip, #chat .modian-slip-reader')) s.dataset.theme = t;
  };
  const onStorage = (e) => { if (e.key === THEME_KEY) syncTheme(); };
  window.parent.addEventListener('storage', onStorage);

  const chatEl = () => doc.getElementById('chat');
  const isAiMes = (el) =>
    el && el.classList && el.classList.contains('mes') &&
    el.getAttribute('is_user') !== 'true' && el.getAttribute('is_system') !== 'true';

  function getRawMessage(id) {
    try { return String((getChatMessages(id)[0] || {}).message || ''); } catch (e) { return ''; }
  }

  function isNonEmptyAiId(id) {
    const raw = getRawMessage(id).trim();
    return raw.length > 0 && raw !== '...';
  }

  function hasLiveModian(mes) {
    if (!mes) return false;
    const text = mes.querySelector('.mes_text');
    if (!text || text.querySelector('.modian-slip')) return false;
    const ifr = text.querySelector('iframe');
    if (!ifr) return false;
    try {
      const h = ifr.getBoundingClientRect ? ifr.getBoundingClientRect().height : 0;
      if (h >= 120) return true;
      if (ifr.contentDocument && ifr.contentDocument.getElementById('tome')) return true;
    } catch (e) {
      return true;
    }
    return false;
  }

  function latestAiId() {
    const chat = chatEl();
    if (!chat) return null;
    for (let el = chat.lastElementChild; el; el = el.previousElementSibling) {
      if (!isAiMes(el)) continue;
      const id = Number(el.getAttribute('mesid'));
      if (Number.isFinite(id)) return id;
    }
    return null;
  }

  // 返回“应该被保留展开（不被收纳）”的那一层 AI 楼号：
  // 1) 优先取最新且已实际挂出魔典 iframe 的 AI 楼；
  // 2) 若最新 AI 楼正在生成/失败/空楼，则同时保住最新楼与上一层已有活魔典的楼层（绝不提前收掉用户正在看的上一楼！）
  function latestLiveModianId() {
    const chat = chatEl();
    if (!chat) return null;
    for (let el = chat.lastElementChild; el; el = el.previousElementSibling) {
      if (!isAiMes(el)) continue;
      const id = Number(el.getAttribute('mesid'));
      if (Number.isFinite(id) && hasLiveModian(el)) return id;
    }
    return null;
  }

  function latestValidAiId() {
    const chat = chatEl();
    if (!chat) return null;
    for (let el = chat.lastElementChild; el; el = el.previousElementSibling) {
      if (!isAiMes(el)) continue;
      const id = Number(el.getAttribute('mesid'));
      if (Number.isFinite(id) && isNonEmptyAiId(id)) return id;
    }
    return latestAiId();
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function extractReadableProse(raw) {
    let t = String(raw || '').replace(/\r\n?/g, '\n');
    // 剥思维链、注释与变量块
    t = t.replace(/<(think|thinking|think_nya|report_nya|build|judge_think|wave_plan|story_driver|acg_think|combat_driver|lore_search|ta_plan|tw_plan|recorder_thinking|blend|UpdateVariable|update|Analysis|JSONPatch|math|fiction_notice)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
    t = t.replace(/<!--(?:(?!-->)[\s\S])*?-->/g, '');
    t = t.replace(/<\/?(?:draft_mode|段落隔离|content|game|story_scene|start)\b[^>]*>/gi, '');
    const bodies = [...t.matchAll(/<\s*正文\s*>([\s\S]*?)<\/\s*正文\s*>/gi)].map(m => m[1].trim()).filter(Boolean);
    let body = bodies.length ? bodies.join('\n\n') : t;
    body = body
      .replace(/<\s*\/?\s*(?:正文|心语|大陆见闻|战况|平行线|StatusPlaceHolderImpl)\b[^>]*>/gi, '')
      .replace(/<(?:options|choices|wave_options|selection|魔物生成|获得物品|获取任务|技能生成|较量面板|状态栏)\b[^>]*>[\s\S]*?(?:<\/(?:options|choices|wave_options|selection|魔物生成|获得物品|获取任务|技能生成|较量面板|状态栏)\s*>|$)/gi, '')
      .replace(/<[^>]{1,80}>/g, '')
      .trim();
    return body || t.trim() || '（本楼暂无可读正文内容）';
  }

  function floorInfo(id) {
    const raw = getRawMessage(id);
    const cleaned = raw.replace(/<!--(?:(?!-->)[\s\S])*?-->\n?/g, '');
    const m = cleaned.match(/([^\n<>]{1,40})\s*<\s*正文\s*>\s*([^\n<>]{1,90})/);
    if (m) return { title: m[1].trim(), summary: m[2].trim() };
    const prose = extractReadableProse(raw).replace(/\s+/g, ' ').trim();
    return { title: id === 0 ? '封面 · 扉页' : `第 ${id} 楼正文`, summary: prose.slice(0, 72) };
  }

  function decorate(slip, id) {
    slip.dataset.theme = theme();
    if (slip.dataset.modianReady === '1') return;
    slip.dataset.modianReady = '1';
    slip.dataset.mesid = String(id);
    const label = slip.querySelector('.modian-slip-label');
    const title = slip.querySelector('.modian-slip-title');
    const summary = slip.querySelector('.modian-slip-summary');
    const info = (!title || !title.textContent.trim() || !summary || !summary.textContent.trim()) ? floorInfo(id) : null;
    if (label) label.textContent = `第 ${id} 楼 · 已收入魔典`;
    if (title && !title.textContent.trim()) title.textContent = (info && info.title) || (id === 0 ? '封面 · 扉页' : '无题之页');
    if (summary && !summary.textContent.trim()) summary.textContent = (info && info.summary) || '点「看本楼」或翻至最新在魔典目录翻阅';
    if (!slip.querySelector('.modian-slip-peek')) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'modian-slip-peek';
      btn.dataset.peekId = String(id);
      btn.textContent = '看本楼';
      btn.title = '原地展开/收起本楼正文（最新楼失败或重生成期间也可随时翻看）';
      const goEl = slip.querySelector('.modian-slip-go');
      if (goEl) slip.insertBefore(btn, goEl);
      else slip.appendChild(btn);
    }
  }

  function toggleInlineReader(slip, id) {
    const mes = slip.closest('.mes[mesid]');
    const textBox = mes && mes.querySelector('.mes_text');
    if (!textBox) return;
    const exist = textBox.querySelector(`.modian-slip-reader[data-reader-id="${id}"]`);
    const btn = slip.querySelector('.modian-slip-peek');
    if (exist) {
      exist.remove();
      if (btn) { btn.classList.remove('on'); btn.textContent = '看本楼'; }
      return;
    }
    const prose = extractReadableProse(getRawMessage(id));
    const paras = prose.split(/\n{2,}|(?<=\S)\n(?=\S)/).map(s => s.trim()).filter(Boolean);
    const box = doc.createElement('div');
    box.className = 'modian-slip-reader';
    box.dataset.readerId = String(id);
    box.dataset.theme = theme();
    box.innerHTML =
      `<div class="modian-slip-reader-hd"><span>第 ${id} 楼 · 原文直读（魔典暂不可用或查阅旧楼时保底）</span><button type="button" class="modian-slip-peek on" data-reader-close="${id}">收起</button></div>` +
      paras.map(p => `<p>${esc(p)}</p>`).join('');
    slip.insertAdjacentElement('afterend', box);
    if (btn) { btn.classList.add('on'); btn.textContent = '收起'; }
  }

  function domCollapse(mes, id) {
    const text = mes.querySelector('.mes_text');
    if (!text) return;
    restored.delete(id); // 允许以后删掉新楼时再次把本楼恢复成魔典！
    const { title, summary } = floorInfo(id);
    text.innerHTML = TEMPLATE.replace('$1', () => esc(title)).replace('$2', () => esc(summary));
    const slip = text.querySelector('.modian-slip');
    if (slip) {
      slip.dataset.modianDom = '1';
      decorate(slip, id);
    }
  }

  let mode = 'unknown';
  function detectMode(chat) {
    if (mode === 'unknown' && chat.querySelector('.mes_text .modian-slip:not([data-modian-dom="1"])')) mode = 'regex';
  }

  function isBusy(mes) {
    for (const f of mes.querySelectorAll('iframe')) {
      try { if (f.contentWindow && f.contentWindow.__modianFullscreen === true) return true; } catch (e) {}
    }
    return false;
  }

  function needsCollapse(mes) {
    const text = mes.querySelector('.mes_text');
    if (!text || text.querySelector('.modian-slip')) return false;
    return !!text.querySelector('iframe') || text.textContent.includes('魔典原型.inline');
  }

  async function collapse(mes, id) {
    restored.delete(id);
    if (mode !== 'dom' && !tried.has(id)) {
      tried.add(id);
      try {
        await setChatMessages([{ message_id: id }], { refresh: 'affected' });
      } catch (e) {}
      const fresh = doc.querySelector(`#chat .mes[mesid="${id}"]`);
      if (fresh && !needsCollapse(fresh)) {
        if (fresh.querySelector('.mes_text .modian-slip')) mode = 'regex';
        return;
      }
      mode = 'dom';
      if (fresh) mes = fresh;
    }
    domCollapse(mes, id);
  }

  async function run() {
    const chat = chatEl();
    if (!chat) return;
    detectMode(chat);
    const latest = latestAiId();
    const latestValid = latestValidAiId();
    const latestMes = latest !== null ? chat.querySelector(`.mes[mesid="${latest}"]`) : null;
    const latestReady = hasLiveModian(latestMes);
    // ★ 核心防失联守卫：当最新 AI 楼尚未挂出有效魔典（正在生成/空楼/生成失败）时，
    //   把当前最新一个“活着的魔典楼层”一并加入保护白名单，严禁提前收掉它！
    const keepIds = new Set();
    if (latest !== null) keepIds.add(latest);
    if (latestValid !== null) keepIds.add(latestValid);
    if (!latestReady) {
      const liveId = latestLiveModianId();
      if (liveId !== null) keepIds.add(liveId);
    }

    let busy = false;
    for (const mes of Array.from(chat.children)) {
      if (!isAiMes(mes)) continue;
      const id = Number(mes.getAttribute('mesid'));
      if (!Number.isFinite(id) || keepIds.has(id) || !needsCollapse(mes)) continue;
      if (isBusy(mes)) { busy = true; continue; }
      await collapse(mes, id);
    }

    for (const slip of chat.querySelectorAll('.modian-slip:not([data-modian-ready="1"])')) {
      const mes = slip.closest('.mes[mesid]');
      if (mes) decorate(slip, Number(mes.getAttribute('mesid')));
    }
    syncTheme();

    // 删掉最新失败楼后，若最新的有效 AI 楼正处于折叠态，立即自动恢复成完整魔典！
    const restoreId = latestValid !== null ? latestValid : latest;
    if (restoreId !== null && !restored.has(restoreId)) {
      const mes = chat.querySelector(`.mes[mesid="${restoreId}"]`);
      if (mes && mes.querySelector('.mes_text .modian-slip')) {
        restored.add(restoreId);
        tried.delete(restoreId);
        try { await setChatMessages([{ message_id: restoreId }], { refresh: 'affected' }); } catch (e) {}
      }
    }

    clearTimeout(retry);
    // 若最新楼正等待 iframe 渲染完毕，轻量复检几次，等新魔典真正就绪后再收掉上一楼
    if (busy || (latest !== null && !latestReady && isNonEmptyAiId(latest) && retryCount < 6)) {
      retryCount++;
      retry = setTimeout(schedule, 1500);
    } else {
      retryCount = 0;
    }
  }

  function schedule() {
    clearTimeout(debounce);
    debounce = setTimeout(() => { run().catch((e) => console.warn('[魔典·旧楼收纳] 收纳失败', e)); }, 280);
  }

  function onClick(ev) {
    const closeBtn = ev.target && ev.target.closest && ev.target.closest('[data-reader-close]');
    if (closeBtn) {
      ev.stopPropagation();
      const cid = Number(closeBtn.getAttribute('data-reader-close'));
      const mes = closeBtn.closest('.mes[mesid]');
      const slip = mes && mes.querySelector('.modian-slip');
      if (slip) toggleInlineReader(slip, cid);
      return;
    }
    const peekBtn = ev.target && ev.target.closest && ev.target.closest('.modian-slip-peek');
    if (peekBtn) {
      ev.stopPropagation();
      const slip = peekBtn.closest('.modian-slip');
      const id = Number(peekBtn.getAttribute('data-peek-id') || (slip && slip.dataset.mesid));
      if (slip && Number.isFinite(id)) toggleInlineReader(slip, id);
      return;
    }
    const slip = ev.target && ev.target.closest && ev.target.closest('.modian-slip');
    if (!slip) return;
    const mes = slip.closest('.mes[mesid]');
    const myId = Number(slip.dataset.mesid || (mes && mes.getAttribute('mesid')));
    const liveId = latestLiveModianId();
    const target = liveId !== null && doc.querySelector(`#chat .mes[mesid="${liveId}"]`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    // 最新楼失败/正在重生成/无可用魔典时：不空跳，直接原地展开本楼原文并尝试唤醒最新有效楼！
    if (Number.isFinite(myId)) toggleInlineReader(slip, myId);
    restored.clear();
    schedule();
  }
  doc.addEventListener('click', onClick);

  const names = [
    'CHARACTER_MESSAGE_RENDERED',
    'MESSAGE_RECEIVED',
    'MESSAGE_SWIPED',
    'MESSAGE_DELETED',
    'MESSAGE_UPDATED',
    'MORE_MESSAGES_LOADED',
    'GENERATION_STOPPED',
    'GENERATION_ENDED'
  ];
  for (const key of names) {
    if (tavern_events[key]) eventOn(tavern_events[key], () => { retryCount = 0; schedule(); });
  }
  eventOn(tavern_events.CHAT_CHANGED, () => { tried.clear(); restored.clear(); retryCount = 0; schedule(); });

  $(window).on('pagehide', () => {
    doc.removeEventListener('click', onClick);
    window.parent.removeEventListener('storage', onStorage);
    clearTimeout(debounce);
    clearTimeout(retry);
  });

  schedule();
  console.info('[魔典·旧楼收纳] v504 防失联加固版已启动');
});
