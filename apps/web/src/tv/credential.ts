/**
 * What makes this device a waiting-room screen. It can read one branch's board and nothing else,
 * and holds no name or record, so it is kept where it lasts through a restart.
 */
const KEY = 'clinickel.screen';

export interface ScreenCredential {
  clinicId: string;
  screenId: string;
  secret: string;
}

const hex = (bytes: Uint8Array) =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

export async function newSecret() {
  const secret = hex(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return { secret, secretHash: hex(new Uint8Array(hash)) };
}

export function readCredential(): ScreenCredential | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as ScreenCredential | null;
  } catch {
    return null;
  }
}

/** Throws where the browser refuses to keep it: a screen that forgets is not set up. */
export function saveCredential(credential: ScreenCredential) {
  localStorage.setItem(KEY, JSON.stringify(credential));
}

export function forgetCredential() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Refused: it was never kept.
  }
}
