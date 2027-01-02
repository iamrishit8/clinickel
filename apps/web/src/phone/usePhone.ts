/** The on-screen phone's conversation, asked of the clinic computer every moment or so. */
import type { SimChat, SimPhones } from '@clinickel/contracts';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, get, post } from '../auth/api.ts';

const EVERY_MS = 1500;
export const BASE = '/api/dev/whatsapp';

export type PhoneLink = 'connecting' | 'live' | 'unreachable' | 'absent';

export function usePhone(phone: string | undefined) {
  const [phones, setPhones] = useState<SimPhones>();
  const [shown, setShown] = useState<{ phone: string; chat: SimChat }>();
  const [link, setLink] = useState<PhoneLink>('connecting');
  // Counts actions, so the next answer is asked for at once after one.
  const [round, setRound] = useState(0);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function ask() {
      try {
        const list = await get<SimPhones>(`${BASE}/phones`);
        const chosen = phone ?? list.phones[0]?.phone;
        let chat: SimChat | undefined;
        if (chosen) {
          chat = await post<SimChat>(`${BASE}/chat`, { phone: chosen });
          // Looking at the conversation is reading it.
          const unread = chat.messages.some(
            (message) => message.from === 'clinic' && message.status === 'delivered',
          );
          if (unread && chat.phoneState === 'online' && document.visibilityState === 'visible') {
            chat = await post<SimChat>(`${BASE}/read`, { phone: chosen });
          }
        }
        if (stopped) return;
        setPhones(list);
        setShown(chosen && chat ? { phone: chosen, chat } : undefined);
        setLink('live');
      } catch (error) {
        if (stopped) return;
        setLink(error instanceof ApiError && error.code === 'not_found' ? 'absent' : 'unreachable');
      }
      // One at a time: a slow answer is not asked for again meanwhile.
      if (!stopped) timer = setTimeout(() => void ask(), EVERY_MS);
    }
    void ask();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [phone, round]);

  const refresh = useCallback(() => setRound((was) => was + 1), []);
  const current = phone ?? phones?.phones[0]?.phone;
  return {
    phones,
    current,
    // Never another number's conversation, even for a moment.
    chat: shown && shown.phone === current ? shown.chat : undefined,
    link,
    refresh,
  };
}
