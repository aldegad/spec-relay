const test = require('node:test');
const assert = require('node:assert/strict');
const { parseEvidence, reviewHandoff } = require('../src/review');
const { exampleHandoff, exampleKey, readExample } = require('../src/examples');
const { parseStorage, parseAdf } = require('../src/documents');

function run(handoff, read = readExample) {
  return reviewHandoff({ issueKey: exampleKey, evidence: JSON.stringify(handoff) }, read);
}

test('30 → 7, revision-only change, and exact match produce distinct verdicts', async () => {
  const changed = await run(exampleHandoff());
  assert.equal(changed.status, 'Changed');
  assert.deepEqual([changed.rows[0].supplied, changed.rows[0].current], ['30', '7']);
  assert.match(changed.markdown, /PR \(author-supplied\)/);
  assert.match(changed.markdown, /Commit \(author-supplied\)/);
  assert.match(changed.markdown, /export\/config.ts:18/);
  assert.equal((await run(exampleHandoff('7'))).status, 'Aligned (doc version updated)');
  assert.equal((await run({ ...exampleHandoff('7'), revision: '12' })).status, 'Aligned');
});

test('missing, retired and renamed criteria remain visible by stable ID', async () => {
  const handoff = exampleHandoff('7');
  const missing = await run({ ...handoff, criteria: [] });
  assert.equal(missing.status, 'Missing evidence');
  assert.equal(missing.rows[0].id, 'AC-17');
  handoff.criteria[0].field = 'retention-hours';
  assert.equal((await run(handoff)).rows[0].status, 'Changed');
  handoff.criteria[0].id = 'AC-18';
  const mixed = await run(handoff);
  assert.deepEqual(mixed.rows.map(r => [r.id, r.status]), [['AC-17', 'Missing evidence'], ['AC-18', 'Changed']]);
});

test('wrong issue short-circuits the read and wrong source never selects a PR-supplied page', async () => {
  const handoff = exampleHandoff();
  let reads = 0;
  const read = key => { reads++; return readExample(key); };
  assert.equal((await run({ ...handoff, issueKey: 'SHIP-41' }, read)).status, 'Wrong issue');
  assert.equal(reads, 0);
  assert.equal((await run({ ...handoff, source: 'confluence:999' }, read)).status, 'Wrong issue');
  assert.equal(reads, 1);
});

test('ambiguous criteria ask for human review even alongside a matching value', async () => {
  for (const body of ['<p>AC-17 | retention-days | as soon as possible</p>',
    '<p>AC-17 | retention-days | 7</p><p>AC-18 | protection | Protect sensitive exports appropriately.</p>']) {
    const result = await run(exampleHandoff('7'), key => ({ ...readExample(key), ...parseStorage(body), source: 'confluence:12345' }));
    assert.equal(result.status, 'Cannot verify');
    assert.equal(result.humanReview, true);
  }
});

test('invalid evidence or missing source never yields an alignment', async () => {
  const h = exampleHandoff();
  const bad = [null, {}, { ...h, criteria: {} }, { ...h, criteria: [...h.criteria, ...h.criteria] },
    { ...h, criteria: [{ ...h.criteria[0], location: '' }] }, { ...h, source: 'https://example.com/' },
    { ...h, pr: 'file:///tmp/pr' }, { ...h, pr: 'https://user:pass@example.com' },
    { ...h, commit: {} }, { ...h, revision: 1 }, { ...h, revision: '13' }];
  for (const data of bad) assert.equal((await run(data)).status, 'Cannot verify');
  assert.equal((await reviewHandoff({ issueKey: exampleKey, evidence: '{' }, readExample)).status, 'Cannot verify');
  assert.equal((await run(h, key => ({ ...readExample(key), criteria: [] }))).status, 'Cannot verify');
});

test('enforces 8 KiB in UTF-8 bytes and accepts exactly 50 unique IDs', () => {
  const h = exampleHandoff();
  h.criteria[0].location = '가';
  const raw = JSON.stringify(h);
  const limit = raw + ' '.repeat(8192 - Buffer.byteLength(raw));
  assert.ok(parseEvidence(limit));
  assert.throws(() => parseEvidence(limit + ' '), /8 KiB/);
  h.criteria = Array.from({ length: 50 }, (_, i) => ({ ...h.criteria[0], id: 'AC-' + (i + 1) }));
  assert.equal(parseEvidence(JSON.stringify(h)).criteria.length, 50);
  h.criteria.push({ ...h.criteria[0], id: 'AC-51' });
  assert.throws(() => parseEvidence(JSON.stringify(h)), /50/);
});

test('ADF list, inline marks, table row, hard break and source declaration', () => {
  const text = text => ({ type: 'text', text });
  const paragraph = (...content) => ({ type: 'paragraph', content });
  const parsed = parseAdf({ type: 'doc', version: 1, content: [
    paragraph(text('source: jira:SHIP-42')),
    { type: 'bulletList', content: [{ type: 'listItem', content: [
      paragraph(text('AC-1 | reten'), { ...text('tion-days'), marks: [{ type: 'strong' }] },
        text(' | 7'), { type: 'hardBreak' }, text('AC-2 | archive | enabled'))
    ] }] },
    { type: 'table', content: [{ type: 'tableRow', content: ['AC-3', 'size', '2 MB']
      .map(v => ({ type: 'tableCell', content: [paragraph(text(v))] })) }] }
  ] });
  assert.equal(parsed.source, 'jira:SHIP-42');
  assert.deepEqual(parsed.criteria.map(c => [c.field, c.value]), [['retention-days', '7'], ['archive', 'enabled'], ['size', '2 MB']]);
  assert.equal(parsed.humanReview, false);
});

test('storage reads list, paragraph and table cells, decodes entities and discards markup', () => {
  const parsed = parseStorage('<ul><li><p>AC-1&nbsp;| retention-days | <strong>&#55;</strong></p></li></ul>' +
    '<table><tr><th>ID</th><th>Field</th><th>Value</th></tr><tr><td>AC-2</td><td>mode</td><td>A&amp;B&copy;</td></tr></table>');
  assert.deepEqual(parsed.criteria.map(c => c.value), ['7', 'A&B©']);
  assert.equal(parsed.humanReview, false);
  assert.doesNotMatch(JSON.stringify(parsed), /<|&amp;/);
});

test('Jira inline non-text content flags the affected criterion and preserves its neighbors', async () => {
  const parsed = parseAdf({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'AC-16 | enabled | yes' }, { type: 'hardBreak' },
    { type: 'text', text: 'AC-17 | retention-days | 7' }, { type: 'mention', attrs: { id: 'hidden-user' } },
    { type: 'hardBreak' }, { type: 'text', text: 'AC-18 | state | ready' }
  ] }] });
  const source = 'jira:SHIP-42';
  const revision = '2026-12-09T09:00:00Z';
  const result = await run({ ...exampleHandoff(), source, revision }, () => ({ ...parsed, source, revision }));
  assert.equal(result.status, 'Cannot verify');
  assert.deepEqual(result.rows.map(row => row.id), ['AC-16', 'AC-18']);
  const [item] = result.humanReviewItems;
  assert.equal(item.location, 'Jira criterion 2');
  assert.equal(item.text, 'AC-17 | retention-days | 7[non-text content]');
  assert.match(item.reason, /non-text/);
  assert.doesNotMatch(result.markdown, /hidden-user/);
});

test('rejects malformed or conflicting source data, markup, duplicate IDs and criteria beyond 50', () => {
  const line = '<p>AC-1 | mode | enabled</p>';
  for (const raw of ['<p>unfinished', line + line,
    '<p>source: confluence:7</p><p>source: confluence:9</p>', '<p>source: https://example.org</p>',
    '<!DOCTYPE x><p>x</p>']) {
    assert.throws(() => parseStorage(raw));
  }
  for (const raw of ['<p>AC-1 | mode | &lt;b&gt;</p>', '<p>AC-17 | incomplete</p>']) {
    const parsed = parseStorage(raw);
    assert.equal(parsed.humanReviewItems.length, 1);
    assert.doesNotMatch(JSON.stringify(parsed), /[<>]/);
  }
  const fifty = Array.from({ length: 50 }, (_, i) => '<p>AC-' + (i + 1) + ' | mode | on</p>').join('');
  assert.equal(parseStorage(fifty).criteria.length, 50);
  assert.throws(() => parseStorage(fifty + '<p>AC-51 | mode | on</p>'), /50/);
  assert.throws(() => parseStorage(fifty + '<p>AC-51 | incomplete</p>'), /50/);
});

test('opaque text respects ID boundaries, sanitized excerpts and the shared 50-criterion limit', () => {
  const markup = '<p>AC-17 | retention-days | <code>7</code></p>';
  const code = '<ac:plain-text-body><![CDATA[XAC-40 AC-41x AC- AC-0, ac-02 ' +
    '<span title="AC-19" data-value="private-attribute">label</span>]]></ac:plain-text-body>';
  const parsed = parseStorage(markup + code);
  assert.equal(parsed.criteria[0].value, '7');
  assert.deepEqual(parsed.humanReviewItems.map(item => item.id), ['AC-0', 'AC-02', 'AC-19']);
  assert.doesNotMatch(JSON.stringify(parsed), /[<>]|private-attribute/);
  const opaque = count => '<pre>' + Array.from({ length: count }, (_, i) => 'AC-' + (100 + i)).join(' ') + '</pre>';
  assert.equal(parseStorage(markup + opaque(49)).humanReviewItems.length, 49);
  assert.throws(() => parseStorage(markup + opaque(50)), /50/);
});

// v3 engine behaviour.
const { sameDuration, PLACEHOLDER } = require('../src/review');
function against(current, supplied, field = 'retention-days') {
  const body = '<p>AC-17 | retention-days | ' + current + '</p>';
  const handoff = exampleHandoff(supplied);
  handoff.criteria[0].field = field;
  return run({ ...handoff, revision: '12' }, key => ({ ...readExample(key), ...parseStorage(body), source: 'confluence:12345' }));
}

test('explicit time units normalize exactly: 168 hours = 7 days, 3000 ms = 3 s', async () => {
  for (const [current, supplied] of [['7 days', '168 hours'], ['3 s', '3000 ms'], ['30 min', '0.5 h'], ['7 d', '1 w'],
    ['2 weeks', '14 days'], ['1100 ms', '1.1 s'], ['6 min', '0.1 hr'], ['90 seconds', '1.5 m'], ['1 day', '86400000ms']]) {
    const result = await against(current, supplied);
    assert.equal(result.status, 'Aligned', supplied + ' vs ' + current);
    const [row] = result.rows;
    assert.deepEqual([row.supplied, row.current, row.status, row.result], [supplied, current, 'Aligned', 'Aligned']);
    assert.equal(row.normalized, supplied + ' = ' + current);
    assert.ok(result.markdown.includes('unit-normalized `' + supplied + ' = ' + current + '`'));
  }
  const literal = await against('7 days', '7 days');
  assert.equal(literal.rows[0].normalized, undefined);
  assert.doesNotMatch(literal.markdown, /unit-normalized/);
});

test('different magnitudes, missing units and non-time units are never guessed equal', async () => {
  for (const [current, supplied] of [['7 days', '48 hours'], ['7 days', '7'], ['7', '7 days'], ['7 days', '7 MB'],
    ['3 s', '3001 ms'], ['1 s', '1.0000001 s'], ['7 days', '1 week ago']]) {
    const result = await against(current, supplied);
    assert.notEqual(result.rows[0]?.status, 'Aligned', supplied + ' vs ' + current);
    assert.equal(result.rows[0]?.normalized, undefined);
  }
  assert.equal((await against('7 days', '168 hours', 'retention-hours')).rows[0].status, 'Changed');
  assert.equal(sameDuration('7', '7'), false);
  assert.equal(sameDuration('12 months', '1 year'), false);
  assert.equal(sameDuration('-60 s', '-1 min'), true);
});

test('a vague PR value is routed to the PR author; a vague approved value to the specification owner', async () => {
  const pr = await run(exampleHandoff('as soon as possible'));
  assert.equal(pr.status, 'Cannot verify');
  assert.equal(pr.nextStep, 'Ask the PR author to clarify AC-17 in the PR handoff (at export/config.ts:18) with a single measurable value.');
  assert.deepEqual(pr.humanReviewItems.map(item => [item.id, item.location, item.owner]),
    [['AC-17', 'PR handoff at export/config.ts:18', 'PR author']]);
  assert.match(pr.markdown, /ask the PR author/);
  assert.doesNotMatch(pr.markdown, /specification owner/);
  const source = await against('as soon as possible', '7');
  assert.match(source.nextStep, /^Ask the specification owner to clarify AC-17 \(Confluence criterion 1\)\.$/);
  assert.equal(source.humanReviewItems[0].owner, 'specification owner');
  const both = await against('as soon as possible', 'eventually maybe');
  assert.match(both.nextStep, /^Ask the specification owner to clarify AC-17 .+\. Ask the PR author to clarify AC-17 in the PR handoff/);
});

test('row results name retired, missing, changed and human-review criteria in the Markdown', async () => {
  const body = '<p>AC-17 | retention-days | 7</p><p>AC-18 | export-format | csv</p><p>AC-20 | mode | later on</p>';
  const read = key => ({ ...readExample(key), ...parseStorage(body), source: 'confluence:12345' });
  const handoff = exampleHandoff('30');
  handoff.criteria.push({ id: 'AC-99', field: 'legacy', value: 'on', location: 'old.ts:1' });
  const result = await run(handoff, read);
  assert.deepEqual(result.rows.map(row => [row.id, row.status, row.result]), [
    ['AC-17', 'Changed', 'Changed'], ['AC-18', 'Missing evidence', 'Missing evidence'],
    ['AC-20', 'Cannot verify', 'Human review'], ['AC-99', 'Changed', 'Retired']
  ]);
  for (const line of ['- AC-17 · Changed ·', '- AC-18 · Missing evidence ·', '- AC-20 · Human review ·', '- AC-99 · Retired ·']) {
    assert.ok(result.markdown.includes(line), line);
  }
});

test('starter placeholders cannot pass as PR evidence', async () => {
  const base = exampleHandoff('7');
  for (const [patch, named] of [[{ pr: PLACEHOLDER.pr }, /PR URL/], [{ commit: PLACEHOLDER.commit }, /commit/],
    [{ commit: '0000000' }, /commit/], [{ criteria: [{ ...base.criteria[0], location: PLACEHOLDER.location }] }, /AC-17 location/]]) {
    const result = await run({ ...base, ...patch });
    assert.equal(result.status, 'Cannot verify');
    assert.match(result.nextStep, /^Replace the starter placeholders with the pull request evidence: /);
    assert.match(result.nextStep, named);
  }
  assert.equal((await run(base)).status, 'Aligned (doc version updated)');
});
