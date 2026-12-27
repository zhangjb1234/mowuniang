/* [修改 94 · UI v1227f] 魔典-行动笺（三模式发令台：扮演静默挂起 / 批量排程 / 直发）
 * 设计目标：
 *  1. 扮演模式（默认）：点选行囊使用/换装、羁绊邀约/传讯、委托聚焦、舆图挂起行程，仅静默写入当前聊天变量 mge_rp_queue_v1，
 *     绝不碰输入框、不抢玩家发送权；由卡内 0-Token 条件条目 [ejs]扮演行动同步器 在玩家发出自由 RP 时自然融入，AI 回复落地后由后台守护自动核销；
 *  2. 批量排程模式：可连点多项意图攒进本轮行动笺，最后一键「并入呈函」或「统一下达」；
 *  3. 直发模式：点选即刻代笔寄出；
 *  4. 零浮动遮挡、绝不在 body 下新增直接 div（严守 智绘姬 st-chatu8 DOM 扫描链路），全挂载于既有呈函栏与插页内部。
 * 对外：window.__mdxAct */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.__mdxAct) return;

  const MODE_LS_KEY = 'mge_act_mode_v1';
  const QUEUE_LS_PREFIX = 'mge_act_q_v1_';
  const CHAT_VAR_KEY = 'mge_rp_queue_v1';
  const MAX_ITEMS = 8;

  const MODES = {
    rp:      { id: 'rp',      short: '扮演 · 静默', tip: '扮演模式：点击行动仅静默挂入本轮聊天变量，不碰输入框，由你自由书写 RP 一并融入' },
    batch:   { id: 'batch',   short: '批量 · 排程', tip: '批量排程：可连点多项行动攒进清单，最后一键并入呈函统一下达' },
    instant: { id: 'instant', short: '直发',       tip: '直发模式：点击行动立即代笔发送给 AI' },
  };
  const MODE_ORDER = ['rp', 'batch', 'instant'];

  const KIND_TAG = {
    wear:   '换装',
    item:   '物品',
    travel: '行程',
    bond:   '羁绊',
    quest:  '委托',
    rest:   '整备',
  };

  /* ---------- 宿主桥接 ---------- */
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
  function toast(msg, kind) {
    try { if (typeof notify === 'function') { notify(msg, kind || 'gild'); return; } } catch (e) {}
    console.info('[魔典·行动笺]', msg);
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
  function getLastMsgId() {
    try {
      const fn = hostFn('getLastMessageId');
      if (fn) {
        const n = fn();
        if (Number.isFinite(n)) return n;
      }
    } catch (e) {}
    return -1;
  }

  /* ---------- 状态读写（chat 变量为主，localStorage 为镜像） ---------- */
  let mode = 'rp';
  try {
    const saved = localStorage.getItem(MODE_LS_KEY);
    if (saved && MODES[saved]) mode = saved;
  } catch (e) {}

  let items = [];

  function lsKey() { return QUEUE_LS_PREFIX + getChatId(); }

  function loadItemsFromHost() {
    let loaded = null;
    try {
      const gv = hostFn('getVariables');
      if (gv) {
        const cv = gv({ type: 'chat' }) || {};
        const q = cv[CHAT_VAR_KEY];
        if (q && typeof q === 'object' && Array.isArray(q.items)) {
          loaded = q.items.filter(x => x && x.id && x.label).slice(0, MAX_ITEMS);
        }
      }
    } catch (e) {}
    if (loaded === null) {
      try {
        const raw = localStorage.getItem(lsKey());
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) loaded = parsed.filter(x => x && x.id && x.label).slice(0, MAX_ITEMS);
        }
      } catch (e) {}
    }
    items = loaded || [];
    return items;
  }

  async function persistItems(dispatchedFlag) {
    try { localStorage.setItem(lsKey(), JSON.stringify(items)); } catch (e) {}
    const payload = {
      v: 1,
      mode: mode,
      items: items.map(x => ({
        id: x.id,
        kind: x.kind,
        tag: KIND_TAG[x.kind] || '行动',
        label: x.label,
        prompt: x.prompt,
      })),
      dispatched: Boolean(dispatchedFlag),
      queuedAtMsgId: getLastMsgId(),
      updatedAt: Date.now(),
    };
    try {
      const uv = hostFn('updateVariablesWith');
      if (uv) {
        await uv(v => { v = v || {}; v[CHAT_VAR_KEY] = payload; return v; }, { type: 'chat' });
        return;
      }
      const ins = hostFn('insertOrAssignVariables');
      if (ins) {
        await ins({ [CHAT_VAR_KEY]: payload }, { type: 'chat' });
      }
    } catch (e) {}
  }

  function setMode(next) {
    if (!MODES[next]) return;
    mode = next;
    try { localStorage.setItem(MODE_LS_KEY, mode); } catch (e) {}
    persistItems(false);
    refreshAll();
    toast(`行动发令已切至【${MODES[mode].short}】`, 'gild');
  }

  function cycleMode() {
    const idx = (MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length;
    setMode(MODE_ORDER[idx]);
  }

  function makeId(kind, label) {
    return `${String(kind || 'act')}:${String(label || '').trim()}`;
  }

  function hasItem(kind, label) {
    const id = makeId(kind, label);
    return items.some(x => x.id === id);
  }

  async function enqueue(entry) {
    if (!entry || !entry.label) return;
    const kind = String(entry.kind || 'rest');
    const label = String(entry.label).trim();
    const prompt = String(entry.prompt || label).trim();
    const id = makeId(kind, label);

    if (mode === 'instant') {
      if (typeof closeInsert === 'function') closeInsert();
      if (typeof tavernSend === 'function') {
        await tavernSend(prompt);
      } else if (typeof enterDraft === 'function') {
        enterDraft(prompt);
      }
      return;
    }

    const existIdx = items.findIndex(x => x.id === id);
    if (existIdx >= 0) {
      items.splice(existIdx, 1);
      await persistItems(false);
      refreshAll();
      toast(`已撤销挂起「${label}」`, 'gild');
      return;
    }

    if (items.length >= MAX_ITEMS) {
      toast(`单轮行动笺最多挂起 ${MAX_ITEMS} 项，请先清理或下达。`, 'warn');
      return;
    }

    items.push({ id, kind, label, prompt });
    await persistItems(false);
    refreshAll();
    if (mode === 'rp') {
      toast(`已静默挂起【${KIND_TAG[kind] || '行动'}】${label} · 随下轮自由 RP 自动生效`, 'gild');
    } else {
      toast(`已记入批量行动笺（共 ${items.length} 项）`, 'gild');
    }
  }

  async function remove(id) {
    const idx = items.findIndex(x => x.id === id);
    if (idx < 0) return;
    items.splice(idx, 1);
    await persistItems(false);
    refreshAll();
  }

  async function clear() {
    if (!items.length) return;
    items = [];
    await persistItems(false);
    refreshAll();
    toast('本轮行动笺已清空。', 'gild');
  }

  function composeBatchText() {
    return items.map(x => x.prompt).filter(Boolean).join('\n');
  }

  async function flushBatchToLetter(autoSend) {
    if (!items.length) {
      toast('行动笺为空。', 'warn');
      return;
    }
    const text = composeBatchText();
    items = [];
    await persistItems(false);
    refreshAll();
    if (autoSend && typeof tavernSend === 'function') {
      if (typeof closeInsert === 'function') closeInsert();
      const base = (typeof letBody !== 'undefined' && letBody && letBody.value.trim()) ? (letBody.value.trim() + '\n' + text) : text;
      await tavernSend(base);
      return;
    }
    if (typeof letBody !== 'undefined' && letBody) {
      const base = letBody.value.replace(/\s+$/, '');
      letBody.value = base ? (base + '\n' + text) : text;
      if (typeof updLetterCount === 'function') updLetterCount();
      if (typeof syncInlineComposer === 'function') syncInlineComposer();
      toast('已将行动笺并入呈函，可补充文字后寄出。', 'gild');
    }
  }

  async function markDispatchedOnSend() {
    if (mode === 'rp' && items.length > 0) {
      await persistItems(true);
    }
  }

  /* ---------- 星标关注羁绊（联动动态变量投影，锁定全量档案） ---------- */
  async function toggleBondFocus(bondName) {
    const name = String(bondName || '').trim();
    if (!name) return;
    const mvu = hostObj('Mvu');
    if (mvu && typeof mvu.getMvuData === 'function' && typeof mvu.replaceMvuData === 'function') {
      try {
        const wrapper = mvu.getMvuData({ type: 'message', message_id: 'latest' });
        const sd = wrapper && wrapper.stat_data;
        if (sd && sd.羁绊 && sd.羁绊[name]) {
          const next = !Boolean(sd.羁绊[name].关注);
          sd.羁绊[name].关注 = next;
          await mvu.replaceMvuData(wrapper, { type: 'message', message_id: 'latest' });
          toast(next ? `已星标关注「${name}」· 离场时也将保留完整变量档案` : `已取消「${name}」星标关注`, 'gild');
          if (typeof openInsert === 'function' && typeof insertOpen !== 'undefined' && insertOpen === 'vincula') {
            openInsert('vincula');
          }
          return;
        }
      } catch (e) {}
    }
    await enqueue({
      kind: 'bond',
      label: `关注「${name}」近况`,
      prompt: `留心打听或记挂【${name}】近期的动向与消息。`,
    });
  }

  /* ---------- 视图渲染 ---------- */
  function renderBarHtml(compact) {
    const m = MODES[mode] || MODES.rp;
    const pills = MODE_ORDER.map(k => {
      const it = MODES[k];
      return `<button type="button" class="mdx-act-mode${mode === k ? ' on' : ''}" data-act-mode="${k}" title="${esc(it.tip)}">${esc(it.short)}</button>`;
    }).join('');
    const chipsHtml = items.length ? `
      <div class="mdx-act-chips">
        ${items.map(x => `<span class="mdx-act-chip"><b>${esc(KIND_TAG[x.kind] || '行动')}</b><span>${esc(x.label)}</span><button type="button" class="mdx-act-x" data-act-del="${esc(x.id)}" aria-label="移除">×</button></span>`).join('')}
      </div>
      <div class="mdx-act-ops">
        <span class="mdx-act-note">${mode === 'rp' ? '静默挂起中 · 发出任意自由 RP 自动融入并在回复后核销' : '批量暂存中 · 可继续勾选或一次下达'}</span>
        ${mode === 'batch' ? `<button type="button" class="mdx-act-btn" data-act-merge>并入呈函</button><button type="button" class="mdx-act-btn pri" data-act-send>统一下达</button>` : ''}
        <button type="button" class="mdx-act-btn" data-act-clear>清空</button>
      </div>` : '';
    return `
      <div class="mdx-act-bar${compact ? ' compact' : ''}${items.length ? ' has-items' : ''}" data-mdx-act-bar>
        <div class="mdx-act-row">
          <span class="mdx-act-lbl">行动发令${items.length ? ` <em>${items.length}</em>` : ''}</span>
          <span class="mdx-act-modes" role="group" aria-label="行动发令模式">${pills}</span>
        </div>
        ${chipsHtml}
      </div>`;
  }

  function syncActiveActionButtons() {
    document.querySelectorAll('[data-act-enq]').forEach(btn => {
      const k = btn.getAttribute('data-act-kind') || 'rest';
      const lb = btn.getAttribute('data-act-label') || '';
      btn.classList.toggle('armed', hasItem(k, lb));
    });
  }

  function refreshAll() {
    document.querySelectorAll('[data-mdx-act-slot]').forEach(slot => {
      const compact = slot.getAttribute('data-mdx-act-slot') === 'compact';
      slot.innerHTML = renderBarHtml(compact);
    });
    syncActiveActionButtons();
  }

  /* ---------- 全局事件委托（单次绑定，零重复监听） ---------- */
  function bindGlobalDelegation() {
    document.addEventListener('click', (e) => {
      const target = e.target;
      if (!target || !target.closest) return;

      const modeBtn = target.closest('[data-act-mode]');
      if (modeBtn) {
        setMode(modeBtn.getAttribute('data-act-mode'));
        return;
      }
      const delBtn = target.closest('[data-act-del]');
      if (delBtn) {
        remove(delBtn.getAttribute('data-act-del'));
        return;
      }
      if (target.closest('[data-act-clear]')) {
        clear();
        return;
      }
      if (target.closest('[data-act-merge]')) {
        flushBatchToLetter(false);
        return;
      }
      if (target.closest('[data-act-send]')) {
        flushBatchToLetter(true);
        return;
      }
      const starBtn = target.closest('[data-bond-star]');
      if (starBtn) {
        toggleBondFocus(starBtn.getAttribute('data-bond-star'));
        return;
      }
      const wearGo = target.closest('[data-act-custom-wear]');
      if (wearGo) {
        const box = wearGo.closest('.mdx-wear-box');
        const inp = box && box.querySelector('input');
        const val = inp ? inp.value.trim() : '';
        if (!val) { toast('请先填写想更换的衣着或装扮。', 'warn'); return; }
        enqueue({ kind: 'wear', label: `换装：${val}`, prompt: `换上一身【${val}】的装扮。` });
        if (inp) inp.value = '';
        return;
      }
      const enqBtn = target.closest('[data-act-enq]');
      if (enqBtn) {
        if (enqBtn.disabled) return;
        enqueue({
          kind: enqBtn.getAttribute('data-act-kind') || 'rest',
          label: enqBtn.getAttribute('data-act-label') || '',
          prompt: enqBtn.getAttribute('data-act-prompt') || '',
        });
      }
    });

    // 监听后台守护核销通知 & 切聊通知
    const onQueueSync = () => { loadItemsFromHost(); refreshAll(); };
    window.addEventListener('mge-rp-queue-updated', onQueueSync);
    try {
      if (window.parent && window.parent !== window) {
        window.parent.addEventListener('mge-rp-queue-updated', onQueueSync);
      }
    } catch (e) {}
    try {
      const eOn = hostFn('eventOn');
      const te = hostObj('tavern_events');
      const mvu = hostObj('Mvu');
      if (eOn && te && te.CHAT_CHANGED) eOn(te.CHAT_CHANGED, onQueueSync);
      if (eOn && mvu && mvu.events && mvu.events.VARIABLE_UPDATE_ENDED) {
        eOn(mvu.events.VARIABLE_UPDATE_ENDED, () => setTimeout(onQueueSync, 180));
      }
    } catch (e) {}
  }

  /* ---------- 自包含样式（羊皮纸 + 夜间紫金双主题） ---------- */
  const CSS = `
.mdx-act-bar{margin:0 0 10px;padding:8px 11px;border-radius:7px;border:1px solid rgba(120,96,56,.34);background:rgba(246,240,224,.64);font-family:var(--font-sans)}
.mdx-act-bar.compact{margin:6px 0 8px;padding:6px 9px}
.mdx-act-row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px 8px}
.mdx-act-lbl{font-size:11px;font-weight:700;letter-spacing:.14em;color:var(--gilt-dim);display:inline-flex;align-items:center;gap:5px}
.mdx-act-lbl em{font-style:normal;display:inline-flex;align-items:center;justify-content:center;min-width:17px;height:17px;padding:0 5px;border-radius:999px;background:var(--cinnabar);color:#fff;font-size:10px;font-weight:700}
.mdx-act-modes{display:inline-flex;flex-wrap:wrap;gap:4px}
.mdx-act-mode{padding:2px 8px;border-radius:999px;border:1px solid rgba(120,96,56,.34);background:rgba(255,252,244,.52);color:var(--ink-soft);font-family:var(--font-sans);font-size:10.5px;cursor:pointer;transition:all .16s}
.mdx-act-mode:hover{border-color:var(--cinnabar);color:var(--cinnabar)}
.mdx-act-mode.on{background:var(--cinnabar);border-color:var(--cinnabar);color:#fff8ee;font-weight:600}
.mdx-act-chips{display:flex;flex-wrap:wrap;gap:5px;margin-top:7px}
.mdx-act-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:999px;border:1px solid rgba(150,55,46,.38);background:rgba(150,55,46,.08);font-size:11px;color:var(--ink)}
.mdx-act-chip b{font-size:10px;color:var(--cinnabar);font-weight:700}
.mdx-act-x{border:none;background:none;color:var(--ink-faint);cursor:pointer;padding:0 2px;font-size:13px;line-height:1}
.mdx-act-x:hover{color:var(--cinnabar)}
.mdx-act-ops{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-top:7px;padding-top:6px;border-top:1px dashed rgba(120,96,56,.26)}
.mdx-act-note{margin-right:auto;font-size:10.5px;color:var(--ink-faint)}
.mdx-act-btn{padding:2px 9px;border-radius:999px;border:1px solid rgba(120,96,56,.38);background:rgba(255,252,244,.5);color:var(--ink-soft);font-family:var(--font-sans);font-size:10.5px;cursor:pointer}
.mdx-act-btn:hover{border-color:var(--cinnabar);color:var(--cinnabar)}
.mdx-act-btn.pri{background:var(--cinnabar);border-color:var(--cinnabar);color:#fff8ee;font-weight:600}
.mdx-pacts{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px;padding-top:7px;border-top:1px dashed rgba(120,96,56,.22)}
.mdx-pact{display:inline-flex;align-items:center;gap:3px;padding:2px 9px;border-radius:999px;border:1px solid rgba(120,96,56,.36);background:rgba(255,252,244,.52);color:var(--ink-soft);font-family:var(--font-sans);font-size:11px;cursor:pointer;transition:all .16s}
.mdx-pact:hover{border-color:var(--cinnabar);color:var(--cinnabar);background:rgba(150,55,46,.07)}
.mdx-pact.armed{border-color:var(--cinnabar);background:rgba(150,55,46,.14);color:var(--cinnabar);font-weight:600}
.mdx-pact.star.on{border-color:#b45309;background:rgba(217,119,6,.14);color:#92400e;font-weight:600}
.mdx-wear-box{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:6px 0 10px;padding:7px 10px;border-radius:7px;border:1px solid rgba(120,96,56,.3);background:rgba(255,252,244,.48)}
.mdx-wear-box input{flex:1 1 150px;min-width:120px;padding:4px 8px;border-radius:6px;border:1px solid rgba(120,96,56,.34);background:rgba(255,253,247,.82);color:var(--ink);font-family:var(--font-serif);font-size:12.5px;outline:none}
.mdx-wear-box input:focus{border-color:var(--cinnabar)}
html[data-mdx-theme="night"] .mdx-act-bar{background:rgba(24,13,42,.74);border-color:rgba(180,120,255,.28)}
html[data-mdx-theme="night"] .mdx-act-lbl{color:var(--gilt)}
html[data-mdx-theme="night"] .mdx-act-mode,html[data-mdx-theme="night"] .mdx-act-btn,html[data-mdx-theme="night"] .mdx-pact{background:rgba(180,120,255,.08);border-color:rgba(180,120,255,.28);color:var(--ink-soft)}
html[data-mdx-theme="night"] .mdx-act-mode.on,html[data-mdx-theme="night"] .mdx-act-btn.pri{background:linear-gradient(135deg,#8b46e5,#b84a86);border-color:rgba(232,195,133,.65);color:#fff8ee}
html[data-mdx-theme="night"] .mdx-act-chip,html[data-mdx-theme="night"] .mdx-pact.armed{background:rgba(180,120,255,.18);border-color:rgba(232,195,133,.56);color:#f7e9d3}
html[data-mdx-theme="night"] .mdx-act-chip b{color:var(--gilt)}
html[data-mdx-theme="night"] .mdx-pact.star.on{border-color:rgba(232,195,133,.72);background:rgba(232,195,133,.16);color:#fde68a}
html[data-mdx-theme="night"] .mdx-wear-box{background:rgba(18,10,32,.66);border-color:rgba(180,120,255,.26)}
html[data-mdx-theme="night"] .mdx-wear-box input{background:rgba(7,4,14,.7);border-color:rgba(180,120,255,.3);color:var(--ink)}
`;

  function mountCss() {
    if (document.getElementById('mdx-act-css')) return;
    const st = document.createElement('style');
    st.id = 'mdx-act-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function boot() {
    mountCss();
    loadItemsFromHost();
    bindGlobalDelegation();
    refreshAll();
  }

  window.__mdxAct = {
    version: '1227f',
    MODES,
    KIND_TAG,
    getMode: () => mode,
    setMode,
    cycleMode,
    getItems: () => items.slice(),
    hasItem,
    enqueue,
    remove,
    clear,
    flushBatchToLetter,
    markDispatchedOnSend,
    toggleBondFocus,
    renderBarHtml,
    refreshAll,
    reload: () => { loadItemsFromHost(); refreshAll(); },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
