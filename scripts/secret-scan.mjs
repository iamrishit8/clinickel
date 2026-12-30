#!/usr/bin/env node
// Blocks secrets from entering this public repository.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const PATTERNS = [
  ['Anthropic key', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI-style key', /\bsk-[A-Za-z0-9]{32,}\b/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Meta access token', /\bEAA[A-Za-z0-9]{40,}\b/],
  ['Razorpay live key', /\brzp_live_[A-Za-z0-9]{10,}\b/],
  ['Private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

export function findSecrets(text) {
  return PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name);
}

function main() {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  const files = git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z')
    .split('\0')
    .filter(Boolean);
  let failed = false;
  for (const file of files) {
    const isEnvFile = /(^|\/)\.env(\..+)?$/.test(file) && !file.endsWith('.env.example');
    const found = isEnvFile ? ['environment file'] : findSecrets(git('show', `:${file}`));
    for (const name of found) console.error(`Secret scan: ${name} in ${file}`);
    failed ||= found.length > 0;
  }
  process.exit(failed ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
