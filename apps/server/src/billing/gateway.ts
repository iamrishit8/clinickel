/** Asking the UPI gateway, which may be away. Not knowing is never taken as paid. */
import type { UpiAnswer, UpiGateway } from '@clinickel/adapters';

export async function askGateway(
  upi: UpiGateway | undefined,
  reference: string,
): Promise<UpiAnswer | undefined> {
  try {
    return await upi?.check(reference);
  } catch {
    return undefined;
  }
}
