import { spawn } from 'node:child_process';
import { expect, it } from 'vitest';
import { killTree } from './session.mjs';

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

it('kills grandchildren that run in their own process group', async () => {
  const script = `const c = require('child_process').spawn('sleep', ['30'], { detached: true });
    console.log(c.pid); setInterval(() => {}, 1000);`;
  const child = spawn(process.execPath, ['-e', script]);
  const grandchild = await new Promise((r) => child.stdout.once('data', (d) => r(Number(d))));
  const closed = new Promise((r) => child.once('close', r));
  killTree(child.pid, 200);
  await closed;
  await expect.poll(() => alive(grandchild)).toBe(false);
});
