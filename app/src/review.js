const { ISSUE, ID, FIELD, SOURCE, MAX_CRITERIA, safeText, ReviewError, requireValid } = require('./documents');

const STATUS = Object.freeze({
  aligned: 'Aligned', updated: 'Aligned (doc version updated)', changed: 'Changed',
  missing: 'Missing evidence', wrong: 'Wrong issue', unknown: 'Cannot verify'
});
// Per-row labels. Row status keeps the verdict category; result names what the reviewer sees.
const RESULT = Object.freeze({
  aligned: 'Aligned', changed: 'Changed', missing: 'Missing evidence', retired: 'Retired', human: 'Human review'
});
const OWNER = Object.freeze({ source: 'specification owner', pr: 'PR author' });
const nextSteps = {
  [STATUS.aligned]: 'Review the implementation and tests against these criteria.',
  [STATUS.updated]: 'Refresh the handoff revision and review the implementation and tests.',
  [STATUS.changed]: 'Check each changed criterion against the implementation, then refresh the handoff.',
  [STATUS.missing]: 'Add the missing criterion and its evidence location to the PR handoff.',
  [STATUS.wrong]: 'Check the selected Jira key and the source reference in the PR handoff.'
};
const UNREADABLE = 'Could not read the approved source. Check access, document format and try again.';

// Values a starter fills in for the author to replace. A handoff that still holds one is not evidence.
const PLACEHOLDER = Object.freeze({
  pr: 'https://bitbucket.org/org/repo/pull-requests/1',
  commit: '0000000000000000000000000000000000000000',
  location: 'path/to/file.ts:1'
});

function validRevision(source, revision) {
  if (typeof revision !== 'string') return false;
  if (source.startsWith('confluence:')) return /^[1-9]\d{0,14}$/.test(revision);
  return /^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)$/.test(revision) &&
    Number.isFinite(Date.parse(revision));
}

function parseEvidence(raw) {
  requireValid(typeof raw === 'string' && Buffer.byteLength(raw) <= 8192,
    'Provide a PR handoff JSON string of at most 8 KiB.');
  let data;
  try { data = JSON.parse(raw); } catch { throw new ReviewError('Paste valid PR handoff JSON.'); }
  requireValid(data && typeof data === 'object' && typeof data.issueKey === 'string' && ISSUE.test(data.issueKey) &&
    typeof data.source === 'string' && SOURCE.test(data.source) && validRevision(data.source, data.revision),
    'Set issueKey, source and a valid source revision in the handoff.');
  requireValid(safeText(data.pr) && /^https:\/\//.test(data.pr) && URL.canParse(data.pr) &&
    !new URL(data.pr).username && !new URL(data.pr).password &&
    typeof data.commit === 'string' && /^[a-f\d]{7,64}$/i.test(data.commit),
    'Supply an HTTPS PR URL and a hexadecimal commit identifier.');
  requireValid(Array.isArray(data.criteria) && data.criteria.length <= MAX_CRITERIA, 'Supply at most 50 handoff criteria.');
  const ids = new Set();
  for (const item of data.criteria) {
    requireValid(item && typeof item.id === 'string' && ID.test(item.id) && typeof item.field === 'string' &&
      FIELD.test(item.field) && safeText(item.value) && safeText(item.location),
      'Each handoff criterion needs an AC ID, field, string value and evidence location.');
    requireValid(!ids.has(item.id), 'Resolve duplicate criterion IDs in the PR handoff.');
    ids.add(item.id);
  }
  const placeholders = [data.pr === PLACEHOLDER.pr && 'PR URL', /^0+$/.test(data.commit) && 'commit',
    ...data.criteria.filter(item => item.location === PLACEHOLDER.location).map(item => item.id + ' location')].filter(Boolean);
  requireValid(!placeholders.length, 'Replace the starter placeholders with the pull request evidence: ' + placeholders.join(', ') + '.');
  return data;
}

// Durations convert only between explicit time units. Months and years vary in length and stay literal.
const DURATION_UNITS = [
  [/^(?:ms|milliseconds?)$/, 1n], [/^(?:s|secs?|seconds?)$/, 1000n], [/^(?:m|mins?|minutes?)$/, 60000n],
  [/^(?:h|hrs?|hours?)$/, 3600000n], [/^(?:d|days?)$/, 86400000n], [/^(?:w|weeks?)$/, 604800000n]
];
const UNIT = 'ms|milliseconds?|s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?|MB|MiB|KB|KiB|%';
const MACHINE = new RegExp('^(?:-?\\d+(?:\\.\\d+)?(?: ?(?:' + UNIT + '))?|[a-zA-Z][a-zA-Z0-9_-]*)$');

// Exact milliseconds as a BigInt fraction (units / scale), so 0.1 h and 6 min compare without rounding.
function duration(value) {
  const match = /^(-?)(\d+)(?:\.(\d+))? ?([a-z]+)$/.exec(value);
  const factor = match && DURATION_UNITS.find(([unit]) => unit.test(match[4]))?.[1];
  if (!factor) return null;
  const fraction = match[3] ?? '';
  return { units: BigInt(match[1] + match[2] + fraction) * factor, scale: 10n ** BigInt(fraction.length) };
}
function sameDuration(left, right) {
  const a = duration(left);
  const b = duration(right);
  return Boolean(a && b) && a.units * b.scale === b.units * a.scale;
}

// A machine value is a numeric literal, a number with an explicit unit, or a single enum token.
function machineValue(value) {
  return MACHINE.test(value);
}

function ambiguousValue(item, location, owner) {
  return { id: item.id, location, text: [item.id, item.field, item.value].join(' | '), owner,
    reason: 'Specify a number, a supported unit or a single enum token.' };
}

function clarify(sourceItems, prItems) {
  const steps = [];
  if (sourceItems.length) {
    steps.push('Ask the specification owner to clarify ' + sourceItems.map(item =>
      item.id ? item.id + ' (' + item.location + ')' : item.location).join(', ') + '.');
  }
  if (prItems.length) {
    steps.push('Ask the PR author to clarify ' + prItems.map(item =>
      item.id + ' in the PR handoff (at ' + item.location + ')').join(', ') + ' with a single measurable value.');
  }
  return steps.join(' ');
}

function compare(handoff, snapshot) {
  requireValid(validRevision(snapshot.source, snapshot.revision), 'Read the source again to get a valid revision.');
  const base = {
    source: snapshot.source, revision: snapshot.revision, handoffRevision: handoff.revision,
    sourceUrl: snapshot.sourceUrl, issueUrl: snapshot.issueUrl, checkedAt: snapshot.checkedAt,
    synthetic: snapshot.synthetic === true,
    authorEvidence: { label: 'author-supplied', pr: handoff.pr, commit: handoff.commit }
  };
  if (handoff.source !== snapshot.source) return { ...base, status: STATUS.wrong, rows: [] };
  const order = snapshot.source.startsWith('jira:') ? Date.parse : Number;
  requireValid(order(handoff.revision) <= order(snapshot.revision), 'The handoff cites a later revision. Recheck the source and revision.');
  const sourceItems = (snapshot.humanReviewItems ?? []).map(item => ({ ...item, owner: OWNER.source }));
  requireValid(snapshot.criteria.length || sourceItems.length, 'Add structured acceptance criteria to the approved source.');
  const evidence = new Map(handoff.criteria.map(item => [item.id, item]));
  // An unresolved approved criterion is still present, so its PR counterpart is not retired.
  for (const item of sourceItems) evidence.delete(item.id);
  for (const current of snapshot.criteria) {
    if (!machineValue(current.value)) sourceItems.push(ambiguousValue(current, current.location ?? snapshot.source, OWNER.source));
  }
  const vaguePr = handoff.criteria.filter(prior => !machineValue(prior.value));
  const humanReviewItems = [...sourceItems,
    ...vaguePr.map(prior => ambiguousValue(prior, 'PR handoff at ' + prior.location, OWNER.pr))];
  const unresolvedIds = new Set(humanReviewItems.map(item => item.id));
  const rows = snapshot.criteria.map(current => {
    const prior = evidence.get(current.id);
    evidence.delete(current.id);
    let status = STATUS.aligned;
    let normalized;
    if (unresolvedIds.has(current.id)) status = STATUS.unknown;
    else if (!prior) status = STATUS.missing;
    else if (current.field !== prior.field) status = STATUS.changed;
    else if (current.value !== prior.value) {
      if (sameDuration(prior.value, current.value)) normalized = prior.value + ' = ' + current.value;
      else status = STATUS.changed;
    }
    const result = status === STATUS.unknown ? RESULT.human : status;
    return { id: current.id, field: current.field, handoffField: prior?.field, current: current.value,
      supplied: prior?.value, location: prior?.location, status, result, normalized };
  });
  for (const prior of evidence.values()) {
    const unresolved = unresolvedIds.has(prior.id);
    rows.push({ id: prior.id, handoffField: prior.field, supplied: prior.value, location: prior.location,
      status: unresolved ? STATUS.unknown : STATUS.changed, result: unresolved ? RESULT.human : RESULT.retired });
  }
  const flags = new Set(rows.map(row => row.status));
  if (humanReviewItems.length) flags.add(STATUS.unknown);
  const status = [STATUS.unknown, STATUS.changed, STATUS.missing].find(flag => flags.has(flag)) ??
    (order(handoff.revision) === order(snapshot.revision) ? STATUS.aligned : STATUS.updated);
  const nextStep = humanReviewItems.length ? clarify(sourceItems, vaguePr) : nextSteps[status];
  return { ...base, status, rows, humanReviewItems, nextStep };
}

function markdown(result) {
  const issue = result.issueKey || 'Unspecified';
  const lines = ['## Spec Relay · ' + result.status,
    'Issue: ' + (result.issueKey && result.issueUrl ? '[' + issue + '](' + result.issueUrl + ')' : issue)];
  if (result.synthetic) lines.push('Synthetic example · built-in demo data');
  if (result.source) {
    lines.push('Approved source: ' + result.source, 'Revision: ' + result.handoffRevision + ' → ' + result.revision,
      'Read at: ' + result.checkedAt);
    if (result.sourceUrl) lines.push('[Approved source](' + result.sourceUrl + ')');
  }
  if (result.authorEvidence) {
    lines.push('PR (author-supplied): `' + result.authorEvidence.pr + '`',
      'Commit (author-supplied): `' + result.authorEvidence.commit + '`');
  }
  for (const row of result.rows) {
    lines.push('- ' + row.id + ' · ' + row.result + ' · handoff `' + (row.handoffField || '—') + ' = ' +
      (row.supplied ?? '—') + '` → approved `' + (row.field || '—') + ' = ' + (row.current ?? '—') +
      '` · location `' + (row.location ?? '—') + '`' + (row.normalized ? ' · unit-normalized `' + row.normalized + '`' : ''));
  }
  if (result.humanReviewItems.length) {
    lines.push('### Human review');
    for (const item of result.humanReviewItems) {
      lines.push('- ' + (item.id ? item.id + ' · ' : '') + '`' + item.location + '` · `' + item.text + '` · ' +
        item.reason + ' · ask the ' + item.owner);
    }
  }
  const unresolved = result.rows.filter(row => row.status !== STATUS.aligned).map(row => row.id);
  if (unresolved.length) lines.push('Open question: What implementation or test evidence resolves ' + unresolved.join(', ') + '?');
  lines.push('Next step: ' + result.nextStep);
  return lines.join('\n');
}

async function reviewHandoff(input, readSource) {
  const { issueKey, evidence } = input ?? {};
  let result;
  try {
    requireValid(typeof issueKey === 'string' && ISSUE.test(issueKey), 'Enter a Jira key such as SHIP-42.');
    const handoff = parseEvidence(evidence);
    result = issueKey !== handoff.issueKey ? { status: STATUS.wrong, rows: [] } :
      compare(handoff, await readSource(issueKey));
  } catch (error) {
    result = { status: STATUS.unknown, rows: [], nextStep: error instanceof ReviewError ? error.message : UNREADABLE };
  }
  result.issueKey = typeof issueKey === 'string' && ISSUE.test(issueKey) ? issueKey : null;
  result.humanReviewItems ??= [];
  result.humanReview = result.humanReviewItems.length > 0;
  result.nextStep ??= nextSteps[result.status];
  result.markdown = markdown(result);
  return result;
}

// One criterion per line keeps a 50-criterion starter readable and inside the 8 KiB handoff limit.
function formatStarter(starter) {
  const pair = ([key, value]) => JSON.stringify(key) + ': ' + JSON.stringify(value);
  const { criteria, ...head } = starter;
  return '{\n' + Object.entries(head).map(entry => '  ' + pair(entry) + ',\n').join('') + '  "criteria": [\n' +
    criteria.map(item => '    {' + Object.entries(item).map(pair).join(', ') + '}').join(',\n') + '\n  ]\n}';
}

// Reads the approved source and drafts a handoff. It never writes to Jira or Confluence.
async function handoffStarter(input, readSource) {
  const key = typeof input?.issueKey === 'string' ? input.issueKey.trim().toUpperCase() : '';
  try {
    requireValid(ISSUE.test(key), 'Enter a Jira key such as SHIP-42.');
    const snapshot = await readSource(key);
    requireValid(validRevision(snapshot.source, snapshot.revision), 'Read the source again to get a valid revision.');
    requireValid(snapshot.criteria.length > 0,
      'Add structured acceptance criteria such as AC-17 | retention-days | 7 to the approved source.');
    const evidence = formatStarter({
      issueKey: key, source: snapshot.source, revision: snapshot.revision, pr: PLACEHOLDER.pr, commit: PLACEHOLDER.commit,
      criteria: snapshot.criteria.map(({ id, field, value }) => ({ id, field, value, location: PLACEHOLDER.location }))
    });
    requireValid(Buffer.byteLength(evidence) <= 8192, 'The approved criteria exceed one 8 KiB handoff. Shorten or split them.');
    const humanReviewItems = [...(snapshot.humanReviewItems ?? []).map(item => ({ ...item, owner: OWNER.source })),
      ...snapshot.criteria.filter(item => !machineValue(item.value))
        .map(item => ambiguousValue(item, item.location ?? snapshot.source, OWNER.source))];
    return {
      status: 'Starter ready', issueKey: key, source: snapshot.source, revision: snapshot.revision,
      issueUrl: snapshot.issueUrl, sourceUrl: snapshot.sourceUrl, checkedAt: snapshot.checkedAt,
      criteriaCount: snapshot.criteria.length, evidence, humanReviewItems,
      nextStep: 'Replace the PR URL, commit and each location with the pull request evidence, and change any value ' +
        'the code implements differently. Then paste the JSON into the pull request.' +
        (humanReviewItems.length ? ' ' + clarify(humanReviewItems, []) : '')
    };
  } catch (error) {
    return { status: STATUS.unknown, issueKey: ISSUE.test(key) ? key : null, evidence: '', humanReviewItems: [],
      nextStep: error instanceof ReviewError ? error.message : UNREADABLE };
  }
}

module.exports = { STATUS, RESULT, OWNER, PLACEHOLDER, parseEvidence, compare, reviewHandoff, handoffStarter, sameDuration };
