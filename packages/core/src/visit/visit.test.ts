import { describe, expect, it } from 'vitest';
import { openSlots } from '../scheduling/appointment.ts';
import type { DoctorSchedule } from '../scheduling/schedule.ts';
import { publicDates, queueCopy } from './visit.ts';

const now = new Date('2027-01-04T08:00:00+05:30');
const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000);

describe('the dates offered online', () => {
  it('are two weeks from today, across a month’s end', () => {
    const dates = publicDates('2027-01-25');
    expect(dates).toHaveLength(14);
    expect([dates[0], dates[13]]).toEqual(['2027-01-25', '2027-02-07']);
  });
});

describe('the cloud’s copy of the queue', () => {
  it('is current for a clinic with no hub, and while a hub is in touch', () => {
    expect(queueCopy([], now)).toEqual({ behind: false, asOf: now });
    expect(queueCopy([{ lastSeenAt: ago(900) }, { lastSeenAt: ago(20) }], now).behind).toBe(false);
  });

  it('is old once the hub has been quiet for a minute, and says since when', () => {
    expect(queueCopy([{ lastSeenAt: ago(61) }], now)).toEqual({ behind: true, asOf: ago(61) });
    expect(queueCopy([{ lastSeenAt: null }], now)).toEqual({ behind: true, asOf: null });
  });
});

describe('places open online', () => {
  const schedules: DoctorSchedule[] = [
    {
      staffId: 'doctor',
      branchId: 'branch',
      sessions: [
        {
          day: 1,
          starts: '10:00',
          ends: '11:00',
          slotMinutes: 10,
          walkInQuota: 2,
          onlineQuota: 2,
        },
      ],
    },
  ];
  const open = (taken: { time: string; channel: 'online' | 'phone' }[], by: 'desk' | 'online') =>
    openSlots(
      schedules,
      [],
      { date: '2027-01-04', branchId: 'branch', staffId: 'doctor' },
      taken,
      { date: '2027-01-04', time: '08:00' },
      by,
    ).sessions[0];

  it('stop at the session’s online quota, while the desk goes on', () => {
    const taken = [
      { time: '10:00', channel: 'online' as const },
      { time: '10:10', channel: 'online' as const },
    ];
    expect(open([], 'online')?.left).toBe(2);
    expect(open(taken, 'online')).toMatchObject({ left: 0, free: [] });
    expect(open(taken, 'desk')?.left).toBe(2);
  });

  it('stop too when the desk has taken everything but the walk-in places', () => {
    const taken = ['10:00', '10:10', '10:20', '10:30'].map((time) => ({
      time,
      channel: 'phone' as const,
    }));
    expect(open(taken, 'online')?.left).toBe(0);
  });
});
