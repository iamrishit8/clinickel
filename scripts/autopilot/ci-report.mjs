// Turns the GitHub runs of the test queue into a note for the next session.

/** `runs` as `gh run list` returns them, newest first. Null when there is nothing to fix. */
export function failureNote(runs) {
  const latest = runs.find((run) => ['success', 'failure', 'timed_out'].includes(run.conclusion));
  if (!latest || latest.conclusion === 'success') return null;
  return [
    `# The test queue failed on commit ${latest.headSha.slice(0, 7)}`,
    '',
    'Fix this before your package, unless a later commit has already fixed it.',
    `Read the failure with: gh run view ${latest.databaseId} --log-failed`,
    '',
  ].join('\n');
}
