const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { compileFunction } = require('node:vm');
const ts = require('typescript');
const { handler } = require('../src/index');
const forge = require('@forge/api');
const { exampleHandoff } = require('../src/examples');
const { STATUS, RESULT } = require('../src/review');

const jsx = fs.readFileSync(path.join(__dirname, '../src/frontend/index.jsx'), 'utf8');
const { outputText } = ts.transpileModule(jsx, { compilerOptions: {
  jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true
} });

// @forge/bridge keeps the first callBridge it sees, so one stable bridge routes to the current mount.
let current;
globalThis.self = globalThis;
globalThis.window = globalThis;
globalThis.__bridge = { callBridge: (command, data) => current.callBridge(command, data) };

// Renders the real UI Kit app against the real resolver; the bridge stands in for the Jira host.
function mount({ siteUrl } = {}) {
  const ui = { tree: undefined, copied: undefined, operations: [] };
  ui.callBridge = (command, data) => {
    if (command === 'reconcile') ui.tree = data.forgeDoc;
    if (command === 'getContext') return { siteUrl, cloudId: 'x', moduleKey: 'spec-relay-page' };
    if (command === 'invoke') {
      ui.operations.push(data);
      return handler({ call: data });
    }
  };
  current = ui;
  Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true,
    value: { writeText: async value => { ui.copied = value; } } });
  const exports = {};
  compileFunction(outputText, ['require', 'exports'])(require, exports);
  ui.exports = exports;
  ui.nodes = (node = ui.tree) => [node, ...node.children.flatMap(child => ui.nodes(child))];
  ui.text = node => ui.nodes(node).map(child => child.props.text).filter(Boolean).join('');
  ui.button = label => ui.nodes().find(node => node.type === 'Button' && ui.text(node) === label);
  ui.field = id => ui.nodes().find(node => node.props.id?.endsWith('-' + id));
  ui.visible = text => ui.nodes().some(node => node.props.text === text);
  ui.section = title => ui.nodes().some(node => node.type === 'SectionMessage' && node.props.title === title);
  ui.lozenges = () => ui.nodes().filter(node => node.type === 'Lozenge').map(node => [ui.text(node), node.props.appearance]);
  return ui;
}

test('UI Kit example edits, copies a new handoff and switches to live mode', async t => {
  const ui = mount();
  await ui.button('Try an example').props.onClick();
  assert.equal(ui.operations.at(-1).functionKey, 'example');
  assert.ok(ui.visible('Changed'));
  assert.ok(ui.visible('AC-17'));
  assert.equal(ui.field('days').props.value, '30');
  ui.field('days').props.onChange({ target: { value: '7' } });
  assert.equal(ui.field('handoff-output'), undefined);
  await ui.button('Check example again').props.onClick();
  assert.ok(ui.visible('Aligned (doc version updated)'));
  await ui.button('Copy handoff').props.onClick();
  assert.equal(ui.copied, ui.field('handoff-output').props.value);
  assert.match(ui.copied, /author-supplied/);
  assert.match(ui.copied, /Synthetic example/);
  ui.button('Live Jira').props.onClick();
  assert.equal(ui.field('handoff-output'), undefined);
  assert.ok(ui.button('Check handoff').props.isDisabled);
  ui.field('issue').props.onChange({ target: { value: 'SHIP-42' } });
  ui.field('evidence').props.onChange({ target: { value: '{}' } });
  await ui.button('Check handoff').props.onClick();
  assert.equal(ui.operations.at(-1).functionKey, 'review');
  assert.ok(ui.visible('Cannot verify'));
  const time = '2026-12-09T09:00:00Z';
  const issue = { key: 'SHIP-42', fields: { updated: time, description: { version: 1, type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'AC-19 | missing-value' }] }
  ] } } };
  t.mock.method(forge.default, 'asUser', () => ({
    requestJira: async () => ({ status: 200, ok: true, json: async () => issue })
  }));
  const handoff = { ...exampleHandoff(), source: 'jira:SHIP-42', revision: time };
  ui.field('evidence').props.onChange({ target: { value: JSON.stringify(handoff) } });
  await ui.button('Check handoff').props.onClick();
  assert.ok(ui.visible('Cannot verify'));
  assert.ok(ui.visible('AC-19 · Jira criterion 1'));
  assert.ok(ui.visible('AC-19 | missing-value'));
  assert.ok(ui.visible('Use the format AC-17 | field-name | value with plain text in each field. Ask the specification owner.'));
  await ui.button('Copy handoff').props.onClick();
  assert.equal(ui.copied, ui.field('handoff-output').props.value);
  assert.match(ui.copied, /### Human review[\s\S]*AC-19 \| missing-value/);

  issue.fields.description.content = [
    { type: 'paragraph', content: [{ type: 'text', text: 'AC-17 | retention-days | 7' }] },
    { type: 'codeBlock', content: [{ type: 'text', text: '<b>AC-19 | export-mode | full</b>' }] }
  ];
  await ui.button('Check handoff').props.onClick();
  assert.ok(ui.visible('Cannot verify'));
  assert.ok(ui.visible('AC-19 · Jira criterion 2 (codeBlock)'));
  assert.ok(ui.visible('AC-19 | export-mode | full'));
  assert.ok(ui.visible('Criterion-like text inside an unsupported or code block requires human review. Ask the specification owner.'));
  await ui.button('Copy handoff').props.onClick();
  assert.match(ui.copied, /### Human review[\s\S]*AC-19 \| export-mode \| full/);
  assert.doesNotMatch(ui.copied, /[<>]/);
});

test('every verdict and row result maps to a distinct, valid lozenge appearance', () => {
  const { STATUS_APPEARANCE, RESULT_APPEARANCE } = mount().exports;
  assert.deepEqual(STATUS_APPEARANCE, {
    'Aligned': 'success', 'Aligned (doc version updated)': 'success', 'Changed': 'moved',
    'Missing evidence': 'removed', 'Wrong issue': 'removed', 'Cannot verify': 'default'
  });
  assert.deepEqual(Object.keys(STATUS_APPEARANCE).sort(), Object.values(STATUS).sort());
  assert.deepEqual(Object.keys(RESULT_APPEARANCE).sort(), Object.values(RESULT).sort());
  assert.deepEqual(RESULT_APPEARANCE, {
    'Aligned': 'success', 'Changed': 'moved', 'Missing evidence': 'removed', 'Retired': 'removed', 'Human review': 'inprogress'
  });
  const valid = new Set(['default', 'inprogress', 'moved', 'new', 'removed', 'success']);
  for (const appearance of [...Object.values(STATUS_APPEARANCE), ...Object.values(RESULT_APPEARANCE)]) assert.ok(valid.has(appearance));
});

test('the page has no duplicate Spec Relay heading and colours verdicts and table rows by result', async t => {
  const ui = mount({ siteUrl: 'https://synthetic.atlassian.net' });
  assert.equal(ui.nodes().some(node => node.type === 'Heading' && ui.text(node) === 'Spec Relay'), false);
  assert.equal(ui.nodes().some(node => node.type === 'Heading' && node.props.as === 'h1'), false);
  assert.ok(ui.visible('Check a pull request handoff against the approved requirements for its Jira issue.'));
  await ui.button('Try an example').props.onClick();
  assert.deepEqual(ui.lozenges(), [['Changed', 'moved'], ['Changed', 'moved']]);
  ui.field('days').props.onChange({ target: { value: '7' } });
  await ui.button('Check example again').props.onClick();
  assert.deepEqual(ui.lozenges(), [['Aligned (doc version updated)', 'success'], ['Aligned', 'success']]);

  const time = '2026-12-09T09:00:00Z';
  const issue = { key: 'SHIP-42', self: 'https://api.atlassian.com/ex/jira/x/rest/api/3/issue/1', fields: { updated: time,
    description: { version: 1, type: 'doc', content: ['AC-17 | retention-days | 7', 'AC-18 | export-format | csv']
      .map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })) } } };
  t.mock.method(forge.default, 'asUser', () => ({ requestJira: async () => ({ status: 200, ok: true, json: async () => issue }) }));
  ui.button('Live Jira').props.onClick();
  ui.field('issue').props.onChange({ target: { value: 'SHIP-42' } });
  const handoff = { ...exampleHandoff('30'), source: 'jira:SHIP-42', revision: time };
  handoff.criteria.push({ id: 'AC-99', field: 'legacy', value: 'on', location: 'old.ts:1' });
  ui.field('evidence').props.onChange({ target: { value: JSON.stringify(handoff) } });
  await ui.button('Check handoff').props.onClick();
  assert.deepEqual(ui.lozenges(), [['Changed', 'moved'], ['Changed', 'moved'], ['Missing evidence', 'removed'], ['Retired', 'removed']]);
  ui.field('evidence').props.onChange({ target: { value: JSON.stringify({ ...handoff, criteria: [] }) } });
  await ui.button('Check handoff').props.onClick();
  assert.deepEqual(ui.lozenges()[0], ['Missing evidence', 'removed']);
  ui.field('evidence').props.onChange({ target: { value: JSON.stringify({ ...handoff, issueKey: 'SHIP-41' }) } });
  await ui.button('Check handoff').props.onClick();
  assert.deepEqual(ui.lozenges(), [['Wrong issue', 'removed']]);
  ui.field('evidence').props.onChange({ target: { value: JSON.stringify({ ...handoff, criteria: [{ ...handoff.criteria[0], value: 'soon-ish please' }] }) } });
  await ui.button('Check handoff').props.onClick();
  assert.deepEqual(ui.lozenges().slice(0, 2), [['Cannot verify', 'default'], ['Human review', 'inprogress']]);
  ui.field('evidence').props.onChange({ target: { value: JSON.stringify({ ...handoff,
    criteria: [{ ...handoff.criteria[0], value: '168 hours', field: 'retention-days' }, { id: 'AC-18', field: 'export-format', value: 'csv', location: 'x.ts:2' }] }) } });
  issue.fields.description.content[0].content[0].text = 'AC-17 | retention-days | 7 days';
  await ui.button('Check handoff').props.onClick();
  assert.deepEqual(ui.lozenges(), [['Aligned', 'success'], ['Aligned', 'success'], ['Aligned', 'success']]);
  assert.ok(ui.visible('retention-days = 168 hours (= 7 days)'));
  assert.ok(ui.operations.every(call => call.functionKey === 'example' || call.payload.siteUrl === 'https://synthetic.atlassian.net'));
  await ui.button('Copy handoff').props.onClick();
  assert.match(ui.copied, /^Issue: \[SHIP-42\]\(https:\/\/synthetic\.atlassian\.net\/browse\/SHIP-42\)$/m);
  assert.match(ui.copied, /^\[Approved source\]\(https:\/\/synthetic\.atlassian\.net\/browse\/SHIP-42\)$/m);
  const link = ui.nodes().find(node => node.type === 'Link' && ui.text(node) === 'Open Jira issue');
  assert.equal(link.props.href, 'https://synthetic.atlassian.net/browse/SHIP-42');
});

test('Load starter from issue fills the handoff, requires real evidence, then checks cleanly', async t => {
  const ui = mount({ siteUrl: 'https://synthetic.atlassian.net' });
  const time = '2026-12-09T09:00:00Z';
  const page = { id: '12345', status: 'current', version: { number: 12 },
    body: { storage: { value: '<p>AC-17 | retention-days | 7 days</p><p>AC-18 | export-format | csv</p>' } } };
  const issue = { key: 'SHIP-42', self: 'https://api.atlassian.com/ex/jira/x/rest/api/3/issue/1', fields: { updated: time,
    description: { version: 1, type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'source: confluence:12345' }] }] } } };
  let jira = { status: 200, ok: true, json: async () => issue };
  const methods = [];
  t.mock.method(forge.default, 'asUser', () => ({
    requestJira: async (route, options) => { methods.push(options?.method ?? 'GET'); return jira; },
    requestConfluence: async (route, options) => { methods.push(options?.method ?? 'GET'); return { status: 200, ok: true, json: async () => page }; }
  }));
  ui.button('Live Jira').props.onClick();
  assert.ok(ui.button('Load starter from issue').props.isDisabled);
  ui.field('issue').props.onChange({ target: { value: ' ship-42 ' } });
  assert.equal(ui.button('Load starter from issue').props.isDisabled, false);
  await ui.button('Load starter from issue').props.onClick();
  assert.equal(ui.operations.at(-1).functionKey, 'loadHandoffStarter');
  assert.equal(ui.field('issue').props.value, 'SHIP-42');
  const draft = JSON.parse(ui.field('evidence').props.value);
  assert.deepEqual([draft.issueKey, draft.source, draft.revision], ['SHIP-42', 'confluence:12345', '12']);
  assert.deepEqual(draft.criteria.map(item => [item.id, item.field, item.value, item.location]),
    [['AC-17', 'retention-days', '7 days', 'path/to/file.ts:1'], ['AC-18', 'export-format', 'csv', 'path/to/file.ts:1']]);
  assert.ok(ui.section('Starter loaded'));
  assert.ok(ui.nodes().some(node => node.type === 'Link' &&
    node.props.href === 'https://synthetic.atlassian.net/wiki/pages/viewpage.action?pageId=12345'));
  assert.deepEqual([...new Set(methods)], ['GET']);

  await ui.button('Check handoff').props.onClick();
  assert.deepEqual(ui.lozenges()[0], ['Cannot verify', 'default']);
  assert.match(ui.field('handoff-output').props.value, /Replace the starter placeholders/);
  const filled = { ...draft, pr: 'https://bitbucket.org/example/demo/pull-requests/9', commit: 'abc1234',
    criteria: draft.criteria.map((item, i) => ({ ...item, value: i ? item.value : '168 hours', location: 'src/export.ts:' + (i + 1) })) };
  ui.field('evidence').props.onChange({ target: { value: JSON.stringify(filled) } });
  assert.ok(ui.section('Starter loaded'), 'editing the draft keeps the starter guidance visible');
  await ui.button('Check handoff').props.onClick();
  assert.deepEqual(ui.lozenges()[0], ['Aligned', 'success']);

  jira = { status: 404, ok: false, json() { throw Error('never read'); } };
  ui.field('issue').props.onChange({ target: { value: 'SHIP-404' } });
  const before = ui.field('evidence').props.value;
  await ui.button('Load starter from issue').props.onClick();
  assert.ok(ui.section('Starter unavailable'));
  assert.deepEqual(ui.lozenges(), [['Cannot verify', 'default']]);
  assert.ok(ui.visible('Check the Jira identifier, same-site installation and your permission to view it.'));
  assert.equal(ui.field('evidence').props.value, before);
  assert.equal(ui.field('issue').props.value, 'SHIP-404');
});
