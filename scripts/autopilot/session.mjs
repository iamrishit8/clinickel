// Runs one fresh Claude Code session and captures its output.
import { execFileSync, spawn } from 'node:child_process';
import { createWriteStream, existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** `claude` is often not on PATH when installed only as the editor extension. */
export function findClaude(env = process.env) {
  if (env.CLAUDE_BIN) return env.CLAUDE_BIN;
  try {
    return execFileSync('/bin/sh', ['-c', 'command -v claude'], { encoding: 'utf8' }).trim();
  } catch {
    const root = join(homedir(), '.vscode/extensions');
    const found = (existsSync(root) ? readdirSync(root) : [])
      .filter((d) => d.startsWith('anthropic.claude-code-'))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .map((d) => join(root, d, 'resources/native-binary/claude'))
      .filter(existsSync);
    if (!found.length) throw new Error('Claude Code CLI not found. Set CLAUDE_BIN.');
    return found.at(-1);
  }
}

export function sessionArgs(prompt, model) {
  return [
    '-p',
    prompt,
    '--model',
    model,
    '--permission-mode',
    'auto',
    '--output-format',
    'stream-json',
    '--verbose',
    // Project settings only, and no MCP servers: an unattended session must not reach
    // the owner's mail, calendar or other connected accounts.
    '--setting-sources',
    'project,local',
    '--strict-mcp-config',
  ];
}

export function childEnv(env = process.env) {
  return Object.fromEntries(
    Object.entries(env).filter(([k]) => k !== 'CLAUDECODE' && !k.startsWith('CLAUDE_CODE_')),
  );
}

/** A process and all its descendants. Tool commands get their own process groups. */
function processTree(pid) {
  let children = [];
  try {
    children = execFileSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' }).split('\n');
  } catch {
    // pgrep exits non-zero when there are no children
  }
  return [pid, ...children.filter(Boolean).flatMap((child) => processTree(Number(child)))];
}

/** Synchronous, so it also works while the runner itself is being stopped. */
export function killTree(pid, graceMs = 3000) {
  const pids = processTree(pid);
  const signal = (name) =>
    pids.forEach((p) => {
      try {
        process.kill(p, name);
      } catch {
        // already gone
      }
    });
  signal('SIGTERM');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, graceMs);
  signal('SIGKILL');
}

export function runSession({ bin, args, cwd, logFile, timeoutMs }) {
  return new Promise((resolve) => {
    const log = createWriteStream(logFile);
    let output = '';
    const child = spawn(bin, args, {
      cwd,
      env: childEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    const killGroup = () => {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // already gone
      }
    };
    const abort = () => {
      killTree(child.pid);
      process.exit(130);
    };
    const signals = ['SIGTERM', 'SIGINT', 'SIGHUP'];
    signals.forEach((name) => process.once(name, abort));
    const timer = setTimeout(() => killTree(child.pid), timeoutMs);
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk) => {
        log.write(chunk);
        output += chunk;
      });
    }
    const finish = (exitCode) => {
      clearTimeout(timer);
      signals.forEach((name) => process.off(name, abort));
      killGroup(); // no dev servers left running after a session
      log.end();
      resolve({ output, exitCode });
    };
    child.on('error', (error) => {
      output += `\n${error.message}`;
      finish(1);
    });
    child.on('close', (code) => finish(code ?? 1));
  });
}
