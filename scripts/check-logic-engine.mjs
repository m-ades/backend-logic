import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { backend, buildLogicEngine, packLogicEngine } from './build-logic-engine.mjs';

const frontend = resolve(process.argv[2] || resolve(backend, '../frontend'));
const manifest = JSON.parse(readFileSync(resolve(frontend, 'package.json')));
const dependency = manifest.dependencies?.['@logic-app/logic-engine'];
assert.ok(typeof dependency === 'string' && dependency.startsWith('file:vendor/'),
  'Frontend must use the generated archive for @logic-app/logic-engine');
const temporary = mkdtempSync(join(tmpdir(), 'logic-engine-parity-'));
const built = join(temporary, 'built');
const vendored = join(temporary, 'vendored');

function files(directory, prefix = '') {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const relative = join(prefix, entry.name);
    return entry.isDirectory() ? files(join(directory, entry.name), relative) : [relative];
  }).sort();
}

try {
  mkdirSync(vendored);
  execFileSync('tar', ['-xzf', resolve(frontend, dependency.slice(5)), '-C', vendored]);
  buildLogicEngine(built);
  const expected = packLogicEngine(built, '--dry-run').files.map((file) => file.path).sort();
  for (const target of [join(vendored, 'package'), resolve(frontend, 'node_modules/@logic-app/logic-engine')]) {
    assert.deepEqual(files(target), expected, 'Package file list differs from source');
    for (const file of expected) {
      assert.ok(readFileSync(join(built, file)).equals(readFileSync(join(target, file))),
        `Stale logic-engine package at ${file} run npm run export:logic-engine in backend`);
    }
  }
  console.log('Logic engine source archive and installed frontend package match');
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
