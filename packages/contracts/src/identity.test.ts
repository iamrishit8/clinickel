import { describe, expect, it } from 'vitest';
import { addStaffInput } from './identity.ts';
import { mobileNumber } from './phone.ts';

describe('mobile numbers', () => {
  it.each(['9876543210', '98765 43210', '+91 98765-43210', '919876543210', '09876543210'])(
    'reads %s as one number',
    (typed) => expect(mobileNumber.parse(typed)).toBe('+919876543210'),
  );

  it.each(['', '12345', '1234567890', '+449876543210', '98765432100', 'abcdefghij'])(
    'refuses %j',
    (typed) => expect(mobileNumber.safeParse(typed).success).toBe(false),
  );
});

describe('a new member of staff', () => {
  const person = { fullName: ' Asha ', phone: '9876543210' };

  it('gets every branch, and roles without repeats in a fixed order', () => {
    const roles = ['doctor', 'owner', 'doctor'];
    expect(addStaffInput.parse({ ...person, roles })).toEqual({
      fullName: 'Asha',
      phone: '+919876543210',
      registrationNumber: null,
      roles: ['owner', 'doctor'],
      branches: 'all',
    });
  });

  it('needs a role, and a branch if not all', () => {
    expect(addStaffInput.safeParse({ ...person, roles: [] }).success).toBe(false);
    expect(addStaffInput.safeParse({ ...person, roles: ['lab'], branches: [] }).success).toBe(
      false,
    );
  });
});
