const test = require('node:test');
const assert = require('node:assert/strict');
const forge = require('@forge/api');
const { createReader } = require('../src/sources');
const { reviewHandoff } = require('../src/review');
const { handler } = require('../src/index');
const { checkHandoff } = require('../src/actions');
const { exampleHandoff, exampleKey } = require('../src/examples');

const time = '2026-12-09T09:00:00.000Z';
function issue(line) {
  return { key: exampleKey, self: 'https://synthetic.atlassian.net/rest/api/3/issue/42', fields: { updated: time, description: { type: 'doc', version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text: line }] }] } } };
}
const page = { id: '12345', status: 'current', version: { number: 12 },
  body: { storage: { value: '<p>AC-17 | retention-days | <strong>7</strong></p>' } } };
const ok = body => ({ status: 200, ok: true, json: async () => body });
function setup(jira = ok(issue('source: confluence:12345')), confluence = ok(page)) {
  const calls = [];
  const response = (product, path, value) => {
    calls.push([product, path.value]);
    if (value instanceof Error) throw value;
    return value;
  };
  const user = {
    requestJira: path => response('jira', path, jira),
    requestConfluence: path => response('confluence', path, confluence)
  };
  return { user, calls, read: createReader({ asUser: () => user }, forge.route, () => time) };
}
function payload(handoff = exampleHandoff()) {
  return { issueKey: exampleKey, evidence: JSON.stringify(handoff) };
}

test('Confluence prose, headings, TOC and user mentions allow both match and drift', async () => {
  const body = '<h2>Approved retention</h2><ac:structured-macro ac:name="toc"/>' +
    '<p>Published for review by <ac:link><ri:user ri:account-id="example-user"/></ac:link>.</p>' +
    '<p>AC-17 | retention-days | 7</p>';
  const { read } = setup(undefined, ok({ ...page, body: { storage: { value: body } } }));
  for (const [value, status] of [['7', 'Aligned'], ['30', 'Changed']]) {
    const r = await reviewHandoff(payload({ ...exampleHandoff(value), revision: '12' }), read);
    assert.equal(r.status, status);
    assert.deepEqual(r.humanReviewItems, []);
    assert.equal(r.rows[0].id, 'AC-17');
  }
});

test('Jira-only acceptance criteria compare within a user story containing ordinary ADF nodes', async () => {
  const jira = issue('As an admin I want exports deleted.');
  jira.fields.description.content.push({ type: 'extension', attrs: { extensionKey: 'example' } },
    ...issue('AC-17 | retention-days | 7').fields.description.content);
  const { read, calls } = setup(ok(jira));
  for (const [value, status] of [['7', 'Aligned'], ['30', 'Changed']]) {
    const r = await reviewHandoff(payload({ ...exampleHandoff(value), source: 'jira:' + exampleKey, revision: time }), read);
    assert.equal(r.status, status);
    assert.deepEqual(r.humanReviewItems, []);
  }
  assert.deepEqual(calls.map(([product]) => product), ['jira', 'jira']);
});

const retention = 'AC-17 | retention-days | 7';
const format = 'AC-18 | export-format | csv';
const adfText = text => ({ type: 'text', text });
const adfBlock = (type, ...content) => ({ type, content });

function nestedSource(block) {
  const handoff = exampleHandoff('7');
  if (typeof block === 'string') {
    handoff.revision = '12';
    const value = '<p>' + retention + '</p>' + block;
    return { handoff, ...setup(undefined, ok({ ...page, body: { storage: { value } } })) };
  }
  const jira = issue(retention);
  jira.fields.description.content.push(block);
  return { handoff: { ...handoff, source: 'jira:' + exampleKey, revision: time }, ...setup(ok(jira)) };
}

const paragraph = adfBlock('paragraph', adfText(format));
test('empty Jira items and containers preserve the adjacent AC-17 match', async () => {
  for (const block of [adfBlock('taskList', { type: 'taskItem' }),
    adfBlock('decisionList', { type: 'decisionItem' }), { type: 'expand' }, { type: 'taskList' },
    adfBlock('table', { type: 'tableRow' }, adfBlock('tableRow', { type: 'tableCell' }))]) {
    const { read, handoff } = nestedSource(block);
    const result = await reviewHandoff(payload(handoff), read);
    assert.equal(result.status, 'Aligned', JSON.stringify(block));
    assert.deepEqual(result.rows.map(row => row.id), ['AC-17']);
  }
});

const nestedCases = [
  ...['info', 'note', 'warning', 'tip', 'panel', 'expand'].map(name => [name + ' macro',
    '<ac:structured-macro ac:name="' + name + '"><ac:parameter ac:name="title">AC-99 | meta | x</ac:parameter>' +
    '<ac:rich-text-body><p>' + format + '</p></ac:rich-text-body></ac:structured-macro>']),
  ['Confluence layout', '<ac:layout><ac:layout-section><ac:layout-cell><p>' + format +
    '</p></ac:layout-cell></ac:layout-section></ac:layout>'],
  ['Confluence task', '<ac:task-list><ac:task><ac:task-id>8</ac:task-id><ac:task-status>complete</ac:task-status>' +
    '<ac:task-body>' + format + '</ac:task-body></ac:task></ac:task-list>'],
  ...['panel', 'expand', 'nestedExpand'].map(type => [type, adfBlock(type, paragraph)]),
  ['Jira layout', adfBlock('layoutSection', adfBlock('layoutColumn', paragraph))],
  ['Jira task', adfBlock('taskList', adfBlock('taskItem', adfText(format)))],
  ['Jira decision', adfBlock('decisionList', adfBlock('decisionItem', adfText(format)))],
  ['Jira task after an empty task', adfBlock('taskList', { type: 'taskItem' }, adfBlock('taskItem', adfText(format)))],
  ['Jira decision after an empty decision', adfBlock('decisionList', { type: 'decisionItem' }, adfBlock('decisionItem', adfText(format)))],
  ['Jira task paragraph', adfBlock('taskList', adfBlock('taskItem', paragraph))],
  ['Confluence panel in a table cell', '<table><tr><td><p>Details</p><ac:structured-macro ac:name="info">' +
    '<ac:rich-text-body><p>' + format + '</p></ac:rich-text-body></ac:structured-macro></td></tr></table>'],
  ['Jira expand in a table cell', adfBlock('table', adfBlock('tableRow', adfBlock('tableCell',
    adfBlock('paragraph', adfText('Details')), adfBlock('expand', paragraph))))]
];

for (const [label, block] of nestedCases) {
  test(label + ' criteria detect missing, matched and changed PR evidence', async () => {
    const { read, handoff } = nestedSource(block);
    for (const [value, status] of [[null, 'Missing evidence'], ['csv', 'Aligned'], ['json', 'Changed']]) {
      const extra = { id: 'AC-18', field: 'export-format', value, location: 'export/test.ts:1' };
      const criteria = value ? [...handoff.criteria, extra] : handoff.criteria;
      const result = await reviewHandoff(payload({ ...handoff, criteria }), read);
      assert.equal(result.status, status);
      assert.deepEqual(result.rows.map(r => [r.id, r.status]), [['AC-17', 'Aligned'], ['AC-18', status]]);
      assert.deepEqual(result.humanReviewItems, []);
    }
  });
}

const opaqueCases = [
  ['codeBlock', text => adfBlock('codeBlock', adfText(text))],
  ['bodiedExtension', text => adfBlock('bodiedExtension', adfBlock('paragraph', adfText(text)))],
  ['extension', text => ({ type: 'extension', attrs: { parameters: { body: text } } })],
  ['unknown ADF', text => adfBlock('customBlock', adfText(text))],
  ['code macro', text => '<ac:structured-macro ac:name="code"><ac:plain-text-body><![CDATA[' + text +
    ']]></ac:plain-text-body></ac:structured-macro>'],
  ['unknown macro', text => '<ac:structured-macro ac:name="widget"><ac:parameter ac:name="title">AC-88</ac:parameter>' +
    '<ac:rich-text-body><p>' + text + '</p></ac:rich-text-body></ac:structured-macro>'],
  ['plain text', text => '<ac:plain-text-body><![CDATA[' + text + ']]></ac:plain-text-body>']
];

for (const [label, wrap] of opaqueCases) {
  test(label + ' flags only criterion-like text across the resolver, MCP and Markdown', async t => {
    const ordinary = nestedSource(wrap('ordinary code example'));
    assert.equal((await reviewHandoff(payload(ordinary.handoff), ordinary.read)).status, 'Aligned');
    const { handoff, user } = nestedSource(wrap('example: <b>ac-19 | mode | on</b>'));
    t.mock.method(forge.default, 'asUser', () => user);
    t.mock.method(Date.prototype, 'toISOString', () => time);
    const args = payload(handoff);
    const ui = await handler({ call: { functionKey: 'review', payload: args } });
    assert.deepEqual(JSON.parse(JSON.stringify(await checkHandoff(args))), ui);
    assert.equal(ui.status, 'Cannot verify');
    assert.deepEqual(ui.humanReviewItems.map(item => item.id), ['AC-19']);
    const [item] = ui.humanReviewItems;
    assert.match(item.text, /ac-19 \| mode \| on/i);
    assert.match(item.location, /(?:Jira|Confluence).+2/);
    assert.match(item.reason, /human review/i);
    for (const field of [item.id, item.location, item.text, item.reason]) assert.ok(ui.markdown.includes(field));
    assert.doesNotMatch(JSON.stringify(ui), /[<>]|AC-88/);
  });
}

test('human review retains every actionable source line across the UI resolver, MCP and Markdown', async t => {
  const body = '<p>AC-17 | retention-days | 7</p>' +
    '<p>AC-18 | retention-policy | delete as <strong>soon</strong> as reasonable</p>' +
    '<p>AC-19 | missing-value</p>' +
    '<p>AC-20 | owner | <ac:link><ri:user ri:account-id="hidden-account"/></ac:link></p>' +
    '<p>AC-? | &lt;span title="hidden-attribute"&gt;missing ID&lt;/span&gt;</p>';
  const { user } = setup(undefined, ok({ ...page, body: { storage: { value: body } } }));
  t.mock.method(forge.default, 'asUser', () => user);
  t.mock.method(Date.prototype, 'toISOString', () => time);
  const args = payload();
  const ui = await handler({ call: { functionKey: 'review', payload: args } });
  const mcp = await checkHandoff(args);
  assert.deepEqual(JSON.parse(JSON.stringify(mcp)), ui);
  assert.equal(ui.status, 'Cannot verify');
  assert.deepEqual(ui.rows.map(row => [row.id, row.status]), [['AC-17', 'Changed'], ['AC-18', 'Cannot verify']]);
  const expected = [
    ['AC-18', 'AC-18 | retention-policy | delete as soon as reasonable', /enum token/],
    ['AC-19', 'AC-19 | missing-value', /format/],
    ['AC-20', 'AC-20 | owner | [non-text content]', /non-text/],
    [undefined, 'AC-? | missing ID', /format/]
  ];
  assert.equal(ui.humanReviewItems.length, expected.length);
  for (const [index, [id, text, reason]] of expected.entries()) {
    const item = ui.humanReviewItems.find(entry => entry.id === id);
    assert.equal(item.id, id);
    assert.equal(item.location, 'Confluence criterion ' + (index + 2));
    assert.equal(item.text, text);
    assert.match(item.reason, reason);
    for (const field of [item.location, item.text, item.reason]) assert.ok(ui.markdown.includes(field));
    assert.ok(ui.nextStep.includes(item.location));
    if (id) assert.ok(ui.nextStep.includes(id));
  }
  assert.doesNotMatch(JSON.stringify(ui), /[<>]|hidden-account|hidden-attribute/);
});

test('Jira-only source uses its issue update time and never calls Confluence', async () => {
  const { read, calls } = setup(ok(issue('AC-17 | retention-days | 7')));
  const h = { ...exampleHandoff('7'), source: 'jira:' + exampleKey, revision: time };
  const r = await reviewHandoff(payload(h), read);
  assert.equal(r.status, 'Aligned');
  assert.equal(r.sourceUrl, 'https://synthetic.atlassian.net/browse/SHIP-42');
  assert.deepEqual(calls, [['jira', '/rest/api/3/issue/SHIP-42?fields=summary,description,updated']]);
  h.revision = '2026-12-08T09:00:00.000Z';
  assert.equal((await reviewHandoff(payload(h), read)).status, 'Aligned (doc version updated)');
});

test('actual UI resolver and MCP handler read identical approved evidence via the user identity', async t => {
  const { user, calls } = setup();
  const identity = t.mock.method(forge.default, 'asUser', () => user);
  t.mock.method(Date.prototype, 'toISOString', () => time);
  const args = payload();
  const ui = await handler({ call: { functionKey: 'review', payload: args } });
  const mcp = await checkHandoff(args, { ignored: 'installation context' });
  assert.deepEqual(JSON.parse(JSON.stringify(mcp)), ui);
  assert.equal(ui.status, 'Changed');
  assert.equal(ui.checkedAt, time);
  assert.equal(ui.sourceUrl, 'https://synthetic.atlassian.net/wiki/pages/viewpage.action?pageId=12345');
  assert.match(ui.markdown, /viewpage.action\?pageId=12345/);
  assert.doesNotMatch(JSON.stringify(ui), /<strong>|<p>/);
  assert.deepEqual(calls.slice(0, 2), [
    ['jira', '/rest/api/3/issue/SHIP-42?fields=summary,description,updated'],
    ['confluence', '/wiki/api/v2/pages/12345?body-format=storage']
  ]);
  assert.deepEqual(calls.slice(2), calls.slice(0, 2));
  assert.equal(identity.mock.callCount(), 4);
});

for (const product of ['Jira', 'Confluence']) {
  for (const [status, guide] of [[401, /grant the app access/], [403, /owner for read access/], [404, /identifier/]]) {
    test(product + ' ' + status + ' returns recovery without disclosing a response body', async () => {
      const rejection = { status, ok: false, json() { throw Error('must never read restricted body'); } };
      const { read, calls } = product === 'Jira' ? setup(rejection) : setup(undefined, rejection);
      const result = await reviewHandoff(payload(), read);
      assert.equal(result.status, 'Cannot verify');
      assert.match(result.nextStep, guide);
      assert.equal(calls.length, product === 'Jira' ? 1 : 2);
      assert.equal(result.revision, undefined);
    });
  }
}

test('missing consent and unreadable responses produce safe recovery messages', async () => {
  const rejection = Object.assign(new Error('private body'), { name: 'NEEDS_AUTHENTICATION_ERR' });
  const { read } = setup(rejection);
  const r = await reviewHandoff(payload(), read);
  assert.equal(r.status, 'Cannot verify');
  assert.match(r.nextStep, /reconnect/);
  assert.doesNotMatch(JSON.stringify(r), /private body/);
  for (const source of [ok({ ...page, id: '9' }), ok({ ...page, status: 'draft' }),
    ok({ ...page, body: {} }), ok({ ...page, version: {} }), ok({ ...page, body: { storage: { value: '<p>bad' } } })]) {
    assert.equal((await reviewHandoff(payload(), setup(undefined, source).read)).status, 'Cannot verify');
  }
});

test('only Jira can select the page, and unsafe issue keys cannot select a route', async () => {
  const { read, calls } = setup();
  const r = await reviewHandoff(payload({ ...exampleHandoff(), source: 'confluence:99999' }), read);
  assert.equal(r.status, 'Wrong issue');
  assert.ok(calls[1][1].includes('/12345?'));
  await assert.rejects(read('SHIP-42/other'));
  assert.equal(calls.length, 2);
  const broken = setup(ok(issue('source: https://other.example/wiki/987')));
  assert.equal((await reviewHandoff(payload(), broken.read)).status, 'Cannot verify');
  assert.equal(broken.calls.length, 1);
});

// v3: production Jira responses carry an api.atlassian.com self URL, so links come from the Forge context.
const site = 'https://synthetic.atlassian.net';
const gatewaySelf = 'https://api.atlassian.com/ex/jira/00000000-0000-0000-0000-000000000000/rest/api/3/issue/10042';
function gatewayIssue(line) { return { ...issue(line), self: gatewaySelf }; }

test('siteOrigin accepts only credential-free HTTPS Atlassian site origins', () => {
  const { siteOrigin, firstSite } = require('../src/sources');
  for (const value of [site, site + '/', site + '/browse/SHIP-1?x=1', 'https://legacy.jira.com/']) {
    assert.match(siteOrigin(value), /^https:\/\/[a-z0-9-]+\.(?:atlassian\.net|jira\.com)$/, value);
  }
  for (const value of [gatewaySelf, 'http://synthetic.atlassian.net', 'https://u:p@synthetic.atlassian.net',
    'https://synthetic.atlassian.net:8443', 'https://synthetic.atlassian.net.evil.example', 'https://evil.example',
    'javascript:alert(1)', 'https://atlassian.net', '', undefined, null, 42, {}]) {
    assert.equal(siteOrigin(value), '', String(value));
  }
  assert.equal(firstSite(undefined, gatewaySelf, 'https://second.atlassian.net/wiki', site), 'https://second.atlassian.net');
  assert.equal(firstSite(gatewaySelf), '');
});

test('resolver context siteUrl gives absolute links in the UI result and copied Markdown', async t => {
  const { user } = setup(ok(gatewayIssue('source: confluence:12345')));
  t.mock.method(forge.default, 'asUser', () => user);
  t.mock.method(Date.prototype, 'toISOString', () => time);
  const ui = await handler({ call: { functionKey: 'review', payload: payload() }, context: { siteUrl: site, cloudId: 'x' } });
  assert.equal(ui.issueUrl, site + '/browse/SHIP-42');
  assert.equal(ui.sourceUrl, site + '/wiki/pages/viewpage.action?pageId=12345');
  assert.match(ui.markdown, /^Issue: \[SHIP-42\]\(https:\/\/synthetic\.atlassian\.net\/browse\/SHIP-42\)$/m);
  assert.match(ui.markdown, /^\[Approved source\]\(https:\/\/synthetic\.atlassian\.net\/wiki\/pages\/viewpage\.action\?pageId=12345\)$/m);
  assert.doesNotMatch(ui.markdown, /\]\(\//);
  assert.doesNotMatch(JSON.stringify(ui), /api\.atlassian\.com/);
});

test('page-supplied siteUrl is a fallback that the Forge context overrides, and invalid values are ignored', async t => {
  const { user } = setup(ok(gatewayIssue(retention)));
  t.mock.method(forge.default, 'asUser', () => user);
  const args = { ...payload({ ...exampleHandoff('7'), source: 'jira:' + exampleKey, revision: time }) };
  const review = (siteUrl, context) => handler({ call: { functionKey: 'review', payload: { ...args, siteUrl } }, context });
  assert.equal((await review(site)).issueUrl, site + '/browse/SHIP-42');
  assert.equal((await review('https://page.atlassian.net', { siteUrl: site })).issueUrl, site + '/browse/SHIP-42');
  for (const bad of ['https://evil.example', 'http://synthetic.atlassian.net', 'javascript:alert(1)']) {
    const result = await review(bad);
    assert.equal(result.issueUrl, '/browse/SHIP-42', bad);
    assert.equal(result.status, 'Aligned');
  }
});

test('MCP action results carry absolute links from the action context, matching the UI', async t => {
  const { user } = setup(ok(gatewayIssue('source: confluence:12345')));
  t.mock.method(forge.default, 'asUser', () => user);
  t.mock.method(Date.prototype, 'toISOString', () => time);
  const ui = await handler({ call: { functionKey: 'review', payload: payload() }, context: { siteUrl: site } });
  for (const [input, context] of [
    [{ ...payload(), context: { cloudId: 'x', moduleKey: 'check-handoff', siteUrl: site } }],
    [{ ...payload(), context: { cloudId: 'x', jira: { url: site + '/browse/SHIP-7', issueKey: 'SHIP-7' } } }],
    [{ ...payload(), context: { cloudId: 'x', confluence: { url: site + '/wiki/spaces/S/pages/1' } } }],
    [payload(), { siteUrl: site, installContext: 'ari:cloud:jira::site/x' }]
  ]) {
    const mcp = await checkHandoff(input, context);
    assert.deepEqual(JSON.parse(JSON.stringify(mcp)), ui);
    assert.match(mcp.markdown, /\[Approved source\]\(https:\/\/synthetic\.atlassian\.net\/wiki\//);
  }
});

test('without a site context, Confluence _links.base is used, then a safe site-relative fallback', async () => {
  const withBase = setup(ok(gatewayIssue('source: confluence:12345')), ok({ ...page, _links: { base: site + '/wiki' } }));
  const viaBase = await reviewHandoff(payload(), withBase.read);
  assert.equal(viaBase.sourceUrl, site + '/wiki/pages/viewpage.action?pageId=12345');
  assert.equal(viaBase.issueUrl, site + '/browse/SHIP-42');
  const gatewayBase = setup(ok(gatewayIssue('source: confluence:12345')),
    ok({ ...page, _links: { base: 'https://api.atlassian.com/ex/confluence/x/wiki' } }));
  const relative = await reviewHandoff(payload(), gatewayBase.read);
  assert.equal(relative.issueUrl, '/browse/SHIP-42');
  assert.equal(relative.sourceUrl, '/wiki/pages/viewpage.action?pageId=12345');
  assert.match(relative.markdown, /^Issue: \[SHIP-42\]\(\/browse\/SHIP-42\)$/m);
  const jiraOnly = setup(ok(gatewayIssue(retention)));
  assert.equal((await reviewHandoff(payload(), jiraOnly.read)).issueUrl, '/browse/SHIP-42');
});

const { handoffStarter, parseEvidence: parseHandoff, PLACEHOLDER } = require('../src/review');

test('loadHandoffStarter drafts a Confluence-backed handoff with every current criterion, read-only', async t => {
  const body = '<p>AC-17 | retention-days | 7</p><p>AC-18 | export-format | csv</p><p>AC-19 | timeout | 3 s</p>';
  const { user, calls } = setup(ok(gatewayIssue('source: confluence:12345')), ok({ ...page, body: { storage: { value: body } } }));
  const requests = [];
  const recording = { requestJira: (...args) => { requests.push(args); return user.requestJira(...args); },
    requestConfluence: (...args) => { requests.push(args); return user.requestConfluence(...args); } };
  t.mock.method(forge.default, 'asUser', () => recording);
  t.mock.method(Date.prototype, 'toISOString', () => time);
  const starter = await handler({ call: { functionKey: 'loadHandoffStarter', payload: { issueKey: ' ship-42 ' } }, context: { siteUrl: site } });
  assert.equal(starter.status, 'Starter ready');
  assert.equal(starter.issueKey, 'SHIP-42');
  assert.equal(starter.criteriaCount, 3);
  assert.equal(starter.sourceUrl, site + '/wiki/pages/viewpage.action?pageId=12345');
  const draft = JSON.parse(starter.evidence);
  assert.deepEqual(draft, {
    issueKey: 'SHIP-42', source: 'confluence:12345', revision: '12', pr: PLACEHOLDER.pr, commit: PLACEHOLDER.commit,
    criteria: [
      { id: 'AC-17', field: 'retention-days', value: '7', location: 'path/to/file.ts:1' },
      { id: 'AC-18', field: 'export-format', value: 'csv', location: 'path/to/file.ts:1' },
      { id: 'AC-19', field: 'timeout', value: '3 s', location: 'path/to/file.ts:1' }
    ]
  });
  assert.match(starter.evidence, /^ {4}\{"id": "AC-17", "field": "retention-days", "value": "7", "location": "path\/to\/file\.ts:1"\},$/m);
  assert.deepEqual(calls.map(([product]) => product), ['jira', 'confluence']);
  assert.ok(requests.every(args => args.length === 1), 'starter requests use GET with no method or body');
  assert.throws(() => parseHandoff(starter.evidence), /Replace the starter placeholders.*PR URL, commit, AC-17 location, AC-18 location, AC-19 location/);
  const filled = { ...draft, pr: 'https://bitbucket.org/example/demo/pull-requests/9', commit: 'abc1234',
    criteria: draft.criteria.map((item, i) => ({ ...item, location: 'src/export.ts:' + (i + 1) })) };
  const review = await handler({ call: { functionKey: 'review', payload: payload(filled) }, context: { siteUrl: site } });
  assert.equal(review.status, 'Aligned');
});

test('loadHandoffStarter drafts a Jira-only handoff from the issue update time', async t => {
  const jira = gatewayIssue(retention);
  jira.fields.description.content.push(...issue('AC-18 | retention-policy | as soon as reasonable').fields.description.content);
  const { user, calls } = setup(ok(jira));
  t.mock.method(forge.default, 'asUser', () => user);
  const starter = await handler({ call: { functionKey: 'loadHandoffStarter', payload: { issueKey: 'SHIP-42', siteUrl: site } } });
  assert.equal(starter.status, 'Starter ready');
  const draft = JSON.parse(starter.evidence);
  assert.equal(draft.source, 'jira:SHIP-42');
  assert.equal(draft.revision, time);
  assert.deepEqual(draft.criteria.map(item => [item.id, item.value]), [['AC-17', '7'], ['AC-18', 'as soon as reasonable']]);
  assert.deepEqual(starter.humanReviewItems.map(item => [item.id, item.owner]), [['AC-18', 'specification owner']]);
  assert.match(starter.nextStep, /Ask the specification owner to clarify AC-18/);
  assert.equal(starter.issueUrl, site + '/browse/SHIP-42');
  assert.deepEqual(calls.map(([product]) => product), ['jira']);
});

test('loadHandoffStarter reports Cannot verify on access, missing and empty sources without drafting', async () => {
  for (const [jira, confluence, guide] of [
    [{ status: 404, ok: false, json() { throw Error('never read'); } }, undefined, /identifier/],
    [{ status: 403, ok: false, json() { throw Error('never read'); } }, undefined, /owner for read access/],
    [ok(issue('source: confluence:12345')), { status: 401, ok: false }, /grant the app access/],
    [ok(issue('As an admin I want exports deleted.')), undefined, /Add structured acceptance criteria/],
    [Object.assign(new Error('private body'), { name: 'NEEDS_AUTHENTICATION_ERR' }), undefined, /reconnect/]
  ]) {
    const { read } = setup(jira, confluence);
    const starter = await handoffStarter({ issueKey: 'SHIP-42' }, read);
    assert.equal(starter.status, 'Cannot verify');
    assert.equal(starter.evidence, '');
    assert.match(starter.nextStep, guide);
    assert.doesNotMatch(JSON.stringify(starter), /private body|never read/);
  }
  for (const issueKey of [undefined, '', 'SHIP 42', 'SHIP-42/../x', 42]) {
    let reads = 0;
    const starter = await handoffStarter({ issueKey }, () => { reads++; });
    assert.equal(starter.status, 'Cannot verify');
    assert.match(starter.nextStep, /Jira key/);
    assert.equal(reads, 0);
  }
});
