import { newId, type InkStroke } from '@clinickel/core';
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiError } from '../auth/api.ts';
import { draftId } from './drafts.ts';
import { ink } from './ink.ts';
import { createStore, type Store } from './store.ts';

const owner = { clinicId: 'c', staffId: 's', roles: ['doctor' as const], fullName: 'Dr Demo' };
const visit = { patientId: 'p', patientName: 'Demo Patient', date: '2027-01-02' };
const id = draftId(owner, visit.patientId, visit.date);
const stroke = (name: string): InkStroke => ({ id: name, points: [1, 2, 3] });
const [a, b, c] = [stroke('a'), stroke('b'), stroke('c')];

const stores: Store[] = [];
const store = () => {
  const made = createStore(newId());
  stores.push(made);
  return made;
};
afterEach(() => Promise.all(stores.splice(0).map((one) => one.db.delete())));

function hub(...answers: ('ok' | 'unreachable')[]) {
  const asked: unknown[] = [];
  const send = (_path: string, body: unknown) => {
    asked.push(body);
    const answer = answers.shift() ?? 'ok';
    return answer === 'ok' ? Promise.resolve({}) : Promise.reject(new ApiError(answer));
  };
  return { asked, send };
}

describe('handwriting on the device', () => {
  it('waits while the hub is away, then sends only what changed', async () => {
    const kept = store();
    const { asked, send } = hub('unreachable');
    await ink.type(kept, owner, visit, [a], [a, b]);
    await ink.send(kept, owner, id, send, newId);
    expect(await kept.db.ink.get(id)).toMatchObject({ unreached: true });
    // Drawn and rubbed out while the first request may be on its way.
    await ink.type(kept, owner, visit, [a, b], [b, c]);
    await ink.send(kept, owner, id, send, newId);
    await ink.send(kept, owner, id, send, newId);
    const about = { patientId: 'p', date: '2027-01-02' };
    expect(asked).toEqual([
      { ...about, added: [b], erased: [] },
      { ...about, added: [b], erased: [] },
      { ...about, added: [c], erased: ['a'] },
    ]);
    expect(await kept.db.ink.count()).toBe(0);
  });

  it('is put together with what was written elsewhere, without a choice to make', async () => {
    const kept = store();
    // Drawn with the hub away, so nothing of it had been seen.
    await ink.type(kept, owner, visit, [], [b]);
    expect(await ink.refresh(kept, id, [a])).toEqual([a, b]);
    const { asked, send } = hub();
    await ink.send(kept, owner, id, send, newId);
    expect(asked).toMatchObject([{ added: [b], erased: [] }]);
  });
});
