// Reads how much of the five-hour session limit has been used, from session transcripts.

/** Highest utilisation (0 to 1) reported for a window that has not reset yet. */
export function sessionUsage(output, now = Date.now()) {
  let highest = 0;
  for (const line of output.split('\n')) {
    if (!line.includes('"rate_limit_event"')) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue; // a line still being written
    }
    const window = event.rate_limit_info?.unifiedWindows?.five_hour;
    if (event.type !== 'rate_limit_event' || !window || window.resetsAt * 1000 <= now) continue;
    highest = Math.max(highest, window.utilization);
  }
  return highest;
}
