import { useMemo, useState, type FormEvent, type MouseEvent } from 'react';
import { addDays, eachDay, formatDayLabel, formatFullDate, fromISODate, isWeekend, startOfWeek, toISODate } from '../../lib/dates';
import { createOvertimeRequest, setTimesheetDay } from '../../lib/repository';
import { resolveTestPersonId, useTestRole } from '../../lib/testRole';
import {
  ABSENCE_LABELS,
  type AbsenceType,
  type Booking,
  type OvertimeRequest,
  type Person,
  type Project,
  type PublicHoliday,
  type RequestStatus,
  type TimesheetAllocation,
  type TimesheetDay,
} from '../../types';
import { TimesheetAllocationPopover } from './TimesheetAllocationPopover';
import { declaredPercent, missingDaysForPerson, recupBalance, timesheetBlockReason, totalMissingDays } from './timesheetCalc';

const OVERTIME_STATUS_LABEL: Record<RequestStatus, string> = {
  pending: 'En attente',
  approved: 'Validée',
  refused: 'Refusée',
};
const OVERTIME_STATUS_TAG_CLASS: Record<RequestStatus, string> = {
  pending: 'tag-accent',
  approved: 'tag-success',
  refused: 'tag-neutral',
};

interface TimesheetDeclareProps {
  people: Person[];
  projects: Project[];
  timesheets: TimesheetDay[];
  overtimeRequests: OvertimeRequest[];
  bookings: Booking[];
  holidays: PublicHoliday[];
}

interface ActivePicker {
  date: string;
  x: number;
  y: number;
}

const LOOKBACK_DAYS = 60;
const PERCENT_STEP = 5;

export function TimesheetDeclare({ people, projects, timesheets, overtimeRequests, bookings, holidays }: TimesheetDeclareProps) {
  const { personId: testPersonId } = useTestRole();
  // "Ma saisie" always declares the current person's own time — nobody,
  // admin included, edits someone else's timesheet from here (see "Vue
  // équipe" for a read-only view across the team).
  const personId = resolveTestPersonId(testPersonId, people);
  const [anchor, setAnchor] = useState(() => new Date());
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [activePicker, setActivePicker] = useState<ActivePicker | null>(null);
  const [overtimeDate, setOvertimeDate] = useState('');
  const [overtimeHours, setOvertimeHours] = useState('');
  const [overtimeNote, setOvertimeNote] = useState('');

  const projectsById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const byDate = useMemo(() => {
    const map = new Map<string, TimesheetDay>();
    for (const t of timesheets) if (t.personId === personId) map.set(t.date, t);
    return map;
  }, [timesheets, personId]);

  const weekDays = useMemo(() => eachDay(startOfWeek(anchor), 7), [anchor]);
  const todayIso = toISODate(new Date());

  const missing = useMemo(
    () => missingDaysForPerson(personId, timesheets, LOOKBACK_DAYS, bookings, holidays),
    [personId, timesheets, bookings, holidays],
  );
  const totalMissing = totalMissingDays(missing);
  const recup = useMemo(() => recupBalance(personId, overtimeRequests, timesheets), [personId, overtimeRequests, timesheets]);
  const myOvertimeRequests = useMemo(
    () => overtimeRequests.filter((r) => r.personId === personId).sort((a, b) => b.date.localeCompare(a.date)),
    [overtimeRequests, personId],
  );
  const overtimeHoursNumber = Number(overtimeHours);
  const validOvertime = Boolean(overtimeDate) && Number.isFinite(overtimeHoursNumber) && overtimeHoursNumber > 0;

  function handleOvertimeSubmit(e: FormEvent) {
    e.preventDefault();
    if (!personId || !validOvertime) return;
    createOvertimeRequest(personId, overtimeDate, overtimeHoursNumber, overtimeNote).catch(console.error);
    setOvertimeDate('');
    setOvertimeHours('');
    setOvertimeNote('');
  }

  function allocationsFor(date: string): TimesheetAllocation[] {
    return byDate.get(date)?.allocations ?? [];
  }

  function writeAllocations(date: string, allocations: TimesheetAllocation[]) {
    setTimesheetDay(personId, date, allocations).catch(console.error);
  }

  // 'recup' is capped by the actual recovery balance on top of the day's own
  // 100% ceiling — unlike every other project/absence entry, there's no
  // quota to fall back on if it's over-declared, so it's hard-capped here
  // rather than just warned about.
  function maxPercent(date: string, index: number, isRecup: boolean, dayRemaining: number): number {
    if (!isRecup) return dayRemaining;
    const thisRowPercent = index >= 0 ? allocationsFor(date)[index]?.percent ?? 0 : 0;
    const recupCeiling = Math.floor((recup.remaining + thisRowPercent / 100) * 100);
    return Math.max(0, Math.min(dayRemaining, recupCeiling));
  }

  function addAllocation(date: string, entry: Omit<TimesheetAllocation, 'percent'>) {
    const current = allocationsFor(date);
    const dayRemaining = 100 - current.reduce((s, a) => s + a.percent, 0);
    const percent = maxPercent(date, -1, entry.absenceType === 'recup', dayRemaining);
    if (percent <= 0) return;
    writeAllocations(date, [...current, { ...entry, percent }]);
    setActivePicker(null);
  }

  function updatePercent(date: string, index: number, percent: number) {
    const current = allocationsFor(date);
    const otherTotal = current.reduce((s, a, i) => (i === index ? s : s + a.percent), 0);
    const cap = maxPercent(date, index, current[index]?.absenceType === 'recup', 100 - otherTotal);
    const clamped = Math.max(0, Math.min(percent, cap));
    const next = current.map((a, i) => (i === index ? { ...a, percent: clamped } : a));
    writeAllocations(date, next);
  }

  function removeAllocation(date: string, index: number) {
    const current = allocationsFor(date);
    writeAllocations(date, current.filter((_, i) => i !== index));
  }

  return (
    <>
      {totalMissing > 0 && (
        <div className="pdc-warning ts-alert">
          <div className="ts-alert-row">
            <span>
              Il manque l'équivalent de <strong>{totalMissing.toLocaleString('fr-FR')} jour{totalMissing > 1 ? 's' : ''}</strong> à
              déclarer sur les jours passés.
            </span>
            <button type="button" className="pdc-conflict-trigger" onClick={() => setDetailsOpen((v) => !v)}>
              {detailsOpen ? 'Masquer' : 'Détails'}
            </button>
          </div>
          {detailsOpen && (
            <div className="ts-missing-list">
              {missing.map((m) => (
                <div key={m.date} className="ts-missing-row">
                  <span>{formatFullDate(fromISODate(m.date))}</span>
                  <span>{m.missingPercent} % manquants</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="card ts-recup-card">
        <div className="card-kicker">Récupération</div>
        <div className="ma-balance-figure">{recup.remaining.toLocaleString('fr-FR')} j disponibles</div>
        <div className="text-muted" style={{ fontSize: 13 }}>
          {recup.earnedDays.toLocaleString('fr-FR')} j gagnées (heures sup. validées) · {recup.usedDays.toLocaleString('fr-FR')} j
          déclarées
          {recup.pendingHours > 0 ? ` · ${recup.pendingHours} h d'heures sup. en attente de validation` : ''}
        </div>
      </div>

      <form className="card ma-request-form" onSubmit={handleOvertimeSubmit}>
        <div className="card-kicker">Déclarer des heures supplémentaires</div>
        <div className="ma-request-fields">
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="ts-overtime-date">Date</label>
            <input
              id="ts-overtime-date"
              type="date"
              className="input"
              value={overtimeDate}
              onChange={(e) => setOvertimeDate(e.target.value)}
              required
            />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="ts-overtime-hours">Heures sup.</label>
            <input
              id="ts-overtime-hours"
              type="number"
              className="input"
              style={{ width: 100 }}
              min={0.5}
              step={0.5}
              value={overtimeHours}
              onChange={(e) => setOvertimeHours(e.target.value)}
              required
            />
          </div>
          <div className="field" style={{ marginBottom: 0, flex: 1 }}>
            <label htmlFor="ts-overtime-note">Motif (facultatif)</label>
            <input id="ts-overtime-note" type="text" className="input" value={overtimeNote} onChange={(e) => setOvertimeNote(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary" disabled={!validOvertime}>
            Envoyer la demande
          </button>
        </div>
        {validOvertime && (
          <p className="text-muted ma-request-hint">
            Soumis à la validation de votre manager — une fois validées, {overtimeHoursNumber} h créditeront{' '}
            {(Math.round((overtimeHoursNumber / 7) * 2) / 2).toLocaleString('fr-FR')} j de récupération.
          </p>
        )}
      </form>

      {myOvertimeRequests.length > 0 && (
        <div className="field" style={{ marginBottom: 'var(--space-4)' }}>
          <label>Historique des heures supplémentaires</label>
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Heures</th>
                <th>Motif</th>
                <th>Statut</th>
              </tr>
            </thead>
            <tbody>
              {myOvertimeRequests.map((r) => (
                <tr key={r.id}>
                  <td>{formatFullDate(fromISODate(r.date))}</td>
                  <td>{r.hours} h</td>
                  <td className="text-muted">{r.note ?? '—'}</td>
                  <td>
                    <span className={`tag ${OVERTIME_STATUS_TAG_CLASS[r.status]}`}>{OVERTIME_STATUS_LABEL[r.status]}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="pdc-toolbar">
        <div className="pdc-time-nav">
          <button type="button" className="btn btn-icon btn-secondary" onClick={() => setAnchor((a) => addDays(a, -7))} aria-label="Semaine précédente">
            ‹
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setAnchor(new Date())}>
            Aujourd'hui
          </button>
          <button type="button" className="btn btn-icon btn-secondary" onClick={() => setAnchor((a) => addDays(a, 7))} aria-label="Semaine suivante">
            ›
          </button>
        </div>

        <span className="text-muted pdc-toolbar-hint">Déclarez le % de votre journée passé sur chaque projet ou absence</span>
      </div>

      {!personId ? (
        <p className="text-muted">Aucune ressource disponible.</p>
      ) : (
        <div className="ts-week">
          {weekDays.map((day) => {
            const iso = toISODate(day);
            const allocations = allocationsFor(iso);
            const declared = declaredPercent(byDate.get(iso));
            const remaining = 100 - declared;
            const weekend = isWeekend(day);
            const blockReason = timesheetBlockReason(iso, day, personId, bookings, holidays);
            const incomplete = !blockReason && iso < todayIso && declared < 100;

            return (
              <div
                className={`ts-day-row${incomplete ? ' ts-day-incomplete' : ''}${weekend ? ' ts-day-weekend' : ''}`}
                key={iso}
              >
                <div className="ts-day-label">
                  {formatDayLabel(day)}
                  {iso === todayIso && <span className="tag tag-accent" style={{ marginLeft: 6 }}>Aujourd'hui</span>}
                </div>

                <div className="ts-day-body">
                  <div className="ts-alloc-bar">
                    {allocations.map((a, i) => {
                      const project = a.projectId ? projectsById.get(a.projectId) : undefined;
                      const label = a.projectId ? (project?.name ?? 'Projet supprimé') : ABSENCE_LABELS[a.absenceType as AbsenceType];
                      return (
                        <div
                          key={i}
                          className="ts-alloc-segment"
                          style={{
                            width: `${a.percent}%`,
                            background: project
                              ? project.color
                              : 'repeating-linear-gradient(45deg, var(--color-neutral-400), var(--color-neutral-400) 3px, var(--color-neutral-200) 3px, var(--color-neutral-200) 6px)',
                          }}
                          title={`${label} · ${a.percent}%`}
                        />
                      );
                    })}
                  </div>

                  <div className="ts-alloc-rows">
                    {allocations.map((a, i) => {
                      const project = a.projectId ? projectsById.get(a.projectId) : undefined;
                      const label = a.projectId ? (project?.name ?? 'Projet supprimé') : ABSENCE_LABELS[a.absenceType as AbsenceType];
                      return (
                        <div className="ts-alloc-row" key={i}>
                          <span
                            className={`pdc-color-dot${project ? '' : ' pdc-color-dot-hatch'}`}
                            style={project ? { background: project.color } : undefined}
                          />
                          <span className="ts-alloc-label">{label}</span>
                          <input
                            type="number"
                            className="input ts-alloc-percent"
                            min={PERCENT_STEP}
                            max={100}
                            step={PERCENT_STEP}
                            value={a.percent}
                            disabled={Boolean(blockReason)}
                            onChange={(e) => updatePercent(iso, i, Number(e.target.value))}
                          />
                          <span className="text-muted">%</span>
                          <button
                            type="button"
                            className="btn btn-icon btn-secondary"
                            aria-label="Retirer"
                            onClick={() => removeAllocation(iso, i)}
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                    {blockReason ? (
                      allocations.length === 0 && <span className="text-muted ts-alloc-blocked">{blockReason}</span>
                    ) : (
                      remaining > 0 && (
                        <button
                          type="button"
                          className="btn btn-secondary ts-alloc-add"
                          onClick={(e: MouseEvent) => setActivePicker({ date: iso, x: e.clientX, y: e.clientY })}
                        >
                          + Ajouter ({remaining}% restants)
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div className="ts-day-total">{declared} %</div>
              </div>
            );
          })}
        </div>
      )}

      {activePicker && (
        <>
          <div className="pdc-popover-scrim" onClick={() => setActivePicker(null)} />
          <TimesheetAllocationPopover
            x={activePicker.x}
            y={activePicker.y}
            projects={projects}
            recupAvailable={recup.remaining > 0}
            onSelectProject={(projectId) => addAllocation(activePicker.date, { projectId })}
            onSelectAbsence={(absenceType) => addAllocation(activePicker.date, { absenceType })}
          />
        </>
      )}
    </>
  );
}
