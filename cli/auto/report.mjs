// EP-autopilot-S06 — the offline HTML plan report (contract: report kind `autopilot-plan`; architecture flow 1 step
// 7, D5). `yad auto plan … --html` builds it from the record it has just written, and saves it in the local reports
// folder (E180): never committed, opened again with `yad reports open`.
//
// The page is one file, made by inlineSnapshot (cli/local-page.mjs): every script and style inline and allowed by
// its hash, no network. Its one script is a module script that starts with the exact bytes of model.mjs, so the
// page runs the same plan() as the CLI when an input is edited (the golden test compares the two). Then one line
// names the model for the page, then view/page.mjs inside a function: its import line becomes that name and its
// `export ` words are dropped (an export is not allowed inside a function).
import fs from 'node:fs';
import { inlineSnapshot } from '../local-page.mjs';
import { brandForPage } from '../brand.mjs';
import { saveReport } from '../reports-dir.mjs';

export const REPORT_KIND = 'autopilot-plan';
export const DATA_ID = 'autopilot-data';
export const MODEL_LINE = 'const __yadModel = Object.freeze({ plan, stableStringify, NA, isNotAvailable, FORMULA_VERSION });';
export const PAGE_IMPORT = "import * as Model from '../model.mjs';";
const MODEL_FILE = new URL('./model.mjs', import.meta.url);
const VIEW = new URL('./view/', import.meta.url);
const read = (u) => fs.readFileSync(u, 'utf8');
const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

// The page's one script: model.mjs as it is, the model line, then the page in a function. → text
export function pageScript() {
  const model = read(MODEL_FILE);
  const page = read(new URL('page.mjs', VIEW));
  // Checked, so a change to either file fails loudly here instead of making a page that does not run.
  if (page.split(PAGE_IMPORT).length !== 2) throw new Error(`view/page.mjs must import the model once, as: ${PAGE_IMPORT}`);
  if (/^import /m.test(page.replace(PAGE_IMPORT, ''))) throw new Error('view/page.mjs may import nothing but the model');
  if (/^import /m.test(model)) throw new Error('model.mjs must import nothing: the page inlines it as it is');
  if (model.includes('__yadModel')) throw new Error('model.mjs must not use the name __yadModel');
  const body = page.replace(PAGE_IMPORT, 'const Model = __yadModel;').replace(/^export /gm, '');
  return `${model}\n${MODEL_LINE}\n(() => {\n${body}\n})();\n`;
}

// The page as one HTML file. `record`: { goalId, source, inputs, plan, planSha, inputsSha, decision }; `stop`:
// stopState(root) (S07). `brandCss`: the brand block for the page key `auto`. No clock value goes in: the same record
// gives the same page.
export function reportHtml({ goalId, source, items, inputs, plan, planSha, inputsSha, decision = null }, { stop = null, brandCss = '' } = {}) {
  const data = {
    goalId, source, items, inputs, plan, planSha, inputsSha,
    stop: { stopped: !!stop?.stopped, source: stop?.source ?? null, reason: stop?.reason ?? null, date: stop?.date ?? null },
    decision: decision ?? null,
  };
  const shell = read(new URL('shell.html', VIEW)).replaceAll('__GOAL_NAME__', esc(goalId));
  const css = `${read(new URL('page.css', VIEW))}\n${brandCss}\n`;
  return inlineSnapshot({ shell, scripts: [pageScript()], css, dataId: DATA_ID, data, module: true });
}

// Build the page for a record just written and save it as an `autopilot-plan` report. → { file, warnings } |
// { problem }. `env` and `at` are for tests (YAD_REPORTS_DIR; the file name's time).
export function saveReportPage(root, record, { stop = null, env = process.env, at = new Date() } = {}) {
  const content = reportHtml(record, { stop, brandCss: brandForPage(root, 'auto').css });
  return saveReport(root, { kind: REPORT_KIND, scope: record.goalId, state: String(record.planSha).slice(0, 12), ext: 'html', content, command: `auto plan --id ${record.goalId} --html`, env, at });
}
