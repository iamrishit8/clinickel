import { expect, it } from 'vitest';
import { sessionUsage } from './usage.mjs';

const event = (utilization, resetsAt) =>
  JSON.stringify({
    type: 'rate_limit_event',
    rate_limit_info: { unifiedWindows: { five_hour: { utilization, resetsAt } } },
  });

it('reports the highest use of the current window and ignores expired ones', () => {
  const output = [event(0.97, 100), event(0.4, 5000), event(0.91, 5000), '{"rate_limit'].join('\n');
  expect(sessionUsage(output, 1_000_000)).toBe(0.91);
  expect(sessionUsage(output, 10_000_000)).toBe(0);
});
