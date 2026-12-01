// Collects what the packaged app ships besides the server bundle (ADR-034):
//   build/monitor: the monitor plugin, its marketplace file and the guided installer, in the
//                  repository layout that tools/install-monitor.mjs expects.
// The web client is taken from apps/web/dist (run `npm run build` first).
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const desktop = join(here, '..');
const repo = join(desktop, '..', '..');
const monitor = join(desktop, 'build', 'monitor');

if (!existsSync(join(repo, 'apps', 'web', 'dist', 'index.html'))) {
  console.error('apps/web/dist is missing: run `npm run build` at the repository root first.');
  process.exit(1);
}
rmSync(monitor, { recursive: true, force: true });
mkdirSync(join(monitor, 'tools'), { recursive: true });
cpSync(join(repo, 'tools', 'install-monitor.mjs'), join(monitor, 'tools', 'install-monitor.mjs'));
cpSync(join(repo, '.claude-plugin'), join(monitor, '.claude-plugin'), { recursive: true });
cpSync(join(repo, 'packages', 'monitor-plugin'), join(monitor, 'packages', 'monitor-plugin'), {
  recursive: true,
  filter: (src) => !/[\\/](test|node_modules)([\\/]|$)/.test(src),
});

// build/legal: the project licence with the disclaimer (also the installer's licence page), and the
// licences of every third-party package that is bundled into the server or the web client.
const legal = join(desktop, 'build', 'legal');
rmSync(legal, { recursive: true, force: true });
mkdirSync(legal, { recursive: true });
const disclaimer = readFileSync(join(repo, 'DISCLAIMER.md'), 'utf8')
  .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
  .replace(/\*\*/g, '');
writeFileSync(join(legal, 'LICENSE-AND-DISCLAIMER.txt'), `${readFileSync(join(repo, 'LICENSE'), 'utf8')}\n\n${disclaimer}`.replace(/\r?\n/g, '\r\n'));

const roots = ['apps/web', 'apps/server', 'packages/shared', 'packages/world-kit'];
const seen = new Map();
function pkgDir(name) {
  const dir = join(repo, 'node_modules', ...name.split('/'));
  return existsSync(join(dir, 'package.json')) ? dir : null;
}
function visit(name) {
  if (seen.has(name) || name.startsWith('@asm/')) return;
  const dir = pkgDir(name);
  if (!dir) return;
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f));
  seen.set(name, { version: pkg.version, license: typeof pkg.license === 'string' ? pkg.license : (pkg.license?.type ?? 'see package'), text: file ? readFileSync(join(dir, file), 'utf8').trim() : null });
  for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies })) visit(dep);
}
for (const r of roots) {
  const pkg = JSON.parse(readFileSync(join(repo, r, 'package.json'), 'utf8'));
  for (const dep of Object.keys(pkg.dependencies ?? {})) visit(dep);
}
const entries = [...seen].sort(([a], [b]) => a.localeCompare(b));
const notices = [
  'AI Studio Manager includes the following third-party software. Each package keeps its own licence.',
  'Electron and Chromium licences are in LICENSE.electron.txt and LICENSES.chromium.html in the app folder.',
  '',
  ...entries.flatMap(([name, e]) => [`${'='.repeat(78)}`, `${name} ${e.version} (${e.license})`, '', e.text ?? `No licence file in the package; licence field: ${e.license}.`, '']),
].join('\r\n');
writeFileSync(join(legal, 'THIRD-PARTY-NOTICES.txt'), notices);
const licences = [...new Set(entries.map(([, e]) => e.license))].sort();
console.log(`resources ready: ${monitor}, ${legal} (${entries.length} packages: ${licences.join(', ')})`);
