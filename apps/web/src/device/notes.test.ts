import { emptyNote, newId } from '@clinickel/core';
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiError } from '../auth/api.ts';
import { draftId as noteId } from './drafts.ts';
import { notes } from './notes.ts';
import { createStore, type Store } from './store.ts';

const owner = { clinicId: 'c', staffId: 's', roles: ['doctor' as const], fullName: 'Dr Demo' };
const visit = { patientId: 'p', patientName: 'Demo Patient', date: '2027-01-01' };
const id = noteId(owner, visit.patientId, visit.date);
const note = (parts: Partial<ReturnType<typeof emptyNote>>) => ({ ...emptyNote(), ...parts });

const stores: Store[] = [];
const store = () => {
  const made = createStore(newId());
  stores.push(made);
  return made;
};
afterEach(() => Promise.all(stores.splice(0).map((one) => one.db.delete())));

const type = (to: Store, before: string, after: string) =>
  notes.type(to, owner, visit, note({ plan: before }), note({ plan: after }));

/** A hub that answers as it is told to, and remembers what it was asked. */
function hub(...answers: ('ok' | 'unreachable' | 'conflict')[]) {
  const asked: { body: unknown; key: string }[] = [];
  const send = (_path: string, body: unknown, key: string) => {
    asked.push({ body, key });
    const answer = answers.shift() ?? 'ok';
    return answer === 'ok' ? Promise.resolve({}) : Promise.reject(new ApiError(answer));
  };
  return { asked, send };
}

describe('visit notes on the device', () => {
  it('sends what was typed and keeps no copy once the hub has it', async () => {
    const kept = store();
    const { asked, send } = hub();
    await type(kept, '', 'R');
    await type(kept, 'R', 'Rest');
    await notes.sendAll(kept, owner, send, newId);
    expect(asked.map((one) => one.body)).toEqual([
      { patientId: 'p', date: '2027-01-01', seen: note({}), note: note({ plan: 'Rest' }) },
    ]);
    expect(await kept.db.notes.count()).toBe(0);
  });

  it('repeats an unanswered request exactly, then sends what came after', async () => {
    const kept = store();
    const { asked, send } = hub('unreachable');
    await type(kept, '', 'Rest');
    await notes.send(kept, owner, id, send, newId);
    expect(await kept.db.notes.get(id)).toMatchObject({ unreached: true });
    await type(kept, 'Rest', 'Rest, fluids');
    await notes.send(kept, owner, id, send, newId);
    await notes.send(kept, owner, id, send, newId);
    expect(asked[1]).toEqual(asked[0]);
    expect(asked[2]?.key).not.toBe(asked[0]?.key);
    expect(asked[2]?.body).toMatchObject({
      seen: note({ plan: 'Rest' }),
      note: note({ plan: 'Rest, fluids' }),
    });
    expect(await kept.db.notes.count()).toBe(0);
  });

  it('holds a refused note until the doctor chooses, and loses neither side', async () => {
    const kept = store();
    const { asked, send } = hub('conflict');
    await type(kept, '', 'Rest');
    await notes.send(kept, owner, id, send, newId);
    await notes.send(kept, owner, id, send, newId);
    expect(asked).toHaveLength(1);
    expect(await kept.db.notes.get(id)).toMatchObject({ status: 'refused', code: 'conflict' });

    const merged = await notes.keepMine(kept, id, note({ plan: 'Admit', diagnosis: 'Viral' }));
    expect(merged).toEqual(note({ plan: 'Rest', diagnosis: 'Viral' }));
    await notes.send(kept, owner, id, send, newId);
    expect(asked[1]?.body).toMatchObject({
      seen: note({ plan: 'Admit', diagnosis: 'Viral' }),
      note: merged,
    });
  });

  it('fills sections it never touched with what the hub turns out to have', async () => {
    const kept = store();
    await type(kept, '', 'Rest');
    const shown = await notes.refresh(kept, id, note({ plan: 'Admit', diagnosis: 'Viral' }));
    expect(shown).toEqual(note({ plan: 'Rest', diagnosis: 'Viral' }));
    // The clash over the plan is still there to be found.
    expect(await kept.db.notes.get(id)).toMatchObject({ base: note({ diagnosis: 'Viral' }) });
  });

  it('is sent only as the person who typed it', async () => {
    const kept = store();
    const { asked, send } = hub();
    await type(kept, '', 'Rest');
    await notes.sendAll(kept, { ...owner, staffId: 'someone else' }, send, newId);
    expect(asked).toEqual([]);
    expect(await kept.db.notes.count()).toBe(1);
  });
});
