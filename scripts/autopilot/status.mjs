// docs/STATUS.md is the single source of truth for progress. This module reads and edits it.

export const MARKS = { ' ': 'pending', '~': 'active', x: 'done', '!': 'blocked' };
const LINE = /^- \[([ x~!])\] (\d+)\.(\d+[a-z]?|R) (.+)$/;

/** Phases up to this number are foundations: a blocker there stops the whole run. */
export const LAST_CRITICAL_PHASE = 3;

export function parseStatus(text) {
  return text.split('\n').flatMap((line) => {
    const m = LINE.exec(line);
    if (!m) return [];
    const [, mark, phase, part, title] = m;
    return [{ id: `${phase}.${part}`, phase: Number(phase), title, state: MARKS[mark] }];
  });
}

/** Decides what the runner does next. */
export function nextAction(packages, pushedPhases) {
  const phases = [...new Set(packages.map((p) => p.phase))].sort((a, b) => a - b);
  for (const phase of phases) {
    const inPhase = packages.filter((p) => p.phase === phase);
    const blocked = inPhase.find((p) => p.state === 'blocked');
    if (blocked) {
      if (phase <= LAST_CRITICAL_PHASE) return { type: 'halt', blocked };
      continue;
    }
    const open = inPhase.find((p) => p.state !== 'done');
    if (open) return { type: 'build', pkg: open };
    if (!pushedPhases.has(phase)) return { type: 'push', phase };
  }
  return { type: 'finished', blocked: packages.filter((p) => p.state === 'blocked') };
}

export function setState(text, id, state) {
  const mark = Object.keys(MARKS).find((k) => MARKS[k] === state);
  const escaped = id.replace('.', '\\.');
  return text.replace(new RegExp(`^- \\[[ x~!]\\] (${escaped}) `, 'm'), `- [${mark}] $1 `);
}
