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
    const timer = setTimeout(killGroup, timeoutMs);
    // The session has its own process group, so it would outlive a runner that is interrupted.
    const interrupted = () => {
      killGroup();
      process.exit(130);
    };
    process.once('SIGINT', interrupted);
    process.once('SIGTERM', interrupted);
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk) => {
        log.write(chunk);
        output += chunk;
      });
    }
    const finish = (exitCode) => {
      clearTimeout(timer);
      process.off('SIGINT', interrupted);
      process.off('SIGTERM', interrupted);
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
