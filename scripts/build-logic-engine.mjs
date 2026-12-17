import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const backend = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(backend, 'packages/logic-engine');

// node won't strip types inside node_modules so the frontend gets plain js and declarations
export function buildLogicEngine(directory) {
  execFileSync(resolve(backend, 'node_modules/.bin/tsc'), ['-p', source, '--outDir', directory], { stdio: 'inherit' });
  const manifest = JSON.parse(readFileSync(resolve(source, 'package.json')));
  // the built files already sit at the .js paths the source maps to .ts
  const exports = Object.fromEntries(
    Object.entries(manifest.exports).filter(([, target]) => !target?.endsWith('.ts'))
  );
  writeFileSync(resolve(directory, 'package.json'), `${JSON.stringify({ ...manifest, exports }, null, 2)}\n`);
}

export function packLogicEngine(directory, ...args) {
  const [packed] = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', ...args], {
    cwd: directory,
    encoding: 'utf8',
  }));
  return packed;
}
