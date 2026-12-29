import { addDays, isWeekend, toISODate } from '../../lib/dates';
import { HOURS_PER_DAY, type OvertimeRequest, type TimesheetDay } from '../../types';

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
 * Past weekdays (strictly before today, within `lookbackDays`) where a
 * person declared less than 100% of the day — oldest first.
 */
export function missingDaysForPerson(personId: string, timesheets: TimesheetDay[], lookbackDays: number): MissingDay[] {
  const byDate = new Map(timesheets.filter((t) => t.personId === personId).map((t) => [t.date, t]));
  const today = new Date();
  const result: MissingDay[] = [];

  for (let i = 1; i <= lookbackDays; i++) {
    const day = addDays(today, -i);
    if (isWeekend(day)) continue;
    const iso = toISODate(day);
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
