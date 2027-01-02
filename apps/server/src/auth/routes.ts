/** Sign-in over HTTP. Sessions travel in cookies that scripts cannot read. */
import {
  endSessionInput,
  pinSignInInput,
  requestCodeInput,
  secondFactorInput,
  setPinInput,
  verifyCodeInput,
} from '@clinickel/contracts';
import { AppError } from '@clinickel/core';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv } from '../app.ts';
import { isEncrypted } from '../hub/access.ts';
import { jsonBody } from '../http.ts';
import { parseInput } from '../validate.ts';
import type { Auth, Current, DeviceKey } from './service.ts';

export const SESSION_COOKIE = 'clinickel_session';
export const DEVICE_COOKIE = 'clinickel_device';

const DAY_S = 86_400;

function readDevice(c: Context): DeviceKey | undefined {
  const [secret, clinics] = getCookie(c, DEVICE_COOKIE)?.split('.') ?? [];
  if (!secret || !clinics) return undefined;
  const clinicIds = clinics.split('_').filter((id) => /^[0-9a-f-]{36}$/.test(id));
  return clinicIds.length > 0 ? { secret, clinicIds } : undefined;
}

export async function requireSession(c: Context, auth: Auth, inUse = true): Promise<Current> {
  const current = await auth.current(getCookie(c, SESSION_COOKIE), inUse);
  if (!current) throw new AppError('unauthenticated', 'Please sign in.');
  return current;
}

/** `Windows`, `Android` and so on, enough to tell a clinic's devices apart. */
export function deviceName(userAgent: string): string {
  const system = ['Android', 'iPhone', 'iPad', 'Windows', 'Mac OS', 'Linux'].find((name) =>
    userAgent.includes(name),
  );
  const browser = ['Edg', 'Firefox', 'Chrome', 'Safari'].find((name) => userAgent.includes(name));
  const named = browser === 'Edg' ? 'Edge' : browser;
  return [named, system === 'Mac OS' ? 'Mac' : system].filter(Boolean).join(' · ') || 'Unknown';
}

export function authRoutes(auth: Auth, alwaysSecure: boolean) {
  // The cloud sits behind a proxy, so it is told. The hub sees its own connection: `localhost`
  // on the hub computer is plain HTTP, every other device is on HTTPS.
  const options = (c: Context) =>
    ({
      path: '/api',
      httpOnly: true,
      sameSite: 'Strict',
      secure: alwaysSecure || isEncrypted(c),
    }) as const;
  const keepSession = (c: Context, token: string) =>
    setCookie(c, SESSION_COOKIE, token, { ...options(c), maxAge: 30 * DAY_S });
  const keepDevice = (c: Context, { secret, clinicIds }: DeviceKey) =>
    setCookie(c, DEVICE_COOKIE, `${secret}.${clinicIds.join('_')}`, {
      ...options(c),
      maxAge: 400 * DAY_S,
    });

  return new Hono<AppEnv>()
    .get('/session', async (c) =>
      c.json(await auth.state(getCookie(c, SESSION_COOKIE), readDevice(c))),
    )
    .post('/code', async (c) => {
      const { phone } = parseInput(requestCodeInput, await jsonBody(c));
      return c.json(await auth.requestCode(phone));
    })
    .post('/verify', async (c) => {
      const input = parseInput(verifyCodeInput, await jsonBody(c));
      const name = deviceName(c.req.header('user-agent') ?? '');
      const { result, signedIn } = await auth.verifyCode(input, readDevice(c), name);
      if (signedIn) {
        keepSession(c, signedIn.token);
        keepDevice(c, signedIn.device);
      }
      return c.json(result);
    })
    .post('/pin', async (c) => {
      const input = parseInput(pinSignInInput, await jsonBody(c));
      const { result, token } = await auth.signInWithPin(input, readDevice(c));
      if (token) keepSession(c, token);
      return c.json(result);
    })
    .post('/set-pin', async (c) => {
      const current = await requireSession(c, auth);
      const { pin } = parseInput(setPinInput, await jsonBody(c));
      return c.json(await auth.setPin(current, pin));
    })
    .post('/second-factor/set-up', async (c) => {
      const current = await requireSession(c, auth);
      await jsonBody(c);
      return c.json(await auth.setUpSecondFactor(current));
    })
    .post('/second-factor/enter', async (c) => {
      const current = await requireSession(c, auth);
      const { code } = parseInput(secondFactorInput, await jsonBody(c));
      return c.json(await auth.enterSecondFactor(current, code));
    })
    .post('/end', async (c) => {
      const { forget } = parseInput(endSessionInput, await jsonBody(c));
      // Signing out twice, or after being signed out remotely, is not an error.
      const current = await auth.current(getCookie(c, SESSION_COOKIE));
      if (current) await auth.end(current, forget);
      deleteCookie(c, SESSION_COOKIE, options(c));
      return c.json({ status: 'ended' });
    });
}
