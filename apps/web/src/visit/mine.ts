/** The bookings made on this phone, so that a closed page is not a lost booking. */
interface Mine {
  clinicId: string;
  visitId: string;
  date: string;
}

const KEY = 'clinickel.visits';

function all(): Mine[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? (saved as Mine[]) : [];
  } catch {
    return [];
  }
}

export const visitsHere = (clinicId: string, today: string) =>
  all().filter((one) => one.clinicId === clinicId && one.date >= today);

export function keepVisit(visit: Mine, today: string) {
  try {
    const kept = all().filter((one) => one.date >= today && one.visitId !== visit.visitId);
    localStorage.setItem(KEY, JSON.stringify([...kept, visit]));
  } catch {
    // Refused (private window, full disk): the page's own address still opens it.
  }
}
