// Writes SHA256SUMS.txt next to the installer, to publish with a release so downloads can be checked.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = join(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(desktop, 'package.json'), 'utf8'));
const name = `AI-Studio-Manager-Setup-${version}.exe`;
const hash = createHash('sha256').update(readFileSync(join(desktop, 'dist', name))).digest('hex');
writeFileSync(join(desktop, 'dist', 'SHA256SUMS.txt'), `${hash}  ${name}\n`);
console.log(`SHA-256 ${hash}  ${name}`);
