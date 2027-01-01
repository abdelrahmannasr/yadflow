// EP-autopilot-S06: the HTML plan report. TC-37 to TC-42.
// Every case runs on temp folders with its own HOME and reports folder: no test reaches the network, the real
// home or this machine's reports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.YAD_NO_UPDATE_NOTIFIER = '1';
process.env.YAD_PLATFORM_LOGIN = '0';
process.env.YAD_CAPTURE = '0';

const B = await import('./brand.mjs');

const tmp = (name = 'yad-report-') => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
const put = (f, d) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof d === 'string' || Buffer.isBuffer(d) ? d : JSON.stringify(d, null, 2)); };
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>';
const SVG_DARK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="8" height="8"/></svg>';
const b64 = (s) => Buffer.from(s).toString('base64');

// ---- T02: finding 7 and the `auto` page map (TC-41) -------------------------------------------------------------

// A Product with a brand that has a dark mark and an 800 heading file, named the way font packages name them.
function brandProduct(brand, files = {}) {
  const root = tmp();
  for (const [rel, body] of Object.entries(files)) put(path.join(root, rel), body);
  if (brand) put(path.join(root, B.BRAND_FILE), brand);
  return { root, done: () => fs.rmSync(root, { recursive: true, force: true }) };
}
const FERN = {
  version: 1, name: 'Fern', mark: 'design/mark.svg', markDark: 'design/mark-dark.svg',
  colors: { light: { bg: '#ffffff', surface: '#f4f6f8', text: '#20262e', muted: '#5b6570', border: '#d5dce4', primary: '#3e5f82', accent: '#7a5c00' },
    dark: { bg: '#1a1f26', surface: '#222831', text: '#e8ecf0', muted: '#a7b0ba', border: '#38414d', primary: '#b7c9dd', accent: '#ffe9a3' } },
  fonts: {
    heading: { family: 'Fern Display', files: ['design/fonts/fern-display-latin-800-normal.woff2'] },
    body: { family: 'Fern Sans', files: ['design/fonts/FernSans.woff2'], weight: 400 },
    mono: { family: 'Fern Mono', files: ['design/fonts/fern-mono.woff2'] },
  },
};
const FERN_FILES = {
  'design/mark.svg': SVG, 'design/mark-dark.svg': SVG_DARK,
  'design/fonts/fern-display-latin-800-normal.woff2': 'h800', 'design/fonts/FernSans.woff2': 'b400', 'design/fonts/fern-mono.woff2': 'mono',
};

test('TC-41: brandCss sets --brand-mark-night from the dark mark and writes each @font-face with its weight', () => {
  const p = brandProduct(FERN, FERN_FILES);
  try {
    const r = B.readBrand(p.root);
    assert.equal(r.origin, 'product', JSON.stringify(r.problems));
    assert.equal(r.brand.markDark, 'design/mark-dark.svg');
    const assets = B.brandAssets(p.root, r.brand, r.origin);
    const css = B.brandCss(r.brand, assets);
    assert.ok(css.includes(`--brand-mark:url("data:image/svg+xml;base64,${b64(SVG)}")`));
    assert.ok(css.includes(`--brand-mark-night:url("data:image/svg+xml;base64,${b64(SVG_DARK)}")`));
    // The 800 file says 800 (from its name); the body says the weight brand.json gives; the mono file names none.
    assert.match(css, new RegExp(`@font-face\\{font-family:"Fern Display";src:url\\(data:font/woff2;base64,${b64('h800')}\\) format\\("woff2"\\);font-weight:800;font-display:swap\\}`));
    assert.match(css, /@font-face\{font-family:"Fern Sans";src:url\([^)]+\) format\("woff2"\);font-weight:400;font-display:swap\}/);
    assert.match(css, /@font-face\{font-family:"Fern Mono";src:url\([^)]+\) format\("woff2"\);font-display:swap\}/);
    // The page key `auto`: only the 7 roles and the 3 stacks.
    const page = B.brandForPage(p.root, 'auto');
    assert.ok(page.css.includes(B.PAGE_MAPS.auto));
    const used = new Set([...B.PAGE_MAPS.auto.matchAll(/var\((--brand-[a-z-]+)\)/g)].map((m) => m[1]));
    const allowed = new Set([...B.ROLES.flatMap((r2) => [`--brand-${r2}`, `--brand-dark-${r2}`]), ...B.FONT_SLOTS.map((s) => `--brand-font-${s}`)]);
    assert.deepEqual([...used].filter((v) => !allowed.has(v)), []);
    assert.equal(used.size, 17, 'every role, light and dark, and the 3 stacks');
    assert.equal(Object.hasOwn(B.PAGE_TITLES, 'auto'), false, 'the page draws its own mark (DESIGN.md)');
  } finally { p.done(); }
});

test('TC-41: with no brand the default look applies, with no night mark and the classic font rule', () => {
  const p = brandProduct(null);
  try {
    const r = B.readBrand(p.root);
    assert.equal(r.origin, 'yadflow');
    const page = B.brandForPage(p.root, 'auto');
    assert.match(page.css, new RegExp(`--brand-bg:${B.YADFLOW_BRAND.colors.light.bg}`));
    assert.match(page.css, /--brand-mark:url\("data:image\/svg\+xml;base64,/);
    assert.equal(/--brand-mark-night/.test(page.css), false, 'the page falls back to --brand-mark');
    assert.equal(/@font-face/.test(page.css), false);
  } finally { p.done(); }
});

test('finding 7: a brand with no markDark and no weight (none set, none in its file names) gives the same CSS as before', () => {
  const brand = { ...FERN, markDark: undefined, fonts: { body: { family: 'Fern Sans', files: ['design/fonts/FernSans.woff2'] } } };
  const p = brandProduct(brand, FERN_FILES);
  try {
    const r = B.readBrand(p.root);
    const css = B.brandCss(r.brand, B.brandAssets(p.root, r.brand, r.origin));
    assert.match(css, /^@font-face\{font-family:"Fern Sans";src:url\(data:font\/woff2;base64,YjQwMA==\) format\("woff2"\);font-display:swap\}\n:root\{/);
    assert.equal(/--brand-mark-night|font-weight/.test(css), false);
  } finally { p.done(); }
});

test('finding 7: a bad weight or a dark mark outside the Product is a problem, and the fallback look is used', () => {
  const p = brandProduct({ ...FERN, fonts: { heading: { family: 'X', files: [], weight: 'bold' } } }, FERN_FILES);
  try {
    assert.ok(B.readBrand(p.root).problems.some((m) => /fonts\.heading\.weight must be a whole number/.test(m)));
    put(path.join(p.root, B.BRAND_FILE), { ...FERN, markDark: '../outside.svg' });
    const r = B.readBrand(p.root);
    assert.equal(r.origin, 'yadflow');
    assert.ok(r.problems.some((m) => /markDark "\.\.\/outside\.svg" is not a file inside the Product/.test(m)));
  } finally { p.done(); }
});

test('faceInName: a range is a variable weight, a variable name with no range has none, italic is read', () => {
  assert.deepEqual(B.faceInName('fonts/Inter-Variable-100-900.woff2'), { weight: '100 900', variable: true, italic: false });
  assert.deepEqual(B.faceInName('fonts/InterVariable.woff2'), { weight: null, variable: true, italic: false });
  assert.deepEqual(B.faceInName('fonts/Inter[wght].woff2'), { weight: null, variable: true, italic: false });
  assert.deepEqual(B.faceInName('fonts/Inter-VF-700.woff2'), { weight: null, variable: true, italic: false }, 'a VF file: no single weight');
  assert.deepEqual(B.faceInName('fonts/Fern-700-Italic.woff2'), { weight: 700, variable: false, italic: true });
  assert.deepEqual(B.faceInName('fonts/FernSans.woff2'), { weight: null, variable: false, italic: false });
});

test('the @font-face rules: a range, a variable file, the file name over the slot weight, italic; a plain name unchanged', () => {
  const files = { 'f/Inter-Variable-100-900.woff2': 'v', 'f/InterVariable.woff2': 'w', 'f/Inter[wght].woff2': 'x', 'f/A-400.woff2': 'a4', 'f/A-800.woff2': 'a8', 'f/A-700-Italic.woff2': 'ai', 'f/Plain.woff2': 'p' };
  const p = brandProduct({ ...FERN, fonts: {
    heading: { family: 'Inter', files: ['f/Inter-Variable-100-900.woff2', 'f/InterVariable.woff2', 'f/Inter[wght].woff2'], weight: 800 },
    body: { family: 'Ays', files: ['f/A-400.woff2', 'f/A-800.woff2', 'f/A-700-Italic.woff2'], weight: 800 },
    mono: { family: 'Plain', files: ['f/Plain.woff2'] },
  } }, { ...FERN_FILES, ...files });
  try {
    const r = B.readBrand(p.root);
    assert.equal(r.origin, 'product', JSON.stringify(r.problems));
    const css = B.brandCss(r.brand, B.brandAssets(p.root, r.brand, r.origin));
    const face = (b) => new RegExp(`@font-face\\{font-family:"[^"]+";src:url\\(data:font/woff2;base64,${b64(b)}\\) format\\("woff2"\\)([^}]*)\\}`).exec(css)?.[1];
    assert.equal(face('v'), ';font-weight:100 900;font-display:swap', 'a range: the variable weights, not Thin');
    assert.equal(face('w'), ';font-display:swap', 'a variable name with no range: no weight, even with the slot\'s 800');
    assert.equal(face('x'), ';font-display:swap', '[wght]: no weight');
    assert.equal(face('a4'), ';font-weight:400;font-display:swap', 'the file name wins over the slot\'s weight');
    assert.equal(face('a8'), ';font-weight:800;font-display:swap');
    assert.equal(face('ai'), ';font-weight:700;font-style:italic;font-display:swap');
    assert.equal(face('p'), ';font-display:swap', 'a plain name, no slot weight: as before');
  } finally { p.done(); }
});

test('weightInName: a 100…900 between separators, else null', () => {
  assert.equal(B.weightInName('design/fonts/bricolage-grotesque-latin-800-normal.woff2'), 800);
  assert.equal(B.weightInName('Inter_700.ttf'), 700);
  assert.equal(B.weightInName('x/Font 300.otf'), 300);
  for (const no of ['FernSans.woff2', 'font-1800.woff2', 'v800x.woff2', 'a-000-b.woff2', '']) assert.equal(B.weightInName(no), null, no);
});

// ---- T03: the report kind and the module option -----------------------------------------------------------------

const RD = await import('./reports-dir.mjs');
const LP = await import('./local-page.mjs');

test('the report kind autopilot-plan: a name, a save into its own folder, and the catalog', () => {
  assert.equal(RD.KINDS['autopilot-plan'], 'Autopilot plan');
  const at = new Date(2026, 11, 16, 9, 5);
  assert.equal(RD.reportName({ kind: 'autopilot-plan', scope: 'G-engine-nine', state: 'ab12cd34ef56', at, ext: 'html' }), '2026-12-16-0905--autopilot-plan--g-engine-nine--ab12cd34ef56.html');
  const root = tmp();
  const dir = path.join(root, 'reports');
  try {
    const saved = RD.saveReport(root, { kind: 'autopilot-plan', scope: 'G-x', state: 'abc', ext: 'html', content: '<!DOCTYPE html>', at, env: { [RD.REPORTS_ENV]: dir } });
    assert.equal(saved.problem, undefined);
    assert.equal(path.dirname(saved.file), path.join(dir, 'autopilot-plan'));
    const list = RD.listReports(root, { env: { [RD.REPORTS_ENV]: dir } });
    assert.deepEqual(list.entries.map((e) => [e.kind, e.scope]), [['autopilot-plan', 'G-x']]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('inlineSnapshot: module: true writes module scripts under the same hash CSP; the default is unchanged', () => {
  const shell = '<head><meta http-equiv="Content-Security-Policy" content=""><link rel="stylesheet" href="a.css"></head><body><!--SERVED:start--><script src="a.js"></script><!--SERVED:end--><!--SCRIPTS--></body>';
  const args = { shell, scripts: ['export const a = 1;'], css: 'p{}', dataId: 'd', data: { x: 1 } };
  const classic = LP.inlineSnapshot(args);
  assert.ok(classic.includes('<script>export const a = 1;</script>'));
  assert.equal(classic.includes('type="module"'), false);
  const mod = LP.inlineSnapshot({ ...args, module: true });
  assert.ok(mod.includes('<script type="module">export const a = 1;</script>'));
  assert.ok(mod.includes('<script type="application/json" id="d">{"x":1}</script>'), 'the data block stays a data block');
  assert.equal(mod.replace(' type="module"', ''), classic, 'only the script type differs');
});

// ---- T05: the page's script, on a small DOM (TC-39, TC-40, TC-42) ------------------------------------------------
// npm test has no browser, so the page runs on this DOM: an HTML reader for the page's own well-formed markup, and
// the parts of the DOM the page uses (elements, text, attributes, classes, events that bubble, focus, a few
// selectors). It proves what the page draws and how its controls behave; the look is checked in a browser.

const VOID = new Set(['meta', 'link', 'br', 'input', 'img', 'hr', 'path', 'circle', 'rect', 'line']);
class FText { constructor(t) { this.nodeType = 3; this.data = t; this.parentNode = null; } get textContent() { return this.data; } }
class FEl {
  constructor(doc, tag) {
    this.ownerDocument = doc; this.nodeType = 1; this.localName = tag; this.tagName = tag.toUpperCase();
    this.attrs = new Map(); this.childNodes = []; this.parentNode = null; this.listeners = new Map(); this.value = '';
    const props = new Map();
    this.style = { props, setProperty: (k, v) => props.set(k, v) };
  }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  setAttribute(k, v) { this.attrs.set(k, String(v)); if (k === 'value') this.value = String(v); }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  hasAttribute(k) { return this.attrs.has(k); }
  removeAttribute(k) { this.attrs.delete(k); }
  get id() { return this.getAttribute('id') || ''; }
  get className() { return this.getAttribute('class') || ''; }
  set className(v) { this.setAttribute('class', v); }
  get classList() {
    const list = () => this.className.split(/\s+/).filter(Boolean);
    const set = (l) => this.setAttribute('class', l.join(' '));
    return {
      contains: (c) => list().includes(c), add: (c) => { if (!list().includes(c)) set([...list(), c]); }, remove: (c) => set(list().filter((x) => x !== c)),
      toggle: (c, force) => { const on = force === undefined ? !list().includes(c) : force; if (on) { if (!list().includes(c)) set([...list(), c]); } else set(list().filter((x) => x !== c)); return on; },
    };
  }
  flag(k, v) { if (v) this.setAttribute(k, ''); else this.removeAttribute(k); }
  get hidden() { return this.hasAttribute('hidden'); } set hidden(v) { this.flag('hidden', v); }
  get disabled() { return this.hasAttribute('disabled'); } set disabled(v) { this.flag('disabled', v); }
  get open() { return this.hasAttribute('open'); } set open(v) { this.flag('open', v); }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(t) { this.replaceChildren(...(t === '' || t === null || t === undefined ? [] : [String(t)])); }
  append(...nodes) {
    for (let n of nodes) {
      if (typeof n === 'string') n = new FText(n);
      if (n.parentNode) n.parentNode.childNodes.splice(n.parentNode.childNodes.indexOf(n), 1);
      n.parentNode = this; this.childNodes.push(n);
    }
  }
  replaceChildren(...nodes) { for (const n of this.childNodes) n.parentNode = null; this.childNodes = []; this.append(...nodes); }
  remove() { if (this.parentNode) { this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1); this.parentNode = null; } }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === this.ownerDocument.documentElement; }
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(fn); }
  dispatchEvent(e) {
    e.target = e.target || this;
    for (let n = this; n; n = n.parentNode || (n === this.ownerDocument.documentElement ? this.ownerDocument : null)) {
      e.currentTarget = n;
      for (const fn of n.listeners?.get(e.type) || []) fn(e);
      if (n === this.ownerDocument) break;
    }
    return !e.defaultPrevented;
  }
  click() { if (!this.disabled) this.dispatchEvent(ev('click')); }
  focus() { this.ownerDocument.activeElement = this; }
  select() {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0 }; }
  get clientWidth() { return 0; }
  get offsetHeight() { return 0; }
  get scrollHeight() { return 0; }
  all() { const out = []; const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } }; walk(this); return out; }
  matches(sel) { return sel.split(',').some((one) => matchChain(this, one.trim().split(/\s+/))); }
  querySelectorAll(sel) { return this.all().filter((n) => n.matches(sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
const ev = (type, o = {}) => ({ type, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...o });
function matchOne(n, part) {
  const m = /^([a-z0-9]*)((?:[#.][\w-]+|\[[\w-]+(?:="[^"]*")?\])*)$/i.exec(part);
  if (!m) throw new Error(`the test DOM does not read the selector ${part}`);
  if (m[1] && n.localName !== m[1].toLowerCase()) return false;
  for (const [, kind, name, val] of m[2].matchAll(/([#.]|\[)([\w-]+)(?:="([^"]*)")?\]?/g)) {
    if (kind === '#' && n.id !== name) return false;
    if (kind === '.' && !n.classList.contains(name)) return false;
    if (kind === '[' && (val === undefined ? !n.hasAttribute(name) : n.getAttribute(name) !== val)) return false;
  }
  return true;
}
function matchChain(n, parts) {
  if (!matchOne(n, parts[parts.length - 1])) return false;
  if (parts.length === 1) return true;
  for (let p = n.parentNode; p && p.nodeType === 1; p = p.parentNode) if (matchChain(p, parts.slice(0, -1))) return true;
  return false;
}
const decode = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
// A DOM from the page's markup: tags, attributes, text and comments; <script> and <style> keep their text as it is.
function domOf(html) {
  const doc = { activeElement: null, listeners: new Map(), copied: [], execCommand: (c) => { doc.copied.push(c); return true; } };
  doc.createElement = (t) => new FEl(doc, String(t).toLowerCase());
  doc.createElementNS = (_ns, t) => new FEl(doc, String(t).toLowerCase());
  doc.createTextNode = (t) => new FText(t);
  doc.addEventListener = (type, fn) => { if (!doc.listeners.has(type)) doc.listeners.set(type, []); doc.listeners.get(type).push(fn); };
  doc.dispatchEvent = (e) => { e.target = e.target || doc; e.currentTarget = doc; for (const fn of doc.listeners.get(e.type) || []) fn(e); };
  const top = new FEl(doc, '#root');
  const stack = [top];
  const re = /<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<\/([a-zA-Z0-9]+)\s*>|<([a-zA-Z0-9]+)((?:\s+[^\s=/>]+(?:\s*=\s*"[^"]*")?)*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    const at = stack[stack.length - 1];
    if (m[1]) { const t = m[1].toLowerCase(); while (stack.length > 1 && stack.pop().localName !== t); }
    else if (m[2]) {
      const e = doc.createElement(m[2]);
      for (const [, k, v] of m[3].matchAll(/([^\s=/>]+)(?:\s*=\s*"([^"]*)")?/g)) e.setAttribute(k, v === undefined ? '' : decode(v));
      at.append(e);
      if (e.localName === 'script' || e.localName === 'style') {
        const end = html.indexOf(`</${e.localName}>`, re.lastIndex);
        e.append(html.slice(re.lastIndex, end));
        re.lastIndex = end + e.localName.length + 3;
      } else if (!m[4] && !VOID.has(e.localName)) stack.push(e);
    } else if (m[5]) at.append(decode(m[5]));
  }
  doc.documentElement = top.children.find((c) => c.localName === 'html') || top;
  top.childNodes = []; doc.documentElement.parentNode = null;
  doc.body = doc.documentElement.querySelector('body');
  doc.getElementById = (id) => doc.documentElement.all().find((n) => n.id === id) || null;
  doc.querySelectorAll = (sel) => doc.documentElement.querySelectorAll(sel);
  doc.querySelector = (sel) => doc.querySelectorAll(sel)[0] || null;
  return doc;
}
// The window the page is given: timers that run at once when asked, a blob link that records what it saved, and no
// network API of any kind.
function winOf() {
  const saved = [];
  const timers = [];
  return {
    saved, timers, innerWidth: 1440, innerHeight: 900, scrollY: 0, listeners: new Map(),
    addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(fn); },
    setTimeout: (fn) => { timers.push(fn); return timers.length; }, clearTimeout: () => {},
    URL: { createObjectURL: (blob) => { saved.push(blob); return `blob:test/${saved.length}`; } },
    Blob: globalThis.Blob,
  };
}

const PG = await import('./auto/view/page.mjs');
const M = await import('./auto/model.mjs');
const IN = await import('./auto/inputs.mjs');
const VIEW = new URL('./auto/view/', import.meta.url);
const readView = (f) => fs.readFileSync(new URL(f, VIEW), 'utf8');
const fixture = (name) => JSON.parse(fs.readFileSync(new URL(`./fixtures/autopilot/${name}`, import.meta.url), 'utf8'));
const TYPES = ['bug', 'enhancement', 'tech-debt', 'feature'];
const NINE_ITEMS = Object.entries(fixture('engine-nine.json').issues).map(([n, x]) => ({
  ref: `engine#${n}`, repo: 'engine', type: x.labels.find((l) => TYPES.includes(l)) ?? null, priority: x.labels.find((l) => /^P\d$/.test(l)) ?? null,
}));
const NINE = `issues:${NINE_ITEMS.map((i) => i.ref).join(',')}`;
// The page's data, as report.mjs writes it, for the 9 engine issues and the worked example's calibration.
function pageData({ calibration = fixture('calibration.json'), limits = null, stop = null, decision = null, edit = null, epics = [] } = {}) {
  // A copy: buildInputs may share its default fields between calls, and `edit` changes them in place.
  const inputs = JSON.parse(JSON.stringify(IN.buildInputs({ goal: { source: NINE, items: NINE_ITEMS, epics }, calibration, limits })));
  if (edit) edit(inputs);
  const planText = M.stableStringify(M.plan(inputs));
  const planSha = M.sha256(planText);
  return {
    goalId: 'G-engine-nine', source: NINE, items: NINE_ITEMS.length, inputs, plan: JSON.parse(planText), planSha, inputsSha: M.sha256(M.stableStringify(inputs)),
    stop: stop ?? { stopped: false, source: null, reason: null, date: null }, decision: typeof decision === 'function' ? decision(planSha) : decision,
  };
}
// The shell with the data block, as a DOM; `run` draws it with the page's script.
function pageDom(data, { run = true } = {}) {
  const html = readView('shell.html').replace('<!--SCRIPTS-->', `<script type="application/json" id="autopilot-data">${LP.scriptSafeJSON(data)}</script>`);
  const doc = domOf(html);
  const win = winOf();
  const api = run ? PG.start(doc, win) : null;
  return { doc, win, api, $: (id) => doc.getElementById(id), text: (id) => doc.getElementById(id).textContent };
}
// The tracks the page draws (EP-autopilot-run-S05 R16): Build Autopilot, the run track, and classic.
const RUN = 'autopilot-build';
const runOf = (plan) => plan.tracks[RUN];
// The scenarios the page draws: the run track's and classic's, never autopilot-full's.
const drawnOf = (plan) => plan.scenarios.filter((s) => s.track === RUN || s.track === 'classic');
const reOf = (text) => new RegExp(text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'));
// The headline's numbers: the actions the run track's balanced scenario saves against classic's, and classic's own.
// The run track's balanced scenario: the one the page shows first.
const shownOf = (plan) => plan.scenarios.find((s) => s.id === runOf(plan).balanced);
const savedOf = (plan) => {
  const a = shownOf(plan), c = plan.scenarios.find((s) => s.id === plan.tracks.classic.balanced);
  return { saved: PG.acts(c.ownerActionsPermille - a.ownerActionsPermille), of: PG.acts(c.ownerActionsPermille) };
};
const savesOf = (plan) => `Autopilot saves ${savedOf(plan).saved} of your ${savedOf(plan).of} actions.`;
const REGIONS = ['report-masthead', 'report-states', 'report-hand', 'report-tradeoff', 'report-scenarios', 'report-mirror', 'report-timeline', 'report-choose', 'report-accuracy', 'report-inputs', 'report-trace'];
const boxOf = (p, label) => p.doc.querySelectorAll('.inp input').find((b) => b.getAttribute('aria-label') === label);
const change = (box, value) => { box.value = value; box.dispatchEvent(ev('change')); };

test('TC-39: the page draws all 11 regions from the recorded plan', () => {
  const data = pageData();
  const p = pageDom(data);
  for (const id of REGIONS) assert.ok(p.$(id), id);
  assert.match(p.text('stamp'), new RegExp(`sha256 ${data.planSha.slice(0, 12)}…`));
  assert.match(p.text('goal-meta'), /^9 items · issues:engine#730,.* · repo engine · route chore · \d+ epics, 9 stories$/);
  assert.ok(p.text('hand-h').startsWith(savesOf(data.plan)), p.text('hand-h'));
  assert.match(p.text('hand-lede'), reOf(`agents merge ${shownOf(data.plan).unreviewedMerges} pull requests that no person reviews`));
  assert.equal(p.text('report-states'), '', 'planned, not chosen: no banner');
  assert.equal(p.doc.querySelectorAll('#trade circle').length, drawnOf(data.plan).length, 'every option of the two drawn tracks is a dot');
  assert.equal(p.doc.querySelectorAll('#scenarios .sc').length, 4);
  assert.equal(p.doc.querySelectorAll('#mirror tbody tr').length, 7);
  assert.equal(p.doc.querySelectorAll('#choose-body .cmd').length, 2);
  assert.match(p.text('choose-body'), reOf(`yad auto choose G-engine-nine --track autopilot --scope build --scenario ${runOf(data.plan).balanced}`));
  // 30 inputs and 11 estimates: EP-autopilot-run-budgets-S01 R13 adds rates.specSharePermille, a provisional input.
  assert.match(p.text('accuracy'), /^The plan is worked out from 30 inputs\./);
  assert.match(p.text('accuracy'), /Your estimates 11You approved these on 2026-12-12\./);
  assert.ok(p.doc.querySelectorAll('#inputs-list details').length >= 5);
  assert.equal(p.$('report-trace').hidden, true);
  assert.match(p.text('foot'), /makes no network calls/);
});

test('TC-39: editing an input runs the same plan() again, and the what-if banner offers Export inputs.json', () => {
  const data = pageData();
  const p = pageDom(data);
  change(boxOf(p, 'rates.stopPerTask'), '100');
  const want = JSON.parse(JSON.stringify(data.inputs));
  want.rates.stopPerTask.value = 100;
  assert.deepEqual(p.api.state.plan, JSON.parse(M.stableStringify(M.plan(want))), 'the page\'s plan is Node\'s plan of the edited inputs');
  assert.notEqual(M.sha256(M.stableStringify(p.api.state.plan)), data.planSha);
  assert.match(p.text('report-states'), /What-if: 1 input changed in this page\..*Export inputs\.json/);
  assert.match(p.text('stamp'), /what-if \(not recorded\)/);
  assert.equal(p.text('inputs-count'), '1 changed');
  assert.ok(p.text('hand-h').startsWith(savesOf(p.api.state.plan)), p.text('hand-h'));
  assert.ok(p.doc.querySelector('[data-path="rates.stopPerTask"] .chip.changed'));
  // Export: the edited inputs in stable JSON, through a blob link.
  p.$('export-banner').click();
  assert.equal(p.win.saved.length, 1);
  assert.equal(p.api.exportInputs(), M.stableStringify(want));
  // An invalid value is not used: the row says why, in the input's unit, and the last plan stays.
  const before = p.api.state.plan;
  change(boxOf(p, 'rates.stopPerTask'), '2.5');
  assert.equal(p.api.state.plan, before);
  assert.match(p.text('inputs-list'), /"2\.5" is not a whole number of per mille \(‰\)\./);
  assert.match(p.text('inputs-state'), /1 value not used/);
  change(boxOf(p, 'durations.taskWork a'), '900');
  assert.match(p.text('inputs-list'), /a ≤ m ≤ b must hold \(a 900, m 50, b 805\)\./);
  change(boxOf(p, 'resources.lanesPerRepo'), '7');
  assert.match(p.text('inputs-list'), /7 is outside 1–6 units\./);
  // Undo all changes: the recorded plan and inputs again.
  p.$('reset').click();
  assert.deepEqual(p.api.state.plan, data.plan);
  assert.equal(p.text('report-states'), '');
  assert.match(p.text('stamp'), new RegExp(`sha256 ${data.planSha.slice(0, 12)}`));
});

test('TC-39: the timeline marks the critical path, puts You on top, and packs the agent rows', () => {
  const data = pageData();
  const p = pageDom(data);
  const sc = data.plan.scenarios.find((s) => s.id === runOf(data.plan).balanced);
  const crit = sc.timeline.filter((a) => a.critical === true && a.finish > a.start).length;
  assert.equal(p.doc.querySelectorAll('#gantt rect.crit').length, crit);
  assert.equal(p.doc.querySelectorAll('#gantt line.crit-rule').length, crit, 'an underline as well as the fill');
  const labels = p.doc.querySelectorAll('#gantt text.lane-label').map((t) => t.textContent);
  assert.equal(labels[0], 'You');
  assert.ok(labels.includes('Agent 1'));
  assert.match(p.text('gantt'), /Your deploy wait: \d+% of the timeline/);
  assert.equal(p.doc.querySelectorAll('#tl-table tbody tr').length, sc.timeline.filter((a) => a.finish > a.start).length);
  // Classic needs more "You" rows: its PR reviews wait at once.
  p.doc.querySelectorAll('#scenarios .sc').find((c) => c.getAttribute('data-id') === data.plan.tracks.classic.balanced).click();
  assert.ok(p.doc.querySelectorAll('#gantt text.lane-label').filter((t) => t.textContent === 'You, also').length >= 1);
  // packRows: by start, then id, into the first free row.
  const r = PG.packRows([{ id: 'b', kind: 'work', start: 0, finish: 10 }, { id: 'a', kind: 'work', start: 0, finish: 5 }, { id: 'c', kind: 'work', start: 5, finish: 9 },
    { id: 'y1', kind: 'human-review', start: 0, finish: 4 }, { id: 'y2', kind: 'human-review', start: 2, finish: 6 }, { id: 'z', kind: 'work', start: 3, finish: 3 }]);
  assert.deepEqual([...r.agents], [['a', 0], ['b', 1], ['c', 0]]);
  assert.deepEqual([...r.you], [['y1', 0], ['y2', 1]]);
  assert.deepEqual([r.nYou, r.nAgents, r.acts.length], [2, 2, 5]);
});

test('TC-39: a traced number opens the drawer with its formula, inputs and sources; Escape closes it', () => {
  const p = pageDom(pageData());
  for (const kind of PG.TRACE_KINDS) {
    const btn = p.doc.querySelector(`button[data-trace="${kind}"]`);
    assert.ok(btn, kind);
    btn.focus();
    btn.click();
    assert.equal(p.$('report-trace').hidden, false, kind);
    assert.ok(p.text('trace-h').length > 0);
    assert.ok(p.doc.querySelector('#trace-body .eq').textContent.length > 0, kind);
    if (kind !== 'merges') {
      const items = p.doc.querySelectorAll('#trace-body li');
      assert.ok(items.length > 0, kind);
      for (const li of items) { assert.ok(li.querySelector('.chip'), kind); assert.ok(li.querySelector('.src').textContent.length > 0, kind); }
    }
    p.doc.dispatchEvent(ev('keydown', { key: 'Escape' }));
    assert.equal(p.$('report-trace').hidden, true);
    assert.equal(p.doc.activeElement, btn, 'focus goes back to the number');
  }
  p.doc.querySelector('button[data-trace="time"]').click();
  assert.match(p.doc.querySelector('#trace-body .eq').textContent, reOf(`makespan( serial schedule, k = ${shownOf(p.api.state.plan).agents}, lanes per repo = 3 )`));
  assert.match(p.text('trace-body'), /durations\.taskWorkmeasured.*autopilot\/calibration\.json#build_task_prs\.engine\.work_before_pr_min/);
  p.$('trace-close').click();
  assert.equal(p.$('report-trace').hidden, true);
});

test('TC-39: the tracks are compared on time, cost and risk; a dot selects an option everywhere; no network', () => {
  const data = pageData();
  const p = pageDom(data);
  assert.match(p.text('mirror'), /Expected time.*90% chance by.*Cost at API price.*Your actions.*Merges no person reviews.*Risk score.*Hard stop at/);
  assert.match(p.text('mirror'), reOf(`saves ${savedOf(data.plan).saved} of your actions`));
  assert.match(p.text('mirror'), /\d+% cheaper/);
  // The axis switch: your actions against cost.
  p.doc.querySelector('.seg button[data-axis="acts"]').click();
  assert.equal(p.api.state.axis, 'acts');
  assert.match(p.text('explore-hint'), /Your actions separate the tracks/);
  // A plain option on the chart (one no scenario names): the Autopilot command still uses balanced, with the note.
  const plain = data.plan.scenarios.find((s) => s.track === RUN && !PG.isNamed(data.plan, s.id));
  const dot = p.doc.querySelectorAll('#trade circle').find((c) => c.getAttribute('data-id') === plain.id);
  dot.focus();
  dot.dispatchEvent(ev('keydown', { key: 'Enter' }));
  assert.equal(p.api.state.selected, plain.id);
  assert.match(p.text('choose-body'), reOf(`--track autopilot --scope build --scenario ${runOf(data.plan).balanced}`));
  assert.match(p.text('choose-body'), /is not a named scenario, so the Autopilot command uses balanced/);
  assert.match(p.text('gantt'), /keeps a timeline only for the named scenarios/);
  assert.equal(p.doc.activeElement.getAttribute('data-id'), plain.id, 'focus returns to the dot');
  assert.match(p.text('mirror'), new RegExp(plain.id.split('/').slice(1).join(' ')));
  // Hover shows the option; the inputs panel folds away and opens again.
  dot.dispatchEvent(ev('mouseenter'));
  assert.equal(p.$('tip').hidden, false);
  assert.match(p.text('tip'), new RegExp(plain.id));
  p.$('inputs-toggle').click();
  assert.equal(p.$('inputs-body').hidden, true);
  assert.equal(p.$('inputs-toggle').getAttribute('aria-expanded'), 'false');
  p.$('inputs-toggle').click();
  assert.equal(p.$('inputs-body').hidden, false);
  // Copy: through the fallback when there is no clipboard.
  p.doc.querySelector('#choose-body .cmd button').click();
  assert.deepEqual(p.doc.copied, ['copy']);
  // No request API anywhere in the page's script.
  const src = readView('page.mjs');
  for (const api of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon', 'import(', 'innerHTML', 'eval(', 'new Function']) assert.equal(src.includes(api), false, api);
});

test('TC-40: stopped — the Autopilot command struck through, its Copy off, YAD-AUTO-STOPPED; classic still offered', () => {
  const p = pageDom(pageData({ stop: { stopped: true, source: 'file', reason: 'testing the stop', date: '2026-12-16' } }));
  assert.match(p.text('report-states'), /Autopilot is stopped on this clone\.testing the stop · since 2026-12-16/);
  const [auto, cls] = p.doc.querySelectorAll('#choose-body .cmd');
  assert.ok(auto.classList.contains('refused'));
  assert.equal(auto.querySelector('button').disabled, true);
  assert.match(auto.textContent, /YAD-AUTO-STOPPED/);
  assert.equal(cls.classList.contains('refused'), false);
  assert.equal(cls.querySelector('button').disabled, false);
  const kill = pageDom(pageData({ stop: { stopped: true, source: 'kill', reason: null, date: null } }));
  assert.match(kill.text('report-states'), /yad kill is on · since a date not recorded/);
});

test('TC-40: chosen — the recorded choice replaces the commands; a choice for another plan is said', () => {
  const chosen = pageDom(pageData({ decision: (sha) => ({ goalId: 'G-engine-nine', track: 'classic', scenario: 'classic/classic-today/k3', planSha: sha, choseBy: 'owner', date: '2026-12-16' }) }));
  assert.match(chosen.text('report-states'), /Chosen: classic · classic\/classic-today\/k3\.Recorded by owner on 2026-12-16/);
  assert.equal(chosen.doc.querySelectorAll('#choose-body .cmd').length, 0);
  assert.match(chosen.text('choose-body'), /^Recorded: classic · classic\/classic-today\/k3by owner on 2026-12-16/);
  const other = pageDom(pageData({ decision: { goalId: 'G-engine-nine', track: 'autopilot', scenario: 'x', planSha: 'f'.repeat(64), choseBy: null, date: '2026-12-15' } }));
  assert.match(other.text('report-states'), /That is another plan: choose again for this one\./);
  assert.equal(other.doc.querySelectorAll('#choose-body .cmd').length, 2, 'the commands stay');
});

test('TC-40: no loading state — when the script fails, the static headings stay, with no numbers', () => {
  const p = pageDom(pageData(), { run: false });
  const heads = p.doc.querySelectorAll('h1, h2').map((h) => h.textContent.trim());
  for (const h of ['Autopilot plan', 'Every option, time against cost', 'Autopilot against classic', 'Timeline', 'Choose a track', 'How far to trust these numbers', 'Inputs']) assert.ok(heads.includes(h), h);
  for (const id of ['stamp', 'hand-facts', 'trade', 'scenarios', 'mirror', 'gantt', 'choose-body', 'accuracy', 'inputs-list']) assert.equal(p.text(id).trim(), '', id);
  // A broken data block: the script stops at once, and draws nothing.
  const broken = domOf(readView('shell.html').replace('<!--SCRIPTS-->', '<script type="application/json" id="autopilot-data">{ not json</script>'));
  assert.throws(() => PG.start(broken, winOf()), SyntaxError);
  assert.equal(broken.getElementById('stamp').textContent, '');
});

test('TC-42: every input shows its status chip; "not available" reads as such, never as 0', () => {
  const p = pageDom(pageData({ calibration: null, edit: (i) => { i.rates.stopPerTask.status = 'proposal'; } }));
  const withCal = pageDom(pageData());
  const chips = new Set([p, withCal].flatMap((x) => x.doc.querySelectorAll('#inputs-list .chip').map((c) => c.textContent)));
  for (const w of ['measured', 'measured, by proxy', 'derived', 'published', 'provisional', 'proposal', 'not available']) assert.ok(chips.has(w), w);
  for (const [, f] of PG.inputEntries(withCal.api.state.inputs)) assert.ok(Object.hasOwn(PG.CHIP, f.status), f.status);
  // With no calibration every time is "not available": the page says so, and never shows 0, NaN or undefined.
  const shown = (n) => (n.nodeType === 3 ? n.data : ['script', 'style'].includes(n.localName) ? '' : n.childNodes.map(shown).join(''));
  const all = shown(p.doc.body);
  for (const bad of ['NaN', 'undefined', 'null', '$NaN']) assert.equal(all.includes(bad), false, bad);
  assert.equal(/(?<![\d,])0 min/.test(all), false, '0 min');
  assert.ok(p.doc.querySelectorAll('#scenarios .na').length >= 4);
  assert.equal(p.doc.querySelectorAll('#trade circle').length, 0);
  assert.match(p.text('trade'), /^Not available: no option has a known time and cost/);
  assert.match(p.text('gantt'), /^Not available: the times of .* are not available/);
  assert.match(p.text('accuracy'), /Time an agent works on one taskdurations\.taskWorknot available/);
  assert.ok(p.doc.querySelectorAll('#accuracy [data-path="durations.taskWork"] .na').length === 1);
  assert.ok(p.doc.querySelectorAll('#inputs-list [data-path="durations.taskWork"] .na').length === 1);
});

test('TC-42: every control is a button, an input, a summary, a link or a focusable dot', () => {
  const p = pageDom(pageData());
  const all = p.doc.documentElement.all();
  const ok = (n) => ['button', 'input', 'summary', 'a', 'details'].includes(n.localName) || (n.localName === 'circle' && n.getAttribute('tabindex') === '0' && n.getAttribute('role') === 'button')
    || (n.localName === 'rect' && n.classList.contains('bar'));
  const bad = all.filter((n) => n.listeners.has('click') && !ok(n)).map((n) => n.localName);
  assert.deepEqual(bad, []);
  for (const d of p.doc.querySelectorAll('#trade circle')) assert.ok(d.getAttribute('aria-label').length > 10);
  for (const c of p.doc.querySelectorAll('#scenarios .sc')) assert.equal(c.getAttribute('role'), 'radio');
  assert.equal(p.$('report-states').getAttribute('aria-live'), 'polite');
});

test('the page with plan-limit readings: the share for the week and the 5-hour window', () => {
  const p = pageDom(pageData({ limits: { weeklyCapacityMicroUsd: { value: 1_084_210_526, status: 'measured', source: 'sampler' }, fiveHourCapacityMicroUsd: { value: 172_727_272, status: 'measured', source: 'sampler' } } }));
  assert.match(p.text('hand-facts'), /Your Claude plan limit\d+% · \d+%week · 5 h, low-side estimate/);
  p.doc.querySelector('#hand-facts button[data-trace="limit"]').click();
  assert.match(p.text('trace-body'), /share = Claude cost ÷ capacity/);
});

test('the page helpers: formats, words and ranges', () => {
  assert.deepEqual([PG.span(4629), PG.span(309), PG.span(9), PG.span('not available')], ['3 d 5 h', '5 h 9 min', '9 min', 'not available']);
  assert.deepEqual([PG.usd(133_529_900), PG.usd(NaN), PG.acts(4600), PG.acts(23000), PG.pct(110), PG.int(-1234)], ['$133.53', 'not available', '4.6', '23', '11%', '-1,234']);
  assert.deepEqual(PG.diffWords(99, 100, 'time'), { text: '1% faster', note: 'no real difference' });
  assert.deepEqual(PG.diffWords(77, 100, 'cost'), { text: '23% cheaper', note: null });
  assert.deepEqual(PG.diffWords(5, 0, 'risk'), { text: 'higher', note: null });
  assert.deepEqual(PG.diffWords(5, 'not available', 'risk'), { text: 'not available', note: null });
  assert.equal(PG.handWords({ ownerActionsPermille: 23000, timeMin: 200 }, { ownerActionsPermille: 23000, timeMin: 100 }).headline, 'Autopilot does not save you actions here. It is 100% slower.');
  assert.equal(PG.handWords(null, null).headline, 'Your actions on each track are not available.');
  // Within 5% of classic's time: the headline's "about the same" tail, no longer pinned by the page test.
  assert.equal(PG.handWords({ ownerActionsPermille: 4600, timeMin: 102 }, { ownerActionsPermille: 23000, timeMin: 100 }).headline, 'Autopilot saves 18.4 of your 23 actions. The time stays about the same.');
  assert.deepEqual([PG.rangeOf('resources.kMax'), PG.rangeOf('rates.rework.tasks'), PG.rangeOf('ceilingPermille'), PG.rangeOf('rates.sonnetReworkFactor')], [[1, 12], [0, 900], [1000, 5000], [1, 10]]);
  assert.equal(PG.unitOf('tokens.perTaskPr'), 'tokens');
  assert.equal(PG.traceFor('nope', {}), null);
  assert.equal(PG.sameVendor({ policies: [{ id: 'x', build: 'a', review: 'b' }], prices: {} }, { track: RUN, policy: 'x' }), null);
  assert.equal(PG.sameVendor({ policies: [{ id: 'x', build: 'a', review: 'a' }], prices: {} }, { track: 'classic', policy: 'x' }), false);
  assert.equal(PG.defaultSelection({ scenarios: [{ id: 'classic/x/k1', track: 'classic' }], tracks: {} }), 'classic/x/k1');
  assert.equal(PG.defaultSelection({ scenarios: [], tracks: {} }), null);
  assert.equal(PG.valueText({ value: 'not available', status: 'not-available' }), 'not available');
  assert.equal(PG.editable({ value: { vendor: 'x', input: 1 }, status: 'published' }), false);
  assert.equal(PG.editable({ value: { a: 1, m: 2, b: 3 }, status: 'measured' }), true);
});

// ---- EP-autopilot-run-budgets-S01 R18, R19 (T03): the new input's words and the new kind words (TC-105) -------
test('TC-105: the share of the planning task spent on the spec has its plain name, its per cent and its range', () => {
  assert.equal(PG.plainName('rates.specSharePermille'), 'Share of the planning task spent on the spec');
  assert.deepEqual(PG.accValue('rates.specSharePermille', { value: 667, status: 'provisional' }), { main: ['66.7%'], small: [], na: false });
  assert.deepEqual(PG.rangeOf('rates.specSharePermille'), [1, 999]);
  const inputs = { rates: { specSharePermille: { value: 667, status: 'provisional', source: 'x' } } };
  const why = (text) => PG.invalidWhy(inputs, 'rates.specSharePermille', [], text);
  assert.equal(why('0'), '0 is outside 1–999 per mille (‰).');
  assert.equal(why('1000'), '1,000 is outside 1–999 per mille (‰).');
  assert.deepEqual([why('1'), why('999')], [null, null]);
  assert.equal(PG.plainName('durations.ci'), 'Checks on one task (CI)');
  assert.equal(PG.plainName('ceilingPermille'), 'Hard stop when a run passes');
  assert.deepEqual(PG.accValue('ceilingPermille', { value: 2000, status: 'provisional' }).main, ['2× plan']);
});

test('TC-101, TC-105: the inputs panel shows the new input in its "Rates (‰)" group, marked provisional like the other estimates', () => {
  const p = pageDom(pageData());
  const rates = p.doc.querySelector('#inputs-list details[data-group="rates"]');
  assert.equal(rates.querySelector('.grp-title').textContent, 'Rates (‰)');
  const row = (path) => rates.querySelector(`[data-path="${path}"]`);
  assert.ok(row('rates.specSharePermille'), 'the new input is in the Rates group');
  for (const path of ['rates.specSharePermille', 'rates.stopPerTask', 'rates.sameVendorReviewPenaltyPermille']) {
    assert.equal(row(path).querySelector('.chip').textContent, 'provisional', path);
    assert.ok(row(path).querySelector('.chip').classList.contains('provisional'), path);
  }
  assert.ok(boxOf(p, 'rates.specSharePermille'), 'it can be edited, like the other provisional values');
  assert.equal(boxOf(p, 'rates.specSharePermille').value, '667');
});

test('TC-105: the timeline names the spec, tasks and checks kinds in its table and bar tips, never the raw kind', () => {
  // No real plan has these kinds before T08 and T09: three agent activities of the shown scenario are edited to them.
  const data = pageData();
  const sc = data.plan.scenarios.find((s) => s.id === runOf(data.plan).balanced);
  const works = sc.timeline.filter((a) => a.kind === 'work' && a.finish > a.start);
  assert.ok(works.length >= 3);
  const WORDS = { spec: 'agent writes the spec', tasks: 'agent writes the task list', checks: 'checks run on the task' };
  const edited = Object.keys(WORDS).map((kind, i) => { works[i].kind = kind; return [kind, works[i].id]; });
  const review = sc.timeline.find((a) => a.kind === 'agent-review' && a.finish > a.start);
  assert.ok(review);
  const p = pageDom(data);
  const rowOf = (id) => p.doc.querySelectorAll('#tl-table tbody tr').find((tr) => tr.querySelector('td').textContent === id);
  const tipOf = (id) => {
    p.doc.querySelectorAll('#gantt rect.bar').find((r) => r.getAttribute('data-id') === id).dispatchEvent(ev('mouseenter'));
    assert.equal(p.$('tip').hidden, false, id);
    return p.text('tip');
  };
  for (const [kind, id] of edited) {
    assert.equal(rowOf(id).querySelectorAll('td')[1].textContent, WORDS[kind], id);
    // The tip's lines: the id, then the kind's words (the raw kind would follow the id at once).
    assert.ok(tipOf(id).startsWith(`${id}${WORDS[kind]}`), id);
  }
  // agent-review reads as R19 says (T11).
  assert.equal(rowOf(review.id).querySelectorAll('td')[1].textContent, 'agent reviews the task PR, merge');
  assert.ok(tipOf(review.id).startsWith(`${review.id}agent reviews the task PR, merge`));
  assert.ok(p.text('tl-table').includes('agent does the task'), 'the other work kinds read as before');
});

test('TC-105, R19: on the worked example\'s real timeline, every kind reads its words in the table and the bar tips, the ids as they are', () => {
  // The model emits the .spec, .tasks and .T<k>.checks activities itself: nothing is edited.
  const data = pageData();
  const WORDS = {
    author: 'agent writes a Shape artifact', 'agent-gate': 'agent reviews the Shape artifact, CI, merge', 'human-gate': 'you approve the Shape artifact',
    spec: 'agent writes the spec', tasks: 'agent writes the task list', work: 'agent does the task', checks: 'checks run on the task',
    'agent-review': 'agent reviews the task PR, merge', 'human-review': 'you review the task PR',
    'owner-stop': 'expected critical stop (your answer)', 'owner-deploy': 'you deploy',
  };
  const RAW = Object.keys(WORDS);
  const p = pageDom(data);
  const rows = () => p.doc.querySelectorAll('#tl-table tbody tr');
  const rowOf = (id) => rows().find((tr) => tr.querySelector('td').textContent === id);
  const tipOf = (id) => {
    p.doc.querySelectorAll('#gantt rect.bar').find((r) => r.getAttribute('data-id') === id).dispatchEvent(ev('mouseenter'));
    assert.equal(p.$('tip').hidden, false, id);
    return p.text('tip');
  };
  // Every row of the shown timeline: its id as it is, its kind's words, never a raw kind word.
  const checkAll = (sc) => {
    const shown = sc.timeline.filter((a) => a.finish > a.start);
    assert.equal(rows().length, shown.length, sc.id);
    for (const a of shown) {
      const cells = rowOf(a.id).querySelectorAll('td');
      assert.equal(cells[0].textContent, a.id);
      assert.equal(cells[1].textContent, WORDS[a.kind], a.id);
      assert.equal(RAW.includes(cells[1].textContent), false, a.id);
    }
    return shown;
  };
  // The Autopilot track's shown scenario: a row of each new kind, by its id's form, in the table and its bar tip.
  const auto = data.plan.scenarios.find((s) => s.id === runOf(data.plan).balanced);
  assert.equal(auto.track, RUN);
  const shown = checkAll(auto);
  const FORM = { spec: /\.spec$/, tasks: /\.tasks$/, checks: /\.T\d+\.checks$/, 'agent-review': /\.T\d+\.review$/ };
  for (const [kind, re] of Object.entries(FORM)) {
    const a = shown.find((x) => x.kind === kind);
    assert.ok(a, `the Autopilot track has a ${kind} row`);
    assert.match(a.id, re, kind);
    assert.equal(rowOf(a.id).querySelectorAll('td')[1].textContent, WORDS[kind], a.id);
    const tip = tipOf(a.id);
    assert.ok(tip.startsWith(`${a.id}${WORDS[kind]}`), `${a.id}: ${tip}`);
  }
  assert.ok(shown.some((a) => a.kind === 'work') && p.text('tl-table').includes('agent does the task'), 'the work kind reads as before');
  // The classic track: its review and its other kinds still read their old words.
  const classic = data.plan.scenarios.find((s) => s.id === data.plan.tracks.classic.balanced);
  p.doc.querySelectorAll('#scenarios .sc').find((c) => c.getAttribute('data-id') === classic.id).click();
  const cshown = checkAll(classic);
  for (const kind of ['human-review', 'author', 'human-gate']) {
    const a = cshown.find((x) => x.kind === kind);
    assert.ok(a, `the classic track has a ${kind} row`);
    assert.ok(tipOf(a.id).startsWith(`${a.id}${WORDS[kind]}`), a.id);
  }
});

// ---- EP-autopilot-run-S05 R16 (T13): the page reads autopilot-build only, says the estimate, shows the scope -----
// One ready epic for one of the nine items: the Build track then uses its real story, so it is no estimate.
const READY = [{ id: 'EP-ready', refs: ['engine#730'], stories: [{ id: 'EP-ready-S01', repo: 'engine', ref: 'engine#730' }] }];
const handSub = (p) => p.doc.querySelectorAll('#hand-chart .hrow .who small').map((x) => x.textContent);

test('R16: the bridge is gone — the page reads autopilot-build only, and a v1 plan\'s autopilot is not read', () => {
  for (const name of ['runTrack', 'drawnTracks']) assert.equal(Object.hasOwn(PG, name), false, name);
  assert.equal(PG.RUN_TRACK, 'autopilot-build');
  assert.deepEqual(PG.DRAWN_TRACKS, ['autopilot-build', 'classic']);
  const v1 = { tracks: { autopilot: { balanced: 'a' }, classic: { balanced: 'c' } } };
  assert.deepEqual([PG.trackOf(v1, 'autopilot-build'), PG.trackOf(v1, 'autopilot-full'), PG.trackOf(v1, 'autopilot'), PG.trackOf(v1, 'classic')], [null, null, { balanced: 'a' }, { balanced: 'c' }]);
  assert.equal(PG.trackOf({}, 'classic'), null);
  assert.equal(PG.trackOf(null, 'autopilot-build'), null);
  assert.equal(PG.trackOf({ tracks: {} }, 'toString'), null, 'only the plan\'s own keys');
  const v1Plan = { scenarios: [{ id: 'autopilot/x/k1', track: 'autopilot' }, { id: 'classic/x/k1', track: 'classic' }], tracks: { autopilot: { balanced: 'autopilot/x/k1' }, classic: { balanced: 'classic/x/k1' } } };
  assert.deepEqual(PG.drawnOf(v1Plan).map((s) => s.id), ['classic/x/k1']);
  assert.equal(PG.defaultSelection(v1Plan), 'classic/x/k1');
});

test('R16: the live plan has three tracks; the page draws autopilot-build and classic only, never autopilot-full', () => {
  const data = pageData();
  assert.deepEqual(Object.keys(data.plan.tracks), ['autopilot-build', 'autopilot-full', 'classic']);
  const p = pageDom(data);
  const ids = (q) => p.doc.querySelectorAll(q).map((n) => n.getAttribute('data-id'));
  // Counts and ids come from the plan, so a change to the policies or the k range moves them with it.
  assert.ok(data.plan.scenarios.some((s) => s.track === 'autopilot-full'), 'the plan has Full scenarios, which the page leaves out');
  assert.equal(p.doc.querySelectorAll('#trade circle').length, drawnOf(data.plan).length, 'one dot per Build and classic scenario');
  assert.equal(drawnOf(data.plan).length, 24, 'today: 18 Build options and 6 classic ones');
  for (const q of ['#trade circle', '#scenarios .sc']) assert.deepEqual(ids(q).filter((id) => !/^(autopilot-build|classic)\//.test(id)), [], q);
  const cards = [...new Set([...PG.PICKS.map((k) => runOf(data.plan)[k]), data.plan.tracks.classic.balanced])];
  assert.deepEqual([...ids('#scenarios .sc')].sort(), cards.sort());
  assert.ok(ids('#scenarios .sc').includes('autopilot-build/P2-tiered/k6'), 'one literal anchor');
  assert.equal(p.api.state.selected, 'autopilot-build/P2-tiered/k6', 'Build\'s balanced is shown first');
  assert.match(p.text('choose-body'), /yad auto choose G-engine-nine --track autopilot --scope build --scenario autopilot-build\/P2-tiered\/k6/);
  const shown = (n) => (n.nodeType === 3 ? n.data : ['script', 'style'].includes(n.localName) ? '' : n.childNodes.map(shown).join(''));
  assert.equal(shown(p.doc.body).includes('autopilot-full'), false);
});

test('TC-31 (page half): the shown Build scenario says "estimate: uses guessed stories" when it has estimate, and not otherwise', () => {
  const guessed = pageDom(pageData());
  assert.equal(guessed.api.state.plan.scenarios.find((s) => s.id === 'autopilot-build/P2-tiered/k6').estimate, true);
  assert.deepEqual(handSub(guessed), ['today', 'balanced · estimate: uses guessed stories']);
  // Another Build scenario shown: the words stay beside it.
  guessed.doc.querySelectorAll('#scenarios .sc').find((b) => b.getAttribute('data-id') === guessed.api.state.plan.tracks['autopilot-build'].fastest).click();
  assert.deepEqual(handSub(guessed), ['today', 'fastest · estimate: uses guessed stories']);
  const real = pageDom(pageData({ epics: READY }));
  assert.equal(real.api.state.plan.scenarios.some((s) => s.estimate), false, 'a ready epic: no scenario is an estimate');
  assert.deepEqual(handSub(real), ['today', 'balanced']);
  assert.equal(real.doc.body.textContent.includes('guessed stories'), false);
  assert.equal(PG.estimateWords({ track: 'autopilot-build', estimate: true }), 'estimate: uses guessed stories');
  assert.equal(PG.estimateWords({ track: 'autopilot-build' }), null);
  assert.equal(PG.estimateWords({ track: 'classic', estimate: true }), null, 'only a Build scenario');
  assert.equal(PG.estimateWords(null), null);
});

test('R16: the "Chosen" banner shows the decision\'s scope; classic and a decision with no scope read as before', () => {
  const build = pageDom(pageData({ decision: (sha) => ({ goalId: 'G-engine-nine', track: 'autopilot', scope: 'build', scenario: 'autopilot-build/P2-tiered/k6', planSha: sha, choseBy: 'owner', date: '2026-12-24' }) }));
  assert.match(build.text('report-states'), /^Chosen: autopilot · build · autopilot-build\/P2-tiered\/k6\.Recorded by owner on 2026-12-24/);
  assert.match(build.text('choose-body'), /^Recorded: autopilot · build · autopilot-build\/P2-tiered\/k6by owner on 2026-12-24/);
  const classic = pageDom(pageData({ decision: (sha) => ({ goalId: 'G-engine-nine', track: 'classic', scope: null, scenario: 'classic/classic-today/k3', planSha: sha, choseBy: 'owner', date: '2026-12-24' }) }));
  assert.match(classic.text('report-states'), /^Chosen: classic · classic\/classic-today\/k3\.Recorded by owner/);
  assert.deepEqual([
    PG.choiceWords({ track: 'autopilot', scope: 'full', scenario: 'autopilot-full/P1/k2' }),
    PG.choiceWords({ track: 'autopilot', scenario: 'x' }),
    PG.choiceWords({ track: 'classic', scope: null, scenario: null }),
  ], ['autopilot · full · autopilot-full/P1/k2', 'autopilot · x', 'classic']);
});

// ---- EP-autopilot-live-fixes-S02: the redrawn "How far to trust these numbers" ----------------------------------
// The live plan of 2026-12-20 (G-engine-open-15): each input's status and source, as its inputs.json recorded them.
const LIVE = [
  ['ceilingPermille', 'provisional', 'owner-approved provisional value, 2026-12-12'],
  ['durations.agentGateReview', 'provisional', 'owner-approved provisional value, 2026-12-12'],
  ['durations.agentPrReview', 'provisional', 'owner-approved provisional value, 2026-12-12'],
  ['durations.ci', 'provisional', 'owner-approved provisional value, 2026-12-12'],
  ['durations.classicGateWait', 'not-available', 'autopilot/calibration.json#shape_review_gates: no review-gate figure for epic, stories'],
  ['durations.classicPrWait', 'not-available', 'autopilot/calibration.json#build_task_prs.engine.pr_open_to_merge_min: not in the calibration'],
  ['durations.deployWait', 'not-available', 'autopilot/calibration.json#deploy.merge_to_release_min: not in the calibration'],
  ['durations.ownerStopResponse', 'not-available', 'autopilot/calibration.json#build_task_prs.engine.pr_open_to_merge_min: not in the calibration'],
  ['durations.shapeAuthor', 'provisional', 'owner-approved provisional value, 2026-12-12'],
  ['durations.taskWork', 'not-available', 'autopilot/calibration.json#build_task_prs.engine.work_before_pr_min: not in the calibration'],
  ['prices.gpt-6.2-sol', 'published', 'https://developers.openai.com/api/docs/pricing'],
  ['prices.opus', 'published', 'https://platform.claude.com/docs/en/about-claude/pricing'],
  ['prices.sonnet', 'published', 'https://platform.claude.com/docs/en/about-claude/pricing'],
  ['rates.rework.implement', 'measured', 'autopilot/calibration.json#build_trust_verdicts.implement.rework_permille', 42],
  ['rates.rework.tasks', 'measured', 'autopilot/calibration.json#build_trust_verdicts.tasks.rework_permille', 24],
  ['rates.sameVendorReviewPenaltyPermille', 'provisional', 'the EP-autopilot analysis\'s proposal, written as provisional until it can be measured'],
  ['rates.sonnetReworkFactor', 'provisional', 'owner-approved provisional value, 2026-12-12'],
  ['rates.stopPerTask', 'provisional', 'owner-approved provisional value, 2026-12-12'],
  ['resources.fiveHourCapacityMicroUsd', 'not-available', 'no spend for the window'],
  ['resources.kMax', 'derived', 'lanesPerRepo × 2 repos touched (engine, product)'],
  ['resources.lanesPerRepo', 'provisional', 'owner-approved provisional value, 2026-12-12'],
  ['resources.weeklyCapacityMicroUsd', 'not-available', 'no spend for the window'],
  ['sizing.maxStoriesPerEpic', 'measured', 'autopilot/calibration.json#reference_class_reported_chore.stories_per_epic.p90'],
  ['sizing.storiesPerIssue', 'derived', 'sizing table v1: one story per item (reference class of reported-issue epics)'],
  ['sizing.tasksPerStory', 'measured', 'autopilot/calibration.json#reference_class_reported_chore.tasks_per_story', { a: 1, m: 3, b: 9 }],
  ['tokens.perTaskPr', 'not-available', 'autopilot/calibration.json#tokens.monthly: no full month of Claude Code tokens with merged PRs'],
  ['tokens.planShare', 'provisional', 'the EP-autopilot analysis\'s proposal, written as provisional until it can be measured'],
  ['tokens.review', 'not-available', 'autopilot/calibration.json#tokens.codex_sessions: not in the calibration'],
  ['zTable', 'published', 'standard normal table, z × 1000'],
];
// Set the status and source of each listed input, and its value when one is given ("not available" for that status).
const restate = (rows) => (inputs) => {
  const at = new Map(PG.inputEntries(inputs));
  for (const [p, status, source, value] of rows) {
    const f = at.get(p);
    assert.ok(f, p);
    Object.assign(f, { status, source }, status === 'not-available' ? { value: M.NA } : value === undefined ? {} : { value });
  }
};
const liveData = () => pageData({ edit: restate(LIVE) });
const MEASURED_LIMITS = { weeklyCapacityMicroUsd: { value: 1_084_210_526, status: 'measured', source: 'sampler' }, fiveHourCapacityMicroUsd: { value: 172_727_272, status: 'measured', source: 'sampler' } };
const verdict = (p) => p.doc.querySelector('#accuracy [role="status"]');
const accGroups = (p) => p.doc.querySelectorAll('#accuracy .acc-group').map((g) => [g.getAttribute('data-group'), g.querySelector('h4').textContent, g.querySelectorAll('li').length, g.querySelector('.acc-fill').textContent]);

// The live plan had 29 inputs; today's inputs add rates.specSharePermille (EP-autopilot-run-budgets-S01 R13), a
// provisional estimate LIVE does not restate: so 30 inputs, and 11 estimates where the live plan had 10.
test('trust section: the live plan — the source bar counts 4, 4, 2, 11, 9, and its label names every count', () => {
  const p = pageDom(liveData());
  assert.deepEqual(PG.sourceCounts(p.api.state.inputs), { measured: 4, published: 4, derived: 2, estimate: 11, missing: 9, total: 30 });
  const bar = p.doc.querySelector('#accuracy .acc-bar');
  assert.equal(bar.getAttribute('role'), 'img');
  assert.equal(bar.getAttribute('aria-label'), '30 inputs: 4 measured, 4 published prices, 2 worked out, 11 your estimates, 9 missing');
  assert.deepEqual(bar.children.map((i) => [i.className, i.style.props.get('--n')]),
    [['acc-s-measured', '4'], ['acc-s-published', '4'], ['acc-s-derived', '2'], ['acc-s-estimate', '11'], ['acc-s-missing', '9']]);
  assert.deepEqual(p.doc.querySelectorAll('#accuracy .acc-legend li').map((li) => li.textContent),
    ['4measured in this project', '4published prices', '2worked out from others', '11your estimates', '9missing']);
  assert.match(p.text('accuracy'), /^The plan is worked out from 30 inputs\. Here is where each one comes from, and what is still missing\./);
});

test('trust section: the live plan — missing inputs grouped by what fills them, each group with its last line', () => {
  const p = pageDom(liveData());
  assert.deepEqual(accGroups(p), [
    ['prs', 'Needs the merged PRs · 6', 6, 'Filled when yad auto calibrate reads this project\'s merged PRs. Plan again after it.'],
    ['codex', 'Needs Codex sessions · 1', 1, 'Filled when this machine has Codex session logs for the project.'],
    ['window', 'Needs spend in a plan window · 2', 2, 'Filled when the session logs show spend inside one 5-hour window or one week.'],
  ]);
  assert.equal(p.doc.querySelector('#accuracy .acc-fill code').textContent, 'yad auto calibrate');
  assert.match(p.doc.querySelector('#accuracy .acc-missing h3').textContent, /^Missing 9$/);
  assert.match(p.doc.querySelector('#accuracy .acc-missing').textContent, /No data yet\. Each one is left out, never guessed and never 0\./);
  // tokens.perTaskPr is missing because no merged PR was read: it is with the merged PRs.
  assert.ok(p.doc.querySelector('#accuracy .acc-group[data-group="prs"] [data-path="tokens.perTaskPr"]'));
  // The estimates: one date in their sources; the three with no date (rates.specSharePermille the third, R13) do not
  // hide it.
  assert.match(p.doc.querySelector('#accuracy .acc-estimates').textContent, /^Your estimates 11You approved these on 2026-12-12\. Each real run replaces them with a measure\./);
  assert.equal(p.doc.querySelector('#accuracy .acc-known summary').textContent, 'Show the 10 inputs that are measured, published or worked out');
  assert.equal(p.doc.querySelector('#accuracy .acc-known').open, false);
  // The rules: each source word, in order; anything else is Other, its own source its last line.
  assert.deepEqual(['x#build_task_prs.y', 'x#shape_review_gates', 'x#deploy.merge_to_release_min', 'x#tokens.monthly', 'x#tokens.codex_sessions', 'x#tokens.claude_sessions', 'no spend for the window', 'no plan-limit reading for the week'].map(PG.missingGroup),
    ['prs', 'prs', 'prs', 'prs', 'codex', 'claude', 'window', 'other']);
  const w = pageDom(pageData());
  assert.deepEqual(accGroups(w).map((g) => g[0]), ['other'], 'a group with no inputs is not shown');
  assert.deepEqual(w.doc.querySelectorAll('#accuracy .acc-group[data-group="other"] .acc-fill').map((x) => x.textContent), ['no plan-limit reading for the week', 'no plan-limit reading for the 5-hour window']);
});

test('trust section: the verdict has five states, decided in order', () => {
  const live = pageDom(liveData());
  const a = PG.picksOf(live.api.state.plan, RUN).balanced, c = PG.picksOf(live.api.state.plan, 'classic').balanced;
  assert.equal(verdict(live).textContent, `Not readyTime and cost cannot be shown yet.9 inputs have no data. The plan's time and cost are worked out from them, so they read "not available" instead of a guess. Your actions (${PG.acts(a.ownerActionsPermille)} against ${PG.acts(c.ownerActionsPermille)}) do not need them.`);
  assert.ok(verdict(live).classList.contains('not-ready'));
  const partly = pageDom(pageData());
  assert.equal(verdict(partly).textContent, 'PartlySome numbers rest on missing data.2 inputs have no data. The figures that need them read "not available".');
  const est = pageDom(pageData({ limits: MEASURED_LIMITS }));
  // 11 estimates: rates.specSharePermille (EP-autopilot-run-budgets-S01 R13) is the eleventh.
  assert.equal(verdict(est).textContent, 'EstimatesThe plan rests partly on your estimates.11 values are your estimates. Each real run replaces one with a measure.');
  assert.equal(est.doc.querySelector('#accuracy .acc-missing'), null, 'no missing input: no Missing card');
  assert.ok(est.doc.querySelector('#accuracy .acc-cols').classList.contains('one'), 'the Estimates card takes the full width');
  const allKnown = (i) => { for (const [, f] of PG.inputEntries(i)) if (f.status === 'provisional' || f.status === 'proposal') f.status = 'measured'; };
  const measured = pageDom(pageData({ limits: MEASURED_LIMITS, edit: allKnown }));
  assert.equal(verdict(measured).textContent, 'MeasuredEvery input is measured or published.Overruns are still likely: see below.');
  assert.equal(measured.doc.querySelector('#accuracy .acc-cols'), null, 'neither card');
  assert.equal(measured.doc.querySelector('#accuracy .acc-known').open, true, 'with neither card the known inputs are open');
  // A proposal reads "not approved" under its value; one missing input is said in the singular.
  const one = pageDom(pageData({ limits: { ...MEASURED_LIMITS, weeklyCapacityMicroUsd: { value: M.NA, status: 'not-available', source: 'no spend for the window' } }, edit: (i) => { i.rates.stopPerTask.status = 'proposal'; } }));
  assert.equal(verdict(one).textContent, 'PartlySome numbers rest on missing data.1 input has no data. The figures that need them read "not available".');
  assert.match(one.doc.querySelector('#accuracy [data-path="rates.stopPerTask"]').textContent, /20%not approved$/);
});

// The second live run of 2026-12-20: these inputs were measured, so only tokens.review and the two plan limits are missing.
const LIVE2_KNOWN = {
  'durations.classicGateWait': ['measured', 'autopilot/calibration.json#shape_review_gates', { epic: { a: 1, m: 5, b: 46 }, stories: { a: 1, m: 4, b: 33 } }],
  'durations.classicPrWait': ['measured', 'autopilot/calibration.json#build_task_prs.engine.pr_open_to_merge_min', { a: 17, m: 71, b: 580 }],
  'durations.deployWait': ['measured', 'autopilot/calibration.json#deploy.merge_to_release_min', { a: 1, m: 2308, b: 10598 }],
  'durations.ownerStopResponse': ['measured-proxy', 'autopilot/calibration.json#build_task_prs.engine.pr_open_to_merge_min', { a: 17, m: 71, b: 580 }],
  'durations.taskWork': ['measured', 'autopilot/calibration.json#build_task_prs.engine.work_before_pr_min', { a: 12, m: 46, b: 613 }],
  'tokens.perTaskPr': ['measured', 'autopilot/calibration.json#tokens.monthly[2026-11].per_merged_pr', { input: 99, output: 31384, cacheRead: 7849766, cacheWrite: 180861 }],
};
const live2Data = () => pageData({ edit: restate(LIVE.map((row) => (LIVE2_KNOWN[row[0]] ? [row[0], ...LIVE2_KNOWN[row[0]]] : row))) });
// A plan of one Autopilot and one classic scenario; each says whether its time and its cost are "not available".
const naPlan = (auto, classic) => ({ scenarios: [['autopilot-build', auto], ['classic', classic]].map(([track, [time, cost]]) => ({ id: track, track, timeMin: time ? M.NA : 100, costMicroUsd: { total: cost ? M.NA : 5 } })) });

test('trust section: the verdict\'s bold line names what is missing, and on which track', () => {
  const rows = [
    [[true, true], [true, true], 'Time and cost cannot be shown yet.'],
    [[false, true], [false, false], 'Autopilot\'s cost cannot be shown yet.'],
    [[false, true], [false, true], 'Cost cannot be shown yet.'],
    [[true, true], [false, true], 'Autopilot\'s time and cost, and classic\'s cost cannot be shown yet.'],
    [[false, false], [true, false], 'Classic\'s time cannot be shown yet.'],
    [[true, false], [false, true], 'Autopilot\'s time and classic\'s cost cannot be shown yet.'],
    [[true, false], [true, false], 'Time cannot be shown yet.'],
  ];
  for (const [a, c, line] of rows) assert.equal(PG.missingLine(naPlan(a, c)), line, line);
  assert.equal(PG.missingLine(naPlan([false, false], [false, false])), null);
  // Not ready names its measures in good grammar; no cost yet says every time is shown.
  const counts = { missing: 1, estimate: 0 };
  assert.deepEqual(PG.verdictOf(naPlan([false, false], [true, false]), counts), { state: 'not-ready', badge: 'Not ready', line: 'Classic\'s time cannot be shown yet.',
    text: '1 input has no data. The plan\'s time is worked out from them, so it reads "not available" instead of a guess.' });
  assert.equal(PG.verdictOf(naPlan([true, false], [false, true]), counts).text, '1 input has no data. The plan\'s time and cost are worked out from them, so they read "not available" instead of a guess.');
  assert.deepEqual(PG.verdictOf(naPlan([false, true], [false, true]), { missing: 3, estimate: 2 }), { state: 'no-cost', badge: 'No cost yet', line: 'Cost cannot be shown yet.',
    text: 'Every time is shown. The cost is worked out from inputs that have no data, so it reads "not available" instead of a guess. What fills them is under Missing.' });
});

test('trust section: the live plan of the second run — every time shown, Autopilot\'s cost missing — is NO COST YET', () => {
  const p = pageDom(live2Data());
  const plan = p.api.state.plan;
  assert.ok(plan.scenarios.every((s) => !PG.isNA(s.timeMin)), 'every time is shown');
  assert.ok(plan.scenarios.some((s) => s.track === RUN && PG.isNA(s.costMicroUsd.total)), 'Autopilot\'s cost is missing');
  assert.ok(plan.scenarios.filter((s) => s.track === 'classic').every((s) => !PG.isNA(s.costMicroUsd.total)), 'classic\'s cost is shown');
  assert.match(p.doc.querySelector('#accuracy .acc-missing h3').textContent, /^Missing 3$/);
  const a = PG.picksOf(plan, RUN).balanced, c = PG.picksOf(plan, 'classic').balanced;
  assert.equal(verdict(p).textContent, `No cost yetAutopilot's cost cannot be shown yet.Every time is shown. The cost is worked out from inputs that have no data, so it reads "not available" instead of a guess. What fills them is under Missing. Your actions (${PG.acts(a.ownerActionsPermille)} against ${PG.acts(c.ownerActionsPermille)}) do not need them.`);
  assert.ok(verdict(p).classList.contains('no-cost'));
  assert.equal(verdict(p).getAttribute('role'), 'status');
  assert.equal(verdict(p).querySelector('.acc-badge').className, 'acc-badge', 'the default dotted muted badge');
  assert.doesNotMatch(readView('page.css'), /no-cost/, 'no style of its own');
});

// EP-autopilot-run-S05 R10 (T04)
test('trust section: the goal\'s epics and covered lists are not page inputs; the entries and counts are the same without them', () => {
  const ledger = (value) => ({ value, status: 'measured', source: 'the Product\'s ledger' });
  const lists = IN.buildInputs({ goal: { source: NINE, items: NINE_ITEMS, epics: [{ id: 'EP-a', refs: ['engine#730'], stories: [{ id: 'EP-a-S01', repo: 'site', ref: 'engine#730' }] }], covered: ['engine#730'] }, calibration: fixture('calibration.json') });
  assert.deepEqual(lists.goal.epics.status, 'measured');
  const bare = JSON.parse(JSON.stringify(lists));
  bare.goal = { source: bare.goal.source, items: bare.goal.items };
  const empty = { ...bare, goal: { ...bare.goal, epics: ledger([]), covered: ledger([]) } };
  for (const i of [lists, empty]) {
    assert.deepEqual(PG.inputEntries(i).map(([p]) => p), PG.inputEntries(bare).map(([p]) => p));
    assert.ok(PG.inputEntries(i).every(([p]) => !p.startsWith('goal')));
    assert.deepEqual(PG.sourceCounts(i), PG.sourceCounts(bare));
  }
});

test('trust section: every input of the worked example has a plain name; one the table does not know shows its machine name', () => {
  const data = pageData();
  for (const [p] of PG.inputEntries(data.inputs)) assert.ok(PG.plainName(p), p);
  assert.equal(PG.plainName('sizing.somethingNew'), null);
  const p = pageDom(data);
  const row = p.doc.querySelector('#accuracy [data-path="durations.ci"]');
  assert.equal(row.querySelector('.acc-what').textContent, 'Checks on one task (CI)durations.ci', 'the plain name, then the machine name');
  // EP-autopilot-run-budgets-S01 R18: the stop keeps its words.
  const ceiling = p.doc.querySelector('#accuracy [data-path="ceilingPermille"]');
  assert.equal(ceiling.querySelector('.acc-what').textContent, 'Hard stop when a run passesceilingPermille');
  assert.equal(ceiling.querySelector('.acc-val').textContent.startsWith('2× plan'), true);
  const extra = { ...data, inputs: { ...data.inputs, sizing: { ...data.inputs.sizing, somethingNew: { value: 4, status: 'measured', source: 'x' } } } };
  const q = pageDom(extra);
  const odd = q.doc.querySelector('#accuracy [data-path="sizing.somethingNew"]');
  assert.equal(odd.querySelector('.acc-what').textContent, 'sizing.somethingNew');
  assert.ok(odd.querySelector('.acc-key.only'));
});

test('trust section: values read as the design\'s formats', () => {
  const v = (p, value, status = 'provisional') => PG.accValue(p, { value, status });
  assert.deepEqual(v('durations.agentPrReview', { a: 10, m: 20, b: 45 }), { main: ['20 min'], small: ['10 to 45'], na: false });
  assert.deepEqual(v('sizing.tasksPerStory', { a: 1, m: 3, b: 9 }, 'measured'), { main: ['3'], small: ['1 to 9'], na: false });
  assert.deepEqual([v('rates.stopPerTask', 200), v('rates.rework.implement', 42, 'measured'), v('tokens.planShare', 300)].map((x) => x.main[0]), ['20%', '4.2%', '30%']);
  assert.deepEqual(v('ceilingPermille', 2000).main, ['2× plan']);
  assert.deepEqual(v('ceilingPermille', 2500).main, ['2.5× plan']);
  assert.deepEqual(v('rates.sameVendorReviewPenaltyPermille', 500), { main: ['+500'], small: ['risk points per merge'], na: false });
  assert.deepEqual(v('rates.sonnetReworkFactor', 2).main, ['2×']);
  assert.deepEqual([v('prices.opus', { vendor: 'anthropic', input: 40 }, 'published'), v('zTable', { p80: 842, p90: 1282 }, 'published')].map((x) => x.main), [['published'], ['published']]);
  assert.deepEqual(PG.accValue('durations.taskWork', { value: M.NA, status: 'not-available' }), { main: ['not available'], small: [], na: true });
  assert.deepEqual(v('durations.classicGateWait', { epic: { a: 1, m: 3, b: 23 }, stories: { a: 1, m: 4, b: 12 } }, 'measured'),
    { main: ['epic 3 min', 'stories 4 min'], small: ['epic 1 to 23', 'stories 1 to 12'], na: false });
  assert.deepEqual(v('resources.weeklyCapacityMicroUsd', 1_084_210_526, 'measured').main, ['$1,084.21']);
  // On the page: the value on the right, its range below; "not available" in its own muted style; the source word in the fold.
  const p = pageDom(liveData());
  assert.equal(p.doc.querySelector('#accuracy [data-path="durations.agentPrReview"] .acc-val').textContent, '20 min10 to 45');
  assert.ok(p.doc.querySelector('#accuracy [data-path="durations.taskWork"] .acc-val').classList.contains('na'));
  assert.equal(p.doc.querySelector('#accuracy [data-path="rates.rework.implement"] .acc-val').textContent, '4.2%measured');
  assert.equal(p.doc.querySelector('#accuracy [data-path="prices.opus"] .acc-val').textContent, 'published');
  assert.equal(p.doc.querySelector('#accuracy [data-path="prices.gpt-6.2-sol"] .acc-what').textContent, 'Price of GPT-6.2 Solprices.gpt-6.2-sol');
});

test('trust section: it is drawn again when an input is edited; an input with another status is in another place', () => {
  const p = pageDom(pageData());
  change(boxOf(p, 'durations.ci m'), '15');
  assert.equal(p.doc.querySelector('#accuracy [data-path="durations.ci"] .acc-val').textContent, '15 min5 to 20');
  // The fold keeps a person's open or close across a redraw.
  const fold = p.doc.querySelector('#accuracy .acc-known');
  fold.open = true; fold.dispatchEvent(ev('toggle'));
  change(boxOf(p, 'durations.ci m'), '12');
  assert.equal(p.doc.querySelector('#accuracy .acc-known').open, true);
  // The same input, by its status: an estimate, then missing (and in the group its source names).
  assert.ok(p.doc.querySelector('#accuracy .acc-estimates [data-path="tokens.planShare"]'));
  const q = pageDom(pageData({ edit: restate([['tokens.review', 'not-available', 'autopilot/calibration.json#tokens.claude_sessions: not in the calibration'], ['tokens.planShare', 'not-available', 'x#tokens.codex_sessions']]) }));
  assert.equal(q.doc.querySelector('#accuracy .acc-estimates [data-path="tokens.planShare"]'), null);
  assert.ok(q.doc.querySelector('#accuracy .acc-group[data-group="codex"] [data-path="tokens.planShare"]'));
  assert.ok(q.doc.querySelector('#accuracy .acc-group[data-group="claude"] [data-path="tokens.review"]'));
});

test('trust section: the narrow-screen rules — one column below 860 px, the badge and the figure above their words, names wrap', () => {
  const css = readView('page.css');
  const narrow = /@media \(max-width: 860px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] || '';
  assert.match(narrow, /\.acc-cols \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  assert.match(narrow, /\.acc-verdict, \.acc-overrun \{ grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(narrow, /\.acc-big \{ font-size: 2\.1rem; \}/);
  assert.match(css, /\.acc-key \{[^}]*overflow-wrap: anywhere;/);
  assert.match(css, /\.acc-bar i \{[^}]*flex: var\(--n, 0\)/, 'the segment widths come from --n, set from script');
});

// ---- T06: the report builder (TC-37, TC-38) ---------------------------------------------------------------------

const RP = await import('./auto/report.mjs');
const { createHash } = await import('node:crypto');
const MODEL_BYTES = fs.readFileSync(new URL('./auto/model.mjs', import.meta.url), 'utf8');
const record = (data) => ({ goalId: data.goalId, source: data.source, items: data.items, inputs: data.inputs, plan: data.plan, planSha: data.planSha, inputsSha: data.inputsSha, decision: data.decision });
const between = (html, open, close) => { const a = html.indexOf(open); return a < 0 ? null : html.slice(a + open.length, html.indexOf(close, a + open.length)); };
const moduleOf = (html) => between(html, '<script type="module">', '</script>');
const dataOf = (html) => JSON.parse(between(html, `<script type="application/json" id="${RP.DATA_ID}">`, '</script>'));
const asModule = (text) => import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);
// The markup without the text of its scripts and styles.
const markup = (html) => html.replace(/<script\b[^>]*>[\s\S]*?<\/script\b[^>]*>/gi, '<script></script>').replace(/<style\b[^>]*>[\s\S]*?<\/style\b[^>]*>/gi, '<style></style>');

test('TC-37: the page inlines the same bytes of model.mjs, and its plan() gives the full output Node gives', async () => {
  const data = pageData();
  const html = RP.reportHtml(record(data), { stop: data.stop });
  const script = moduleOf(html);
  assert.ok(script.startsWith(MODEL_BYTES), 'the script starts with model.mjs, byte for byte');
  assert.equal(script.slice(MODEL_BYTES.length, MODEL_BYTES.length + RP.MODEL_LINE.length + 2), `\n${RP.MODEL_LINE}\n`);
  // The model as the page holds it, run in Node on the page's own inputs.
  const inPage = await asModule(script.slice(0, MODEL_BYTES.length));
  const pageInputs = dataOf(html).inputs;
  const pagePlan = inPage.stableStringify(inPage.plan(pageInputs));
  assert.equal(pagePlan, M.stableStringify(M.plan(data.inputs)), 'the full output is the same');
  assert.equal(inPage.sha256(pagePlan), data.planSha);
  assert.deepEqual(dataOf(html).plan, data.plan);
  // And on edited inputs too (what the page runs after an edit).
  const edited = JSON.parse(JSON.stringify(pageInputs));
  edited.durations.taskWork.value = { a: 20, m: 60, b: 600 };
  assert.equal(inPage.stableStringify(inPage.plan(edited)), M.stableStringify(M.plan(edited)));
});

test('TC-37: the whole inlined script runs: in Node it draws nothing; on a DOM it draws the page from its own data', async () => {
  const data = pageData();
  const html = RP.reportHtml(record(data), { stop: data.stop });
  await asModule(`${moduleOf(html)}\n// node, no document`);
  const doc = domOf(html);
  const win = winOf();
  const keep = { document: globalThis.document, window: globalThis.window };
  globalThis.document = doc; globalThis.window = win;
  try { await asModule(`${moduleOf(html)}\n// on the test DOM`); } finally { globalThis.document = keep.document; globalThis.window = keep.window; }
  assert.ok(doc.getElementById('hand-h').textContent.startsWith(savesOf(data.plan)), doc.getElementById('hand-h').textContent);
  assert.equal(doc.querySelectorAll('#trade circle').length, drawnOf(data.plan).length);
  assert.match(html, /<title>Autopilot plan · G-engine-nine<\/title>/);
});

test('TC-38: a hash-based CSP, no external URL, no inline style attribute or handler; the same record gives the same page', () => {
  const p = brandProduct(FERN, FERN_FILES);
  try {
    const data = pageData();
    const brandCss = B.brandForPage(p.root, 'auto').css;
    const html = RP.reportHtml(record(data), { stop: data.stop, brandCss });
    assert.equal(RP.reportHtml(record(data), { stop: data.stop, brandCss }), html, 'deterministic');
    const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html)[1];
    const b64h = (s) => createHash('sha256').update(s, 'utf8').digest('base64');
    assert.ok(csp.includes(`script-src 'sha256-${b64h(moduleOf(html))}'`));
    assert.ok(csp.includes(`style-src 'sha256-${b64h(between(html, '<style>', '</style>'))}'`));
    assert.match(csp, /default-src 'none'/);
    assert.equal(/unsafe-inline|unsafe-eval|https?:|connect-src (?!'none')/.test(csp), false, csp);
    const m = markup(html);
    assert.equal(/<link\b/i.test(m), false, 'no <link>');
    assert.equal(/<script\b[^>]*\bsrc=/i.test(html), false, 'no <script src>');
    assert.equal(/\sstyle\s*=/i.test(m), false, 'no style attribute');
    assert.equal(/\son[a-z]+\s*=/i.test(m), false, 'no inline handler');
    assert.equal(/\s(?:src|href|srcset|action|xlink:href)\s*=\s*"(?!#)/i.test(m), false, 'no resource link: only #section links');
    const css = between(html, '<style>', '</style>');
    assert.equal(/@import/i.test(css), false);
    for (const u of css.matchAll(/url\(\s*"?([^")]*)/g)) assert.match(u[1], /^data:/, u[1]);
    assert.ok(css.includes('--brand-mark-night:url("data:image/svg+xml'), 'the brand\'s night mark');
    assert.ok(css.includes(B.PAGE_MAPS.auto), 'the auto page map');
    // The eleven regions, each with its id.
    for (const id of REGIONS) assert.equal(m.split(`id="${id}"`).length, 2, id);
    // The data block holds no clock value.
    assert.deepEqual(Object.keys(dataOf(html)).sort(), ['decision', 'goalId', 'inputs', 'inputsSha', 'items', 'plan', 'planSha', 'source', 'stop']);
  } finally { p.done(); }
});

test('TC-38: saved as an autopilot-plan report, listed by the reports folder', () => {
  const root = tmp();
  const dir = path.join(root, 'reports');
  try {
    const data = pageData();
    const saved = RP.saveReportPage(root, record(data), { stop: data.stop, env: { [RD.REPORTS_ENV]: dir }, at: new Date(2026, 11, 16, 9, 0) });
    assert.equal(saved.problem, undefined);
    assert.equal(path.basename(saved.file), `2026-12-16-0900--autopilot-plan--g-engine-nine--${data.planSha.slice(0, 12)}.html`);
    const list = RD.listReports(root, { env: { [RD.REPORTS_ENV]: dir } });
    assert.deepEqual(list.entries.map((e) => [e.kind, e.scope, e.command]), [['autopilot-plan', 'G-engine-nine', 'auto plan --id G-engine-nine --html']]);
    assert.ok(fs.readFileSync(saved.file, 'utf8').startsWith('<!DOCTYPE html>'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('pageScript: the page imports only the model, once; the model imports nothing', () => {
  const script = RP.pageScript();
  assert.equal(script.includes(RP.PAGE_IMPORT), false);
  assert.equal((script.match(/^import /gm) || []).length, 0);
  assert.ok(script.includes('const Model = __yadModel;'));
  assert.equal(/<\/script/i.test(script), false);
});

// ---- T07: `yad auto plan … --html` saves the report ------------------------------------------------------------

const A = await import('./auto.mjs');
const L = await import('./auto/lock.mjs');
const lib = await import('./lib.mjs');
const { execFileSync } = await import('node:child_process');
const NOW = Date.parse('2026-12-16T09:00:00Z');

// A temp git Product with the Autopilot lock on (flag, env, token in its own home), the engine repo connected, the
// worked example's calibration, a reports folder of its own, and a fake platform that answers only the 9 issues.
function lockedProduct() {
  const T = tmp();
  const root = path.join(T, 'product'), home = path.join(T, 'home'), reports = path.join(T, 'reports');
  fs.mkdirSync(path.join(root, '.sdlc'), { recursive: true });
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'config', 'user.name', 'Owner Person']);
  execFileSync('git', ['-C', root, 'config', 'user.email', 'owner@example.com']);
  put(path.join(root, '.sdlc', 'product.json'), { name: 'Orchard', platform: 'github', git_url: 'git@github.com:acme/product.git', autopilot: true });
  put(path.join(root, '.sdlc', 'repos.json'), { repos: [{ name: 'engine', platform: 'github', git_url: 'git@github.com:acme/engine.git' }] });
  put(path.join(root, 'autopilot', 'calibration.json'), fixture('calibration.json'));
  put(L.tokenPath(home), '');
  const env = { PATH: process.env.PATH, HOME: home, YAD_PLATFORM_LOGIN: '0', YAD_AUTOPILOT: '1', [RD.REPORTS_ENV]: reports };
  const issues = fixture('engine-nine.json').issues;
  const ok = (body) => ({ ok: true, code: 0, stdout: JSON.stringify(body), stderr: '' });
  const runner = (cmd, args = [], opts) => {
    if (cmd === 'git') return lib.run(cmd, args, opts);
    if (cmd === 'which' || cmd === 'where' || args[0] === 'auth') return ok({});
    const m = /^repos\/acme\/engine\/issues\/(\d+)$/.exec(args[3] ?? '');
    if (cmd === 'gh' && args[0] === 'api' && m && issues[m[1]]) return ok({ number: Number(m[1]), title: 'x', body: '', state: 'open', html_url: 'https://github.com/acme/engine/issues/1', labels: issues[m[1]].labels.map((name) => ({ name })), assignees: [] });
    return { ok: false, code: 1, stdout: '', stderr: `unexpected ${cmd} ${args.join(' ')}` };
  };
  return { T, root, home, env, reports, runner, done: () => fs.rmSync(T, { recursive: true, force: true }) };
}
// One call, its console lines and (with json) its parsed answer.
function said(fn, json = false) {
  const out = [], keep = { log: console.log, error: console.error };
  const before = process.exitCode;
  process.exitCode = 0;
  console.log = (x) => out.push(String(x));
  console.error = (x) => out.push(String(x));
  if (json) lib.beginJSON('auto');
  try { fn(); } finally { console.log = keep.log; console.error = keep.error; if (json) lib.endJSON(); }
  const exit = process.exitCode;
  process.exitCode = before;
  return { out, exit, answer: json ? JSON.parse(out.join('\n')) : null };
}
const planHtml = (s, o = {}) => said(() => A.runAuto(s.root, 'plan', { arg: NINE, id: 'G-engine-nine', html: true, env: s.env, home: s.home, runner: s.runner, now: NOW, ...o }), o.json);

test('plan --html: the report is saved as autopilot-plan, the answer\'s report is its path, and reports list shows it', () => {
  const s = lockedProduct();
  try {
    const { answer } = planHtml(s, { json: true });
    assert.equal(answer.ok, true, JSON.stringify(answer));
    assert.equal(path.dirname(answer.report), path.join(s.reports, 'autopilot-plan'));
    assert.equal(answer.warnings.length, 0, JSON.stringify(answer.warnings));
    const html = fs.readFileSync(answer.report, 'utf8');
    const data = dataOf(html);
    assert.equal(data.planSha, answer.planSha);
    assert.equal(M.sha256(fs.readFileSync(path.join(s.root, 'autopilot', 'G-engine-nine', 'plan.json'), 'utf8')), data.planSha);
    assert.equal(M.stableStringify(data.plan), fs.readFileSync(path.join(s.root, 'autopilot', 'G-engine-nine', 'plan.json'), 'utf8'), 'the page holds the recorded plan');
    assert.ok(moduleOf(html).startsWith(MODEL_BYTES));
    const list = RD.listReports(s.root, { env: s.env });
    assert.deepEqual(list.entries.map((e) => [e.kind, e.scope, e.state]), [['autopilot-plan', 'G-engine-nine', answer.planSha.slice(0, 12)]]);
    // Nothing of the report is in the Product: the record only.
    assert.equal(fs.readdirSync(s.root).includes('product--reports'), false);
    // The terminal: the design's lines, with the report's path.
    const t = planHtml(s);
    const line = t.out.find((l) => l.startsWith('  report: '));
    assert.ok(line && line.slice(10).startsWith(path.join(s.reports, 'autopilot-plan') + path.sep) && fs.existsSync(line.slice(10)), t.out.join('\n'));
    // The track words are R14's, which T09 changes in plan.mjs; test-auto-plan.mjs pins the whole line.
    assert.ok(t.out.some((l) => /^ {2}next: yad auto choose G-engine-nine --track .+ \(you run it\)$/.test(l)));
    // Without --html, no report.
    assert.equal(said(() => A.runAuto(s.root, 'plan', { arg: NINE, id: 'G-engine-nine', env: s.env, home: s.home, runner: s.runner, now: NOW, json: true }), true).answer.report, null);
  } finally { s.done(); }
});

test('plan --html while stopped and after a choice: the page carries the stop and the recorded choice', () => {
  const s = lockedProduct();
  try {
    const first = planHtml(s, { json: true }).answer;
    said(() => A.runAuto(s.root, 'choose', { arg: 'G-engine-nine', track: 'classic', env: s.env, home: s.home, runner: s.runner, now: NOW, json: true }), true);
    fs.writeFileSync(L.stopFilePath(s.root), JSON.stringify({ on: true, reason: 'checking the report', date: '2026-12-16' }));
    const { answer } = planHtml(s, { json: true });
    assert.equal(answer.stopped, true);
    assert.notEqual(answer.report, first.report, 'a new report, the old one kept');
    const data = dataOf(fs.readFileSync(answer.report, 'utf8'));
    assert.deepEqual(data.stop, { stopped: true, source: 'file', reason: 'checking the report', date: '2026-12-16' });
    assert.equal(data.decision.track, 'classic');
    assert.equal(data.decision.planSha, data.planSha);
    const p = domOf(fs.readFileSync(answer.report, 'utf8'));
    PG.start(p, winOf());
    assert.match(p.getElementById('report-states').textContent, /Autopilot is stopped on this clone\..*Chosen: classic/);
    assert.match(p.getElementById('choose-body').textContent, /^Recorded: classic/);
  } finally { s.done(); }
});

test('plan --html: a reports folder that cannot be written is a warning and report null; the record is still written', () => {
  const s = lockedProduct();
  try {
    fs.writeFileSync(s.reports, 'a file, not a folder');
    const { answer } = planHtml(s, { json: true });
    assert.equal(answer.ok, true);
    assert.equal(answer.report, null);
    assert.ok(answer.warnings.some((w) => /^the HTML report was not saved: /.test(w)), JSON.stringify(answer.warnings));
    assert.ok(fs.existsSync(path.join(s.root, 'autopilot', 'G-engine-nine', 'plan.json')));
  } finally { s.done(); }
});

test('the lock off: plan --html is refused and no report is made', () => {
  const s = lockedProduct();
  try {
    const { answer } = planHtml(s, { json: true, env: { ...s.env, YAD_AUTOPILOT: '0' } });
    assert.equal(answer.code, 'YAD-AUTO-LOCKED');
    assert.equal(fs.existsSync(s.reports), false);
  } finally { s.done(); }
});

// ---- the review's additions: prune and open, the page's colours, contrast, the model's names -------------------

test('TC-38: the saved report is found the way `yad reports open` finds it, and `prune` removes it when old', () => {
  const s = lockedProduct();
  try {
    const { answer } = planHtml(s, { json: true });
    const list = RD.listReports(s.root, { env: s.env });
    const hit = list.entries.find((e) => e.n === 1);
    assert.equal(path.join(list.dir, hit.file), answer.report);
    assert.equal(list.entries.find((e) => path.posix.basename(e.file) === path.basename(answer.report)), hit);
    assert.equal(hit.present, true);
    const dry = RD.pruneReports(s.root, { days: 1, now: NOW + 3 * 864e5, env: s.env });
    assert.deepEqual(dry.removed.map((r) => r.reason), ['old']);
    assert.ok(fs.existsSync(answer.report), 'a dry run deletes nothing');
    RD.pruneReports(s.root, { days: 1, apply: true, now: NOW + 3 * 864e5, env: s.env });
    assert.equal(fs.existsSync(answer.report), false);
  } finally { s.done(); }
});

test('R21: the small line under the hard stop sits under the value, in the body font, and may wrap', () => {
  const css = readView('page.css');
  const rule = /\.mirror td\.v small \{([^}]*)\}/.exec(css)?.[1] || '';
  assert.match(rule, /display: block;/, 'its own line, not run into the amount');
  assert.match(rule, /var\(--sans\)/, 'the body font, not the value cell\'s mono');
  assert.match(rule, /white-space: normal;/, 'the value cell does not wrap; this line may');
  assert.match(rule, /color: var\(--muted\);/);
});

test('TC-41: the page styles use only the 7 roles, the 3 stacks and the two marks, and no colour of their own', () => {
  const css = readView('page.css');
  const allowed = new Set([...B.ROLES.flatMap((r) => [`--brand-${r}`, `--brand-dark-${r}`]), ...B.FONT_SLOTS.map((x) => `--brand-font-${x}`), '--brand-mark', '--brand-mark-night']);
  const used = new Set([...css.matchAll(/var\((--brand-[a-z-]+)/g)].map((m) => m[1]));
  assert.deepEqual([...used].filter((v) => !allowed.has(v)), []);
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/i.test(noComments), false, 'no colour literal');
  assert.equal(/:\s*(?:white|black|red|green|blue|yellow|gray|grey)\b/i.test(noComments), false, 'no named colour');
});

test('TC-42: the contrast pairs of ui-design.md hold for the default look, the night band too', () => {
  const r = B.readBrand(tmp());
  assert.deepEqual(B.contrastProblems(r.brand), []);
  const d = r.brand.colors.dark;
  for (const [fg, bg, min] of [[d.text, d.bg, 4.5], [d.text, d.surface, 4.5], [d.accent, d.bg, 4.5], [d.muted, d.bg, 3], [d.muted, d.surface, 3]]) {
    assert.ok(B.contrast(fg, bg) >= min, `${fg} on ${bg}: ${B.contrast(fg, bg).toFixed(2)}`);
  }
});

test('the page uses only the model names the inlined page is given', () => {
  const names = new Set([...readView('page.mjs').matchAll(/\bModel\.([A-Za-z_]+)/g)].map((m) => m[1]));
  const given = new Set(/Object\.freeze\(\{ ([^}]+) \}\)/.exec(RP.MODEL_LINE)[1].split(', '));
  assert.deepEqual([...names].filter((n) => !given.has(n)), []);
  // R21: the page reads the formula version from the model, never writes it a second time.
  assert.ok(names.has('FORMULA_VERSION') && given.has('FORMULA_VERSION'));
  assert.equal(/autopilot-model\/\d/.test(readView('page.mjs')), false);
});

// ---- EP-autopilot-run-budgets-S01 R20 to R23 (T15): the hard stop in agent work (TC-105) ---------------------------
test('TC-105, R20: the agent-work form is hours and minutes, never days, the minutes in two digits once there are hours', () => {
  assert.deepEqual([45, 760, 7565, 0, 59, 60, 61, 1440, 60_000].map(PG.workTime),
    ['45 min', '12 h 40 min', '126 h 05 min', '0 min', '59 min', '1 h 00 min', '1 h 01 min', '24 h 00 min', '1,000 h 00 min']);
  assert.deepEqual([PG.workTime(M.NA), PG.workTime(undefined), PG.workTime(1.5), PG.workTime(-5), PG.workTime(-60)], [PG.NA, PG.NA, PG.NA, PG.NA, PG.NA]);
  assert.equal(PG.span(7565), '5 d 6 h', 'the finish time keeps its own form');
});

// The "Hard stop at" row's three cells, and the scenario the Autopilot column shows.
const stopRow = (p) => {
  const tr = p.doc.querySelectorAll('#mirror tbody tr').find((r) => r.querySelector('th').textContent === 'Hard stop at');
  const [v, c, d] = tr.querySelectorAll('td');
  return { v, c, d };
};
const mirrorRows = (p) => p.doc.querySelectorAll('#mirror tbody tr').map((r) => r.textContent);
const openStopTrace = (p) => { p.doc.querySelector('#mirror button[data-trace="stopAt"]').click(); return { what: p.doc.querySelector('#trace-body .what').textContent, eq: p.doc.querySelector('#trace-body .eq').textContent.split('\n') }; };

test('TC-105, R21, R22: on the worked example, the hard stop reads in agent work, and the trace\'s sums add up', () => {
  const data = pageData();
  const p = pageDom(data);
  const a = shownOf(data.plan);
  const ceil = data.inputs.ceilingPermille.value;
  assert.equal(data.plan.formulaVersion, M.FORMULA_VERSION);
  assert.ok(Number.isSafeInteger(a.workTimeMin) && a.workTimeMin > 0 && Number.isSafeInteger(ceil));
  // The model's own numbers: the stop is ⌊work × ceiling ÷ 1000⌋, never the finish time × the ceiling.
  assert.equal(a.hardStopAt.timeMin, Math.floor((a.workTimeMin * ceil) / 1000));
  assert.equal(a.hardStopAt.costMicroUsd, Math.floor((a.costMicroUsd.total * ceil) / 1000));
  const work = PG.workTime(a.hardStopAt.timeMin);
  const { v, c, d } = stopRow(p);
  assert.equal(v.querySelector('button').textContent, `${work} of agent work · ${PG.usd(a.hardStopAt.costMicroUsd)}`);
  assert.equal(v.querySelector('small').textContent, 'agent minutes added up, not the clock');
  assert.equal(c.textContent, 'no run, no stop');
  assert.equal(d.textContent, `warns at ${PG.workTime(a.workTimeMin)} of agent work (1× the plan), stops at this line`);
  const t = openStopTrace(p);
  assert.equal(p.text('trace-h'), 'Hard stop · Balanced Autopilot');
  assert.equal(t.what, 'A run adds up the minutes its agents work; it does not watch the clock. A run that passes the plan warns you; one that reaches this line stops.');
  assert.deepEqual(t.eq, [
    'hard stop = the plan × ceiling',
    `  time = ${PG.int(a.workTimeMin)} min of agent work × ${PG.int(ceil)}‰ = ${work} of agent work`,
    `  cost = ${PG.usd(a.costMicroUsd.total)} × ${PG.int(ceil)}‰ = ${PG.usd(a.hardStopAt.costMicroUsd)}`,
  ]);
  // The time line adds up: read its numbers back and work the product out again.
  const [, w, k, h, m] = /^ {2}time = ([\d,]+) min of agent work × ([\d,]+)‰ = (?:([\d,]+) h )?(\d+) min of agent work$/.exec(t.eq[1]);
  const n = (x) => Number(String(x ?? 0).replace(/,/g, ''));
  assert.equal(Math.floor((n(w) * n(k)) / 1000), n(h) * 60 + n(m));
});

test('TC-105, R21, R22: with no work time, the row reads "not available · $…", the trace says so, and the Difference is short', () => {
  const data = pageData();
  const a = shownOf(data.plan);
  a.workTimeMin = M.NA;
  a.hardStopAt.timeMin = M.NA;
  const p = pageDom(data);
  const { v, c, d } = stopRow(p);
  assert.equal(v.querySelector('button').textContent, `not available · ${PG.usd(a.hardStopAt.costMicroUsd)}`);
  assert.match(v.querySelector('button').textContent, /^not available · \$[\d,]+\.\d\d$/);
  assert.equal(c.textContent, 'no run, no stop');
  assert.equal(d.textContent, 'warns at 1× the plan, stops at this line');
  const t = openStopTrace(p);
  assert.equal(t.eq[1], '  time = not available');
  assert.equal(t.eq[2], `  cost = ${PG.usd(a.costMicroUsd.total)} × ${PG.int(data.inputs.ceilingPermille.value)}‰ = ${PG.usd(a.hardStopAt.costMicroUsd)}`);
});

test('TC-105, R21, R22: the cell and the trace both read the work time, so a plan with only the work time unknown shows no number in either', () => {
  const data = pageData();
  const a = shownOf(data.plan);
  a.workTimeMin = M.NA; // the hard stop's own time left as a number: the two fields are read together
  const p = pageDom(data);
  assert.equal(stopRow(p).v.querySelector('button').textContent, `not available · ${PG.usd(a.hardStopAt.costMicroUsd)}`);
  assert.equal(openStopTrace(p).eq[1], '  time = not available');
});

test('TC-105, R21: a plan of an older formula reads "not available: plan again", with no trace button; the other rows read as before', () => {
  const now = pageDom(pageData());
  const data = pageData();
  data.plan.formulaVersion = 'autopilot-model/1';
  const p = pageDom(data);
  const { v, c, d } = stopRow(p);
  assert.equal(v.textContent, 'not available: plan again');
  assert.equal(v.querySelector('button'), null);
  assert.equal(p.doc.querySelector('#mirror button[data-trace="stopAt"]'), null);
  assert.equal(c.textContent, 'no run, no stop');
  assert.equal(d.textContent, 'warns at 1× the plan, stops at this line');
  assert.deepEqual(mirrorRows(p).slice(0, -1), mirrorRows(now).slice(0, -1));
  assert.equal(mirrorRows(p).length, 7);
});
