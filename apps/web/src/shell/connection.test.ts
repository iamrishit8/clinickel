import { describe, expect, it } from 'vitest';
import { checkConnection } from './connection.ts';

const answering = (body: string, status = 200) =>
  (() => Promise.resolve(new Response(body, { status }))) as typeof fetch;
const network = () => true;

describe('checkConnection', () => {
  it('is connected when the server says it is ready', async () => {
    const report = JSON.stringify({ status: 'ok', mode: 'hub' });
    expect(await checkConnection(answering(report), network)).toEqual({
      status: 'connected',
      mode: 'hub',
    });
  });

  it('says faulty when the server answers that something failed', async () => {
    const report = JSON.stringify({ status: 'failed', mode: 'cloud' });
    expect(await checkConnection(answering(report, 503), network)).toEqual({
      status: 'faulty',
      mode: 'cloud',
    });
  });

  it('does not take some other answer, such as a Wi-Fi sign-in page, for the server', async () => {
    for (const body of ['<html>Sign in</html>', '{}', 'null']) {
      expect(await checkConnection(answering(body), network)).toEqual({
        status: 'unreachable',
        network: true,
      });
    }
  });

  it('tells no network apart from no answer', async () => {
    const refused = (() => Promise.reject(new TypeError('failed'))) as typeof fetch;
    expect(await checkConnection(refused, () => false)).toEqual({
      status: 'unreachable',
      network: false,
    });
  });
});
