/**
 * One question, answered by the hub and kept only in memory. With the hub out of
 * reach, what is on screen stays and says it is not fresh.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, post } from '../auth/api.ts';

export type Problem = 'unreachable' | 'refused' | 'failed';

interface State<Answer> {
  /** The question that `answer` belongs to. */
  asked: string | undefined;
  answer: Answer | undefined;
  problem: Problem | undefined;
}

const problemOf = (thrown: unknown): Problem => {
  const code = thrown instanceof ApiError ? thrown.code : 'internal';
  if (code === 'unreachable') return 'unreachable';
  return code === 'forbidden' || code === 'unauthenticated' ? 'refused' : 'failed';
};

/**
 * Nothing is asked while `body` is undefined. `send` must stay the same function between renders;
 * pass `get` for a read that takes no question.
 */
export function useAnswer<Answer>(
  path: string,
  body: object | undefined,
  send: (path: string, body: unknown) => Promise<Answer> = post<Answer>,
) {
  const question = body && JSON.stringify(body);
  const [state, setState] = useState<State<Answer>>({
    asked: undefined,
    answer: undefined,
    problem: undefined,
  });
  // Only the latest request may answer.
  const latest = useRef(0);

  const ask = useCallback(async () => {
    const mine = ++latest.current;
    if (question === undefined) return;
    setState((now) => ({ ...now, problem: undefined }));
    try {
      const answer = await send(path, JSON.parse(question));
      if (mine === latest.current) setState({ asked: question, answer, problem: undefined });
    } catch (thrown) {
      if (mine !== latest.current) return;
      const problem = problemOf(thrown);
      // A refusal takes what was shown off the screen, and so does a new question.
      setState((now) => ({
        asked: question,
        answer: problem !== 'refused' && now.asked === question ? now.answer : undefined,
        problem,
      }));
    }
  }, [path, question, send]);

  useEffect(() => void ask(), [ask]);

  const refresh = useCallback(() => void ask(), [ask]);

  const current = question !== undefined && state.asked === question;
  return {
    answer: current ? state.answer : undefined,
    problem: current ? state.problem : undefined,
    refresh,
  };
}
