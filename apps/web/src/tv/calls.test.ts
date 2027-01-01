import type { Board, BoardCall } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import { newCalls, voiceFor } from './calls.ts';

const call = (id: string, at: string): BoardCall => ({
  id,
  at,
  number: 1,
  name: null,
  to: 'doctor',
  doctorName: 'Dr. A',
  staffId: 'd',
});

const board = (...calls: BoardCall[]): Board => ({
  clinicName: 'Clinic',
  branchName: 'Main',
  date: '2027-01-04',
  now: '2027-01-04T04:00:00.000Z',
  languages: 'en',
  doctors: [],
  calls,
});

const before = call('a', '2027-01-04T03:59:00.000Z');
const after = call('b', '2027-01-04T03:59:50.000Z');
/** Made while the screen could not hear of it, long ago. */
const old = call('c', '2027-01-04T03:50:00.000Z');

describe('calls to be spoken', () => {
  it('says nothing of what was called before the screen opened', () => {
    expect(newCalls(board(before), null).fresh).toEqual([]);
  });

  it('speaks each new call once', () => {
    const { heard } = newCalls(board(before), null);
    expect(newCalls(board(before, after), heard).fresh).toEqual([after]);
    expect(newCalls(board(before, after), heard).fresh).toEqual([]);
  });

  it('does not recite old calls after an outage', () => {
    const { heard } = newCalls(board(), null);
    expect(newCalls(board(old, after), heard).fresh).toEqual([after]);
  });
});

describe('the voice', () => {
  const voice = (lang: string, localService: boolean) => ({ lang, localService });

  it('is one on the device, then one with an Indian accent', () => {
    const local = voice('en-US', true);
    const indian = voice('en_IN', true);
    const remote = voice('en-IN', false);
    expect(voiceFor([remote, local], 'en')).toBe(local);
    expect(voiceFor([remote, local, indian], 'en')).toBe(indian);
    expect(voiceFor([remote], 'en')).toBe(remote);
  });

  it('is never one of another language', () => {
    expect(voiceFor([voice('en-IN', true)], 'hi')).toBeNull();
  });
});
