/** The price list as the hub holds it, kept only in memory. */
import type { PriceList } from '@clinickel/contracts';
import { get } from '../auth/api.ts';
import { useAnswer } from '../patients/useAnswer.ts';

const nothing = {};
const read = (path: string) => get<PriceList>(path);

export const usePriceList = (wanted = true) =>
  useAnswer<PriceList>('/api/billing/prices', wanted ? nothing : undefined, read);
