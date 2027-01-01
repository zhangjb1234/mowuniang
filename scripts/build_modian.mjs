#!/usr/bin/env node
/**
 * 魔典前端 · 第四期统一构建收口与 7 道自动化回归验收管线
 * Usage:
 *   node scripts/build_modian.mjs             # 完整构建 dist/魔典原型.inline.html 并执行全部 7 道验收门禁
 *   node scripts/build_modian.mjs --verify-only # 只执行 7 道只读验收门禁，不写盘
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const PROTO_DIR = path.join(REPO_ROOT, 'src', '魔典', '原型');
const HTML_PATH = path.join(PROTO_DIR, '魔典原型.html');
const DIST_PATH = path.join(PROTO_DIR, 'dist', '魔典原型.inline.html');

const VERIFY_ONLY = process.argv.includes('--verify-only');

const INLINE_MODULES = [
  'content-data.js',
  'world-data.js',
  'demo-floors.js',
  'dex-races.js',
  'ritual-data.js',
  '魔典-自定义住民.js',
  'ritual-v2.js',
  '魔典-装帧二.js',
  '魔典-掌中魔镜.js',
  '魔典-行动笺.js',
  '魔典-存档迁移.js',
  '魔典-七洲暗流.js'
];

const REQUIRED_DIST_CSS = [
  {
    anchor: '.bnd-item .rchip-row{padding:0 11px}',
    marker: '.bnd-item .rit-hint{padding:0 13px;margin:4px 0 6px}',
    css: '.bnd-item .rit-hint{padding:0 13px;margin:4px 0 6px}'
  },
  {
    anchor: '.bnd-item .rchip-row{padding:0 11px}',
    marker: '.mdx-alm-strip{',
    css: `.mdx-alm-strip{margin-top:7px;padding:7px 10px;border-radius:7px;border:1px solid rgba(180,140,70,.32);background:rgba(180,140,70,.08);font-size:11.5px;line-height:1.55}
.mdx-alm-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.mdx-alm-pill{display:inline-flex;align-items:center;gap:3px;padding:1px 7px;border-radius:999px;font-size:10.5px;font-weight:600;border:1px solid rgba(180,140,70,.4);background:rgba(180,140,70,.12)}
.mdx-alm-pill.live{border-color:rgba(196,69,54,.65);background:rgba(196,69,54,.16);color:#c44536}
[data-theme="dark"] .mdx-alm-pill.live,.theme-dark .mdx-alm-pill.live{color:#f87171;background:rgba(220,38,38,.2)}
.mdx-alm-sub{margin-top:3px;opacity:.92;font-size:11px}
.mdx-mc-alm{margin:6px 0 8px;padding:8px 10px;border-radius:8px;border:1px solid rgba(180,140,70,.34);background:rgba(180,140,70,.07);font-size:11.5px;line-height:1.55}
.mdx-mc-alm b{font-weight:700;margin-right:4px}
.mdx-mc-alm-fests{display:flex;flex-wrap:wrap;gap:5px;margin-top:5px}
.mdx-mc-fchip{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:10.5px;border:1px solid rgba(180,140,70,.38);background:rgba(180,140,70,.1)}
.mdx-mc-fchip.live{border-color:rgba(196,69,54,.7);background:rgba(196,69,54,.16);color:#b91c1c;font-weight:700}
[data-theme="dark"] .mdx-mc-fchip.live,.theme-dark .mdx-mc-fchip.live{color:#fca5a5;background:rgba(220,38,38,.22)}`
  },
  {
    anchor: '.note-slip.konata .ns-seal{background:var(--gilt);color:#4A3616;border-color:rgba(138,112,64,.6);transform:rotate(8deg)}',
    marker: '.note-slip.mie{',
    css: `.note-slip.mie{background:linear-gradient(172deg,rgba(244,240,248,.94),rgba(232,226,240,.82));border-left:3px solid #8A6FB0}
.note-slip.mie::after{content:'';position:absolute;top:0;right:0;border-style:solid;border-width:0 15px 15px 0;border-color:transparent rgba(214,204,228,.9) transparent transparent;opacity:.85}
.note-slip .ns-avatar.paw.mie{background:linear-gradient(168deg,#B59AD6,#7E62A6);font-size:16px;line-height:1}
.note-slip.mie .ns-seal{background:#8A6FB0;color:#F7F2FC;border-color:rgba(90,64,130,.6);transform:rotate(6deg)}
.para-clip .nc-body p{margin:0 0 .7em}
.para-clip .nc-body p:last-child{margin-bottom:0}
html[data-mdx-theme="night"] .note-slip.mie{border-left:3px solid #B59AD6}
html[data-mdx-theme="night"] .note-slip.mie::after{display:none}`
  },
  {
    anchor: '.note-slip.mie{',
    marker: '.mie-big{',
    css: `.mie-big{font-size:1.22em;font-weight:700;letter-spacing:.04em}
.mie-small{font-size:.84em;opacity:.82}
.mie-s{text-decoration:line-through;opacity:.76}`
  },
  {
    anchor: '.let-close{',
    marker: '.inline-letter{margin:14px 2% 10px;',
    css: `.let-head{cursor:grab;touch-action:none;user-select:none}
.letter.dragging .let-head{cursor:grabbing}
.letter.dragging{transition:none!important}
.let-sign{display:inline-flex;align-items:center;gap:6px}
.let-drag-hint{font-size:10px;letter-spacing:.08em;opacity:.68;font-weight:400}
.let-head-acts{display:flex;align-items:center;gap:6px}
.let-reset-pos{padding:2px 8px;border-radius:10px;border:1px solid rgba(120,96,56,.38);background:transparent;color:var(--ink-faint);font-family:var(--font-sans);font-size:10.5px;cursor:pointer;display:none}
.letter.dragged .let-reset-pos{display:inline-flex}
.let-reset-pos:hover{color:var(--cinnabar);border-color:var(--cinnabar)}
.inline-letter{margin:14px 2% 10px;padding:13px 16px 12px;border-radius:6px;border:1px solid rgba(120,96,56,.44);background:linear-gradient(170deg,rgba(246,241,229,.92),rgba(236,227,207,.88));box-shadow:0 6px 18px rgba(72,48,20,.12),inset 0 0 24px rgba(120,88,40,.06);box-sizing:border-box}
.il-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px 10px;padding-bottom:8px;margin-bottom:9px;border-bottom:1px dashed rgba(120,96,56,.28)}
.il-sign{font-family:var(--font-sans);font-size:11.5px;letter-spacing:.26em;color:var(--gilt-dim);font-weight:700;display:inline-flex;align-items:center;gap:6px}
.il-sign::before{content:'✦';font-size:10px;opacity:.85}
.il-hint{font-family:var(--font-sans);font-size:11px;letter-spacing:.04em;color:var(--ink-faint)}
.il-body{display:block;width:100%;min-height:78px;max-height:220px;box-sizing:border-box;padding:9px 11px;border:1px solid rgba(120,96,56,.34);border-radius:6px;background:rgba(255,252,244,.58);outline:none;resize:vertical;overflow-y:auto;font-family:var(--font-serif);font-size:14.5px;line-height:1.72;color:var(--ink);caret-color:var(--cinnabar);transition:border-color .2s,background .2s,box-shadow .2s}
.il-body:focus{border-color:var(--cinnabar);background:rgba(255,253,247,.84);box-shadow:0 0 0 2px rgba(150,55,46,.12)}
.il-body::placeholder{color:#A89980;font-size:13px}
.il-foot{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:8px;margin-top:10px}
.il-count{margin-right:auto;font-family:var(--font-sans);font-size:11px;letter-spacing:.1em;color:var(--ink-faint)}
.il-clear,.il-pop{display:inline-flex;align-items:center;justify-content:center;padding:5px 12px;border-radius:999px;border:1px solid rgba(120,96,56,.38);background:rgba(255,252,244,.38);color:var(--ink-soft);font-family:var(--font-sans);font-size:11.5px;letter-spacing:.08em;cursor:pointer;transition:all .18s}
.il-clear:hover,.il-pop:hover{color:var(--cinnabar);border-color:var(--cinnabar);background:rgba(150,55,46,.07)}
.il-send{padding:7px 18px;font-size:13.5px;letter-spacing:.2em}
.choice-slip.picked{border-color:var(--cinnabar)!important;box-shadow:0 0 0 1px rgba(150,55,46,.32),0 6px 14px rgba(96,66,28,.16)}
.choice-slip.picked::before{background:#16a34a!important;box-shadow:0 0 0 2px rgba(22,163,74,.25)}
.choice-slip.picked .cs-tag{color:var(--cinnabar);border-color:rgba(150,55,46,.55)}
@media (max-width:600px){.inline-letter{margin:12px 0 8px;padding:11px 12px 10px}.il-head{padding-bottom:6px;margin-bottom:7px}.il-hint{font-size:10.5px}}
@media (hover:none){.il-send{min-height:40px;padding:7px 20px}.il-clear,.il-pop{min-height:34px;padding:5px 13px}}`
  },
  {
    anchor: '/* ── 书签 / 翻页把手 / 全屏钮：紫皮鎏金 + 激活光晕 ── */',
    marker: 'html[data-mdx-theme="night"] .inline-letter{',
    css: `html[data-mdx-theme="night"] #page-base .choice-slip.picked{border-color:rgba(232,195,133,.82) !important;background:linear-gradient(160deg,rgba(122,63,209,.28),rgba(255,94,138,.14)) !important;box-shadow:0 0 0 1px rgba(232,195,133,.4),0 8px 22px -6px rgba(122,63,209,.55) !important}
html[data-mdx-theme="night"] #page-base .choice-slip.picked::before{background:radial-gradient(circle at 35% 30%,#ffe7a8,#e8b85a 58%,#b37422) !important;box-shadow:0 0 0 2px rgba(5,2,9,.85),0 0 10px rgba(232,195,133,.75) !important}
html[data-mdx-theme="night"] .inline-letter{background:linear-gradient(168deg,rgba(32,18,54,.84),rgba(14,8,26,.92));border-color:var(--nt-hair-strong);box-shadow:var(--nt-shadow)}
html[data-mdx-theme="night"] .il-head{border-bottom-color:var(--nt-hair)}
html[data-mdx-theme="night"] .il-sign{color:var(--gilt)}
html[data-mdx-theme="night"] .il-sign::before{color:var(--nt-violet)}
html[data-mdx-theme="night"] .il-hint{color:var(--ink-faint)}
html[data-mdx-theme="night"] .il-body{background:rgba(7,4,14,.62);border-color:rgba(180,120,255,.24);color:var(--ink);caret-color:var(--gilt)}
html[data-mdx-theme="night"] .il-body::placeholder{color:rgba(196,178,224,.48)}
html[data-mdx-theme="night"] .il-body:focus{border-color:rgba(232,195,133,.64);background:rgba(11,6,22,.82);box-shadow:0 0 0 2px rgba(180,120,255,.18)}
html[data-mdx-theme="night"] .il-clear,html[data-mdx-theme="night"] .il-pop,html[data-mdx-theme="night"] .let-reset-pos{border-color:var(--nt-hair-strong);background:rgba(180,120,255,.07);color:var(--ink-soft)}
html[data-mdx-theme="night"] .il-clear:hover,html[data-mdx-theme="night"] .il-pop:hover,html[data-mdx-theme="night"] .let-reset-pos:hover{color:var(--gilt-hi);border-color:var(--gilt);background:rgba(232,195,133,.12)}`
  },
  {
    anchor: 'html[data-mdx-theme="night"] .m-fold{',
    marker: '.mdx-draw-card{margin:14px auto;',
    css: `.mdx-draw-card{margin:14px auto;padding:10px 13px;border:1px solid rgba(138,112,64,.44);border-radius:7px;background:rgba(246,242,231,.62);box-shadow:inset 0 1px 0 rgba(255,255,255,.55)}
.mdx-draw-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px}
.mdx-draw-title{font-size:12.5px;font-weight:700;letter-spacing:.1em;color:var(--cinnabar)}
.mdx-draw-badge{font-size:10.5px;padding:1px 7px;border-radius:9px;border:1px solid rgba(138,112,64,.45);color:var(--ink-faint);letter-spacing:.04em}
.mdx-draw-acts{display:flex;align-items:center;gap:6px;margin-left:auto}
.mdx-draw-btn{padding:4px 11px;border-radius:5px;border:1px solid var(--cinnabar);background:rgba(150,55,46,.12);color:var(--cinnabar);font:inherit;font-size:12px;font-weight:600;letter-spacing:.05em;cursor:pointer;transition:background-color .16s,opacity .16s}
.mdx-draw-btn:hover:not(:disabled){background:rgba(150,55,46,.22)}
.mdx-draw-btn:disabled{opacity:.55;cursor:wait}
.mdx-draw-btn.sec{border-color:rgba(120,96,56,.45);background:rgba(255,253,246,.45);color:var(--ink-soft);font-weight:400}
.mdx-draw-btn.sec:hover:not(:disabled){background:rgba(201,174,109,.18)}
.mdx-draw-status{margin-top:6px;font-size:11.5px;color:var(--lapis-hi);letter-spacing:.03em;display:none}
.mdx-draw-status.show{display:block}
.mdx-draw-status.err{color:var(--cinnabar)}
.mdx-draw-res{margin-top:8px;display:none}
.mdx-draw-res.show{display:block}
.mdx-draw-res img,.mdx-draw-res video,.mdx-img-fig img{display:block;max-width:100%;max-height:640px;margin:0 auto;border-radius:5px;object-fit:contain;box-shadow:0 4px 16px rgba(32,20,8,.22);cursor:zoom-in}
.mdx-draw-prompt{margin-top:7px;font-size:11.5px;color:var(--ink-faint)}
.mdx-draw-prompt>summary{cursor:pointer;user-select:none;letter-spacing:.04em}
.mdx-draw-prompt>pre{margin:6px 0 0;padding:7px 9px;border-radius:4px;background:rgba(120,96,56,.08);white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,Consolas,monospace;font-size:11px;line-height:1.5;color:var(--ink-soft);max-height:180px;overflow:auto}
.mdx-img-fig{margin:14px auto;text-align:center}
.mdx-img-fig figcaption{margin-top:5px;font-size:11.5px;color:var(--ink-faint);letter-spacing:.04em}
.mdx-extra-media{margin:14px 0}
.mdx-chatu8-slot{margin:12px auto;text-align:center;line-height:1.5}
.mdx-chatu8-slot img,.mdx-chatu8-slot video{max-width:100%;border-radius:6px}
.mdx-lightbox{position:fixed;inset:0;z-index:100020;background:rgba(8,5,14,.88);display:flex;align-items:center;justify-content:center;padding:18px;cursor:zoom-out;backdrop-filter:blur(4px)}
.mdx-lightbox img{max-width:96vw;max-height:92vh;border-radius:6px;box-shadow:0 10px 40px rgba(0,0,0,.65);object-fit:contain}
html[data-mdx-theme="night"] .mdx-draw-card{background:var(--nt-card);border-color:var(--nt-hair);box-shadow:var(--nt-shadow)}
html[data-mdx-theme="night"] .mdx-draw-title{color:var(--gilt-hi)}
html[data-mdx-theme="night"] .mdx-draw-badge{border-color:var(--nt-hair-strong);color:var(--ink-faint)}
html[data-mdx-theme="night"] .mdx-draw-btn{border-color:var(--gilt);background:rgba(201,174,109,.15);color:var(--gilt-hi)}
html[data-mdx-theme="night"] .mdx-draw-btn:hover:not(:disabled){background:rgba(201,174,109,.28)}
html[data-mdx-theme="night"] .mdx-draw-btn.sec{border-color:var(--nt-hair-strong);background:rgba(7,4,12,.55);color:var(--ink-soft)}
html[data-mdx-theme="night"] .mdx-draw-status{color:var(--nt-violet)}
html[data-mdx-theme="night"] .mdx-draw-status.err{color:var(--nt-rose)}
html[data-mdx-theme="night"] .mdx-draw-prompt>pre{background:rgba(7,4,12,.58);color:var(--ink-soft)}`
  },
  {
    anchor: '.note-slip.mie{',
    marker: '.note-slip.fox{',
    css: `.note-slip.fox{background:linear-gradient(172deg,rgba(250,242,232,.94),rgba(242,228,210,.84));border-left:3px solid #C86428}
.note-slip.fox::after{content:'';position:absolute;top:0;right:0;border-style:solid;border-width:0 15px 15px 0;border-color:transparent rgba(230,204,174,.9) transparent transparent;opacity:.85}
.note-slip .ns-avatar.paw.fox{background:linear-gradient(168deg,#E28A48,#B34E1B);font-size:16px;line-height:1}
.note-slip.fox .ns-seal{background:#C86428;color:#FFF7EE;border-color:rgba(148,66,22,.6);transform:rotate(-6deg)}`
  },
  {
    anchor: '.note-slip.mie{',
    marker: '.ls-bi{',
    css: `.ls-bi{display:inline-flex;flex-direction:column;align-items:flex-start;vertical-align:middle;text-indent:0;line-height:1.38;margin:2px 4px;padding:3px 9px;border-radius:5px;border:1px solid rgba(138,112,64,.32);background:rgba(169,138,70,.08)}
.ls-bi-o{display:block;font-size:.96em;color:var(--ink)}
.ls-bi-t{display:block;font-size:.78em;color:var(--ink-faint);font-style:italic;letter-spacing:.02em;margin-top:1px}
html[data-mdx-theme="night"] .note-slip.fox{border-left:3px solid #E28A48}
html[data-mdx-theme="night"] .note-slip.fox::after{display:none}
html[data-mdx-theme="night"] .ls-bi{background:var(--nt-violet-dim);border-color:var(--nt-hair-strong)}
html[data-mdx-theme="night"] .ls-bi-o{color:var(--ink)}
html[data-mdx-theme="night"] .ls-bi-t{color:var(--gilt)}`
  },
  {
    anchor: '.note-slip.mie{',
    marker: '.mdx-echo-box{',
    css: `.mdx-echo-box{padding:10px 12px}
.mdx-echo-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 10px;padding-bottom:8px;margin-bottom:8px;border-bottom:1px dashed rgba(120,88,40,.28)}
.mdx-echo-res{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600;color:var(--ink-soft)}
.mdx-echo-res.locked{color:var(--cinnabar)}
.mdx-echo-pts{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;font-family:var(--font-sans);font-size:11.5px;font-weight:700;border:1px solid rgba(138,112,64,.45);background:rgba(169,138,70,.12);color:var(--ink)}
.mdx-echo-pts.hot{border-color:var(--cinnabar);background:rgba(150,55,46,.14);color:var(--cinnabar)}
.mdx-echo-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px 12px;margin-top:6px}
@media (max-width:560px){.mdx-echo-grid{grid-template-columns:1fr}}
.mdx-echo-row{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 7px;border-radius:5px;border:1px solid rgba(120,88,40,.22);background:rgba(255,252,244,.38)}
.mdx-echo-row.dirty{border-color:var(--cinnabar);background:rgba(150,55,46,.07)}
.mdx-echo-lbl{min-width:0;flex:1}
.mdx-echo-lbl b{display:block;font-size:12.5px;color:var(--ink)}
.mdx-echo-lbl i{display:block;font-style:normal;font-family:var(--font-sans);font-size:10.5px;color:var(--ink-faint)}
.mdx-echo-val{font-family:var(--font-sans);font-size:12.5px;font-weight:700;color:var(--ink);white-space:nowrap;margin-right:2px}
.mdx-echo-val em{font-style:normal;color:var(--cinnabar);margin-left:3px}
.mdx-echo-ctl{display:inline-flex;align-items:center;gap:4px}
.mdx-ebtn{min-width:26px;height:26px;padding:0 5px;border-radius:5px;border:1px solid rgba(120,88,40,.48);background:rgba(255,252,244,.52);color:var(--ink-soft);font-family:var(--font-sans);font-size:12px;font-weight:700;cursor:pointer;transition:all .15s}
.mdx-ebtn:hover:not(:disabled){background:var(--cinnabar);color:#F6F2E7;border-color:var(--cinnabar)}
.mdx-ebtn:disabled{opacity:.28;cursor:default}
.mdx-echo-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:7px;margin-top:9px;padding-top:8px;border-top:1px dashed rgba(120,88,40,.26)}
.mdx-echo-go{padding:5px 14px;border-radius:999px;border:1px solid var(--cinnabar);background:var(--cinnabar);color:#F6F0DE;font-family:var(--font-sans);font-size:12px;font-weight:700;letter-spacing:.08em;cursor:pointer}
.mdx-echo-go:disabled{opacity:.35;cursor:default}
html[data-mdx-theme="night"] .mdx-echo-bar{border-bottom-color:var(--nt-hair)}
html[data-mdx-theme="night"] .mdx-echo-res.locked{color:var(--nt-rose)}
html[data-mdx-theme="night"] .mdx-echo-pts{background:rgba(180,120,255,.12);border-color:var(--nt-hair-strong);color:var(--ink)}
html[data-mdx-theme="night"] .mdx-echo-pts.hot{background:rgba(232,195,133,.18);border-color:var(--gilt);color:var(--gilt-hi)}
html[data-mdx-theme="night"] .mdx-echo-row{background:rgba(11,6,22,.58);border-color:var(--nt-hair)}
html[data-mdx-theme="night"] .mdx-echo-row.dirty{background:rgba(180,120,255,.16);border-color:var(--gilt)}
html[data-mdx-theme="night"] .mdx-echo-val em{color:var(--gilt-hi)}
html[data-mdx-theme="night"] .mdx-ebtn{background:rgba(18,10,34,.75);border-color:var(--nt-hair-strong);color:var(--ink-soft)}
html[data-mdx-theme="night"] .mdx-ebtn:hover:not(:disabled){background:var(--gilt);color:#140B24;border-color:var(--gilt)}
html[data-mdx-theme="night"] .mdx-echo-foot{border-top-color:var(--nt-hair)}
html[data-mdx-theme="night"] .mdx-echo-go{background:linear-gradient(160deg,#8B46E5,#5F28A8);border-color:var(--gilt);color:#FFF5DC}`
  }
];

function sha256(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex').slice(0, 16);
}

function normLf(str) {
  return str.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function extractKernel(html) {
  const startTok = '<script src="dex-races.js"></script>';
  const endTok = '<script src="ritual-data.js"></script>';
  const a = html.indexOf(startTok);
  const b = html.indexOf(endTok, a);
  if (a < 0 || b < 0) throw new Error('Could not locate kernel script anchors in 魔典原型.html');
  return html.slice(a + startTok.length, b);
}

function syncInlineTag(distSrc, fileName, content) {
  const openTag = `<script data-modian-inline="${fileName}">`;
  const a = distSrc.indexOf(openTag);
  if (a < 0) throw new Error(`Missing ${openTag} in dist/魔典原型.inline.html`);
  const b = distSrc.indexOf('</script>', a);
  if (b < 0) throw new Error(`Missing closing </script> for ${openTag}`);
  return distSrc.slice(0, a + openTag.length) + '\n' + content + distSrc.slice(b);
}

function readInlineTag(distSrc, fileName) {
  const openTag = `<script data-modian-inline="${fileName}">`;
  const a = distSrc.indexOf(openTag);
  if (a < 0) throw new Error(`Missing ${openTag} in dist`);
  const b = distSrc.indexOf('</script>', a);
  if (b < 0) throw new Error(`Missing </script> for ${openTag}`);
  return distSrc.slice(a + openTag.length + 1, b);
}

// =========================================================================
// STAGE 1: DETERMINISTIC BUILD (when not --verify-only)
// =========================================================================
let html = normLf(fs.readFileSync(HTML_PATH, 'utf8'));
let dist = normLf(fs.readFileSync(DIST_PATH, 'utf8'));

if (!VERIFY_ONLY) {
  // Normalize pure LF on source HTML if needed
  const rawHtml = fs.readFileSync(HTML_PATH, 'utf8');
  if (rawHtml !== html) fs.writeFileSync(HTML_PATH, html, 'utf8');

  // Ensure new inline module slots exist in dist before syncing
  if (!dist.includes('<script data-modian-inline="魔典-掌中魔镜.js">')) {
    const decoTag = '<script data-modian-inline="魔典-装帧二.js">';
    const da = dist.indexOf(decoTag);
    const db = da >= 0 ? dist.indexOf('</script>', da) : -1;
    if (db < 0) throw new Error('Could not locate 魔典-装帧二.js anchor in dist for 魔典-掌中魔镜.js');
    dist = dist.slice(0, db + '</script>'.length) + '\n<script data-modian-inline="魔典-掌中魔镜.js">\n</script>' + dist.slice(db + '</script>'.length);
  }
  if (!dist.includes('<script data-modian-inline="魔典-行动笺.js">')) {
    const mirTag = '<script data-modian-inline="魔典-掌中魔镜.js">';
    const ma = dist.indexOf(mirTag);
    const mb = ma >= 0 ? dist.indexOf('</script>', ma) : -1;
    if (mb < 0) throw new Error('Could not locate 魔典-掌中魔镜.js anchor in dist for 魔典-行动笺.js');
    dist = dist.slice(0, mb + '</script>'.length) + '\n<script data-modian-inline="魔典-行动笺.js">\n</script>' + dist.slice(mb + '</script>'.length);
  }
  for (const [prevFn, nextFn] of [['魔典-行动笺.js', '魔典-存档迁移.js'], ['魔典-存档迁移.js', '魔典-七洲暗流.js']]) {
    if (!dist.includes(`<script data-modian-inline="${nextFn}">`)) {
      const pTag = `<script data-modian-inline="${prevFn}">`;
      const pa = dist.indexOf(pTag);
      const pb = pa >= 0 ? dist.indexOf('</script>', pa) : -1;
      if (pb < 0) throw new Error(`Could not locate ${prevFn} anchor in dist for ${nextFn}`);
      dist = dist.slice(0, pb + '</script>'.length) + `\n<script data-modian-inline="${nextFn}">\n</script>` + dist.slice(pb + '</script>'.length);
    }
  }

  // Sync every inline module from source -> dist
  for (const fn of INLINE_MODULES) {
    const p = path.join(PROTO_DIR, fn);
    if (!fs.existsSync(p)) continue;
    const raw = fs.readFileSync(p, 'utf8');
    const clean = normLf(raw);
    if (raw !== clean) fs.writeFileSync(p, clean, 'utf8');
    if (dist.includes(`<script data-modian-inline="${fn}">`)) {
      dist = syncInlineTag(dist, fn, clean);
    }
  }

  // Sync main kernel <script> from 魔典原型.html -> dist
  const kernel = extractKernel(html);
  const dexTag = '<script data-modian-inline="dex-races.js">';
  const dDexStart = dist.indexOf(dexTag);
  const dDexEnd = dist.indexOf('</script>', dDexStart) + '</script>'.length;
  const dRitStart = dist.indexOf('<script data-modian-inline="ritual-data.js">', dDexEnd);
  if (dDexStart < 0 || dDexEnd < 10 || dRitStart < 0) {
    throw new Error('Could not locate kernel anchors in dist/魔典原型.inline.html');
  }
  dist = dist.slice(0, dDexEnd) + kernel + dist.slice(dRitStart);

  // Ensure required CSS rules stay in sync
  for (const rule of REQUIRED_DIST_CSS) {
    if (!dist.includes(rule.marker)) {
      if (!dist.includes(rule.anchor)) throw new Error(`CSS anchor missing in dist: ${rule.anchor}`);
      dist = dist.replace(rule.anchor, rule.css + '\n' + rule.anchor);
    }
  }
  // Sync trailing UI v1231l+ Notice Board & Steam Achievement CSS from 魔典原型.html -> status.css in dist
  {
    const tailCssMarker = '/* ── UI v1231l ·';
    const hCssStart = html.indexOf(tailCssMarker);
    const hCssEnd = hCssStart >= 0 ? html.indexOf('</style>', hCssStart) : -1;
    if (hCssStart >= 0 && hCssEnd > hCssStart) {
      const tailCss = html.slice(hCssStart, hCssEnd).trim();
      const statusTag = '<style data-modian-inline="status.css">';
      const dStatusStart = dist.indexOf(statusTag);
      const dStatusEnd = dStatusStart >= 0 ? dist.indexOf('</style>', dStatusStart) : -1;
      if (dStatusStart >= 0 && dStatusEnd > dStatusStart) {
        const existingStatus = dist.slice(dStatusStart, dStatusEnd);
        const oldTailIdx = existingStatus.indexOf(tailCssMarker);
        const cleanBase = oldTailIdx >= 0 ? existingStatus.slice(0, oldTailIdx).trimEnd() : existingStatus.trimEnd();
        dist = dist.slice(0, dStatusStart) + cleanBase + '\n\n' + tailCss + '\n' + dist.slice(dStatusEnd);
      }
    }
  }

  // Sync draggable floating #letter header HTML (let-drag-handle + let-reset-pos) + compact action bar slot
  const srcLetHead = html.match(/<div class="let-head"[\s\S]*?<\/div>/);
  const distLetHead = dist.match(/<div class="let-head"[\s\S]*?<\/div>/);
  if (srcLetHead && distLetHead && srcLetHead[0] !== distLetHead[0]) {
    dist = dist.replace(distLetHead[0], srcLetHead[0]);
  }
  if (!dist.includes('<div data-mdx-act-slot="compact"></div>')) {
    dist = dist.replace(
      '<label class="let-to" for="modian-letter-body">自 <b id="let-from">无名旅人</b></label>',
      '<label class="let-to" for="modian-letter-body">自 <b id="let-from">无名旅人</b></label>\n      <div data-mdx-act-slot="compact"></div>'
    );
  }
  // Sync body > #stage > #tome > #page-base div hierarchy for st-chatu8 (智绘姬) iframe traversal
  dist = dist
    .replace('<div id="ink-slips" role="status" aria-live="polite"></div>', '<aside id="ink-slips" role="status" aria-live="polite"></aside>')
    .replace('<main id="stage">', '<div id="stage" role="main">')
    .replace('<article class="page" id="page-base" aria-label="魔典书页"></article>', '<div class="page" id="page-base" role="article" aria-label="魔典书页"></div>')
    .replace(/(<button id="fs-toggle"[\s\S]*?<\/button>\n)<\/main>/, '$1</div>');
  if (!dist.includes('id="mdx-ach-toasts"')) {
    dist = dist.replace(
      '<aside id="ink-slips" role="status" aria-live="polite"></aside>',
      '<aside id="ink-slips" role="status" aria-live="polite"></aside>\n<aside id="mdx-ach-toasts" aria-live="polite" aria-label="成就解锁通知"></aside>'
    );
  }

  dist = normLf(dist);
  fs.writeFileSync(DIST_PATH, dist, 'utf8');
  console.log(`[BUILD] Synced dist/魔典原型.inline.html (${(Buffer.byteLength(dist, 'utf8') / 1024).toFixed(1)} KB, sha256:${sha256(dist)})`);
}

// =========================================================================
// STAGE 2: 7-GATE AUTOMATED REGRESSION SUITE
// =========================================================================
console.log('[VERIFY] Running 7-gate automated regression suite...');

// Gate 1: Pure LF check across HTML, dist, and all inline modules
const lfFiles = [HTML_PATH, DIST_PATH, ...INLINE_MODULES.map(f => path.join(PROTO_DIR, f)).filter(p => fs.existsSync(p))];
for (const f of lfFiles) {
  if (fs.readFileSync(f, 'utf8').includes('\r')) {
    throw new Error(`[Gate 1 FAIL] CR byte found in ${path.relative(REPO_ROOT, f)}`);
  }
}
console.log('  [PASS Gate 1] Pure LF verified across all source & dist files');

// Gate 2: Full JS Syntax Check on EVERY <script> block in HTML & dist
let distScriptCount = 0;
for (const m of dist.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) {
  new vm.Script(m[1]);
  distScriptCount++;
}
let srcScriptCount = 0;
for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
  new vm.Script(m[1]);
  srcScriptCount++;
}
console.log(`  [PASS Gate 2] JS syntax 100% valid (dist=${distScriptCount} scripts, source inline=${srcScriptCount} scripts)`);

// Gate 3: Source <-> Dist SHA-256 Zero-Drift Parity
const syncedReport = [];
for (const fn of INLINE_MODULES) {
  const p = path.join(PROTO_DIR, fn);
  if (!fs.existsSync(p) || !dist.includes(`<script data-modian-inline="${fn}">`)) continue;
  const srcTxt = fs.readFileSync(p, 'utf8');
  const distTxt = readInlineTag(dist, fn);
  if (sha256(srcTxt) !== sha256(distTxt)) {
    throw new Error(`[Gate 3 FAIL] Source <-> Dist drift detected in ${fn}!`);
  }
  syncedReport.push({ fn, kb: (Buffer.byteLength(srcTxt, 'utf8') / 1024).toFixed(1), hash: sha256(srcTxt) });
}
const srcKernel = extractKernel(html);
const dDexStart = dist.indexOf('<script data-modian-inline="dex-races.js">');
const dDexEnd = dist.indexOf('</script>', dDexStart) + '</script>'.length;
const dRitStart = dist.indexOf('<script data-modian-inline="ritual-data.js">', dDexEnd);
const distKernel = dist.slice(dDexEnd, dRitStart);
if (sha256(srcKernel) !== sha256(distKernel)) {
  throw new Error('[Gate 3 FAIL] Main kernel script drift between 魔典原型.html and dist/魔典原型.inline.html!');
}
console.log(`  [PASS Gate 3] SHA-256 zero-drift parity verified (${syncedReport.length} inline modules + main kernel)`);

// Gate 4: Almanac & Covert Realm Anti-Spoiler Runtime VM Test (against dist!)
{
  const start = dist.indexOf('const MODIAN_ALMANAC =');
  const end = dist.indexOf('function renderHome(){', start);
  if (start < 0 || end < 0) throw new Error('[Gate 4 FAIL] MODIAN_ALMANAC missing in dist');
  const code = dist.slice(start, end);
  const sb = {
    esc: s => String(s ?? ''),
    mappaCovertIdOf: loc => /蒙特福尔|奥菲莉亚|圣克莱尔/.test(loc) ? 'burgund_wyrm' : '',
    mappaCovertPeekOn: () => false
  };
  vm.createContext(sb);
  vm.runInContext(code + '\nthis._ex={MODIAN_ALMANAC,modianAlmanacCompute,modianRenderHomeAlmanac,modianRenderDrawerAlmanac};', sb);
  const { MODIAN_ALMANAC, modianAlmanacCompute, modianRenderHomeAlmanac, modianRenderDrawerAlmanac } = sb._ex;
  const mockW = { 时间: '魔王历1205年 · 圣历3051年 4月15日', 季节: '夏', 地点: '龙皇国多拉贡尼亚·云上都市', 月相: '满月·第2日', 雷斯卡特耶沦陷: '已沦陷' };
  const drag = modianAlmanacCompute(mockW, { id: 'dragonia', name: '龙皇国多拉贡尼亚', layer: 'surface', pol: 'MAK' }, true, false);
  const cov = modianAlmanacCompute(mockW, { id: 'burgund_wyrm', name: '蒙特福尔玫瑰公国', layer: 'surface', pol: 'DRK' }, true, true);
  const covHome = modianRenderHomeAlmanac({ ...mockW, 地点: '蒙特福尔玫瑰公国·郁金玫瑰港堡' });
  const dragDrawer = modianRenderDrawerAlmanac(mockW, { id: 'dragonia', name: '龙皇国多拉贡尼亚', layer: 'surface', pol: 'MAK' }, true, false);
  if (Object.keys(MODIAN_ALMANAC.profiles).length !== 19) throw new Error('[Gate 4 FAIL] Expected 19 almanac profiles');
  if (!drag.activeFest || drag.activeFest.name !== '龙都云上斗技大会') throw new Error('[Gate 4 FAIL] Dragonia 4/15 festival miss');
  if (cov.profile.label !== '西陆主神教团诸国' || /邪龙|暗黑/.test(covHome)) throw new Error('[Gate 4 FAIL] Covert Realm spoiler leak!');
  if (!dragDrawer.includes('🎉 今日正值年度大节')) throw new Error('[Gate 4 FAIL] Drawer live festival badge missing');
}
console.log('  [PASS Gate 4] Almanac 19-profile & Covert Realm anti-spoiler VM check passed');

// Gate 5: Ritual Data, 5 Former Demon Lords, Bidirectional Bonds & Canon Male-Lead Openings
{
  const rdCode = readInlineTag(dist, 'ritual-data.js');
  const sb = { window: {} };
  vm.createContext(sb);
  vm.runInContext(rdCode, sb);
  const rt = sb.window.MODIAN_RITUAL;
  if (!rt || !Array.isArray(rt.relations)) throw new Error('[Gate 5 FAIL] MODIAN_RITUAL.relations missing');
  const allRelVs = new Set(rt.relations.flatMap(c => c.rels.map(r => r.v)));
  for (const reqV of ['father', 'adoptive_father', 'adopted_child', 'brother', 'siblings', 'mentor', 'apprentice', 'political_marriage', 'past_era_tie']) {
    if (!allRelVs.has(reqV)) throw new Error(`[Gate 5 FAIL] Missing bond relation: ${reqV}`);
  }
  const expHeroLvs = {
    druella: [undefined, 139], wilmarina: [95, 130], mimiru: [85, 127], sasha: [88, 120],
    primela: [74, 109], merse: [79, 113], francisca: [5, 123], koyoi: [86, 125],
    lucian: [72, 107], belmont: [73, 108], paluse: [84, 119], kirsch: [69, 118],
    eva: [20, 100], alameria: [89, 116], tremvel: [87, 115], olivia: [89, 121]
  };
  for (const h of (rt.bonds || [])) {
    const exp = expHeroLvs[h.id];
    if (!exp) throw new Error(`[Gate 5 FAIL] Unexpected heroine id: ${h.id}`);
    if (h.lv0 !== exp[0] || h.lv !== exp[1]) {
      throw new Error(`[Gate 5 FAIL] Heroine ${h.id} level drift: got ${h.lv0}/${h.lv}, expected ${exp[0]}/${exp[1]}`);
    }
  }
  if (rdCode.includes('影之部队') || readInlineTag(dist, 'content-data.js').includes('影之部队')) {
    throw new Error('[Gate 5 FAIL] Stale "影之部队" text found in heroine metadata!');
  }
  const rvCode = readInlineTag(dist, 'ritual-v2.js');
  for (const tok of ['pnpc_malef', 'pnpc_apophis_first', 'pnpc_abaddon_queen', 'pnpc_tiamat', 'pnpc_cursed_smith', 'data-fac-preset', 'canon_lescatie_all', 'canon_lescatie_knights', 'canon_lescatie_childhood', 'ancient_hero', 'young_priest']) {
    if (!rvCode.includes(tok)) throw new Error(`[Gate 5 FAIL] Missing expected feature in ritual-v2.js: ${tok}`);
  }
  const mNpcs = rvCode.match(/const CANON_NPCS\s*=\s*(\[[\s\S]*?\n\]);/);
  if (!mNpcs) throw new Error('[Gate 5 FAIL] CANON_NPCS missing in dist ritual-v2.js');
  const distNpcs = eval(mNpcs[1]);
  const npcById = new Map(distNpcs.map(x => [x.id, x]));
  if (npcById.get('pnpc_tiphina')?.lv >= 139 || npcById.get('pnpc_asura')?.lv >= 139) {
    throw new Error('[Gate 5 FAIL] Cote Alf divas must remain below Druella (Lv.139)!');
  }
  if (npcById.get('pnpc_eudephilis')?.lv >= 95 || npcById.get('pnpc_marina_ca')?.lv > 40) {
    throw new Error('[Gate 5 FAIL] Tourism guides power inflation detected!');
  }
  if (npcById.get('pnpc_tiamat')?.rc !== '厄喀德娜') {
    throw new Error('[Gate 5 FAIL] pnpc_tiamat species must be 厄喀德娜!');
  }
  if (npcById.get('pnpc_cursed_smith')?.n !== '诅咒之剑魔王' || npcById.get('pnpc_cursed_smith')?.rc !== '诅咒之剑') {
    throw new Error('[Gate 5 FAIL] pnpc_cursed_smith must be 诅咒之剑魔王 / 诅咒之剑!');
  }
  if (npcById.get('pnpc_kuroferu')?.lv !== 130 || npcById.get('pnpc_kuroferu')?.lv0 !== 130) {
    throw new Error('[Gate 5 FAIL] pnpc_kuroferu must be Lv.130 (T7神话阶中期)!');
  }
  if (!dist.includes('"布吉 [NO.220]","波吉 [NO.221]"')) {
    throw new Error('[Gate 5 FAIL] Lescatie map races must include both 布吉 [NO.220] and 波吉 [NO.221]!');
  }
  for (const mapTok of ['初代魔王·巨大阿波菲斯', '古代魔王虫·亚巴顿女王', '魔物之母·提亚马特（厄喀德娜 [NO.015]）', '古代魔王·诅咒之剑魔王（诅咒之剑 [NO.184]）']) {
    if (!dist.includes(mapTok)) throw new Error(`[Gate 5 FAIL] Missing Former Demon Lord on dist map: ${mapTok}`);
  }
  for (const mapBondTok of ['__modianGetMapNpcCatalog', 'bond-rand-map', 'data-mapfold', 'data-mapmore', 'else if(npc.mapNpc)', 'rec.mapSnap', 'data-bfav', 'data-crel', 'const hasBonds = R.bonds.size > 0;']) {
    if (!dist.includes(mapBondTok)) throw new Error(`[Gate 5 FAIL] Missing Map-NPC Fate Bond feature in dist: ${mapBondTok}`);
  }
  if (rvCode.includes('if(!entry.rel) return;')) {
    throw new Error('[Gate 5 FAIL] Regression: buildMsg must NOT drop selected bonds without preset relation!');
  }
  for (const femTok of ['FEM_XP_DEFS', 'isRitualFemaleOrMamono', 'data-fem-mode', 'data-fem-pace', 'data-fem-xp', '女性与魔物娘特化模式：', '特化扩展玩法：', 'data-hrmode', 'data-on="defer"', '【女主预设好感（仅写变量·开局暂不出场）】', 'hasDeferHero', 'data-bmode', '【初始羁绊预设（仅写变量·开局暂不出场）】', 'hasDeferBonds']) {
    if (!rvCode.includes(femTok)) throw new Error(`[Gate 5 FAIL] Missing Female/Monster-Girl or Deferred Heroine/Bond ritual feature: ${femTok}`);
  }
  {
    const aG = dist.indexOf('function modianHeroGenderInfo(p){');
    const bG = dist.indexOf("if(typeof window !== 'undefined'){\n  window.__modianSaveFemCfg", aG);
    if (aG < 0 || bG < 0) throw new Error('[Gate 5 FAIL] modianHeroGenderInfo missing at top-level in dist');
    const ctxG = vm.createContext({ g: () => ({}), D: {} });
    vm.runInContext(dist.slice(aG, bG), ctxG);
    const rMale = ctxG.modianHeroGenderInfo({ 性别: '男性', 种族: '人类', 身份: '冒险者', 魔化段位: '纯人类' });
    const rInc  = ctxG.modianHeroGenderInfo({ 性别: '男', 种族: '夜魔', 身份: '旅人', 魔化段位: '完全夜魔' });
    const rFem  = ctxG.modianHeroGenderInfo({ 性别: '女性', 种族: '人类', 身份: '人类女性', 魔化段位: '无风险' });
    const rMam1 = ctxG.modianHeroGenderInfo({ 性别: '魔物娘', 种族: '魅魔', 身份: '魔物娘', 魔化段位: '魔物娘化·新生' });
    const rMam2 = ctxG.modianHeroGenderInfo({ 性别: '未知', 种族: '拉米亚', 身份: '游历者', 魔化段位: '' });
    const rFuta = ctxG.modianHeroGenderInfo({ 性别: '女性', 种族: '人类', Buff栏: { '扶她化': '激活' } });
    if (rMale.isFemaleOrMamono || rMale.fameLabel !== '个人名望') throw new Error('[Gate 5 FAIL] Male hero misclassified: ' + JSON.stringify(rMale));
    if (rInc.isFemaleOrMamono || rInc.fameLabel !== '个人名望') throw new Error('[Gate 5 FAIL] Male incubus misclassified: ' + JSON.stringify(rInc));
    if (!rFem.isFemaleOrMamono || rFem.isMamono || rFem.fameLabel !== '个人名望') throw new Error('[Gate 5 FAIL] Human female misclassified: ' + JSON.stringify(rFem));
    if (!rMam1.isFemaleOrMamono || !rMam1.isMamono || rMam1.fameLabel !== '个人名望') throw new Error('[Gate 5 FAIL] Monster-girl stage dropped out of female mode: ' + JSON.stringify(rMam1));
    if (!rMam2.isFemaleOrMamono || !rMam2.isMamono) throw new Error('[Gate 5 FAIL] Direct monster-girl without female gender text dropped: ' + JSON.stringify(rMam2));
    if (!rFuta.isFemaleOrMamono || !rFuta.isFuta || rFuta.fameLabel !== '个人名望') throw new Error('[Gate 5 FAIL] Futa state misclassified: ' + JSON.stringify(rFuta));
  }
}
console.log('  [PASS Gate 5] Ritual bonds, 5 Demon Lords, faction presets & canon male-lead openings verified');

// Gate 6: Structural & CSS Parity Guards (no duplicate bindMappa root click listener, no auto-fullscreen on cover click, required CSS present)
if (dist.includes("root.addEventListener('click', (e) => {\n    const t = e.target;")) {
  throw new Error('[Gate 6 FAIL] Regression: duplicate root.addEventListener in bindMappa!');
}
if (/document\.getElementById\('unseal'\)\.addEventListener\('click'[\s\S]{0,240}enterFullscreen\(\)/.test(dist)) {
  throw new Error('[Gate 6 FAIL] Regression: cover #unseal click must NOT auto-call enterFullscreen() (修改 9)!');
}
for (const rule of REQUIRED_DIST_CSS) {
  if (!dist.includes(rule.marker)) throw new Error(`[Gate 6 FAIL] Required CSS missing in dist: ${rule.marker}`);
}
// Gate 6b: Unclosed <魔物生成> must NEVER swallow <summary>/<UpdateVariable>/<JSONPatch>
{
  const aP = dist.indexOf('const TAGNAMES = [');
  const bP = dist.indexOf('/* ---------- 小工具 ---------- */', aP);
  if (aP < 0 || bP < 0) throw new Error('[Gate 6b FAIL] Could not slice parseFloor from dist');
  const sb = { window: {}, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } };
  vm.createContext(sb);
  vm.runInContext(dist.slice(aP, bP) + '\nthis._parseFloor = parseFloor;', sb);
  const sampleUnclosed = [
    '<正文>',
    '来到东街工匠行会料场，见到了牛头人女工头弥萝。',
    '</正文>',
    '<魔物生成>',
    '种族：荷斯陶洛斯',
    '系属：牛头人属',
    '姓名：弥萝',
    '外貌：豪爽健硕的牛耳女工头',
    '<获取任务>',
    '名称：东街料场搬运红矿短工',
    '报酬：银币×2',
    '</获取任务>',
    '<summary>',
    '时间：第1天 10:30—10:50。',
    '地点：雷斯卡特耶首都东街工匠行会料场。',
    '事件与结果：单手举起三百斤红矿箱获录用。',
    '关系与未决：与工匠行会女工头弥萝初识。',
    '</summary>',
    '<UpdateVariable>',
    '<Analysis>',
    '- `世界.时间`: Remains 圣历3048年春。',
    '- `图鉴.已遭遇种族`: Add 荷斯陶洛斯。',
    '</Analysis>',
    '<JSONPatch>',
    '[{"op": "delta", "path": "/阵营声望/地方声望/雷斯卡特耶", "value": 2}]',
    '</JSONPatch>',
    '</UpdateVariable>'
  ].join('\n');
  const parsed = sb._parseFloor(sampleUnclosed);
  if (parsed.cards.length !== 2) throw new Error(`[Gate 6b FAIL] Expected 2 clean cards (monster + quest), got ${parsed.cards.length}`);
  const cardTxt = JSON.stringify(parsed.cards);
  if (/UpdateVariable|JSONPatch|事件与结果|关系与未决|Remains|"op"|世界\.时间/.test(cardTxt)) {
    throw new Error('[Gate 6b FAIL] Functional card swallowed summary or UpdateVariable: ' + cardTxt);
  }
  if (parsed.updates !== 1) throw new Error(`[Gate 6b FAIL] Expected r.updates === 1, got ${parsed.updates}`);
  const proseTxt = JSON.stringify(parsed.flow);
  if (/UpdateVariable|JSONPatch|Remains|事件与结果/.test(proseTxt)) {
    throw new Error('[Gate 6b FAIL] Prose leaked UpdateVariable or summary: ' + proseTxt);
  }
  // Delayed closing tag after </UpdateVariable>
  const parsedDelayed = sb._parseFloor(sampleUnclosed + '\n</魔物生成>');
  if (parsedDelayed.cards.length !== 2 || /UpdateVariable|JSONPatch|事件与结果/.test(JSON.stringify(parsedDelayed.cards))) {
    throw new Error('[Gate 6b FAIL] Delayed closing </魔物生成> leaked MVU block!');
  }
  // Gate 6c: MieMiePreset-ver2027.1.0 full compatibility check
  const sampleMie = [
    '思考残渣</story_driver><|no-trans|>',
    '<lore_search>搜索结果：荷斯陶洛斯设定</lore_search>',
    '<acg_think>弥萝:元气+直率</acg_think>',
    '<combat_driver>非战斗回合</combat_driver>',
    '<story_driver>本轮推进工坊日常，不要触发<魔物生成>提前泄出</story_driver>',
    '<story_scene>',
    '<locator>',
    '📅时间: 圣历3048年4月2日/10:30/星期二',
    '📍地点: 雷斯卡特耶·东街工匠行会',
    '🌦️天气: 晴·21℃',
    '</locator>',
    '***',
    '弥萝大笑着拍了拍木箱，<t_big>「干得漂亮！」</t_big>随后压低声音<t_small>「晚上请你喝麦酒」</t_small>。',
    '<parallel_line_drive>【时间同步】王城另一侧</parallel_line_drive>',
    '<parallel_line>与此同时，萨尔瓦里希恩的尖塔上泛起微光。</parallel_line>',
    '***',
    '</story_scene>',
    '<魔物生成>',
    '种族：荷斯陶洛斯',
    '姓名：弥萝',
    '</魔物生成>',
    '<special_status>隐藏特殊状态</special_status>',
    '<memory_log>【东街工匠行会】结识女工头弥萝。</memory_log>',
    '<wlog time="🕒时间:3048年4月2日/10:30/星期二">【平行线事件】王城微光。</wlog>',
    '<status>体力100/100</status>',
    '<affinity>弥萝 好感18</affinity>',
    '<npc_log>弥萝：这小子力气真大啊哈哈！</npc_log>',
    '<selection>',
    'A.[稳健路线] 认真搬完两车红矿',
    'B. 顺口打听南面水渠的传闻',
    'C. 邀弥萝午后同饮麦酒',
    'D.[整活] 当场单手再举两箱',
    '</selection>',
    '<secure_log>P01: 0123456789ABCDEF</secure_log>',
    '<UpdateVariable><Analysis>- ok</Analysis><JSONPatch>[]</JSONPatch></UpdateVariable>'
  ].join('\n');
  const pm = sb._parseFloor(sampleMie);
  const mieProse = JSON.stringify(pm.flow);
  if (!pm.header.includes('雷斯卡特耶')) throw new Error('[Gate 6c FAIL] MieMie <locator> header not extracted: ' + pm.header);
  if (/搜索结果|元气\+直率|非战斗回合|推进工坊日常|时间同步|隐藏特殊状态|体力100|好感18|0123456789ABCDEF|no-trans/.test(mieProse)) {
    throw new Error('[Gate 6c FAIL] MieMie thinking/meta leaked into prose: ' + mieProse);
  }
  if (!pm.flow.some(x => x.type === 'para' && x.text.includes('萨尔瓦里希恩'))) {
    throw new Error('[Gate 6c FAIL] MieMie <parallel_line> not extracted as para node!');
  }
  if (!pm.mieNotes || pm.mieNotes.length !== 3) {
    throw new Error(`[Gate 6c FAIL] Expected 3 mieNotes (memory_log + wlog + npc_log), got ${(pm.mieNotes||[]).length}`);
  }
  if (pm.options.length !== 4 || pm.options[0].label !== '稳健路线') {
    throw new Error('[Gate 6c FAIL] MieMie <selection> options parse failed: ' + JSON.stringify(pm.options));
  }
  if (pm.cards.length !== 1 || pm.updates !== 1) {
    throw new Error(`[Gate 6c FAIL] MieMie card/updates broken: cards=${pm.cards.length}, updates=${pm.updates}`);
  }
  // Gate 6d: TRANS-AM v2.1.0.1 (三红预设) full compatibility check
  const sampleTa = [
    '<ta_plan>创作简报：本轮推进东街工坊对话，注意不要在简报里提前触发<魔物生成></ta_plan>',
    '<ta_source>Morning sunlight spilled across the timber yard.</ta_source>',
    '<ta_zh>',
    '<ta_time>圣历3048年4月2日 周二 10:30</ta_time>',
    '晨光斜斜洒在东街料场的木棚上，弥萝抹了把汗笑道：<ta_speech_src>"Nice lift, kid!"</ta_speech_src><ta_speech_zh>“好俊的力气，小哥！”</ta_speech_zh>',
    '<ta_inner>这小伙看着清瘦，居然单手就把三百斤红矿拎起来了……得赶紧留住他。</ta_inner>',
    '</ta_zh>',
    '<ta_noise_pad>00001111</ta_noise_pad>',
    '<ta_source>She handed over a mug of cold ale.</ta_source>',
    '<ta_zh>她转身递来一碗冰凉麦芽甜酒。</ta_zh>',
    '<ta_npc_inner>弥萝：要是能把这小哥留在工坊搭把手，下个月的红矿单子就稳了。</ta_npc_inner>',
    '<ta_record><ta_user_record>玩家前往工匠行会搬箱应聘。</ta_user_record>10:30—10:50，获弥萝录用。</ta_record>',
    '<ta_status>HP:100</ta_status>',
    '<ta_hub>{"npc":"弥萝"}</ta_hub>',
    '<ta_choices>',
    '<ta_plot>接过甜酒一口饮尽，继续搬完剩下的红矿箱</ta_plot>',
    '<ta_bond>笑着向弥萝道谢，顺口夸赞她的豪爽</ta_bond>',
    '<ta_fun>当场单手再拎起两箱红矿炫耀一番</ta_fun>',
    '<ta_explore>借口去洗手，顺路查看南面水渠的凉意来源</ta_explore>',
    '</ta_choices>',
    '<魔物生成>',
    '种族：荷斯陶洛斯',
    '姓名：弥萝',
    '</魔物生成>',
    '<UpdateVariable><Analysis>- ok</Analysis><JSONPatch>[]</JSONPatch></UpdateVariable>',
    '<ta_resolve>[{"id":1}]</ta_resolve>'
  ].join('\n');
  const pt = sb._parseFloor(sampleTa);
  const taProse = JSON.stringify(pt.flow);
  if (!pt.header.includes('圣历3048年4月2日')) throw new Error('[Gate 6d FAIL] TRANS-AM <ta_time> header missing: ' + pt.header);
  if (/创作简报|Morning sunlight|Nice lift|00001111|获弥萝录用|HP:100|ta_hub|ta_resolve/.test(taProse)) {
    throw new Error('[Gate 6d FAIL] TRANS-AM meta/source leaked into prose: ' + taProse);
  }
  if (!pt.flow.some(x => x.type === 'prose' && x.text.includes('好俊的力气')) || !pt.flow.some(x => x.type === 'prose' && x.text.includes('麦芽甜酒'))) {
    throw new Error('[Gate 6d FAIL] TRANS-AM multi-block <ta_zh> prose lost: ' + taProse);
  }
  if (!pt.flow.some(x => x.type === 'fold' && x.text.includes('三百斤红矿'))) {
    throw new Error('[Gate 6d FAIL] TRANS-AM inline <ta_inner> fold missing: ' + taProse);
  }
  if (!pt.taInner || pt.taInner.length !== 1 || !pt.taInner[0].includes('下个月的红矿单子')) {
    throw new Error('[Gate 6d FAIL] TRANS-AM trailing <ta_npc_inner> missing: ' + JSON.stringify(pt.taInner));
  }
  if (pt.options.length !== 4 || pt.options[0].label !== '剧情' || pt.options[2].label !== '整活') {
    throw new Error('[Gate 6d FAIL] TRANS-AM <ta_choices> parse failed: ' + JSON.stringify(pt.options));
  }
  if (pt.cards.length !== 1 || pt.updates !== 1) {
    throw new Error(`[Gate 6d FAIL] TRANS-AM card/updates broken: cards=${pt.cards.length}, updates=${pt.updates}`);
  }
  // Gate 6e: Meowssiah-2.1.9-3 (小猫之神最新版) full compatibility & thinking-leak guard
  // Case A: Native <think> mentioning `<comment>`/`<options>`/`<summary>`/`</正文>`/`<魔物生成>` + <think_nya><!--</think>--> + <game><正文>...</正文></game>
  const sampleMeowA = [
    '<think>',
    '先核对格式喵！（注意：`<comment>`/`<options>`要求“在剧情结束后给出3个行动选项”，而系统规范说功能标签一律置于`</正文>`之后。所以`</game></正文>`之后放`<魔物生成>`/`<状态栏>`等功能标签，以及`<options>`、`<summary>`、`<comment>`，完美不打架喵！）。',
    '- 心界住民台词用`<心语></心语>`混排正文内。',
    '- 写够 2000 字喵！再来看看开局配置：玩家安然·萨西尔，开局地点断剑埋骨修女庄。',
    '</think>',
    '<think_nya>',
    '软萌思考喵~ 提醒自己不要把 `</think_nya>` 写错位置，也不要把 `<comment>` 漏掉喵！',
    '</think_nya><!--</think>-->',
    '<details><summary>小猫之神的思考</summary>旧式折叠思考不应误入留言笺喵</details>',
    '[scene:奥苏亚里亚圣骸十字国/断剑埋骨修女庄/墓园铁门]',
    '<game>',
    '<正文>',
    '秋夜微凉，薇薇安拢紧黑色高立领斗篷，低声吐槽着门后晃动的苍白鬼火。',
    '<details><summary>内心-薇薇安</summary>这群半夜飙骨马的修女也太离谱了吧……</details>',
    '<心语>莉姆露娅打了个哈欠：别盯着门缝发呆了，她们已经拎着鬼火灯笼过来了。</心语>',
    '</正文>',
    '<background>与此同时，远方雷斯卡特耶的城头亮起了巡夜篝火。</background>',
    '</game>',
    '<魔物生成>',
    '种族：尸妖',
    '姓名：露德米拉修女长',
    '</魔物生成>',
    '<options>',
    '<option>😏 笑着迎上前递出旅人通行证</option>',
    '<option>🥺 拉住薇薇安的披风往矮墙后躲</option>',
    '<option>😈 顺手接过鬼火灯笼问她们今晚飙哪条街</option>',
    '</options>',
    '<summary>',
    '- 【时空与在场】：魔王历1199年9月14日夜，断剑埋骨修女庄铁门外，安然与薇薇安在场。',
    '- 【本轮事件链】：两人靠近修女庄大门，撞见巡夜的鬼火修女队。',
    '</summary>',
    '<comment>',
    '主人这局鬼火修女庄开局太有乐子啦喵~ 记得给本喵留小鱼干！',
    '</comment>',
    '<UpdateVariable><Analysis>- ok</Analysis><JSONPatch>[]</JSONPatch></UpdateVariable>'
  ].join('\n');
  const pma = sb._parseFloor(sampleMeowA);
  const meowAProse = JSON.stringify(pma.flow);
  if (!pma.header.includes('断剑埋骨修女庄') || /<!--|<\/think>/.test(pma.header)) {
    throw new Error('[Gate 6e FAIL] Meowssiah header broken or leaked <!--</think>-->: ' + pma.header);
  }
  if (!pma.catNote || !pma.catNote.includes('留小鱼干') || /写够 2000 字|再来看看开局配置|要求“在剧情结束后|旧式折叠思考/.test(pma.catNote)) {
    throw new Error('[Gate 6e FAIL] Meowssiah catNote missing or leaked thinking chain: ' + pma.catNote);
  }
  if (/软萌思考|写够 2000 字|旧式折叠思考|时空与在场|本轮事件链|<!--/.test(meowAProse)) {
    throw new Error('[Gate 6e FAIL] Meowssiah thinking/summary leaked into prose: ' + meowAProse);
  }
  if (!pma.flow.some(x => x.type === 'fold' && x.title === '薇薇安' && x.text.includes('飙骨马'))) {
    throw new Error('[Gate 6e FAIL] Meowssiah inline <details><summary>内心-薇薇安</summary> fold missing!');
  }
  if (!pma.mBg || pma.mBg.length !== 1 || !pma.mBg[0].includes('雷斯卡特耶')) {
    throw new Error('[Gate 6e FAIL] Meowssiah <background> missing: ' + JSON.stringify(pma.mBg));
  }
  if (pma.options.length !== 3 || !pma.options[0].text.includes('通行证')) {
    throw new Error('[Gate 6e FAIL] Meowssiah <options><option> parse failed: ' + JSON.stringify(pma.options));
  }
  if (pma.cards.length !== 1 || pma.updates !== 1) {
    throw new Error(`[Gate 6e FAIL] Meowssiah card/updates broken: cards=${pma.cards.length}, updates=${pma.updates}`);
  }
  // Case B: SPreset toolCallFormatter output (<think_nya>...<!--</think>--><game> without <正文> + wrapped <details> comment)
  const sampleMeowB = [
    '<think_nya>',
    '&lt;options&gt; 与 &lt;comment&gt; 都准备好啦喵~',
    '</think_nya><!--</think>-->',
    '<game>',
    '雪夜的风声掠过屋檐，她轻轻推开了木门。',
    '<options><option>推门寒暄</option><option>侧身让路</option></options>',
    '<summary>高密度场记卡不应漏进正文。</summary>',
    '<comment><details><summary>猫猫悄悄话</summary>今天也要开心喵~</details></comment>',
    '</game>'
  ].join('\n');
  const pmb = sb._parseFloor(sampleMeowB);
  if (/<!--|<\/think>/.test(pmb.header) || /高密度场记卡|准备好啦喵/.test(JSON.stringify(pmb.flow))) {
    throw new Error('[Gate 6e FAIL] Meowssiah Case B leaked header/summary/think: ' + JSON.stringify({ h: pmb.header, flow: pmb.flow }));
  }
  if (!pmb.flow.some(x => x.type === 'prose' && x.text.includes('推开了木门'))) {
    throw new Error('[Gate 6e FAIL] Meowssiah Case B <game>-only prose lost!');
  }
  if (pmb.catNote !== '今天也要开心喵~' || pmb.options.length !== 2) {
    throw new Error('[Gate 6e FAIL] Meowssiah Case B catNote/options mismatch: ' + JSON.stringify({ cat: pmb.catNote, opts: pmb.options }));
  }
  // Gate 6f: 我即浪潮 (1221-détruire) full compatibility check
  const sampleWave = [
    '好的，让我严格按照格式思考。',
    '<!-- begin_of_Subtext_think -->',
    '<think> </think>',
    '<wave_plan>',
    '我即浪潮。',
    '一 承接与现场',
    '从东街工匠行会料场起笔，注意避免在规划里提前触发 <魔物生成> 标签。',
    '六 交稿检查',
    '本轮交正文、时间栏、天气栏、心声、行动选项、本楼记事、成稿回看、浪潮锐评、平行世界与变量更新。',
    '</wave_plan>',
    '<content>',
    '> **🕰 起：魔王历1205年 4月15日 10:30:00 ｜ 雷斯卡特耶东街 → 止：魔王历1205年 4月15日 10:50:00 ｜ 工匠行会料场** <!--wave-clock:1|1|温带|常态|常规-->',
    '<wave_weather>',
    '当前天气：晴，微风',
    '明天天气：多云',
    '后天天气：阴有阵雨',
    '大后天天气：晴转多云',
    '</wave_weather>',
    '<wave_physiology>',
    '弥萝｜周期估算｜-5｜28｜5｜卵泡期｜第6天',
    '</wave_physiology>',
    '晨光斜照在木棚顶上，弥萝抹了把汗笑道：',
    '<wave_original>',
    '「すごい力だね、お兄さん！」',
    '</wave_original>',
    '<wave_translation>',
    '“好惊人的力气啊，小哥！”',
    '</wave_translation>',
    '<wave_mind>',
    '**弥萝**',
    '看着挺清瘦，竟然单手就拎起三百斤红矿箱，必须把他留下来。',
    '</wave_mind>',
    '</content>',
    '<魔物生成>',
    '种族：荷斯陶洛斯',
    '姓名：弥萝',
    '</魔物生成>',
    '<wave_options>',
    '1. **稳步推进**：接过麦芽甜酒，专心搬完剩余红矿箱',
    '2. **大幅推进**：直接提出长期入伙工匠行会',
    '3. **出奇制胜**：借机打听南面水渠的寒意来源',
    '4. **暧昧挑逗**：笑着夸弥萝的臂力比酒还烈',
    '5. **彻底发癫**：单手把两箱红矿叠罗汉举过头顶',
    '</wave_options>',
    '<wave_summary>',
    '4月15日10:50｜雷斯卡特耶工匠行会｜主角单手举起三百斤红矿箱获女工头弥萝高薪录用。',
    '</wave_summary>',
    '<wave_review>',
    '可磨：弥萝拍箱动作略快→可多留半拍停顿。',
    '</wave_review>',
    '<wave_comment>',
    '三百斤实心红矿当豆腐拎，工头小姐当场就动了招赘的心思吧。',
    '</wave_comment>',
    '<wave_parallel>',
    '**提露埃拉｜雷斯卡特耶王城尖塔｜同日午前**',
    '魔王军参谋正俯视东街升起的炉烟，随手在羊皮纸上划下一笔。',
    '</wave_parallel>',
    '<UpdateVariable><Analysis>- ok</Analysis><JSONPatch>[]</JSONPatch></UpdateVariable>'
  ].join('\n');
  const pw = sb._parseFloor(sampleWave);
  const waveProse = JSON.stringify(pw.flow);
  if (!pw.header.includes('工匠行会料场') || /wave-clock|<!--/.test(pw.header)) {
    throw new Error('[Gate 6f FAIL] Wave timebar header broken: ' + pw.header);
  }
  if (/我即浪潮|交稿检查|begin_of_Subtext_think|すごい力だね|当前天气|周期估算|单手举起三百斤|弥萝拍箱动作|招赘的心思|魔王军参谋/.test(waveProse)) {
    throw new Error('[Gate 6f FAIL] Wave plan/meta/bilingual-src leaked into prose: ' + waveProse);
  }
  if (!pw.flow.some(x => x.type === 'prose' && x.text.includes('好惊人的力气'))) {
    throw new Error('[Gate 6f FAIL] Wave bilingual translation prose missing: ' + waveProse);
  }
  if (!pw.flow.some(x => x.type === 'fold' && x.title === '弥萝' && x.text.includes('三百斤红矿箱'))) {
    throw new Error('[Gate 6f FAIL] Wave <wave_mind> inline fold missing: ' + waveProse);
  }
  if (!pw.waveFolds || pw.waveFolds.length !== 5) {
    throw new Error(`[Gate 6f FAIL] Expected 5 waveFolds (weather/phys/parallel/summary/review), got ${(pw.waveFolds||[]).length}`);
  }
  if (!pw.waveNotes || pw.waveNotes.length !== 1 || !pw.waveNotes[0].text.includes('招赘的心思')) {
    throw new Error('[Gate 6f FAIL] Wave <wave_comment> missing: ' + JSON.stringify(pw.waveNotes));
  }
  if (pw.options.length !== 5 || pw.options[0].label !== '稳步推进' || pw.options[4].label !== '彻底发癫') {
    throw new Error('[Gate 6f FAIL] Wave <wave_options> parse failed: ' + JSON.stringify(pw.options));
  }
  if (pw.cards.length !== 1 || pw.updates !== 1) {
    throw new Error(`[Gate 6f FAIL] Wave card/updates broken: cards=${pw.cards.length}, updates=${pw.updates}`);
  }
  // Gate 6g: Mobile portrait map label readability (viewport-aware mappaQuantizeInv)
  {
    const aM = dist.indexOf('function mappaEstimatePxPerUnit(');
    const bM = dist.indexOf('function mappaDesiredBgUrl(', aM);
    if (aM < 0 || bM < 0) throw new Error('[Gate 6g FAIL] mappaQuantizeInv block missing in dist');
    const msb = { window: { innerWidth: 360, innerHeight: 740 }, MAPPA_VW: 4646.4, MAPPA_VH: 1766.4 };
    vm.createContext(msb);
    vm.runInContext(dist.slice(aM, bM) + '\nthis._inv = mappaQuantizeInv;', msb);
    const kPortrait = 260 / 4646.4;
    const inv1 = Number(msb._inv(1, kPortrait, 1));
    const inv7 = Number(msb._inv(7, kPortrait, 1));
    const inv20 = Number(msb._inv(20, kPortrait, 1));
    const city7px = 7.0 * inv7 * 7 * kPortrait;
    const city20px = 7.0 * inv20 * 20 * kPortrait;
    if (inv1 > 1.4) throw new Error(`[Gate 6g FAIL] Overview z=1 inv too large (${inv1})`);
    if (city7px < 5.5 || city7px > 8.5 || city20px < 8.5 || city20px > 12.5) {
      throw new Error(`[Gate 6g FAIL] Portrait mobile city font out of Goldilocks band: 7x=${city7px.toFixed(1)}px, 20x=${city20px.toFixed(1)}px`);
    }
    if (!dist.includes('data-mlbl-scale')) throw new Error('[Gate 6g FAIL] Map label scale button missing in dist');
  }
  // Gate 6h: STScript /send pipe/closure/quote escaping guard (prevents truncating opening prompt at `|`)
  {
    if (dist.includes("triggerSlash('/send ' + trimmed)")) {
      throw new Error('[Gate 6h FAIL] Regression: raw unescaped triggerSlash("/send " + trimmed) found in dist!');
    }
    const aE = dist.indexOf('function escapeSlashSendArg(');
    const bE = dist.indexOf('async function tavernSend(', aE);
    if (aE < 0 || bE < 0) throw new Error('[Gate 6h FAIL] escapeSlashSendArg missing in dist');
    const esb = {};
    vm.createContext(esb);
    vm.runInContext(dist.slice(aE, bE) + '\nthis._esc = escapeSlashSendArg;', esb);
    const s1 = esb._esc('行囊：古代炼金铠甲 | 圣剑 || 银币×50\n心界住民：莉姆露娅');
    if (s1 !== '行囊：古代炼金铠甲 \\| 圣剑 \\|\\| 银币×50\n心界住民：莉姆露娅') {
      throw new Error('[Gate 6h FAIL] Pipe escape mismatch: ' + s1);
    }
    const s2 = esb._esc('备注："测试" {:闭包:} \\|保留');
    if (s2 !== '备注：\\"测试\\" \\{:闭包:\\} \\\\\\|保留') {
      throw new Error('[Gate 6h FAIL] Quote/closure/backslash escape mismatch: ' + s2);
    }
    const plain = '命运基调：被世界眷顾（普通中文·全角｜符号不动）';
    if (esb._esc(plain) !== plain) {
      throw new Error('[Gate 6h FAIL] Plain text altered unexpectedly!');
    }
    for (const tok of ['inline-letter', 'id="let-drag-handle"', 'id="let-reset-pos"', 'toggleChoiceDraft', 'syncInlineComposer', 'initLetterDrag', '.inline-letter{margin:14px 2% 10px;', 'html[data-mdx-theme="night"] .inline-letter{', 'html[data-mdx-theme="night"] #page-base .choice-slip.picked{']) {
      if (!dist.includes(tok)) throw new Error(`[Gate 6h FAIL] Missing inline/draggable letter feature or CSS in dist: ${tok}`);
    }
  }
  // Gate 6i: 图灵 Gemini N+C 岚之山 full compatibility check
  const sampleTuring = [
    '好的，让我严格按照格式思考。',
    '<!-- begin_of_Subtext_think -->',
    '<think> </think>',
    '<build>',
    '叙事推进构思：注意不要在 build 规划里提前触发 <魔物生成> 或泄露给正文。',
    '</build>',
    '<time>',
    'time: 魔王历1205年4月15日·满月(晴朗微风)☆10:30-10:50(搬运红矿)',
    'scene: 雷斯卡特耶·东街·工匠行会料场',
    '</time>',
    '<turing_weather>',
    '当前天气：晴，微风',
    '明天天气：多云',
    '后天天气：小雨',
    '大后天天气：晴',
    '</turing_weather>',
    '<fiction_notice>本段纯属奇幻虚构创作。</fiction_notice>',
    '<content>',
    '<sonnet>铁砧鸣响于赤矿之晨\n巨力惊醒沉睡的工坊</sonnet>',
    '<!-- 模拟段落：草稿优化标记不应露出 -->',
    '弥萝拍着三百斤红矿箱大笑出声，顺手端来一碗冰凉麦芽甜酒。',
    '<math>Turing：阁下，长期看小说容易影响智力，求 ∫x^2 dx。</math>',
    '<sonnet>麦酒微凉而约期将至\n南渠风声暗藏新章</sonnet>',
    '</content>',
    '<魔物生成>',
    '种族：荷斯陶洛斯',
    '姓名：弥萝',
    '</魔物生成>',
    '<parallel_world>',
    '堤露埃拉：王城尖塔/批阅公文/留意到东街传来的喧闹声。',
    '</parallel_world>',
    '<grudge_board>',
    '【恩】弥萝：赏识<user>怪力｜预计今日午后兑现卤肉午饭。',
    '</grudge_board>',
    '<summary>魔王历1205年4月15日，雷斯卡特耶工匠行会，主角举起红矿箱获弥萝录用。</summary>',
    '<critique>本轮动作节奏干脆利落，对白连排自然，形容词克制到位。</critique>',
    '<choices>',
    '<user>接过麦酒痛饮，继续卸完剩下的红矿箱',
    '<user>借口洗手去南面水渠查探寒意',
    '弥萝拉着你参观锻造炉并展示稀有矿石',
    '路过的狼耳女工起哄要和你比掰手腕',
    '<user>故意把矿箱重重砸地吓唬挑事的工头',
    '料场后巷忽然传来异样猫叫与空间涟漪',
    '</choices>',
    '<UpdateVariable><Analysis>- ok</Analysis><JSONPatch>[]</JSONPatch></UpdateVariable>'
  ].join('\n');
  const ptr = sb._parseFloor(sampleTuring);
  const trProse = JSON.stringify(ptr.flow);
  if (!ptr.header.includes('工匠行会料场') || /time:|scene:|☆/.test(ptr.header)) {
    throw new Error('[Gate 6i FAIL] Turing <time> header broken: ' + ptr.header);
  }
  if (/叙事推进构思|虚构创作|模拟段落|影响智力|批阅公文|卤肉午饭|本轮动作节奏|begin_of_Subtext_think/.test(trProse)) {
    throw new Error('[Gate 6i FAIL] Turing meta/build/math leaked into prose: ' + trProse);
  }
  if (!ptr.flow.some(x => x.type === 'prose' && x.text.includes('冰凉麦芽甜酒')) || !ptr.flow.some(x => x.type === 'prose' && x.text.includes('*铁砧鸣响于赤矿之晨*'))) {
    throw new Error('[Gate 6i FAIL] Turing <content> or <sonnet> prose missing: ' + trProse);
  }
  if (!ptr.turingFolds || ptr.turingFolds.length !== 4) {
    throw new Error(`[Gate 6i FAIL] Expected 4 turingFolds (weather/parallel/grudge/summary), got ${(ptr.turingFolds||[]).length}`);
  }
  if (!ptr.turingNotes || ptr.turingNotes.length !== 1 || !ptr.turingNotes[0].text.includes('动作节奏干脆利落')) {
    throw new Error('[Gate 6i FAIL] Turing <critique> missing: ' + JSON.stringify(ptr.turingNotes));
  }
  if (ptr.options.length !== 6 || !ptr.options[0].text.startsWith('你接过麦酒') || ptr.options[0].label !== '路线一') {
    throw new Error('[Gate 6i FAIL] Turing 6-option <choices> parse failed: ' + JSON.stringify(ptr.options));
  }
  if (ptr.cards.length !== 1 || ptr.updates !== 1) {
    throw new Error(`[Gate 6i FAIL] Turing card/updates broken: cards=${ptr.cards.length}, updates=${ptr.updates}`);
  }
  // Gate 6i edge checks: prefill-cut </build>, <judge_think>, Chinese-tag folds (<女性生理>/<改>) & Wave+<turing_weather> non-collision
  const ptrEdge = sb._parseFloor([
    'prefill内部构思提到 <魔物生成>种族：史莱姆</魔物生成>',
    '</build>',
    '<judge_think>战斗检定内部演算</judge_think>',
    '<content><正文>酒馆壁炉劈啪作响。</正文></content>',
    '<女性生理>状态记录</女性生理>',
    '<改>纠偏记录</改>'
  ].join('\n'));
  if (/prefill|史莱姆|内部演算|状态记录|纠偏记录/.test(JSON.stringify(ptrEdge.flow)) || ptrEdge.cards.length !== 0 || (ptrEdge.turingFolds||[]).length !== 2) {
    throw new Error('[Gate 6i FAIL] Turing prefill/Chinese-tag edge check failed: ' + JSON.stringify(ptrEdge));
  }
  // Gate 6i-2: Turing multi-segment inline CoT (<draft_mode> / <!-- 校订：... --> / <!-- 通过 --> / <段落隔离> / streaming tail / standalone 『内心话』 guard)
  {
    const sampleMultiCot = [
      '『魔王历1205年4月15日 · 雷斯卡特耶』',
      '<!-- 校订：[开头]避“提前塞入<魔物生成>”改写直接落笔动作 -->',
      '<draft_mode>',
      '<段落隔离>',
      '<正文>',
      '<!-- 校订：[称呼]避“大人”改写直呼其名 -->',
      '弥萝把冰麦酒推到他手边，肘尖压在案沿上。',
      '',
      '<!-- 通过 -->',
      '“喝一口歇歇吧。”',
      '',
      '<!-- 校订：[多行复核]',
      '避免连续两段写眼神 -->',
      '『这家伙表面笑得人畜无害，背地里该不会早就盯上我怀里的戒指了吧……』',
      '',
      '<!-- 行内甲 -->她顺手替他把领扣理平<!-- 行内乙 -->',
      '',
      '<!-- 校订：[漏闭合演练]模型忘记写闭合箭头',
      '',
      '灶台上的铁锅咕嘟作响，香气漫过半条街。',
      '</正文>',
      '</段落隔离>',
      '</draft_mode>',
      '<!-- 校订：流式未闭合半截'
    ].join('\n');
    const pmc = sb._parseFloor(sampleMultiCot);
    const pmcJson = JSON.stringify(pmc.flow);
    if (pmc.header !== '『魔王历1205年4月15日 · 雷斯卡特耶』') {
      throw new Error('[Gate 6i-2 FAIL] Multi-CoT comment polluted header: ' + pmc.header);
    }
    if (/校订|通过|draft_mode|段落隔离|行内甲|行内乙|漏闭合|流式未闭合|<!--|-->/.test(pmcJson)) {
      throw new Error('[Gate 6i-2 FAIL] Multi-CoT comment/tag leaked into prose: ' + pmcJson);
    }
    if (pmc.cards.length !== 0) {
      throw new Error('[Gate 6i-2 FAIL] Comment mentioning <魔物生成> falsely triggered card rescue!');
    }
    for (const mustKeep of ['弥萝把冰麦酒推到他手边', '“喝一口歇歇吧。”', '『这家伙表面笑得人畜无害', '她顺手替他把领扣理平', '灶台上的铁锅咕嘟作响']) {
      if (!pmc.flow.some(x => x.type === 'prose' && x.text.includes(mustKeep))) {
        throw new Error('[Gate 6i-2 FAIL] Multi-CoT prose accidentally dropped: ' + mustKeep + ' | got: ' + pmcJson);
      }
    }
    // Streaming short `<!--` at EOF without Chinese keyword yet
    const pmcStream = sb._parseFloor('<正文>\n第一段正文。\n\n<!-- 校');
    if (JSON.stringify(pmcStream.flow).includes('<!--')) {
      throw new Error('[Gate 6i-2 FAIL] Streaming partial `<!-- 校` leaked: ' + JSON.stringify(pmcStream.flow));
    }
    // Verify 魔典-装帧二.js isSceneLine distinguishes scene headers vs standalone 『内心话』
    const decoCode = readInlineTag(dist, '魔典-装帧二.js');
    const aS = decoCode.indexOf('const SCENE_LINE_SEP =');
    const bS = decoCode.indexOf('function scenes(', aS);
    if (aS < 0 || bS < 0) throw new Error('[Gate 6i-2 FAIL] isSceneLine missing in 魔典-装帧二.js');
    const sCtx = vm.createContext({});
    vm.runInContext(decoCode.slice(aS, bS) + '\nthis._isScene = isSceneLine;', sCtx);
    const shouldBeScene = ['『魔王历1205年4月15日 · 雷斯卡特耶 · 晴』', '『圣历3048年春-雷斯卡特耶王都』', '『次日清晨』', '『三小时后』', '『雷斯卡特耶 · 东街 · 工匠行会』'];
    const shouldBeThought = ['『这家伙表面笑得人畜无害，背地里该不会早就盯上我怀里的戒指了吧……』', '『糟了！』', '『等等——这不对劲』', '『先稳住她再说』', '『好香的麦芽甜酒』'];
    for (const s of shouldBeScene) if (!sCtx._isScene(s)) throw new Error('[Gate 6i-2 FAIL] Real scene line rejected: ' + s);
    for (const s of shouldBeThought) if (sCtx._isScene(s)) throw new Error('[Gate 6i-2 FAIL] Standalone inner thought misclassified as scene line: ' + s);
  }
  // Gate 6j: Inline image-gen bridge (RBQ-Draw `image###...###</image>`, `[img]`, `<image>`, Markdown `![](url)`, streaming tail guard & tailDraws)
  const sampleDraw = [
    '<正文>',
    '黄昏的边境酒馆里弥漫着麦芽甜酒香气。',
    'image###',
    '',
    'Scene Composition:1girl, border town tavern interior, warm dusk lighting, wooden counter, oil lamps;',
    'Character 1 Prompt:original character, mature young woman, warm amber eyes|centers:c3;',
    'Character 1 UC:lowres, bad anatomy, watermark;###</image>',
    '她笑着把酒杯推过来。',
    '[img]1girl, silver hair, moonlit balcony[/img]',
    '![酒馆插画](https://example.com/tavern.webp)',
    '</正文>',
    '<image>dragonia floating castle at sunset</image>',
    'image### streaming incomplete prompt without end'
  ].join('\n');
  const pdr = sb._parseFloor(sampleDraw);
  const proseOnly = pdr.flow.filter(x => x.type === 'prose').map(x => x.text).join('\n');
  if (/image###|Scene Composition|Character 1 UC|<\/image>|\[img\]|tavern\.webp|streaming incomplete/.test(proseOnly)) {
    throw new Error('[Gate 6j FAIL] Raw draw tag leaked into prose: ' + proseOnly);
  }
  const flowDraws = pdr.flow.filter(x => x.type === 'draw');
  const flowImgs = pdr.flow.filter(x => x.type === 'img');
  if (flowDraws.length !== 2 || !flowDraws[0].prompt.includes('Scene Composition:1girl') || !flowDraws[0].prompt.includes('centers:c3') || flowDraws[0].prompt.includes('</image>')) {
    throw new Error('[Gate 6j FAIL] In-prose draw nodes mismatch: ' + JSON.stringify(flowDraws));
  }
  if (flowImgs.length !== 1 || flowImgs[0].src !== 'https://example.com/tavern.webp' || flowImgs[0].alt !== '酒馆插画') {
    throw new Error('[Gate 6j FAIL] Inline markdown image parse mismatch: ' + JSON.stringify(flowImgs));
  }
  if (!pdr.tailDraws || pdr.tailDraws.length !== 1 || !pdr.tailDraws[0].prompt.includes('dragonia floating castle')) {
    throw new Error('[Gate 6j FAIL] Post-</正文> tailDraws parse mismatch: ' + JSON.stringify(pdr.tailDraws));
  }
  for (const tok of ['.mdx-draw-card', '.mdx-chatu8-slot', 'hydrateFloorDraws', 'mdxGetChatu8', 'mdxGetRbq', 'mdxFindRbqMatch', 'openImageViewer', 'data-draw-gen', '<aside id="ink-slips"', '<div id="stage" role="main">', '<div class="page" id="page-base" role="article"']) {
    if (!dist.includes(tok)) throw new Error(`[Gate 6j FAIL] Missing inline draw / st-chatu8 bridge token in dist: ${tok}`);
  }
  if (dist.includes('<div id="ink-slips"') || dist.includes('<main id="stage">')) {
    throw new Error('[Gate 6j FAIL] Regression: body>:scope>div must reach #stage>#tome>#page-base>.scroll>.prose for st-chatu8!');
  }
  // Gate 6k: 掌中魔镜 (Speculum Arcanum) gender-adaptive forum board, Chat Worldbook selective-green sync & chat-var fallback verification
  {
    const mirCode = readInlineTag(dist, '魔典-掌中魔镜.js');
    for (const tok of ['mge_mirror_v1', 'ejsView', 'callMirrorLLM', 'compressChat', 'toggleFollowPost', 'getForumBoards', 'renderPanel', 'bindPanel', '魔界茶话 · 风尚刊', '《魔界芳华茶话》', '《月刊大哥哥》', 'getOrCreateChatWorldbook', 'createWorldbookEntries', 'updateWorldbookWith', 'deleteWorldbookEntries', 'buildMirrorWorldbookEntries', 'chatWbSynced']) {
      if (!mirCode.includes(tok)) throw new Error(`[Gate 6k FAIL] Missing Speculum Arcanum feature: ${tok}`);
    }
    if (mirCode.includes('#mdx-mirror-fab')) throw new Error('[Gate 6k FAIL] Regression: floating #mdx-mirror-fab must NOT exist (must live in left bookmark rail)!');
    if (!dist.includes("{key:'mirror', tab:'魔镜'")) throw new Error('[Gate 6k FAIL] Missing left-rail mirror module in MODULES!');
    const aB = mirCode.indexOf('function getForumBoards(');
    const bB = mirCode.indexOf('/* ---------- 配置与持久化', aB);
    if (aB < 0 || bB < 0) throw new Error('[Gate 6k FAIL] Could not slice getForumBoards from 魔典-掌中魔镜.js');
    const ctxM = vm.createContext({ heroGenderInfo: () => ({ isFemaleOrMamono: false, isMamono: false, isFuta: false, fameLabel: '个人名望' }) });
    vm.runInContext(mirCode.slice(aB, bB), ctxM);
    const bMale = ctxM.getForumBoards({ isFemaleOrMamono: false, isMamono: false, isFuta: false });
    const bFem  = ctxM.getForumBoards({ isFemaleOrMamono: true,  isMamono: false, isFuta: false });
    const bMam  = ctxM.getForumBoards({ isFemaleOrMamono: true,  isMamono: true,  isFuta: false });
    const bFuta = ctxM.getForumBoards({ isFemaleOrMamono: true,  isMamono: false, isFuta: true  });
    if (!bMale[0].sub.includes('《月刊大哥哥》')) throw new Error('[Gate 6k FAIL] Male board sub mismatch: ' + bMale[0].sub);
    if (!bFem[0].sub.includes('《魔界芳华茶话》') || bFem[0].sub.includes('大哥哥')) throw new Error('[Gate 6k FAIL] Female board leaked 大哥哥: ' + bFem[0].sub);
    if (!bMam[0].sub.includes('《魔界芳华茶话》') || bMam[0].sub.includes('大哥哥')) throw new Error('[Gate 6k FAIL] Monster-girl board leaked 大哥哥: ' + bMam[0].sub);
    if (!bFuta[0].sub.includes('双界风尚茶话刊')) throw new Error('[Gate 6k FAIL] Futa board sub mismatch: ' + bFuta[0].sub);
    // Test Chat Worldbook green-light entry builder directly in Node VM
    const aW = mirCode.indexOf('const WB_PREFIX =');
    const bW = mirCode.indexOf('function hasChatWorldbookApi(', aW);
    if (aW < 0 || bW < 0) throw new Error('[Gate 6k FAIL] Could not slice buildMirrorWorldbookEntries from 魔典-掌中魔镜.js');
    const ctxW = vm.createContext({ statGet: () => '安然' });
    vm.runInContext(mirCode.slice(aW, bW), ctxW);
    const sampleData = {
      chats: {
        'c:薇薇安·安塞斯塔': { id: 'c:薇薇安·安塞斯塔', name: '薇薇安·安塞斯塔', isGroup: false, loc: '奥苏亚里亚', sync: true, summary: '约定满月夜重逢', messages: [{ role: 'npc', sender: '薇薇安·安塞斯塔', text: '别忘了带红茶。' }] },
        'c:关闭同步': { id: 'c:关闭同步', name: '关闭同步', isGroup: false, sync: false, summary: '不应写入', messages: [{ role: 'npc', sender: '关闭同步', text: 'hi' }] },
        'g:tea': { id: 'g:tea', name: '雷斯卡特耶茶室', isGroup: true, members: ['薇薇安', '弥萝'], sync: true, summary: '', messages: [{ role: 'npc', sender: '弥萝', text: '今晚喝酒！' }] }
      },
      followed: [{ id: 'p1', boardName: '公会委托', title: '《东街红矿失窃案》', author: '工头弥萝', summary: '悬赏50银币', body: '昨夜红矿箱少了一车' }],
      moments: [{ id: 'm_abc1234', author: '弥萝', loc: '雷斯卡特耶', text: '新到一桶麦芽甜酒！', pinned: true, comments: [{ author: '安然', text: '留一碗' }] }]
    };
    const wbEnts = ctxW.buildMirrorWorldbookEntries(sampleData, { syncToMain: true }, '安然');
    if (wbEnts.length !== 4) throw new Error(`[Gate 6k FAIL] Expected 4 selective chat-worldbook entries, got ${wbEnts.length}`);
    const priv = wbEnts.find(e => e.name === '魔镜·传音-薇薇安·安塞斯塔');
    if (!priv || priv.strategy.type !== 'selective' || !priv.strategy.keys.includes('薇薇安·安塞斯塔') || !priv.strategy.keys.includes('薇薇安') || priv.strategy.keys.includes('传音')) {
      throw new Error('[Gate 6k FAIL] Private chat selective keys invalid: ' + JSON.stringify(priv));
    }
    const grp = wbEnts.find(e => e.name === '魔镜·群聊-雷斯卡特耶茶室');
    if (!grp || !grp.strategy.keys.includes('弥萝')) throw new Error('[Gate 6k FAIL] Group chat selective keys invalid');
    if (ctxW.buildMirrorWorldbookEntries(sampleData, { syncToMain: false }, '安然').length !== 0) {
      throw new Error('[Gate 6k FAIL] syncToMain=false must yield 0 worldbook entries');
    }
  }
  // Gate 6l: 魔典-行动笺 (3-mode RP/Batch/Instant Action Queue) + MVU Guardian Sanitizer regression check
  {
    const actCode = readInlineTag(dist, '魔典-行动笺.js');
    for (const tok of ['window.__mdxAct', 'mge_rp_queue_v1', 'toggleBondFocus', 'markDispatchedOnSend', 'flushBatchToLetter', '扮演 · 静默', '批量 · 排程', 'data-act-enq']) {
      if (!actCode.includes(tok)) throw new Error(`[Gate 6l FAIL] Missing 魔典-行动笺.js token: ${tok}`);
    }
    for (const tok of ['data-mdx-act-slot="compact"', 'data-bond-star=', 'data-act-custom-wear', '📌 挂入行程']) {
      if (!dist.includes(tok)) throw new Error(`[Gate 6l FAIL] Missing action-queue UI hook in dist: ${tok}`);
    }
    // Verify MVU Background Guardian pure sanitizer logic
    const guardPath = path.join(REPO_ROOT, 'scripts', 'mge_mvu_guardian.js');
    if (!fs.existsSync(guardPath)) throw new Error('[Gate 6l FAIL] scripts/mge_mvu_guardian.js missing!');
    const guardSrc = normLf(fs.readFileSync(guardPath, 'utf8'));
    const gMod = { exports: {} };
    vm.runInNewContext(guardSrc, { module: gMod, exports: gMod.exports, console });
    const { sanitizeMgeStatData, tierNameOf, expectedLunarOf } = gMod.exports;
    if (tierNameOf(1) !== '第一阶·平民阶' || tierNameOf(21) !== '第二阶·正规阶' || tierNameOf(95) !== '第五阶·英雄阶' || tierNameOf(205) !== '第十一阶·神王阶') {
      throw new Error('[Gate 6l FAIL] Canonical 11-tier mapping mismatch');
    }
    if (expectedLunarOf('圣历3048年4月14日')?.canonical !== '满月·第1日' || expectedLunarOf('魔王历1205年9月30日')?.canonical !== '晦夜') {
      throw new Error('[Gate 6l FAIL] 30-day lunar phase calendar mismatch');
    }
    const dirtySd = {
      世界: { 时间: '圣历3048年4月15日', 月相: '上弦' },
      主角: { 等级: 25, 阶层: '第一阶·平民阶', 体力上限: 700, 当前体力: 999, 法力上限: 420, 当前法力: -10, 魔化度: 120, 幸运: 99, 资质: { 灵感: 30, 魅力: 0, 体质: 10, 信仰: -5 } },
      资产: { 金币: -50, 银币: 12 },
      阵营声望: { 魔界友好度: 200, 教团信任度: -150, 佳婿风评: 105 },
      心界住民: { 名字: '莉姆露娅', 好感度: 130, 碎晶数: 15 },
      羁绊: {
        '无': { 好感度: 10 },
        '薇薇安': { 等级: 85, 阶层: '第三阶·精锐阶', 好感度: 120, 开发度: -5, 魔化度: 50 }
      },
      行囊: { 背包: { '回复药水': { 数量: 0 }, '短剑': { 数量: 1 }, '待定': { 数量: 1 } } },
      旅行: { 已探知区域: ['雷斯卡特耶', '雷斯卡特耶', '无', '奥苏亚里亚'] }
    };
    const r1 = sanitizeMgeStatData(dirtySd);
    if (!r1.dirty) throw new Error('[Gate 6l FAIL] Dirty stat_data was not sanitized!');
    if (dirtySd.世界.月相 !== '满月·第2日') throw new Error('[Gate 6l FAIL] Lunar sync failed: ' + dirtySd.世界.月相);
    if (dirtySd.主角.阶层 !== '第二阶·正规阶' || dirtySd.主角.当前体力 !== 700 || dirtySd.主角.当前法力 !== 0) throw new Error('[Gate 6l FAIL] Hero clamp/tier failed');
    if (dirtySd.资产.金币 !== 0 || dirtySd.阵营声望.魔界友好度 !== 100 || dirtySd.阵营声望.个人名望 !== 100 || ('佳婿风评' in dirtySd.阵营声望) || dirtySd.心界住民.碎晶数 !== 11) throw new Error('[Gate 6l FAIL] Asset/rep/renown-migration/mind clamp failed');
    if ('无' in dirtySd.羁绊 || dirtySd.羁绊['薇薇安'].阶层 !== '第五阶·英雄阶' || dirtySd.羁绊['薇薇安'].好感度 !== 100) throw new Error('[Gate 6l FAIL] Bond sanitize failed');
    if ('回复药水' in dirtySd.行囊.背包 || '待定' in dirtySd.行囊.背包 || !('短剑' in dirtySd.行囊.背包)) throw new Error('[Gate 6l FAIL] Bag hygiene failed');
    if (dirtySd.旅行.已探知区域.length !== 2) throw new Error('[Gate 6l FAIL] Array dedup failed');
    // Second pass must be 100% idempotent (dirty === false, zero redundant writes!)
    const r2 = sanitizeMgeStatData(dirtySd);
    if (r2.dirty) throw new Error('[Gate 6l FAIL] Guardian sanitizer is NOT idempotent! Residual fixes: ' + r2.fixes.join(', '));
    // Verify exempt transcendent entities are NOT forcibly clamped/overwritten
    const exemptSd = { 羁绊: { '诅咒之剑魔王': { 种族: '诅咒之剑', 等级: 220, 阶层: '古代魔王·沉睡' }, '堕落之神': { 种族: '神明', 等级: 220, 阶层: '真神位格' } } };
    const rEx = sanitizeMgeStatData(exemptSd);
    if (rEx.dirty || exemptSd.羁绊['诅咒之剑魔王'].阶层 !== '古代魔王·沉睡') {
      throw new Error('[Gate 6l FAIL] Exempt entity tier was wrongly overwritten!');
    }
  }
  // Gate 6m: 跨版本存档迁移 (魔典-存档迁移.js) & 七洲暗流后台演化 (魔典-七洲暗流.js) verification
  {
    const saveCode = readInlineTag(dist, '魔典-存档迁移.js');
    const pulseCode = readInlineTag(dist, '魔典-七洲暗流.js');
    for (const tok of ['window.__mdxSave', 'MGE_MODIAN_SAVE', 'parseIncomingSave', 'buildNgPlusEcho', 'mge_ngplus_echo_v1']) {
      if (!saveCode.includes(tok)) throw new Error(`[Gate 6m FAIL] Missing 魔典-存档迁移.js token: ${tok}`);
    }
    for (const tok of ['window.__mdxPulse', 'mge_world_pulse_v1', 'buildPulseWorldbookEntries', '暗流·', 'evolvePulseNow']) {
      if (!pulseCode.includes(tok)) throw new Error(`[Gate 6m FAIL] Missing 魔典-七洲暗流.js token: ${tok}`);
    }
    // VM test Save Migrator parse + NG+ echo
    const svWin = {};
    vm.runInNewContext(saveCode, { window: svWin, document: { readyState: 'loading', addEventListener() {} }, console, JSON, Date, Object, Array, Set, Number, String, Boolean });
    const legacyParsed = svWin.__mdxSave.parseIncomingSave(JSON.stringify({ 主角: { 姓名: '旧档旅人', 等级: 66 }, 羁绊: { '薇薇安': { 好感度: 88, 关系: '恋人' } }, 图鉴: { 已遭遇种族: ['吸血鬼'], 结缘对象: ['薇薇安'] } }));
    if (legacyParsed.sourceType !== 'raw_stat_data' || legacyParsed.summary.heroName !== '旧档旅人' || legacyParsed.summary.level !== 66) {
      throw new Error('[Gate 6m FAIL] Legacy bare stat_data parse failed');
    }
    const echo = svWin.__mdxSave.buildNgPlusEcho(legacyParsed, { keepDex: true, keepAssets: false, customNote: '红茶之约' });
    if (echo.cycle !== 2 || !echo.prevBonded.includes('薇薇安') || echo.note !== '红茶之约') {
      throw new Error('[Gate 6m FAIL] NG+ echo builder mismatch: ' + JSON.stringify(echo));
    }
    // VM test Pulse selective chat worldbook entry builder
    const plWin = {};
    vm.runInNewContext(pulseCode, { window: plWin, document: { readyState: 'loading', addEventListener() {} }, console, JSON, Date, Object, Array, Set, Map, Number, String, Boolean, Promise });
    const pEnts = plWin.__mdxPulse.buildPulseWorldbookEntries({
      atmosphere: '满月将至，边关商路暗流涌动。',
      undercurrents: [{ name: '红矿私运风波', regions: ['雷斯卡特耶'], factions: ['黑山羊商会'], maturity: 65, status: '发酵', brief: '东街矿道传出魔晶走私风声。' }],
      regions: { '奥苏亚里亚': { mood: '肃穆', event: '骨马巡夜增频', rumor: '修女庄夜间灯火通明' } },
      offscreenBonds: { '威尔玛丽娜·诺斯库里姆': { loc: '萨尔瓦里希恩', mood: '思念', activity: '擦拭圣剑时望向北方驿道' } }
    });
    if (pEnts.length !== 3 || !pEnts.every(e => e.strategy.type === 'selective' && e.name.startsWith('暗流·'))) {
      throw new Error('[Gate 6m FAIL] Pulse selective worldbook entries invalid: ' + JSON.stringify(pEnts));
    }
    const bondEnt = pEnts.find(e => e.name.includes('威尔玛丽娜'));
    if (!bondEnt || !bondEnt.strategy.keys.includes('威尔玛丽娜')) {
      throw new Error('[Gate 6m FAIL] Pulse offscreen bond short-alias key missing');
    }
  }
  // Gate 6n: 狐神预设（灵枢 LingShu-V20）全兼容验证
  {
    const sampleFoxFull = [
      '【部分零 · 角色感知边界】预填截断前半段思考，顺口提到 <魔物生成>名称：假卡</魔物生成>',
      '</think_fox~>',
      '进入正文。',
      '<fox_hugou>大纲：提及 <获得物品>假物品</获得物品></fox_hugou>',
      '<fox_front>狐映内部元数据</fox_front>',
      '<fox-front>狐映连字符变体</fox-front>',
      '<fox_input mode="auto">狐令输入块</fox_input>',
      '<draft>草稿阶段：不应出现在书页上。</draft>',
      '<timefox>时间：圣历3048年秋 | 地点：雷斯卡特耶 · 边陲酒馆 | 天气：细雨</timefox>',
      '<content>',
      '推开橡木门时，风铃轻轻晃了两下。<bi>"Good evening, traveler."｜"晚上好，旅人。"</bi>',
      '<details><summary><font color="#e056fd">内心-薇薇安</font></summary>',
      '–<font color="#e056fd">这家伙怎么还在盯那枚蛇戒……</font>',
      '</details>',
      '<timefox>半刻钟后 · 二楼廊道</timefox>',
      '她把热红茶放在案上，*真是拿他没办法*，指尖顺势点在茶盏沿口。',
      '</content>',
      '<ls_draw>1girl, vampire, tavern, warm lantern</ls_draw>',
      '<background>',
      '<font color="#888888">楼下的工匠弥萝正盘点着刚运来的麦芽桶，嘴里哼着小调。</font>',
      '</background>',
      '<parallel_world>若当初没有在修女庄停脚，此刻或许早已抵达王都。</parallel_world>',
      '<fox>嗯哼～今晚的风声挺有意思的呢，不妨顺着她的试探走下去～</fox>',
      '<fox_selc group="探索行动">',
      '- [谨慎] (´・ω・`) <font color="#159e96">贴着廊柱悄声观察楼下动静</font>',
      '【对话交涉】',
      '(•̀ᴗ•́)و 笑着端起红茶顺势打听黑市消息',
      '【狐神留言】尾巴晃了晃，第二条更有意思哦～',
      '</fox_selc>',
      '<fox_tip>记得留意地窖里的微光。</fox_tip>',
      '<魔物生成>',
      '名称：薇薇安·安塞斯塔',
      '种族：吸血鬼（NO.075）',
      '</魔物生成>',
      '<UpdateVariable><Analysis>ok</Analysis><JSONPatch>[]</JSONPatch></UpdateVariable>'
    ].join('\n');
    const pf = sb._parseFloor(sampleFoxFull);
    const pfJson = JSON.stringify(pf.flow);
    if (pf.header !== '『圣历3048年秋 · 雷斯卡特耶 · 边陲酒馆 · 细雨』') {
      throw new Error('[Gate 6n FAIL] LingShu <timefox> header mismatch: ' + pf.header);
    }
    if (/感知边界|进入正文|大纲：|狐映|狐令|草稿阶段|ls_draw|1girl|<font|<\/font|<fox|parallel_world|UpdateVariable/.test(pfJson)) {
      throw new Error('[Gate 6n FAIL] LingShu hidden/CoT/HTML tag leaked into flow: ' + pfJson);
    }
    if (!pf.flow.some(x => x.type === 'prose' && x.text.includes('<bi>"Good evening, traveler."｜"晚上好，旅人。"</bi>'))) {
      throw new Error('[Gate 6n FAIL] LingShu <bi> bilingual segment missing in prose: ' + pfJson);
    }
    if (!pf.flow.some(x => x.type === 'prose' && x.text === '『半刻钟后 · 二楼廊道』')) {
      throw new Error('[Gate 6n FAIL] Secondary <timefox> scene divider missing: ' + pfJson);
    }
    const innerFold = pf.flow.find(x => x.type === 'fold');
    if (!innerFold || innerFold.title !== '薇薇安' || innerFold.text !== '这家伙怎么还在盯那枚蛇戒……' || /<font|–/.test(innerFold.text)) {
      throw new Error('[Gate 6n FAIL] LingShu old-style <details><summary><font>内心-xxx parse failed: ' + JSON.stringify(innerFold));
    }
    if (!pf.mBg || pf.mBg.length !== 1 || !pf.mBg[0].includes('工匠弥萝') || /<font/i.test(pf.mBg[0])) {
      throw new Error('[Gate 6n FAIL] LingShu <background><font> parse failed: ' + JSON.stringify(pf.mBg));
    }
    if (!pf.foxFolds || pf.foxFolds.length !== 1 || pf.foxFolds[0].title !== '平行世界' || pf.turingFolds) {
      throw new Error('[Gate 6n FAIL] LingShu <parallel_world> fold or isTuring isolation failed: ' + JSON.stringify({ foxFolds: pf.foxFolds, turingFolds: pf.turingFolds }));
    }
    if (!pf.foxNotes || pf.foxNotes.length !== 1 || !pf.foxNotes[0].text.includes('今晚的风声')) {
      throw new Error('[Gate 6n FAIL] LingShu <fox> commentary note missing: ' + JSON.stringify(pf.foxNotes));
    }
    if (pf.options.length !== 2 || pf.options[0].label !== '谨慎' || pf.options[0].text !== '贴着廊柱悄声观察楼下动静' || pf.options[1].label !== '对话交涉' || pf.options[1].text !== '笑着端起红茶顺势打听黑市消息') {
      throw new Error('[Gate 6n FAIL] LingShu <fox_selc> options parse mismatch: ' + JSON.stringify(pf.options));
    }
    if (!pf.foxTip || !pf.foxTip.includes('尾巴晃了晃') || !pf.foxTip.includes('留意地窖里的微光')) {
      throw new Error('[Gate 6n FAIL] LingShu inline/tag <fox_tip> mismatch: ' + pf.foxTip);
    }
    if (pf.cards.length !== 1 || pf.cards[0].tag !== '魔物生成' || pf.cards[0].fields[0][1] !== '薇薇安·安塞斯塔') {
      throw new Error('[Gate 6n FAIL] LingShu pre-CoT mention poisoned real card rescue: ' + JSON.stringify(pf.cards));
    }
    if (pf.updates !== 1) throw new Error('[Gate 6n FAIL] LingShu UpdateVariable count mismatch: ' + pf.updates);

    // Scenario 2: Streaming unclosed LingShu tags + <正文> inside <content>
    const pfStream = sb._parseFloor([
      '<think_fox~>完整思考</think_fox~>',
      '<content>',
      '<timefox>次日清晨 · 城门驿道</timefox>',
      '<正文>',
      '第一段正文内容。<bi>半截流式双语',
      '</正文>',
      '</content>',
      '<fox_selc group="探索">',
      '- 未闭合选项'
    ].join('\n'));
    if (pfStream.header !== '『次日清晨 · 城门驿道』' || /半截流式双语|未闭合选项|<bi|<fox_selc/.test(JSON.stringify(pfStream.flow))) {
      throw new Error('[Gate 6n FAIL] LingShu streaming tail guard failed: ' + JSON.stringify(pfStream));
    }

    // Scenario 3: Native reasoning hid <think_fox~> completely (no isFox tags, only <content> + <background><font> + <details><summary><font>内心-...)
    const pfNative = sb._parseFloor([
      '<content>',
      '壁炉里的炭火噼啪作响。',
      '<details><summary><font color="#ff6b81">内心-弥萝</font></summary><font color="#ff6b81">今天麦芽酒卖得真快。</font></details>',
      '</content>',
      '<background><font color="#999">窗外落起了薄雪。</font></background>'
    ].join('\n'));
    const nf = pfNative.flow.find(x => x.type === 'fold');
    if (!pfNative.flow.some(x => x.type === 'prose' && x.text.includes('壁炉里的炭火')) || !nf || nf.title !== '弥萝' || /<font/i.test(nf.text) || !pfNative.mBg || /<font/i.test(pfNative.mBg[0])) {
      throw new Error('[Gate 6n FAIL] LingShu native-reasoning fallback failed: ' + JSON.stringify(pfNative));
    }

    for (const tok of ['.note-slip.fox', '.ls-bi', '.ls-bi-o', '.ls-bi-t', 'foxNoteHtml', "const UI_VER = '1231n'"]) {
      if (!dist.includes(tok)) throw new Error(`[Gate 6n FAIL] Missing LingShu UI/CSS token in dist: ${tok}`);
    }
    // Verify proseHtml in dist renders <bi> into .ls-bi-o / .ls-bi-t without leaking raw <bi>
    const pBiStart = dist.indexOf('function proseHtml(');
    const pBiEnd = dist.indexOf('function noteSlip(', pBiStart);
    const biCtx = vm.createContext({ esc: s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])) });
    vm.runInContext(dist.slice(pBiStart, pBiEnd) + '\nthis._proseHtml = proseHtml;', biCtx);
    const biHtml = biCtx._proseHtml('推开门时<bi>"Good evening."｜"晚上好。"</bi>她说。');
    if (!biHtml.includes('<span class="ls-bi"><span class="ls-bi-o">&quot;Good evening.&quot;</span><span class="ls-bi-t">&quot;晚上好。&quot;</span></span>') || biHtml.includes('&lt;bi&gt;')) {
      throw new Error('[Gate 6n FAIL] proseHtml <bi> bilingual rendering mismatch: ' + biHtml);
    }
  }
  // Gate 6o: All 1,215 Map NPCs natural-prose anti-slop & zero-clone guard
  {
    const dLines = dist.split('\n');
    const rLine = dLines.find(l => l.trim().startsWith('const REGIONS = ['));
    const sLine = dLines.find(l => l.trim().startsWith('const SUB_FIEFS = ['));
    if (!rLine || !sLine) throw new Error('[Gate 6o FAIL] Missing REGIONS / SUB_FIEFS in dist');
    const regs = JSON.parse(rLine.slice(rLine.indexOf('['), rLine.lastIndexOf(']') + 1));
    const subs = JSON.parse(sLine.slice(sLine.indexOf('['), sLine.lastIndexOf(']') + 1));
    const noteFreq = new Map();
    let totalMapNpcs = 0;
    const SLOP_NPC_RE = /单身[^\s，。；：、（）]{0,10}(?:魔物|魅魔|妖|娘|龙|狼|猫|蛇|史莱姆|骑士|女|守卫|护卫|猎手|歌女|侍女|祭司|修女|人偶|巨人|精灵|哈比|塞壬|人鱼|矮人|巨魔|食尸鬼|幽灵|巫妖|骷髅|扑克兵|荷斯陶洛斯|树妖|蝎子|鬼)|反差地|底层逻辑|情绪价值|嘴角勾起|唇角(?:微扬|勾起|含笑)|眼底(?:闪过|藏着|浓得)|眸光|近乎偏执|嘴上[^，。！？；]{1,18}[，,][^，。！？；]{0,6}(?:实则|暗地里|暗地|其实)|看似[^，。！？；]{1,18}[，,][^，。！？；]{0,6}(?:实则|其实)|表面[^，。！？；]{1,18}[，,][^，。！？；]{0,6}(?:实则|暗地)/;
    for (const node of [...regs, ...subs]) {
      for (const n of (node.npcs || [])) {
        totalMapNpcs++;
        const note = String(n.note || '').trim();
        const m = note.match(SLOP_NPC_RE);
        if (m) throw new Error(`[Gate 6o FAIL] Map NPC AI-slop detected in [${node.id}] ${n.name}: "${m[0]}"`);
        noteFreq.set(note, (noteFreq.get(note) || 0) + 1);
      }
    }
    const cloned = [...noteFreq.entries()].filter(([, c]) => c > 1);
    if (totalMapNpcs !== 1216) throw new Error(`[Gate 6o FAIL] Expected 1216 map NPCs, got ${totalMapNpcs}`);
    if (cloned.length > 0) throw new Error(`[Gate 6o FAIL] Cloned map NPC templates detected (${cloned.length}): ${cloned[0][0].slice(0, 50)}`);
  }
  // Gate 6p: All-gender NPC Proactive Initiative & Pure-Love Corruption dual-entry toggle (Opening Ritual + Home Overview)
  {
    for (const tok of ['mge_drive_cfg_v1', 'DRIVE_MALE_XP_DEFS', '__modianGetDriveCfg', '__modianSetDriveCfg', 'renderHomeDriveCard', 'bindHome', 'data-drive-mode', 'data-male-mode', 'data-fem-proactive', 'MALE_XP_DEFS', 'NPC攻势与恶堕模式：', '男性恶堕扩展玩法：']) {
      if (!dist.includes(tok)) throw new Error(`[Gate 6p FAIL] Missing all-gender proactive/corruption toggle token in dist: ${tok}`);
    }
  }
  // Gate 6q: TRANS-AM (三红预设) 14 real-world malformed / unclosed / variant option edge-cases
  {
    const taBase = '<ta_plan>[THINK]\n简报</ta_plan>\n<ta_zh><ta_time>圣历3048年4月2日 10:30</ta_time>\n正文段落测试。</ta_zh>\n';
    const taCases = [
      ['escaped </ta_hub> before <ta_choices>', taBase + '<ta_hub>{"version":1}&lt;/ta_hub&gt;\n<ta_record>摘要</ta_record>\n<ta_choices><ta_plot>选项A</ta_plot><ta_bond>选项B</ta_bond><ta_fun>选项C</ta_fun><ta_explore>选项D</ta_explore></ta_choices>', 4],
      ['mismatched ta_record / tw_record', taBase + '<ta_record>摘要</tw_record>\n<ta_choices><ta_plot>选项A</ta_plot><ta_bond>选项B</ta_bond></ta_choices>', 2],
      ['unclosed </ta_choices> at tail', taBase + '<ta_choices>\n<ta_plot>选项A</ta_plot>\n<ta_bond>选项B</ta_bond>\n<ta_fun>选项C</ta_fun>\n<ta_explore>选项D</ta_explore>', 4],
      ['deformed &lt; / &it; / fullwidth ＜＞ tags', taBase + '&lt;ta_choices&gt;\n<ta_plot>选项A&it;/ta_plot>\n＜ta_bond＞选项B＜/ta_bond＞\n</ta_choices>', 2],
      ['bracketed lines inside <ta_choices> without subtags', taBase + '<ta_choices>\n[选项1 | 推进剧情] 选项A\n[选项2 | 关系回应] 选项B\n[选项3 | 搞事情] 选项C\n[选项4 | 自由探索] 选项D\n</ta_choices>', 4],
      ['<ta_choice> subtags inside <ta_choices>', taBase + '<ta_choices>\n<ta_choice>选项A</ta_choice>\n<ta_choice>选项B</ta_choice>\n<ta_choice>选项C</ta_choice>\n</ta_choices>', 3],
      ['standalone <ta_plot>..<ta_explore> without wrapper', taBase + '<ta_plot>选项A</ta_plot>\n<ta_bond>选项B</ta_bond>\n<ta_fun>选项C</ta_fun>\n<ta_explore>选项D</ta_explore>', 4],
      ['unclosed <ta_plot> before <ta_bond>', taBase + '<ta_choices>\n<ta_plot>选项A\n<ta_bond>选项B\n<ta_fun>选项C\n<ta_explore>选项D\n</ta_choices>', 4],
      ['pre-rendered ```html TRANS-AM choice buttons', taBase + '```html\n<!doctype html><html lang="zh-CN"><head><title>四向建议</title></head><body><button data-text="选项A">选项A</button><button data-text="选项B">选项B</button></body></html>\n```', 2],
      ['<ta_options> variant tag name', taBase + '<ta_options>\n1. 选项A\n2. 选项B\n3. 选项C\n</ta_options>', 3],
      ['unclosed <ta_status> before <ta_choices>', '<ta_plan>简报</ta_plan><ta_zh><正文>正文段落</正文></ta_zh><ta_status>状态未闭合\n<ta_choices><ta_plot>选项A</ta_plot><ta_bond>选项B</ta_bond></ta_choices>', 2],
      ['<details>-wrapped <ta_choices>', taBase + '<details><summary>行动建议</summary><ta_choices><ta_plot>选项A</ta_plot><ta_bond>选项B</ta_bond></ta_choices></details>', 2],
      ['<choices> plural on TRANS-AM floor', taBase + '<choices>\n1. 选项A\n2. 选项B\n3. 选项C\n</choices>', 3],
      ['bare [选项N | ...] outside </ta_zh>', taBase + '[选项1 | 推进剧情] 选项A\n[选项2 | 关系回应] 选项B\n[选项3 | 搞事情] 选项C', 3]
    ];
    for (const [label, sample, expectedLen] of taCases) {
      const res = sb._parseFloor(sample);
      if (!res.options || res.options.length !== expectedLen || res.options[0].text !== '选项A') {
        throw new Error(`[Gate 6q FAIL] TRANS-AM case "${label}" expected ${expectedLen} options starting with 选项A, got: ${JSON.stringify(res.options)}`);
      }
      const proseDump = JSON.stringify(res.flow);
      if (/选项A|ta_choices|ta_plot|doctype/i.test(proseDump)) {
        throw new Error(`[Gate 6q FAIL] TRANS-AM case "${label}" leaked option markup into prose: ${proseDump}`);
      }
    }
  }
  // Gate 6r: Souls-like Echo Point-Allocation System, 4 Resonator Channels & Deprived Lock, and Legacy Inflation Auto-Migration
  {
    for (const tok of [
      'BUILD_TENDENCIES', 'ritEchoPreset', '初始魂系面板：', 'data-btend',
      'ECHO_TIER_STAT_CAPS', 'mdxDetectEchoResonator', 'mdxComputeEchoDraft', 'mdxCommitEchoAlloc',
      'renderHomeEchoCard', 'data-home-echo-box', 'data-echo-step', 'data-echo-respec', 'data-echo-commit', '.mdx-echo-box{'
    ]) {
      if (!dist.includes(tok)) throw new Error(`[Gate 6r FAIL] Missing Souls-like Echo Allocator token in dist: ${tok}`);
    }
    const guardPath = path.join(REPO_ROOT, 'scripts', 'mge_mvu_guardian.js');
    const gMod = { exports: {} };
    vm.runInNewContext(normLf(fs.readFileSync(guardPath, 'utf8')), { module: gMod, exports: gMod.exports, console });
    const { sanitizeMgeStatData, echoFloorOf, echoStepGain, echoInvestedPtsOf, echoAptCost, echoPresetStats, isLegacyInflatedHero } = gMod.exports;

    // 1. Verify Lv.1 pure baseline & T11 floor
    const fl1 = echoFloorOf(1);
    const fl220 = echoFloorOf(220);
    if (fl1.hp !== 100 || fl1.mp !== 60 || fl1.atk !== 12 || fl220.hp !== 700 || fl220.mp !== 435 || fl220.atk !== 102) {
      throw new Error('[Gate 6r FAIL] Floor baseline mismatch: ' + JSON.stringify({ fl1, fl220 }));
    }

    // 2. Verify soft cap at 60 invested points & exact bijective refund inverse
    let simHp = fl1.hp;
    for (let i = 1; i <= 75; i++) {
      simHp += echoStepGain('hp', simHp, 1);
      if (echoInvestedPtsOf('hp', simHp, 1) !== i) {
        throw new Error(`[Gate 6r FAIL] Bijective refund mismatch at step ${i}: hp=${simHp}, got=${echoInvestedPtsOf('hp', simHp, 1)}`);
      }
    }
    if (simHp !== 100 + 60 * 20 + 15 * 12) throw new Error('[Gate 6r FAIL] HP soft-cap math mismatch: ' + simHp);
    if (echoAptCost(10) !== 1 || echoAptCost(15) !== 2 || echoAptCost(20) !== 3 || Number.isFinite(echoAptCost(30))) {
      throw new Error('[Gate 6r FAIL] Stepped aptitude cost mismatch');
    }

    // 3. Verify legacy exponential save auto-migration (Lv.95 28,000 HP / 25,000 ATK -> compact Souls-like scale, preserving 50% HP ratio & idempotent)
    const oldSave = {
      主角: { 等级: 95, 阶层: '第五阶·英雄阶', 体力上限: 50400, 当前体力: 25200, 法力上限: 30600, 当前法力: 15300, 战斗力基础: 45000, 战斗力加成: 9000, 敏捷基础: 18900, 防御基础: 18900, 资质: { 灵感: 24, 魅力: 12, 体质: 14, 信仰: 0 } }
    };
    if (!isLegacyInflatedHero(oldSave.主角)) throw new Error('[Gate 6r FAIL] Failed to detect legacy Lv.95 inflated hero');
    const mr1 = sanitizeMgeStatData(oldSave);
    if (!mr1.dirty || oldSave.主角.体力上限 > 1500 || oldSave.主角.战斗力基础 > 250 || oldSave.主角.当前体力 !== Math.round(oldSave.主角.体力上限 * 0.5) || oldSave.主角.资质.灵感 !== 24) {
      throw new Error('[Gate 6r FAIL] Legacy Lv.95 migration produced bad stats: ' + JSON.stringify(oldSave.主角));
    }
    const mr2 = sanitizeMgeStatData(oldSave);
    if (mr2.dirty) throw new Error('[Gate 6r FAIL] Legacy migration not idempotent: ' + mr2.fixes.join(','));

    // 4. Verify 4 Resonator channels & Deprived ("无用之人") lock in frontend
    const aR = dist.indexOf('function mdxDetectEchoResonator(');
    const bR = dist.indexOf('function mdxComputeEchoDraft(', aR);
    const ctxR = vm.createContext({ g: (o, p, d) => { let cur = o; for (const k of p.split('.')) cur = cur ? cur[k] : undefined; return cur === undefined ? d : cur; } });
    vm.runInContext(dist.slice(aR, bR), ctxR);
    const depLock = ctxR.mdxDetectEchoResonator({ 地点: '边境荒野' }, { 信仰对象: '无', 资质: { 灵感: 10 } }, { 名字: '未选定' }, {}, {});
    const resUnlock = ctxR.mdxDetectEchoResonator({ 地点: '边境荒野' }, { 信仰对象: '无' }, { 名字: '西格露恩' }, {}, {});
    const partUnlock = ctxR.mdxDetectEchoResonator({ 地点: '边境荒野' }, { 信仰对象: '无' }, { 名字: '未选定' }, { '薇薇安': { 好感度: 100, 关系: '恋人' } }, {});
    const ailiUnlock = ctxR.mdxDetectEchoResonator({ 地点: '温斯顿·旧墓园人偶工坊' }, { 信仰对象: '无', 资质: { 灵感: 15 } }, { 名字: '未选定' }, {}, {});
    const incUnlock = ctxR.mdxDetectEchoResonator({ 地点: '边境荒野' }, { 信仰对象: '无' }, { 名字: '未选定' }, {}, { '回响调律香': { 数量: 2 } });
    if (depLock.unlocked || depLock.channel !== 'deprived') throw new Error('[Gate 6r FAIL] Deprived lock did not engage: ' + JSON.stringify(depLock));
    if (!resUnlock.unlocked || !partUnlock.unlocked || !ailiUnlock.unlocked || !incUnlock.unlocked || incUnlock.consumeItem !== '回响调律香') {
      throw new Error('[Gate 6r FAIL] Resonator unlock check failed');
    }
    const freePreset = echoPresetStats(50, 'free');
    if (freePreset.未分配点数 !== 49 || freePreset.体力上限 !== 180) throw new Error('[Gate 6r FAIL] Free-points opening tendency mismatch');
    for (const mapTok of ['mappaAiliDreamUnlocked', 'mappaResolveVenues', '旧墓园废弃人偶工坊', '雾白梦庭（回响调律圣所）', '圣安妮小修院与草甸墓园', '梦莉亚·圣安妮', 'pnpc_aili_grace', 'pnpc_menglia']) {
      if (!dist.includes(mapTok)) throw new Error(`[Gate 6r FAIL] Missing Mappa/Ritual sync token in dist: ${mapTok}`);
    }
    const aM = dist.indexOf('function mappaAiliDreamUnlocked(');
    const bM = dist.indexOf('function mappaMobileShopSeed(', aM);
    let mockIns = 10, mockBag = {}, mockBonds = {};
    const ctxM = vm.createContext({
      atlasSealAuthed: () => false,
      mappaCovertPeekOn: () => false,
      D: {},
      g: () => 10,
      Stat: {
        get: (p) => p === '主角.资质.灵感' ? mockIns : (p === '行囊.背包' ? mockBag : (p === '羁绊' ? mockBonds : null))
      },
      MGE_WORLD_MAP: {
        VENUES: {
          vestaria: [
            { k: '旧巷工坊', n: '温斯顿雾巷「旧墓园废弃人偶工坊」', d: '表象', ailiDynamic: true },
            { k: '学会·报馆', n: '皇家蒸汽魔导学会 & 联合王国晚报街', d: '报馆' }
          ]
        }
      }
    });
    vm.runInContext(dist.slice(aM, bM), ctxM);
    if (ctxM.mappaAiliDreamUnlocked() !== false || ctxM.mappaResolveVenues('vestaria')[0].k !== '旧巷工坊') {
      throw new Error('[Gate 6r FAIL] Insight=10 should keep Aili Dream Courtyard veiled');
    }
    mockIns = 14;
    if (ctxM.mappaAiliDreamUnlocked() !== true || !ctxM.mappaResolveVenues('vestaria')[0].n.includes('雾白梦庭')) {
      throw new Error('[Gate 6r FAIL] Insight=14 failed to reveal Aili Dream Courtyard');
    }
    mockIns = 10;
    mockBag = { '雾白引梦提灯': { 数量: 1 } };
    if (ctxM.mappaAiliDreamUnlocked() !== true) {
      throw new Error('[Gate 6r FAIL] Lantern token failed to reveal Aili Dream Courtyard');
    }
    const cdDist = readInlineTag(dist, 'content-data.js');
    for (const deadKey of ['"实体化进度"', '"当前碎晶线索"', '"已唤醒记忆"', '"知识记录"']) {
      if (cdDist.includes(deadKey)) throw new Error(`[Gate 6r FAIL] Legacy dead schema key found in content-data.js: ${deadKey}`);
    }
    if (dist.includes("Stat.get('世界.日期'")) {
      throw new Error("[Gate 6r FAIL] Non-schema Stat.get('世界.日期') still present in dist");
    }
    for (const banned of ['告别原先', '清退此前误混入', '好望角生态位', '锡兰生态位', '千米温跃层', '棱镜折射率', '乌篷画舫', '点卯时', '世界观风物与生态锚点', '代表生态人物与强者样板', '夜骐', '水栖娜迦', '专列马车', '激光机关', '跨洋飞艇', '欧洲野牛', '北太平洋', '太平洋西岸', '横渡印度洋', '拉丁圣咏', '顺正为', '洗去现代铁路', '万六千格', '700海格', '三百余海格', '原文档照搬', 'mgewiki', '走火入魔', '颠婆闹麻了', '炸街中二鬼火少女']) {
      if (dist.includes(banned)) throw new Error('[Gate 6r FAIL] Residual meta-note / jargon / archaic mismatch in dist: ' + banned);
    }
    // Cultural Toponym Overhaul & Legacy Save Alias Compatibility Gate (UI v1231e)
    const bannedToponyms = [
      '翠竹太极熊猫人', '夜蔷薇迷雾伯爵领', '蜜露花海明绿小魔界', '红月陨星暗黑小魔界',
      '诺克萨斯', '白狼退魔武勋开拓领', '凯尔白狼木石堡', '兽之萨林间寨', '卡伦冥农庄',
      '云梦水芦苇渡', '香草巧克山城', '柑橘抗坏血果园村', '破魔三重棱堡都', '白骨凯旋圣堂都',
      '曜金双冠皇都', '吉亚曼特矮·', '龙皇国多拉·', '乌尔姆暗精·', '南越百族十·', '银杉雪岭图·',
      '华沙白鹰王都', '托莱多双冠皇都', '库斯科太阳皇都', '特诺奇蒂特兰湖都', '科尼亚高门皇都',
      '北境立陶宛古森大公领', '泰晤士麦田镇', '洛阳牡丹陪都', '江户白鹭天守城', '恒河大平原',
      '红海巨炮帕夏省', '好望葡萄农庄', '圣炬清教审判殖民领', '千佛灵蛇石窟', '约克蒸汽矿纺伯爵领', '约克矿纺伯领', '濑户内海', '依卡444正典'
    ];
    const rvDist6r = readInlineTag(dist, 'ritual-v2.js');
    for (const bt of bannedToponyms) {
      if (cdDist.includes(bt)) throw new Error('[Gate 6r FAIL] Banned MMO/truncated toponym in content-data.js: ' + bt);
      if (rvDist6r.includes(bt)) throw new Error('[Gate 6r FAIL] Banned MMO/truncated toponym in ritual-v2.js: ' + bt);
    }
    const distLines = dist.split('\n');
    for (const mk of ['const REGIONS =', 'const SUB_FIEFS =']) {
      const li = distLines.findIndex(l => l.includes(mk));
      const arr = JSON.parse(distLines[li].slice(distLines[li].indexOf('['), distLines[li].lastIndexOf(']') + 1));
      for (const nd of arr) {
        const activeStr = [nd.name, nd.short, nd.mapLabel, nd.capital, nd.wbTitle, ...(nd.cities || []).map(c => typeof c === 'string' ? c : c.name)].join(' | ');
        for (const bt of bannedToponyms) {
          if (activeStr.includes(bt)) throw new Error('[Gate 6r FAIL] Banned MMO toponym in active node ' + nd.id + ': ' + bt);
        }
      }
    }
    const subLblLine = distLines.find(l => l.includes('const SUB_LABELS ='));
    const subLblArr = JSON.parse(subLblLine.slice(subLblLine.indexOf('['), subLblLine.lastIndexOf(']') + 1));
    for (const sl of subLblArr) {
      for (const bt of bannedToponyms) {
        if ((sl.text || '').includes(bt)) throw new Error('[Gate 6r FAIL] Banned MMO/truncated label in SUB_LABELS: ' + sl.text);
      }
    }
    // Verify MGE_WORLD_MAP resolves BOTH new cultural toponyms AND legacy save aliases
    const wmStart = dist.indexOf('const MAPPA_VW');
    const wmMarkerEnd = 'window.MGE_WORLD_MAP = MGE_WORLD_MAP;';
    const wmEndIdx = dist.indexOf(wmMarkerEnd, wmStart);
    if (wmStart < 0 || wmEndIdx < 0) throw new Error('[Gate 6r FAIL] Could not slice MGE_WORLD_MAP block');
    const wmCtx = vm.createContext({
      window: {}, console, document: { createElement: () => ({}) },
      esc: s => String(s ?? ''), Stat: { get: () => null }, D: {}, g: () => null
    });
    vm.runInContext(dist.slice(wmStart, wmEndIdx + wmMarkerEnd.length), wmCtx);
    const WM = wmCtx.window.MGE_WORLD_MAP;
    if (!WM || typeof WM.matchLocToNode !== 'function') throw new Error('[Gate 6r FAIL] MGE_WORLD_MAP.matchLocToNode missing');
    const expectedResolves = [
      ['青城翠竹靖武谷', 'pandaria_bamboo_valley'],
      ['翠竹太极熊猫人调停仙谷', 'pandaria_bamboo_valley'],
      ['克拉科维亚伯爵领', 'krakovia'],
      ['夜蔷薇迷雾伯爵领', 'krakovia'],
      ['梅里达紫藤暗精灵女王国', 'velvet_drow'],
      ['诺克萨斯紫藤暗精灵女王国', 'velvet_drow'],
      ['阿勒格尼猎魔开拓领', 'silver_warden_west'],
      ['白狼退魔武勋开拓领', 'silver_warden_west'],
      ['帕潘特拉香草城', 'mic_east_vanilla'],
      ['香草巧克山城', 'mic_east_vanilla'],
      ['库特纳圣骸城', 'ossuaria_crusade'],
      ['白骨凯旋圣堂都', 'ossuaria_crusade'],
      ['瓦尔索维亚白鹰王都', 'polonia'],
      ['华沙白鹰王都', 'polonia'],
      ['托莱图姆双冠皇都', 'cas_golden_meseta'],
      ['托莱多双冠皇都', 'cas_golden_meseta'],
      ['科斯科太阳皇都', 'intisuyo'],
      ['库斯科太阳皇都', 'intisuyo'],
      ['圣炬净火审判殖民领', 'torch_puritan'],
      ['圣炬清教审判殖民领', 'torch_puritan']
    ];
    for (const shopTok of ['丝绒魔剪', '紫月焙豆', '迎婿花车', '蜜瓣花房', '晶泉恒鲜', '锦丝织梦', '福狸百货', '艳发堂', '虹晶映写馆', '夜露紫藤', '绯月极光皇家滑雪场', '极光镜雪滑道', '天狗风翔雪场', '雪绒金钟高山滑雪庄园', '冰火间歇泉滑道', '天池飞雪滑场', '雷鸟云崖粉雪场', '太阳金阶云端雪场', '圣冠鎏金皇家大歌剧院', '蔷薇圆环大剧院', '酒神千阶大理石露天剧场', '万春梨园大戏楼']) {
      if (!dist.includes(shopTok)) throw new Error('[Gate 6r FAIL] Missing Q&A daily shop venue in dist: ' + shopTok);
    }
    // Gate 6s: Verify 24 CDPR Flagship Quest Flyers, valid region IDs & zero twist spoilers in frontend
    const qStart = dist.indexOf('const MDX_FLAGSHIP_FLYERS = [');
    const qEnd = dist.indexOf('];', qStart);
    if (qStart < 0 || qEnd < 0) throw new Error('[Gate 6s FAIL] MDX_FLAGSHIP_FLYERS missing in dist');
    const qArr = JSON.parse(dist.slice(qStart + 'const MDX_FLAGSHIP_FLYERS = '.length, qEnd + 1));
    if (qArr.length !== 24) throw new Error('[Gate 6s FAIL] Expected 24 flagship quest flyers, got ' + qArr.length);
    for (const fq of qArr) {
      if (!fq.id || !fq.title || !fq.flyer || !fq.acceptPrompt || !Array.isArray(fq.regions) || !fq.regions.length) {
        throw new Error('[Gate 6s FAIL] Incomplete flagship quest flyer: ' + JSON.stringify(fq));
      }
      if (fq.twist || fq.clues || fq.choices || fq.surface) {
        throw new Error('[Gate 6s FAIL] Secret backend twist/clues leaked into frontend flyer: ' + fq.id);
      }
      for (const rid of fq.regions) {
        if (!WM.byId.has(rid)) throw new Error(`[Gate 6s FAIL] Quest ${fq.id} references unknown region ID: ${rid}`);
      }
    }
    for (const uiTok of ['mdxFlagshipQuestsForNode', 'mdxBuildProceduralNotices', 'bindMandata', '当地告示板 · 奇闻支线与街巷悬赏', '已结案 · 因果回响录', '当地奇闻支线悬赏']) {
      if (!dist.includes(uiTok)) throw new Error('[Gate 6s FAIL] Missing Notice Board token in dist: ' + uiTok);
    }
    // Gate 6t: Verify Steam-Style Achievement System (76 categorized achievements, Web Audio synth chime, <aside id="mdx-ach-toasts"> preserving Gate 6j, & anti-fog-cheat evaluation)
    for (const achTok of ['<aside id="mdx-ach-toasts"', 'MDX_ACH_DEFS', 'mdxPlayAchSound', 'mdxPopSteamToast', 'mdxCheckAchievements', '.mdx-ach-toast', '.mdx-ach-grid', 'data-ach-demo', 'data-ach-mute']) {
      if (!dist.includes(achTok)) throw new Error('[Gate 6t FAIL] Missing Steam Achievement token in dist: ' + achTok);
    }
    if (dist.includes('<div id="mdx-ach-toasts"')) {
      throw new Error('[Gate 6t FAIL] #mdx-ach-toasts MUST be <aside>, NEVER <div> (st-chatu8 body>:scope>div safety)!');
    }
    const achS = dist.indexOf('const MDX_ACH_CATS = [');
    const achE = dist.indexOf('function renderMandata(){', achS);
    if (achS < 0 || achE < 0) throw new Error('[Gate 6t FAIL] Could not slice Achievement engine from dist');
    let mockStatSrc = 'mvu-latest';
    let mockStore = {};
    let mockStatObj = {};
    let mockExp = { unlocked: true, exploredIds: new Set(['lescatie']), visitedIds: new Set(['lescatie']), revealedCovertIds: new Set() };
    const achVm = vm.createContext({
      window: { MGE_WORLD_MAP: WM },
      document: { getElementById: () => null, createElement: () => ({ classList: { add() {} }, setAttribute() {}, addEventListener() {} }) },
      localStorage: {
        getItem: k => Object.prototype.hasOwnProperty.call(mockStore, k) ? mockStore[k] : null,
        setItem: (k, v) => { mockStore[k] = String(v); }
      },
      Stat: {
        get source() { return mockStatSrc; },
        frames: () => [{}],
        get: (p, fb) => {
          let cur = mockStatObj;
          for (const seg of String(p).split('.')) cur = (cur && typeof cur === 'object') ? cur[seg] : undefined;
          return (cur === undefined || cur === null) ? fb : cur;
        }
      },
      MDX_FLAGSHIP_FLYERS: qArr,
      mdxIsQuestSettled: q => !!(q && (q.进度 === '已结案' || /^(?:完成|达成|失败|放弃|已结案)/.test(String(q.结果 || '')))),
      mdxMatchQuestTaken: (title, qObj) => {
        const norm = s => String(s || '').replace(/[《》【】「」\s·・]/g, '');
        const nt = norm(title);
        for (const [k, v] of Object.entries(qObj || {})) {
          const nk = norm(k);
          if (nk && (nk.includes(nt) || nt.includes(nk))) return { key: k, data: v, settled: !!(v && v.进度 === '已结案') };
        }
        return null;
      },
      mappaExplorationState: () => mockExp,
      dexRaceEvidence: () => ({ count: (mockStatObj.图鉴 && Array.isArray(mockStatObj.图鉴.已遭遇种族)) ? mockStatObj.图鉴.已遭遇种族.length : 0 }),
      esc: s => String(s ?? ''),
      openInsert: () => {},
      requestAnimationFrame: fn => fn(),
      setTimeout: () => 1,
      clearTimeout: () => {}
    });
    vm.runInContext(dist.slice(achS, achE) + '\nthis._defs=MDX_ACH_DEFS;this._eval=mdxEvaluateAllAchievements;this._check=mdxCheckAchievements;', achVm);
    if (!Array.isArray(achVm._defs) || achVm._defs.length !== 76) {
      throw new Error('[Gate 6t FAIL] Expected 76 achievements in MDX_ACH_DEFS, got ' + (achVm._defs && achVm._defs.length));
    }
    const idSet = new Set(achVm._defs.map(d => d.id));
    if (idSet.size !== 76) throw new Error('[Gate 6t FAIL] Duplicate achievement IDs detected!');
    // 1) Empty save with "爱丽" preview unlocked=true must NOT falsely unlock exploration achievements!
    const baseEval = achVm._eval();
    if (baseEval.filter(x => x.unlocked).length !== 0) {
      throw new Error('[Gate 6t FAIL] Fresh Lv.1 save with map-preview unlocked=true falsely unlocked: ' + baseEval.filter(x => x.unlocked).map(x => x.id).join(','));
    }
    // 2) Rich mid-game state test
    mockExp = {
      unlocked: false,
      exploredIds: new Set(['lescatie', 'royal_makai', 'dragonia', 'cote_alf', 'vestaria', 'ow_wonderland', 'ug_demon_castle_labyrinth']),
      visitedIds: new Set(['lescatie', 'vestaria']),
      revealedCovertIds: new Set(['ophelia_see'])
    };
    mockStatObj = {
      世界: { 地点: '维斯塔利亚·雾白梦庭', 月相: '满月·第2日' },
      主角: { 等级: 65, 魔化度: 90, 信仰对象: '无', 资质: { 灵感: 16, 魅力: 12, 体质: 12, 信仰: 0 }, 技能: { a:{}, b:{}, c:{}, d:{}, e:{}, f:{} }, 通缉: { 教团: '二级异端通缉' } },
      心界住民: { 名字: '未选定', 碎晶数: 0 },
      资产: { 金币: 320 },
      阵营声望: { 魔界友好度: 62, 教团信任度: 55, 个人名望: 68 },
      据点: { 状态: '经营中' },
      任务: { '《银杏巷的空白婚书》': { 进度: '已结案', 结果: '完成' } },
      图鉴: { 已遭遇种族: Array.from({ length: 20 }, (_, i) => 'R' + i), 结缘对象: ['薇薇安', '芬里尔'] },
      羁绊: {
        '薇薇安': { 种族: '吸血鬼（NO.075）', 好感度: 95, 关系: '恋人' },
        '芬里尔': { 种族: '狼人（NO.021）', 好感度: 92, 关系: '伴侣' }
      },
      行囊: { 背包: { '双生白叶瓷书签': { 数量: 1, 品质: '稀有' }, '圣剑残片': { 数量: 1, 品质: '传说' } } }
    };
    const richUnlocked = achVm._check({ allowToast: false }).map(x => x.id);
    for (const mustId of ['q_done_1', 'q_cdpr_1', 'q_fq_01', 'ex_royal_makai', 'ex_dragonia', 'ex_cote_alf', 'ex_full_moon', 'bd_first', 'bd_cmb_fang', 'cb_tier_4', 'cb_apt_14', 'cb_corrupt_awk', 'fm_renown_60', 'fm_double_agt', 'fm_wanted', 'fm_gold_200', 'fm_stronghold', 'sc_deprived', 'sc_aili_dream', 'sc_penpal_relic', 'sc_wonderland', 'sc_covert_truth', 'sc_legend_gear']) {
      if (!richUnlocked.includes(mustId)) throw new Error('[Gate 6t FAIL] Expected achievement not unlocked in rich fixture: ' + mustId);
    }
    // Spend gold -> Steam persistence must keep fm_gold_200 unlocked!
    mockStatObj.资产.金币 = 5;
    const afterSpend = achVm._eval();
    if (!afterSpend.find(x => x.id === 'fm_gold_200')?.unlocked) {
      throw new Error('[Gate 6t FAIL] Steam-style per-chat unlock persistence failed after spending gold!');
    }
    for (const [q, expId] of expectedResolves) {
      const hit = WM.matchLocToNode(q);
      if (!hit || hit.id !== expId) {
        throw new Error(`[Gate 6r FAIL] MGE_WORLD_MAP.matchLocToNode('${q}') got ${hit ? hit.id : 'null'}, expected ${expId}`);
      }
    }
  }
}
console.log('  [PASS Gate 6] Event listener hygiene, CSS parity, MVU leak guard, MieMie, TRANS-AM, Meowssiah, Wave, Turing, LingShu-V20, Map-NPC Natural Prose, Inline Draw Bridge, Speculum Arcanum Mirror, Action Queue, Save Migrator, World Pulse & MVU Guardian verified');

// Gate 7: Telemetry Summary
const totalKb = (Buffer.byteLength(dist, 'utf8') / 1024).toFixed(1);
console.log(`  [PASS Gate 7] Telemetry -> dist/魔典原型.inline.html = ${totalKb} KB | sha256:${sha256(dist)}`);
for (const item of syncedReport) {
  console.log(`    · ${item.fn.padEnd(20)} ${item.kb.padStart(7)} KB  [${item.hash}]`);
}
console.log('\nALL 7 PHASE-4 BUILD & REGRESSION GATES 100% PASS!');
