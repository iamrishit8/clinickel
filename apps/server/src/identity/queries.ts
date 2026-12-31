/** What can be read about a clinic and its people. Run them through `query`. */
import { AppError, IDENTITY_PERMISSIONS as may } from '@clinickel/core';
import { findClinic, listBranches, listDeviceRows, listMemberships } from '@clinickel/db';
import { z } from 'zod';
import { defineQuery } from '../pipeline/command.ts';

const nothing = z.strictObject({});

export const readClinic = defineQuery({
  permission: may.readClinic,
  input: nothing,
  async run({ tx }) {
    const clinic = await findClinic(tx);
    if (!clinic) throw new AppError('not_found', 'This clinic was not found.');
    const branches = await listBranches(tx);
    return {
      result: {
        id: clinic.id,
        name: clinic.name,
        branches: branches.map(({ id, name, address, city, state, pinCode, phone, active }) => ({
          id,
          name,
          address,
          city,
          state,
          pinCode,
          phone,
          active,
        })),
      },
      // No patient record is shown.
      viewed: [],
    };
  },
});

export const listStaff = defineQuery({
  permission: may.listStaff,
  input: nothing,
  async run({ tx }) {
    return { result: await listMemberships(tx), viewed: [] };
  },
});

export const listDevices = defineQuery({
  permission: may.listDevices,
  input: nothing,
  async run({ tx }) {
    const rows = await listDeviceRows(tx);
    return {
      result: rows.map(({ id, name, lastSeenAt }) => ({
        id,
        name,
        lastSeenAt: lastSeenAt.toISOString(),
      })),
      viewed: [],
    };
  },
});
