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

test('finding 7 keeps every other page as it was: no markDark and no weight → the same CSS as before', () => {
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
