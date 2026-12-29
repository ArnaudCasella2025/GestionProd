import { addDays, isWeekend, toISODate } from '../../lib/dates';
import { HOURS_PER_DAY, type AbsenceType, type Booking, type OvertimeRequest, type PublicHoliday, type TimesheetDay } from '../../types';

/** Absence types that make a day unavailable for timesheet declaration —
 * télétravail is excluded (still a normal workday, just remote) and so is
 * récupération (it's declared directly on the timesheet itself, never a
 * pre-existing booking that would block the day). */
const BLOCKING_ABSENCE_TYPES: AbsenceType[] = ['conge', 'rtt', 'maladie'];

const ABSENCE_BLOCK_LABEL: Partial<Record<AbsenceType, string>> = {
  conge: 'Congé',
  rtt: 'RTT',
  maladie: 'Maladie',
};

/** Short label for why `date` can't be declared on — a weekend, a public
 * holiday, or a day the person has an approved congé/RTT/maladie booking on
 * — or null if the day is open for declaration. Shown in place of the
 * "+ Ajouter" button. */
export function timesheetBlockReason(date: string, day: Date, personId: string, bookings: Booking[], holidays: PublicHoliday[]): string | null {
  if (isWeekend(day)) return 'Week-end';
  const holiday = holidays.find((h) => h.date === date);
  if (holiday) return holiday.label || 'Jour férié';
  const absence = bookings.find(
    (b) =>
      b.personId === personId &&
      !b.projectId &&
      BLOCKING_ABSENCE_TYPES.includes(b.absenceType as AbsenceType) &&
      b.startDate <= date &&
      date <= b.endDate,
  );
  return absence ? (ABSENCE_BLOCK_LABEL[absence.absenceType as AbsenceType] ?? null) : null;
}

/** A day's total declared share (0-100+, though it should never exceed 100
 * in practice — nothing writes an over-100 day). Guards against a doc saved
 * before the switch to percentage-based declaration, which has no
 * `allocations` field at all (the old hour-grid shape) — read as simply
 * undeclared rather than crashing. */
export function declaredPercent(day: TimesheetDay | undefined): number {
  if (!day) return 0;
  return (day.allocations ?? []).reduce((sum, a) => sum + a.percent, 0);
}

export interface MissingDay {
  date: string;
  missingPercent: number;
}

/**
 * Past days (strictly before today, within `lookbackDays`) where a person
 * declared less than 100% of the day — oldest first. Skips weekends, public
 * holidays, and days blocked by an approved congé/RTT/maladie booking,
 * since those can't be declared on at all (see timesheetBlockReason).
 */
export function missingDaysForPerson(
  personId: string,
  timesheets: TimesheetDay[],
  lookbackDays: number,
  bookings: Booking[],
  holidays: PublicHoliday[],
): MissingDay[] {
  const byDate = new Map(timesheets.filter((t) => t.personId === personId).map((t) => [t.date, t]));
  const today = new Date();
  const result: MissingDay[] = [];

  for (let i = 1; i <= lookbackDays; i++) {
    const day = addDays(today, -i);
    const iso = toISODate(day);
    if (timesheetBlockReason(iso, day, personId, bookings, holidays)) continue;
    const missingPercent = 100 - declaredPercent(byDate.get(iso));
    if (missingPercent > 0) result.push({ date: iso, missingPercent });
  }

  return result.reverse();
}

/** The missing days expressed as a day-equivalent total (e.g. two half-missed
 * days = 1), rounded to the nearest 0.5 for a clean figure. */
export function totalMissingDays(missingDays: MissingDay[]): number {
  const total = missingDays.reduce((sum, d) => sum + d.missingPercent, 0) / 100;
  return Math.round(total * 2) / 2;
}

export interface RecupBalance {
  /** Recovery days earned from approved overtime requests (hours / HOURS_PER_DAY), rounded to the nearest half-day. */
  earnedDays: number;
  /** Extra hours still awaiting manager approval — not usable yet, shown for visibility only. */
  pendingHours: number;
  /** Recovery days already spent, declared as 'recup' allocations on the timesheet. */
  usedDays: number;
  /** earnedDays - usedDays — how many recovery days are left to declare. */
  remaining: number;
}

/**
 * A person's recovery-time ("récupération") balance: days earned from
 * manager-approved overtime requests, minus days already declared as
 * 'recup' on the timesheet. Unlike congés/RTT, there's no yearly quota —
 * the balance is entirely earned through approved overtime.
 */
export function recupBalance(personId: string, overtimeRequests: OvertimeRequest[], timesheets: TimesheetDay[]): RecupBalance {
  const personRequests = overtimeRequests.filter((r) => r.personId === personId);
  const approvedHours = personRequests.filter((r) => r.status === 'approved').reduce((sum, r) => sum + r.hours, 0);
  const pendingHours = personRequests.filter((r) => r.status === 'pending').reduce((sum, r) => sum + r.hours, 0);
  const earnedDays = Math.round((approvedHours / HOURS_PER_DAY) * 2) / 2;

  let usedDays = 0;
  for (const t of timesheets) {
    if (t.personId !== personId) continue;
    for (const a of t.allocations ?? []) {
      if (a.absenceType === 'recup') usedDays += a.percent / 100;
    }
  }

  return { earnedDays, pendingHours, usedDays, remaining: earnedDays - usedDays };
}
