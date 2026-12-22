import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const specFiles = readdirSync(join(root, 'specs')).filter(p => p.endsWith('.md')).map(p => 'specs/' + p);

test('maintenance index and local skill point to the living specifications', () => {
  const index = read('specs/README.md');
  const agents = read('AGENTS.md');
  const skill = read('.agents/skills/cloudbr-maintenance/SKILL.md');
  assert.match(agents, /specs\/README\.md/);
  assert.match(agents, /\.agents\/skills\/cloudbr-maintenance\/SKILL\.md/);
  assert.match(skill, /^---\nname: cloudbr-maintenance\n|^---\r\nname: cloudbr-maintenance\r\n/);
  for (const file of specFiles.filter(p => p !== 'specs/README.md')) {
    assert.ok(index.includes(`(${file.replace('specs/', '')})`), `${file} absent from index`);
    assert.ok(skill.includes(file), `${file} absent from skill`);
  }
});

test('relative documentation links resolve and contract IDs remain unique', () => {
  const ids = new Set();
  for (const file of [...specFiles, 'AGENTS.md']) {
    const md = read(file);
    for (const [, link] of md.matchAll(/\]\(([^)]+)\)/g)) {
      if (/^(?:[a-z]+:|#)/i.test(link)) continue;
      const dest = link.split('#')[0];
      assert.ok(existsSync(resolve(root, dirname(file), dest)), `${file}: missing link ${link}`);
    }
    if (!file.startsWith('specs/')) continue;
    for (const [, id] of md.matchAll(/^## ([A-Z]+-\d+)\b/gm)) {
      assert.ok(!ids.has(id), `Duplicate contract ${id}`);
      ids.add(id);
    }
  }
  for (const prefix of ['ARCH', 'CHAT', 'DESK', 'AUTO', 'PAY', 'CALL', 'OPS']) {
    assert.ok([...ids].some(id => id.startsWith(prefix + '-')), `Missing contract family ${prefix}`);
  }
});

test('spec consistency checks are included in the publish workflow', () => {
  assert.match(read('.github/workflows/publish_ghcr_image.yml'), /node --test[^\n]+tests\/specs\.test\.mjs/);
});
