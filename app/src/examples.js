const exampleKey = 'SHIP-42';
function exampleHandoff(value = '30') {
  return {
    issueKey: exampleKey, source: 'confluence:12345', revision: '11',
    pr: 'https://bitbucket.org/example/demo/pull-requests/8',
    commit: '0123456789abcdef0123456789abcdef01234567',
    criteria: [{ id: 'AC-17', field: 'retention-days', value, location: 'export/config.ts:18' }]
  };
}

function readExample(key) {
  if (key !== exampleKey) throw new Error('Unknown example');
  const { parseStorage } = require('./documents');
  const parsed = parseStorage('<h2>Export retention</h2><p>AC-17 | retention-days | 7</p>');
  return { ...parsed, synthetic: true, source: 'confluence:12345', revision: '12', checkedAt: '2026-12-09T09:00:00Z' };
}
module.exports = { exampleKey, exampleHandoff, readExample };
