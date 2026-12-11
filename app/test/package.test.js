const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');
const { validate } = require('@forge/manifest');
const root = path.resolve(__dirname, '..');

test('Forge CLI 16.1.0 manifest validator accepts native UI, MCP tool and minimal read scopes', async () => {
  assert.equal(require('../package-lock.json').packages['node_modules/@forge/manifest'].version, '13.10.0');
  const result = await validate(false, path.join(root, 'manifest.yml'));
  assert.equal(result.success, true, JSON.stringify(result.errors));
  const m = result.manifestObject.typedContent;
  assert.deepEqual(m.app.compatibility, { jira: { required: true }, confluence: { required: false } });
  assert.equal(m.app.runtime.name, 'nodejs24.x');
  assert.deepEqual(m.permissions, { scopes: ['read:jira-work', 'read:page:confluence'] });
  assert.deepEqual(m.modules['rovo:mcp'][0].tools, [m.modules.action[0].key]);
  assert.equal(m.modules.action[0].actionVerb, 'GET');
  for (const fn of m.modules.function) {
    const [file, name] = fn.handler.split('.');
    assert.equal(typeof require(path.join(root, 'src', file))[name], 'function');
  }
});

test('the installable skill has valid, matching frontmatter and the complete MIT grant', () => {
  const dir = path.resolve(root, '../skills/spec-relay-review');
  const skill = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
  const [, frontmatter, body] = /^---\n([\s\S]+?)\n---\n([\s\S]+)/.exec(skill);
  const meta = YAML.parse(frontmatter);
  assert.equal(meta.name, path.basename(dir));
  assert.ok(meta.description.length > 0 && meta.description.length <= 1024);
  assert.equal(meta.license, 'MIT');
  assert.match(body, /check-handoff/);
  assert.match(body, /author-supplied/);
  assert.match(body, /Cannot verify/);
  const grant = fs.readFileSync(path.join(dir, 'LICENSE'), 'utf8');
  assert.match(grant, /Permission is hereby granted/);
  assert.match(grant, /IN NO EVENT SHALL THE/);
});
