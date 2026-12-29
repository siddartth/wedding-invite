#!/usr/bin/env node
// Checks config.json and explains any problems in plain language.
// Usage: node scripts/validate.mjs [path/to/config.json]
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { loadConfig, ROOT_DIR } from '../src/lib/config.mjs';

const configPath = path.resolve(process.argv[2] ?? path.join(ROOT_DIR, 'config.json'));
const fileLabel = path.relative(process.cwd(), configPath) || 'config.json';
const { ok, errors, warnings } = loadConfig({ configPath });
const inActions = process.env.GITHUB_ACTIONS === 'true';

const describe = (p) => {
  const where = [p.line ? `line ${p.line}` : null, p.column ? `column ${p.column}` : null, p.path].filter(Boolean).join(', ');
  return where ? `${where}: ${p.message}` : p.message;
};

// GitHub annotations must be a single line; %, \r and \n need escaping.
const escapeData = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProp = (s) => escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

function annotate(kind, p) {
  const props = [`file=${escapeProp(fileLabel)}`];
  if (p.line) props.push(`line=${p.line}`);
  if (p.column) props.push(`col=${p.column}`);
  props.push(`title=${escapeProp(kind === 'error' ? 'config.json problem' : 'config.json note')}`);
  console.log(`::${kind} ${props.join(',')}::${escapeData(describe(p))}`);
}

if (errors.length > 0) {
  console.error(`\n✖ ${fileLabel} has ${errors.length} problem${errors.length === 1 ? '' : 's'} to fix:\n`);
  errors.forEach((e, i) => console.error(`  ${i + 1}. ${describe(e)}`));
  console.error('\nThe website was NOT updated. The previous version stays online until this is fixed.\n');
} else {
  console.log(`\n✔ ${fileLabel} looks good.`);
}

if (warnings.length > 0) {
  console.log(`\n⚠ ${warnings.length} note${warnings.length === 1 ? '' : 's'} (these do not block publishing):\n`);
  warnings.forEach((w, i) => console.log(`  ${i + 1}. ${describe(w)}`));
}
console.log('');

if (inActions) {
  errors.forEach((e) => annotate('error', e));
  warnings.forEach((w) => annotate('warning', w));
}

if (process.env.GITHUB_STEP_SUMMARY) {
  const md = (s) => s.replace(/\|/g, '\\|').replace(/</g, '&lt;');
  const lines = [];
  if (ok) {
    lines.push('## ✅ config.json is valid', '', 'The website will be published with these settings.');
  } else {
    lines.push(
      '## ❌ config.json has problems',
      '',
      '**The website was not updated** — the previous version is still online. Fix the items below in `config.json` and commit again.',
      '',
      '| # | Line | Where | Problem |',
      '|---|---|---|---|',
      ...errors.map((e, i) => `| ${i + 1} | ${e.line ?? ''} | ${md(e.path ?? '')} | ${md(e.message)} |`),
    );
  }
  if (warnings.length > 0) {
    lines.push(
      '',
      '### Notes (not blocking)',
      '',
      '| Line | Where | Note |',
      '|---|---|---|',
      ...warnings.map((w) => `| ${w.line ?? ''} | ${md(w.path ?? '')} | ${md(w.message)} |`),
    );
  }
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
}

process.exit(ok ? 0 : 1);
