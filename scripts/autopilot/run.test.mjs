// Drives the real runner against a fake CLI and a local bare remote.
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';

const dirs = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

// First call reports a usage limit that resets at once. The next marks its package done without
// committing, later ones complete theirs, and a repair session makes verification pass.
const FAKE_CLI = `#!/usr/bin/env node
const fs = require('fs'), { execSync } = require('child_process');
if (!fs.existsSync('.autopilot/limited')) {
  fs.writeFileSync('.autopilot/limited', '');
  console.log(JSON.stringify({ type: 'result', is_error: true, result: 'usage limit reached' }));
  process.exit(1);
}
if (process.argv[3].includes('not ready to be pushed')) {
  fs.writeFileSync('.autopilot/repaired', '');
  console.log(JSON.stringify({ type: 'result', is_error: false }));
  process.exit(0);
}
const id = /\\*\\*(\\S+) /.exec(process.argv[3])[1];
const s = fs.readFileSync('docs/STATUS.md', 'utf8').replace('[ ] ' + id + ' ', '[x] ' + id + ' ');
fs.writeFileSync('docs/STATUS.md', s);
if (!fs.existsSync('.autopilot/forgot')) {
  fs.writeFileSync('.autopilot/forgot', '');
  console.log(JSON.stringify({ type: 'result', is_error: false }));
  process.exit(0);
}
execSync('git commit -qam "chore: ' + id + '"');
console.log(JSON.stringify({ type: 'result', is_error: false }));
`;

it('waits out a limit, completes packages in separate sessions, repairs a failing phase and pushes it', () => {
  const base = mkdtempSync(join(tmpdir(), 'autopilot-'));
  dirs.push(base);
  const repo = join(base, 'repo');
  const remote = join(base, 'remote.git');
  const git = (...args) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe' });
  execFileSync('git', ['init', '-q', '--bare', remote]);
  mkdirSync(join(repo, 'docs'), { recursive: true });
  cpSync(join(process.cwd(), 'scripts'), join(repo, 'scripts'), { recursive: true });
  writeFileSync(join(repo, '.gitignore'), '.autopilot/\n');
  writeFileSync(join(repo, 'docs/STATUS.md'), '- [ ] 0.1 First\n- [ ] 0.2 Second\n');
  writeFileSync(join(base, 'claude'), FAKE_CLI);
  chmodSync(join(base, 'claude'), 0o755);
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  git('remote', 'add', 'origin', remote);
  git('add', '-A');
  git('commit', '-qm', 'chore: init');

  // The limit path waits 15 minutes by default, so shorten it through the test hook.
  const out = execFileSync('node', ['scripts/autopilot/run.mjs'], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      CLAUDE_BIN: join(base, 'claude'),
      AUTOPILOT_VERIFY: 'test -f .autopilot/repaired',
      AUTOPILOT_MIN_FREE_GB: '0',
      AUTOPILOT_MAX_WAIT_MS: '50',
    },
  });

  expect(out).toContain('0.1: limit');
  expect(out).toContain('0.1: not finished');
  expect(out).toContain('Starting a repair session');
  expect(out).toContain('Phase 0: pushed');
  expect(readFileSync(join(repo, 'docs/STATUS.md'), 'utf8')).not.toContain('[ ]');
  expect(execFileSync('git', ['tag'], { cwd: remote, encoding: 'utf8' })).toContain('phase-0');
  // The hook that protects the published history.
  cpSync(join(process.cwd(), '.githooks/pre-push'), join(repo, '.git/hooks/pre-push'));
  git('commit', '-q', '--allow-empty', '-m', 'chore: more');
  git('push', '-q', 'origin', 'main');
  git('reset', '-q', '--hard', 'HEAD~1');
  expect(() => git('push', '-q', '--force', 'origin', 'main')).toThrow(/Push rejected/);
  expect(() => git('push', '-q', 'origin', ':main')).toThrow(/Push rejected/);
}, 30_000);
