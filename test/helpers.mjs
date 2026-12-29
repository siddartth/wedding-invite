// Shared helpers. Tests use test/fixtures/config.json (a frozen copy of the starter config) in a
// temporary folder, so editing your real config.json or assets/ can never make the tests fail.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURE = JSON.parse(readFileSync(path.join(HERE, 'fixtures/config.json'), 'utf8'));
export const fixturePath = (name) => path.join(HERE, 'fixtures', name);

const tempDirs = [];
process.on('exit', () => tempDirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/**
 * Creates a temp site folder holding config.json and stand-in files for every assets/ path it mentions,
 * plus an empty scenes/ folder, so the story scenes committed in src/story/ never affect the tests.
 */
export function makeSite(mutate = () => {}) {
  const rootDir = mkdtempSync(path.join(tmpdir(), 'invite-test-'));
  tempDirs.push(rootDir);
  const config = structuredClone(FIXTURE);
  mutate(config);
  const text = JSON.stringify(config, null, 2);
  const configPath = path.join(rootDir, 'config.json');
  writeFileSync(configPath, text);
  mkdirSync(path.join(rootDir, 'assets'), { recursive: true });
  const scenesDir = path.join(rootDir, 'scenes');
  mkdirSync(scenesDir);
  for (const ref of assetRefs(config)) {
    const file = path.join(rootDir, ref);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, 'stand-in');
  }
  return { rootDir, configPath, scenesDir, config, text };
}

function assetRefs(value, found = new Set()) {
  if (typeof value === 'string' && value.startsWith('assets/')) found.add(value);
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => assetRefs(v, found));
  return found;
}
