/** When a branch is open. A day may have several stretches, such as morning and evening. */
import { AppError } from '../errors.ts';

export interface OpeningPeriod {
  /** 1 is Monday, 7 is Sunday. */
  day: number;
  /** `HH:MM`, in the clinic's own time. */
  opens: string;
  closes: string;
}

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export type PeriodProblem = 'order' | 'overlap';

/** What is wrong with each period, by its place in the list. Touching periods do not overlap. */
export function periodProblems(periods: readonly OpeningPeriod[]): Map<number, PeriodProblem> {
  const problems = new Map<number, PeriodProblem>();
  periods.forEach((period, index) => {
    if (period.closes <= period.opens) problems.set(index, 'order');
    else if (
      periods.some(
        (other, at) =>
          at !== index &&
          other.day === period.day &&
          other.closes > other.opens &&
          period.opens < other.closes &&
          other.opens < period.closes,
      )
    ) {
      problems.set(index, 'overlap');
    }
  });
  return problems;
}

export function checkOpeningHours(periods: readonly OpeningPeriod[]): void {
  const messages = {
    order: 'Closing time must be after opening time.',
    overlap: 'Two opening periods overlap.',
  };
  const issues = [...periodProblems(periods)].map(([index, problem]) => ({
    path: `periods.${index}`,
    message: messages[problem],
  }));
  if (issues.length > 0) {
    throw new AppError('validation_failed', 'Check the opening hours.', { issues });
  }
}
