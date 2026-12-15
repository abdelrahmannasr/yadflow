// EP-autopilot-S03: goal intake. Every case runs on a temp Product with its own HOME and env, and a fake
// `gh`/`glab` (the runner): no test reaches the network or the real home.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.YAD_NO_UPDATE_NOTIFIER = '1';
process.env.YAD_PLATFORM_LOGIN = '0';
process.env.YAD_CAPTURE = '0';

const I = await import('./issues.mjs');

const okJ = (body) => ({ ok: true, code: 0, stdout: JSON.stringify(body), stderr: '' });
const no = (stderr, stdout = '') => ({ ok: false, code: 1, stdout, stderr });

// A fake platform. `gh` and `gl` map a repo path to `{ issues: { <n>: { labels, title, body, state } },
// milestones: [...] }`; a GitHub milestone is `{ number, title, issues: [n…] }`, a GitLab one `{ id, iid,
// title, issues: [n…] }`. `ghPage` is the fake's GitHub page size. `fail(cmd, args)` may answer any call
// instead (a failure). Every call is kept in `calls`.
function world({ gh = {}, gl = {}, ghPage = 100, fail = () => null } = {}) {
  const calls = [];
  const runner = (cmd, args = []) => {
    calls.push([cmd, ...args]);
    if (cmd === 'which' || cmd === 'where' || args[0] === 'auth') return okJ({});
    if (cmd === 'git') return no('not a git repo');
    const f = fail(cmd, args, calls);
    if (f) return f;
    if (args[0] !== 'api') return no('unexpected call');
    const rest = args.slice(3);
    if (cmd === 'gh' && rest[0] === 'graphql') {
      const v = {};
      for (let i = 1; i < rest.length; i += 2) { const kv = rest[i + 1]; v[kv.slice(0, kv.indexOf('='))] = kv.slice(kv.indexOf('=') + 1); }
      const repo = gh[`${v.owner}/${v.name}`];
      if (!repo) return no('GraphQL: Could not resolve to a Repository with the name.');
      if (v.query.includes('milestones(')) return okJ({ data: { repository: { milestones: { nodes: (repo.milestones || []).filter((m) => m.title.includes(v.q)).map(({ number, title }) => ({ number, title })) } } } });
      const m = (repo.milestones || []).find((x) => x.number === Number(v.number));
      if (!m) return okJ({ data: { repository: { milestone: null } } });
      const open = m.issues.filter((n) => (repo.issues[n].state ?? 'open') === 'open');
      const start = v.cursor ? Number(v.cursor) : 0;
      // The fake answers more than was asked (a title, a body): the reader must drop them.
      const nodes = open.slice(start, start + ghPage).map((n) => ({ number: n, title: repo.issues[n].title ?? '', body: repo.issues[n].body ?? '', labels: { nodes: repo.issues[n].labels.map((name) => ({ name })) } }));
      return okJ({ data: { repository: { milestone: { issues: { pageInfo: { hasNextPage: start + ghPage < open.length, endCursor: String(start + ghPage) }, nodes } } } } });
    }
    const at = rest[0];
    let m = /^repos\/([^/]+\/[^/]+)\/issues\/(\d+)$/.exec(at);
    if (cmd === 'gh' && m) {
      const it = gh[m[1]]?.issues?.[m[2]];
      if (!it) return no('gh: Not Found (HTTP 404)', '{"message":"Not Found"}');
      return okJ({ number: Number(m[2]), title: it.title ?? '', body: it.body ?? '', state: it.state ?? 'open', html_url: `https://github.com/${m[1]}/issues/${m[2]}`, labels: it.labels.map((name) => ({ name })), assignees: [] });
    }
    m = /^projects\/([^/]+)\/(.*)$/.exec(at);
    if (cmd === 'glab' && m) {
      const repo = gl[decodeURIComponent(m[1])];
      if (!repo) return no('glab: 404 Project Not Found (HTTP 404)', '{"message":"404 Project Not Found"}');
      const sub = m[2];
      let k = /^issues\/(\d+)$/.exec(sub);
      if (k) {
        const it = repo.issues[k[1]];
        if (!it) return no('glab: 404 Not Found (HTTP 404)', '{"message":"404 Not found"}');
        return okJ({ iid: Number(k[1]), title: it.title ?? '', description: it.body ?? '', state: it.state === 'closed' ? 'closed' : 'opened', web_url: `https://gitlab.com/x/-/issues/${k[1]}`, labels: it.labels, assignees: [], confidential: !!it.confidential });
      }
      k = /^milestones\?(iids\[\]|title)=(.*)$/.exec(sub);
      if (k) {
        const want = decodeURIComponent(k[2]);
        return okJ((repo.milestones || []).filter((x) => (k[1] === 'title' ? x.title === want : x.iid === Number(want))).map(({ id, iid, title }) => ({ id, iid, title })));
      }
      k = /^milestones\/(\d+)\/issues\?per_page=(\d+)&page=(\d+)$/.exec(sub);
      if (k) {
        const ms = (repo.milestones || []).find((x) => x.id === Number(k[1]));
        if (!ms) return no('glab: 404 Milestone Not Found (HTTP 404)');
        const size = Number(k[2]);
        const page = ms.issues.slice((Number(k[3]) - 1) * size, Number(k[3]) * size);
        return okJ(page.map((n) => ({ iid: n, title: repo.issues[n].title ?? '', description: repo.issues[n].body ?? '', state: repo.issues[n].state === 'closed' ? 'closed' : 'opened', labels: repo.issues[n].labels, confidential: !!repo.issues[n].confidential })));
      }
    }
    return no(`unexpected api call ${at}`);
  };
  return { runner, calls };
}

const T_GH = { platform: 'github', host: 'github.com', repo: 'acme/app', cli: 'gh', ok: true };
const T_GL = { platform: 'gitlab', host: 'gitlab.com', repo: 'acme/svc', cli: 'glab', ok: true };
const many = (n, labels = ['bug', 'P2']) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, { labels }]));
const range = (n) => Array.from({ length: n }, (_, i) => i + 1);

// ---- T01: one milestone, all or nothing ----------------------------------------------------------

test('readMilestoneItems: a GitHub milestone by title or number — open issues only, labels only, page by page', () => {
  const issues = { 1: { labels: ['bug', 'P1'], title: 'one' }, 2: { labels: ['feature'], state: 'closed' }, 3: { labels: ['P3'] } };
  const w = world({ gh: { 'acme/app': { issues, milestones: [{ number: 4, title: 'v1.2', issues: [1, 2, 3] }, { number: 5, title: 'v1.2.1', issues: [] }] } }, ghPage: 1 });
  for (const ms of ['v1.2', '4']) {
    const r = I.readMilestoneItems(T_GH, ms, { runner: w.runner });
    assert.deepEqual(r, { ok: true, items: [{ number: 1, labels: ['bug', 'P1'] }, { number: 3, labels: ['P3'] }] }, ms);
  }
  // The query asks for no title and no body.
  const itemQueries = w.calls.flat().filter((a) => typeof a === 'string' && a.startsWith('query=') && a.includes('milestone(number'));
  assert.ok(itemQueries.length >= 2);
  for (const q of itemQueries) assert.doesNotMatch(q, /\b(title|body|bodyText)\b/);
  assert.equal(I.readMilestoneItems(T_GH, 'v9', { runner: w.runner }).ok, false);
  assert.match(I.readMilestoneItems(T_GH, '77', { runner: w.runner }).why, /no milestone number 77/);
  assert.match(I.readMilestoneItems(T_GH, ' ', { runner: w.runner }).why, /no milestone was named/);
});

test('readMilestoneItems: a GitLab milestone by title or iid — open items only, confidential labels dropped', () => {
  const issues = { 1: { labels: ['bug', 'P1'] }, 2: { labels: ['bug'], state: 'closed' }, 3: { labels: ['feature', 'P0'], confidential: true } };
  const w = world({ gl: { 'acme/svc': { issues, milestones: [{ id: 901, iid: 3, title: 'Q1 push', issues: [1, 2, 3] }] } } });
  for (const ms of ['Q1 push', '3']) {
    assert.deepEqual(I.readMilestoneItems(T_GL, ms, { runner: w.runner }), { ok: true, items: [{ number: 1, labels: ['bug', 'P1'] }, { number: 3, labels: [] }] }, ms);
  }
  assert.match(I.readMilestoneItems(T_GL, 'nope', { runner: w.runner }).why, /no milestone called nope/);
});

// TC-20 (the reader's half)
test('readMilestoneItems: a page that fails is a failure with the platform\'s message, never a partial list', () => {
  const gh = world({ gh: { 'acme/app': { issues: many(3), milestones: [{ number: 1, title: 'm', issues: [1, 2, 3] }] } }, ghPage: 2,
    fail: (cmd, args) => (args.some((a) => a.startsWith('cursor=')) ? no('gh: Something went wrong while executing your query. (HTTP 502)') : null) });
  const r = I.readMilestoneItems(T_GH, '1', { runner: gh.runner });
  assert.equal(r.ok, false);
  assert.equal(r.items, undefined);
  assert.equal(r.message, 'gh: Something went wrong while executing your query. (HTTP 502)');
  const gl = world({ gl: { 'acme/svc': { issues: many(150), milestones: [{ id: 7, iid: 1, title: 'm', issues: range(150) }] } },
    fail: (cmd, args) => (/page=2$/.test(args[3] ?? '') ? no('', '{"message":"500 Internal Server Error"}') : null) });
  const g = I.readMilestoneItems(T_GL, 'm', { runner: gl.runner });
  assert.equal(g.ok, false);
  assert.equal(g.message, '500 Internal Server Error');
  // An answer that is not JSON, and a token in the platform's words.
  const bad = world({ fail: () => ({ ok: true, code: 0, stdout: 'not json', stderr: '' }) });
  assert.equal(I.readMilestoneItems(T_GH, '1', { runner: bad.runner }).ok, false);
  assert.equal(I.platformMessage(no('gh: bad credentials ghp_abcdefghijklmnopqrstuvwxyz0123456789')).includes('ghp_'), false);
});

test('readMilestoneItems: more than 1000 open items is a failure, not a cut list', () => {
  const n = I.MAX_ITEMS + 1;
  const w = world({ gl: { 'acme/svc': { issues: many(n), milestones: [{ id: 1, iid: 1, title: 'big', issues: range(n) }] } } });
  const r = I.readMilestoneItems(T_GL, 'big', { runner: w.runner });
  assert.equal(r.ok, false);
  assert.match(r.why, /more than 1000 open items/);
});
