import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { backend, buildLogicEngine, packLogicEngine } from './build-logic-engine.mjs';

const frontend = resolve(process.argv[2] || resolve(backend, '../frontend'));
const vendor = resolve(frontend, 'vendor');
const manifest = JSON.parse(readFileSync(resolve(frontend, 'package.json')));
mkdirSync(vendor, { recursive: true });
const temporary = mkdtempSync(join(tmpdir(), 'logic-engine-export-'));
let filename;
try {
  buildLogicEngine(temporary);
  const packed = packLogicEngine(temporary, '--pack-destination', vendor);
  filename = `logic-engine-${packed.shasum}.tgz`;
  renameSync(resolve(vendor, packed.filename), resolve(vendor, filename));
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
execFileSync('npm', [
  'install', `./vendor/${filename}`, '--offline', '--ignore-scripts', '--no-audit', '--no-fund',
], { cwd: frontend, stdio: 'inherit' });
const previous = manifest.dependencies?.['@logic-app/logic-engine'];
if (previous?.startsWith('file:vendor/') && previous !== `file:vendor/${filename}`) {
  rmSync(resolve(frontend, previous.slice(5)), { force: true });
}
console.log(`Exported ${filename}`);
