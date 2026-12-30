import { redactFields, scrubText } from './redact.ts';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;
export type LogLevel = keyof typeof LEVELS;

type Fields = Record<string, unknown>;

/** `event` is a fixed phrase written by a developer; anything variable goes in `fields`. */
export type Logger = Record<LogLevel, (event: string, fields?: Fields) => void>;

/** One JSON object per line. Every field passes through redaction. */
export function createLogger(
  minimum: LogLevel,
  write: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
): Logger {
  const at =
    (level: LogLevel) =>
    (event: string, fields: Fields = {}) => {
      if (LEVELS[level] < LEVELS[minimum]) return;
      write(
        JSON.stringify({
          ...redactFields(fields),
          time: new Date().toISOString(),
          level,
          event: scrubText(event),
        }),
      );
    };
  return { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') };
}
