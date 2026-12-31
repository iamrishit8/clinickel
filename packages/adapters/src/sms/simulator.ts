import type { Sms, TextMessage } from './sms.ts';

/** Only this many are remembered. */
const KEPT = 50;

export interface SmsSimulator extends Sms {
  /** What would have reached phones, oldest first. Kept in memory only. */
  sent(): readonly TextMessage[];
  /** As when the internet is down. */
  setOffline(offline: boolean): void;
}

export function createSmsSimulator(): SmsSimulator {
  const messages: TextMessage[] = [];
  let offline = false;
  return {
    async send(message) {
      if (offline) throw new Error('No network');
      messages.push(message);
      if (messages.length > KEPT) messages.shift();
    },
    sent: () => [...messages],
    setOffline: (value) => {
      offline = value;
    },
  };
}
