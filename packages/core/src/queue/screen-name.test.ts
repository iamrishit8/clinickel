import { describe, expect, it } from 'vitest';
import { screenName } from './screen-name.ts';

describe('the name a waiting room sees', () => {
  it.each([
    ['Sunita Sharma', 'Sunita S.'],
    ['  farida   begum shaikh ', 'farida S.'],
    ['Smt. Meena Kulkarni', 'Meena K.'],
    ['Md. Irfan Khan', 'Irfan K.'],
    ['K. Ramesh', 'Ramesh K.'],
    ['Ramesh K', 'Ramesh K.'],
    ['Asha', 'Asha'],
    ['अनीता शर्मा', 'अनीता श.'],
    ['श्रीमती अनीता', 'अनीता'],
    ['Ravi Kumar S/O Mahesh Gupta', 'Ravi K.'],
    ['Pooja W/o. Anil', 'Pooja'],
    ['Lakshmi 9876543210', 'Lakshmi'],
  ])('shows %j as %j', (full, shown) => {
    expect(screenName(full)).toBe(shown);
  });

  it.each(['Baby of Sunita Sharma', 'B/O Meena', 'S. K.', '', '  ', '42'])(
    'shows no name for %j',
    (full) => {
      expect(screenName(full)).toBeNull();
    },
  );
});
