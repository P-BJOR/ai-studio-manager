#!/usr/bin/env node
// Guided install / uninstall of the AI Studio Manager monitor plugin.
//
//   node tools/install-monitor.mjs status
//   node tools/install-monitor.mjs install   --yes
//   node tools/install-monitor.mjs uninstall --yes
//
// Rules (CLAUDE.md, ADR-001, acceptance A10):
//   - ~/.claude/settings.json is backed up before any change
//   - changes go through the official `claude plugin` CLI only
//   - uninstall restores the backup bytes only if nothing else changed meanwhile

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN = 'ai-studio-monitor';
const MARKETPLACE = 'ai-studio-manager';
const PLUGIN_ID = `${PLUGIN}@${MARKETPLACE}`;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
const SETTINGS = join(CLAUDE_DIR, 'settings.json');
const DATA_DIR = process.env.ASM_DATA_DIR || join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'AIStudioManager');
const BACKUP_DIR = join(DATA_DIR, 'backups');

const [cmd, ...flags] = process.argv.slice(2);
const yes = flags.includes('--yes');

function readSettings() {
  if (!existsSync(SETTINGS)) return { raw: null, json: {} };
  const raw = readFileSync(SETTINGS, 'utf8');
  return { raw, json: JSON.parse(raw) };
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical(value[k])]));
  }
  return value;
}
const same = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

function diffKeys(before, after, prefix = '') {
  const out = [];
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  for (const k of keys) {
    const a = before?.[k];
    const b = after?.[k];
    if (same(a, b)) continue;
    if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a)) out.push(...diffKeys(a, b, `${prefix}${k}.`));
    else out.push(`${prefix}${k}: ${a === undefined ? '(added)' : b === undefined ? '(removed)' : '(changed)'}`);
  }
  return out;
}

function claude(args) {
  console.log(`  > claude ${args.join(' ')}`);
  const r = spawnSync('claude', args, { encoding: 'utf8' });
  if (r.error) throw new Error(`could not run claude: ${r.error.message}`);
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  if (out) console.log(out.split('\n').map((l) => `    ${l}`).join('\n'));
  return r.status === 0;
}

function isInstalled(json) {
  return Boolean(json.enabledPlugins && Object.hasOwn(json.enabledPlugins, PLUGIN_ID));
}

function latestBackup() {
  if (!existsSync(BACKUP_DIR)) return null;
  const files = readdirSync(BACKUP_DIR).filter((f) => f.startsWith('install-') && f.endsWith('.json')).sort();
  if (files.length === 0) return null;
  return JSON.parse(readFileSync(join(BACKUP_DIR, files.at(-1)), 'utf8'));
}

function status() {
  const { json } = readSettings();
  console.log(`Settings file : ${SETTINGS}`);
  console.log(`Plugin        : ${PLUGIN_ID} ${isInstalled(json) ? `INSTALLED (enabled: ${json.enabledPlugins[PLUGIN_ID]})` : 'not installed'}`);
  console.log(`Marketplace   : ${REPO_ROOT}`);
  console.log(`Data dir      : ${DATA_DIR}`);
  console.log(`App running   : ${existsSync(join(DATA_DIR, 'runtime.json')) ? 'yes (runtime.json present)' : 'no (events are spooled)'}`);
  const last = latestBackup();
  console.log(`Last backup   : ${last ? last.backupPath : 'none'}`);
}

function install() {
  const before = readSettings();
  if (isInstalled(before.json)) {
    console.log(`${PLUGIN_ID} is already installed. Nothing to do.`);
    return;
  }
  console.log('This will:');
  console.log(`  1. back up ${SETTINGS} to ${BACKUP_DIR}`);
  console.log(`  2. add the local marketplace "${MARKETPLACE}" (${REPO_ROOT})`);
  console.log(`  3. install ${PLUGIN_ID} at user scope (async hooks only; no other settings change)`);
  console.log('Start a new Claude Code session afterwards for the hooks to take effect.');
  if (!yes) {
    console.log('\nRe-run with --yes to proceed.');
    return;
  }
  mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = join(BACKUP_DIR, `settings.${stamp}.json`);
  if (before.raw !== null) copyFileSync(SETTINGS, backupPath);
  writeFileSync(
    join(BACKUP_DIR, `install-${stamp}.json`),
    JSON.stringify({ stamp, settingsPath: SETTINGS, backupPath: before.raw !== null ? backupPath : null, existedBefore: before.raw !== null }, null, 2),
  );
  console.log(`Backup written: ${backupPath}`);

  if (!claude(['plugin', 'marketplace', 'add', REPO_ROOT])) throw new Error('marketplace add failed; settings backup kept');
  if (!claude(['plugin', 'install', PLUGIN_ID, '--scope', 'user'])) throw new Error('plugin install failed; settings backup kept');

  const after = readSettings();
  const changes = diffKeys(before.json, after.json);
  console.log('\nSettings changes:');
  for (const c of changes) console.log(`  ${c}`);
  const unexpected = changes.filter((c) => !c.startsWith('enabledPlugins.') && !c.startsWith('extraKnownMarketplaces.'));
  if (unexpected.length > 0) console.log(`\nWARNING: unexpected changes outside plugin keys: ${unexpected.join(', ')}`);
  console.log('\nDone. Open a new Claude Code session; its activity will appear in AI Studio Manager.');
}

function uninstall() {
  const current = readSettings();
  console.log('This will:');
  console.log(`  1. uninstall ${PLUGIN_ID}`);
  console.log(`  2. remove the marketplace "${MARKETPLACE}"`);
  console.log('  3. compare settings.json with the pre-install backup and restore it byte-for-byte if nothing else changed');
  if (!yes) {
    console.log('\nRe-run with --yes to proceed.');
    return;
  }
  if (isInstalled(current.json)) claude(['plugin', 'uninstall', PLUGIN_ID, '--scope', 'user']);
  claude(['plugin', 'marketplace', 'remove', MARKETPLACE]);

  const last = latestBackup();
  if (!last || !last.backupPath || !existsSync(last.backupPath)) {
    console.log('No pre-install backup found; settings left as the claude CLI wrote them.');
    return;
  }
  const backupRaw = readFileSync(last.backupPath, 'utf8');
  const after = readSettings();
  if (after.raw === backupRaw) {
    console.log('settings.json is byte-identical to the pre-install backup.');
  } else if (same(JSON.parse(backupRaw), after.json)) {
    writeFileSync(SETTINGS, backupRaw);
    console.log('Only formatting differed; restored the original bytes from the backup.');
  } else {
    console.log('settings.json differs from the backup in content (changed by you or Claude Code since install):');
    for (const c of diffKeys(JSON.parse(backupRaw), after.json)) console.log(`  ${c}`);
    console.log(`Left unchanged. Backup kept at ${last.backupPath}`);
  }
}

try {
  if (cmd === 'status') status();
  else if (cmd === 'install') install();
  else if (cmd === 'uninstall') uninstall();
  else {
    console.log('Usage: node tools/install-monitor.mjs <status|install|uninstall> [--yes]');
    process.exitCode = 2;
  }
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exitCode = 1;
}
