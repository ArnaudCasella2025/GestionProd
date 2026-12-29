export type AbsenceType = 'conge' | 'rtt' | 'teletravail' | 'maladie' | 'recup';

export const ABSENCE_LABELS: Record<AbsenceType, string> = {
  conge: 'Congé',
  rtt: 'RTT',
  teletravail: 'Télétravail',
  maladie: 'Maladie',
  recup: 'Récupération',
};

/** Absence types a user can submit through "Mes absences" for director approval.
 * Télétravail is excluded — it's purely declarative, booked directly with no
 * approval step. Récupération is excluded too — it's never requested here;
 * it's declared directly on the timesheet, drawn down from the recovery
 * balance earned through already-approved overtime requests (see
 * OvertimeRequest and recupBalance in timesheetCalc.ts). */
export const REQUESTABLE_ABSENCE_TYPES: AbsenceType[] = ['conge', 'rtt', 'maladie'];

/** Default yearly quotas (in workdays), used when a person has no override set. */
export const DEFAULT_CONGES_PER_YEAR = 25;
export const DEFAULT_RTT_PER_YEAR = 11;

/** Default weekly télétravail days allowed before a declaration needs the
 * person's manager to validate it, used when a person has no override set. */
export const DEFAULT_TELETRAVAIL_DAYS_PER_WEEK = 1;
/** Default contractual work days per week (5 = full-time), used when a
 * person has no override set. */
export const DEFAULT_WORK_DAYS_PER_WEEK = 5;

export type AccessLevel = 'admin' | 'responsable' | 'user';

export const ACCESS_LEVEL_LABELS: Record<AccessLevel, string> = {
  admin: 'Admin',
  responsable: 'Responsable',
  user: 'User',
};

/** Fixed list of job titles offered in the Équipe screen's "poste" dropdown. */
export const JOB_TITLES = [
  'Directeur·rice de production',
  'Directeur·rice produit',
  'Directeur·rice financier·ère',
  'Chargé·e de production',
  'Assistant·e de production',
  'Chef·fe de projet',
  'Réalisateur·rice',
  'Game designer',
  'Character artist',
  'Développeur·se gameplay',
  'Monteur·se',
  'Sound designer',
] as const;

/** One entry in a person's salary history, effective from startDate until the
 * next entry (or forever, if it's the most recent one). */
export interface SalaryRecord {
  /** ISO date (YYYY-MM-DD) this salary takes effect from, inclusive. */
  startDate: string;
  /** Monthly gross salary, in euros. */
  grossMonthlySalary: number;
  /** Employer social-charges rate, as a percentage (e.g. 40 for 40%).
   * Legacy — new records no longer set this; the rate now lives in
   * Person.socialChargesByMonth instead, since it changes independently of
   * salary (e.g. a yearly URSSAF rate change). Kept optional so old records
   * created before that change still resolve a rate (see socialChargesPercentOn). */
  chargesPercent?: number;
}

/** Conventional working days per month used to derive a daily rate from a
 * monthly salary — a business-policy constant; adjust here if the studio's
 * own convention differs. */
export const WORKING_DAYS_PER_MONTH = 21;

export interface Person {
  id: string;
  name: string;
  role: string;
  /** The rate used everywhere costs are computed. Manually set, unless
   * salaryHistory is non-empty, in which case it's kept in sync with the
   * record effective today (see salaryCalc.ts). */
  dailyRate: number;
  /** Access level for future role-based auth — see the Équipe screen's own notice. Defaults to 'user'. */
  accessLevel?: AccessLevel;
  /** Yearly congés payés quota, in workdays. Defaults to DEFAULT_CONGES_PER_YEAR if unset. */
  congesPerYear?: number;
  /** Yearly RTT quota, in workdays. Defaults to DEFAULT_RTT_PER_YEAR if unset. */
  rttPerYear?: number;
  /** Salary changes over time. Empty/unset means dailyRate is a plain manual value. */
  salaryHistory?: SalaryRecord[];
  /** Weekly télétravail days allowed before a declaration needs manager
   * validation. Defaults to DEFAULT_TELETRAVAIL_DAYS_PER_WEEK if unset. */
  teletravailDaysPerWeek?: number;
  /** Contractual work days per week (e.g. 4 for a 4/5e). Defaults to
   * DEFAULT_WORK_DAYS_PER_WEEK if unset. */
  workDaysPerWeek?: number;
  /** Person.id of this person's manager (an Admin or Responsable), who
   * validates their absence requests. null/unset means none assigned. */
  managerId?: string | null;
  /** Which weekdays (1=Monday..5=Friday, matching Date#getDay()) this person
   * actually works, for someone on fewer than 5 workDaysPerWeek (e.g. a
   * 4/5e off every Wednesday). null/unset means no fixed pattern has been
   * configured yet — nothing is blocked until it is. Weekends are handled
   * separately and are never part of this list. */
  workingWeekdays?: number[] | null;
  /** Employer social-charges rate by calendar month, keyed "YYYY-MM" (e.g.
   * "2026-01" -> 42 for 42%). Set via the Équipe screen's "Charges sociales"
   * modal. A month with no entry falls back to the closest earlier month
   * that has one, then to the legacy per-record SalaryRecord.chargesPercent,
   * then to 0 — see socialChargesPercentOn in salaryCalc.ts. */
  socialChargesByMonth?: Record<string, number>;
}

export type ProjectStatus = 'sous_controle' | 'tendu' | 'depassement';

export interface Project {
  id: string;
  name: string;
  /** Name of the funder/client. */
  client: string;
  color: string;
  budget: number;
  description?: string;
  /** Person.id of the team member responsible for this project — the only
   * non-admin allowed to modify it. null/unset means no responsable assigned
   * yet (only Admin can modify until one is set). Stored as null rather than
   * left out of the document, since Firestore rejects `undefined` values. */
  responsableId?: string | null;
}

export type DayHalf = 'AM' | 'PM';

export interface Booking {
  id: string;
  personId: string;
  /** Set when this booking is a project assignment. */
  projectId?: string;
  /** Set when this booking is an absence instead of a project assignment. */
  absenceType?: AbsenceType;
  /** ISO date (YYYY-MM-DD), inclusive. */
  startDate: string;
  /** ISO date (YYYY-MM-DD), inclusive. */
  endDate: string;
  /** Which half of startDate the booking begins on. Defaults to 'AM' (start of day). */
  startHalf?: DayHalf;
  /** Which half of endDate the booking ends on. Defaults to 'PM' (end of day). */
  endHalf?: DayHalf;
  /** Free-text annotation per booked day (ISO date -> note), e.g. to say what a
   * multi-day booking is actually spent on, day by day. */
  dayNotes?: Record<string, string>;
}

export type RequestStatus = 'pending' | 'approved' | 'refused';

export interface AbsenceRequest {
  id: string;
  personId: string;
  type: AbsenceType;
  startDate: string;
  endDate: string;
  status: RequestStatus;
}

/** A claim for extra hours worked on a specific day, sent to the person's
 * manager the same way an absence request is. Once approved, those hours
 * credit the person's recovery balance (see recupBalance in
 * timesheetCalc.ts) — they don't create a Booking or touch Plan de charge,
 * unlike an approved absence request. */
export interface OvertimeRequest {
  id: string;
  personId: string;
  /** ISO date (YYYY-MM-DD) the extra hours were worked. */
  date: string;
  /** Extra hours worked that day, beyond the normal HOURS_PER_DAY. */
  hours: number;
  note?: string;
  status: RequestStatus;
}

/** A single non-working calendar day (e.g. "14 juillet"), entered by an admin. */
export interface PublicHoliday {
  id: string;
  /** ISO date (YYYY-MM-DD). */
  date: string;
  label: string;
}

export type ZoomLevel = 'semaine' | 'mois' | 'annee';

/** A normal workday's length in hours — used to convert an OvertimeRequest's
 * declared hours into recovery days (hours / HOURS_PER_DAY). Declaring a
 * timesheet day itself no longer counts hours at all (see TimesheetDay); it
 * stays a day-length constant purely for that overtime/recup conversion. */
export const HOURS_PER_DAY = 7;

/** What one allocation covers: a project, or an absence type (including
 * 'recup', drawn from the recovery balance) — and what share of the day
 * (0-100) it takes up. A day's allocations should sum to at most 100; the
 * remainder, if any, is simply undeclared time for that day. */
export interface TimesheetAllocation {
  projectId?: string;
  absenceType?: AbsenceType;
  /** 0-100. */
  percent: number;
}

/** One person's timesheet for one day: the day split into percentages across
 * projects/absences, replacing an earlier hour-by-hour grid — declaring
 * "60% on this project, 40% on that one" instead of picking specific clock
 * hours. */
export interface TimesheetDay {
  id: string;
  personId: string;
  /** ISO date (YYYY-MM-DD). */
  date: string;
  allocations: TimesheetAllocation[];
}

/**
 * A manual override of the "Officiel" planned allocation for one person, on one
 * project, for one calendar month. Stored in days (jours-homme) — the € figure
 * shown in "Affectation des permanents" is always days × the person's dailyRate.
 * Absent means "use the value calculated from Plan de charge bookings instead".
 */
export interface AllocationOverride {
  id: string;
  personId: string;
  projectId: string;
  year: number;
  /** 1-12 */
  month: number;
  days: number;
}
