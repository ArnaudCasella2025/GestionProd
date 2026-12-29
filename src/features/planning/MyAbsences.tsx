import { useMemo, useState, type FormEvent } from 'react';
import { formatFullDate, fromISODate } from '../../lib/dates';
import { createBooking, createOvertimeRequest, createRequest } from '../../lib/repository';
import { resolveTestPersonId, useTestRole } from '../../lib/testRole';
import {
  ABSENCE_LABELS,
  DEFAULT_TELETRAVAIL_DAYS_PER_WEEK,
  REQUESTABLE_ABSENCE_TYPES,
  type AbsenceRequest,
  type AbsenceType,
  type Booking,
  type OvertimeRequest,
  type Person,
  type RequestStatus,
  type TimesheetDay,
} from '../../types';
import { leaveBalance, requestWorkdayCount, teletravailExceedsQuota } from './absenceCalc';
import { recupBalance } from './timesheetCalc';

/** Options offered in "Mes absences" — the requestable types (needing
 * director approval) plus télétravail, which is declared directly as a
 * booking with no approval step, unless it exceeds the person's weekly quota
 * (see handleSubmit). */
const DECLARABLE_TYPES: AbsenceType[] = [...REQUESTABLE_ABSENCE_TYPES, 'teletravail'];

interface MyAbsencesProps {
  people: Person[];
  requests: AbsenceRequest[];
  bookings: Booking[];
  overtimeRequests: OvertimeRequest[];
  timesheets: TimesheetDay[];
}

const STATUS_LABEL: Record<RequestStatus, string> = {
  pending: 'En attente',
  approved: 'Validée',
  refused: 'Refusée',
};
const STATUS_TAG_CLASS: Record<RequestStatus, string> = {
  pending: 'tag-accent',
  approved: 'tag-success',
  refused: 'tag-neutral',
};

export function MyAbsences({ people, requests, bookings, overtimeRequests, timesheets }: MyAbsencesProps) {
  const { role, personId: testPersonId } = useTestRole();
  const isPersonalized = role === 'user';
  const [pickedPersonId, setPickedPersonId] = useState(() => people[0]?.id ?? '');
  const personId = isPersonalized ? resolveTestPersonId(testPersonId, people) : pickedPersonId;
  const [type, setType] = useState<AbsenceType>('conge');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [overtimeDate, setOvertimeDate] = useState('');
  const [overtimeHours, setOvertimeHours] = useState('');
  const [overtimeNote, setOvertimeNote] = useState('');

  const person = people.find((p) => p.id === personId);
  const year = new Date().getFullYear();

  const congeBalance = person ? leaveBalance(person, requests, 'conge', year) : null;
  const rttBalance = person ? leaveBalance(person, requests, 'rtt', year) : null;
  const relevantBalance = type === 'conge' ? congeBalance : type === 'rtt' ? rttBalance : null;
  const recup = useMemo(() => recupBalance(personId, overtimeRequests, timesheets), [personId, overtimeRequests, timesheets]);

  const myRequests = useMemo(
    () => requests.filter((r) => r.personId === personId).sort((a, b) => b.startDate.localeCompare(a.startDate)),
    [requests, personId],
  );
  const myOvertimeRequests = useMemo(
    () => overtimeRequests.filter((r) => r.personId === personId).sort((a, b) => b.date.localeCompare(a.date)),
    [overtimeRequests, personId],
  );

  const validRange = Boolean(startDate && endDate && startDate <= endDate);
  const requestedDays = validRange ? requestWorkdayCount(startDate, endDate) : 0;
  const exceedsBalance = relevantBalance != null && requestedDays > relevantBalance.remaining;

  const teletravailQuota = person?.teletravailDaysPerWeek ?? DEFAULT_TELETRAVAIL_DAYS_PER_WEEK;
  const teletravailNeedsValidation =
    type === 'teletravail' && validRange && person != null && teletravailExceedsQuota(bookings, personId, startDate, endDate, teletravailQuota);

  const overtimeHoursNumber = Number(overtimeHours);
  const validOvertime = Boolean(overtimeDate) && Number.isFinite(overtimeHoursNumber) && overtimeHoursNumber > 0;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!personId || !validRange) return;
    if (type === 'teletravail' && !teletravailNeedsValidation) {
      // Purely declarative — a direct booking, no approval step, and (unlike
      // congé/RTT/maladie) never treated as unavailability: staffing someone
      // on a project that same day remains entirely possible.
      createBooking({ personId, absenceType: 'teletravail', startDate, endDate }).catch(console.error);
    } else {
      // Either a requestable type, or télétravail beyond the weekly quota —
      // both go through the manager's validation the same way.
      createRequest(personId, type, startDate, endDate).catch(console.error);
    }
    setStartDate('');
    setEndDate('');
  }

  function handleOvertimeSubmit(e: FormEvent) {
    e.preventDefault();
    if (!personId || !validOvertime) return;
    createOvertimeRequest(personId, overtimeDate, overtimeHoursNumber, overtimeNote).catch(console.error);
    setOvertimeDate('');
    setOvertimeHours('');
    setOvertimeNote('');
  }

  return (
    <main className="pdc-main">
      <header className="pdc-header">
        <h1>Mes absences</h1>
        <p className="text-muted">
          Demandez un congé ou une RTT, ou déclarez un arrêt maladie — chaque demande passe par la validation de votre
          manager. Le télétravail est immédiatement enregistré et n'empêche pas de vous staffer sur un projet ce
          jour-là, dans la limite de votre quota hebdomadaire — au-delà, il passe aussi par la validation de votre
          manager. Les heures supplémentaires se déclarent aussi ici : une fois validées par votre manager, elles
          créditent votre solde de récupération, que vous pouvez ensuite poser en % de journée depuis Timesheets.
        </p>
        <div className="pdc-header-rule-thick" />
        <div className="pdc-header-rule-thin" />
      </header>

      {!isPersonalized && (
        <div className="pdc-toolbar">
          <div className="field" style={{ marginBottom: 0 }}>
            <select className="input" value={pickedPersonId} onChange={(e) => setPickedPersonId(e.target.value)} style={{ width: 260 }}>
              {people.length === 0 && <option value="">Aucune ressource</option>}
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.role}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {!person ? (
        <p className="text-muted">Aucune ressource disponible.</p>
      ) : (
        <>
          <div className="ma-balances">
            <div className="card ma-balance-card">
              <div className="card-kicker">Congés {year}</div>
              <div className="ma-balance-figure">{congeBalance!.remaining} j restants</div>
              <div className="text-muted" style={{ fontSize: 13 }}>
                {congeBalance!.quota} j/an · {congeBalance!.used} j pris
                {congeBalance!.pending > 0 ? ` · ${congeBalance!.pending} j en attente` : ''}
              </div>
            </div>
            <div className="card ma-balance-card">
              <div className="card-kicker">RTT {year}</div>
              <div className="ma-balance-figure">{rttBalance!.remaining} j restants</div>
              <div className="text-muted" style={{ fontSize: 13 }}>
                {rttBalance!.quota} j/an · {rttBalance!.used} j pris
                {rttBalance!.pending > 0 ? ` · ${rttBalance!.pending} j en attente` : ''}
              </div>
            </div>
            <div className="card ma-balance-card">
              <div className="card-kicker">Télétravail</div>
              <div className="ma-balance-figure">{teletravailQuota} j/semaine</div>
              <div className="text-muted" style={{ fontSize: 13 }}>
                Au-delà, validation de votre manager requise
              </div>
            </div>
            <div className="card ma-balance-card">
              <div className="card-kicker">Récupération</div>
              <div className="ma-balance-figure">{recup.remaining.toLocaleString('fr-FR')} j disponibles</div>
              <div className="text-muted" style={{ fontSize: 13 }}>
                {recup.earnedDays.toLocaleString('fr-FR')} j gagnées · {recup.usedDays.toLocaleString('fr-FR')} j posées
                {recup.pendingHours > 0 ? ` · ${recup.pendingHours} h en attente` : ''}
              </div>
            </div>
          </div>

          <form className="card ma-request-form" onSubmit={handleSubmit}>
            <div className="card-kicker">
              {type === 'teletravail' && !teletravailNeedsValidation ? 'Déclarer du télétravail' : 'Nouvelle demande'}
            </div>
            <div className="ma-request-fields">
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="ma-type">Type</label>
                <select id="ma-type" className="input" value={type} onChange={(e) => setType(e.target.value as AbsenceType)}>
                  {DECLARABLE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {ABSENCE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="ma-start">Du</label>
                <input id="ma-start" type="date" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="ma-end">Au</label>
                <input id="ma-end" type="date" className="input" value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
              </div>
              <button type="submit" className="btn btn-primary" disabled={!validRange}>
                {type === 'teletravail' && !teletravailNeedsValidation ? 'Déclarer' : 'Envoyer la demande'}
              </button>
            </div>
            {requestedDays > 0 && (
              <p className={`text-muted ma-request-hint${exceedsBalance ? ' ma-request-hint-warning' : ''}`}>
                {requestedDays} jour{requestedDays > 1 ? 's' : ''} ouvré{requestedDays > 1 ? 's' : ''}
                {relevantBalance ? ` · solde après validation : ${relevantBalance.remaining - requestedDays} j` : ''}
                {exceedsBalance ? ' — dépasse le solde disponible' : ''}
              </p>
            )}
            {type === 'teletravail' && teletravailNeedsValidation && (
              <p className="ma-request-hint ma-request-hint-warning">
                Dépasse votre quota de {teletravailQuota} jour{teletravailQuota > 1 ? 's' : ''} de télétravail par
                semaine — cette déclaration sera soumise à la validation de votre manager.
              </p>
            )}
          </form>

          <form className="card ma-request-form" onSubmit={handleOvertimeSubmit}>
            <div className="card-kicker">Déclarer des heures supplémentaires</div>
            <div className="ma-request-fields">
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="ma-overtime-date">Date</label>
                <input
                  id="ma-overtime-date"
                  type="date"
                  className="input"
                  value={overtimeDate}
                  onChange={(e) => setOvertimeDate(e.target.value)}
                  required
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="ma-overtime-hours">Heures sup.</label>
                <input
                  id="ma-overtime-hours"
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
                <label htmlFor="ma-overtime-note">Motif (facultatif)</label>
                <input
                  id="ma-overtime-note"
                  type="text"
                  className="input"
                  value={overtimeNote}
                  onChange={(e) => setOvertimeNote(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={!validOvertime}>
                Envoyer la demande
              </button>
            </div>
            {validOvertime && (
              <p className="text-muted ma-request-hint">
                Soumis à la validation de votre manager — une fois validées, {overtimeHoursNumber} h créditeront
                {' '}
                {(Math.round((overtimeHoursNumber / 7) * 2) / 2).toLocaleString('fr-FR')} j de récupération.
              </p>
            )}
          </form>

          <h2 style={{ marginTop: 'var(--space-6)' }}>Historique des absences</h2>
          {myRequests.length === 0 ? (
            <p className="text-muted">Aucune demande pour l'instant.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Période</th>
                  <th>Jours ouvrés</th>
                  <th>Statut</th>
                </tr>
              </thead>
              <tbody>
                {myRequests.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span className="tag tag-neutral">{ABSENCE_LABELS[r.type]}</span>
                    </td>
                    <td>
                      {formatFullDate(fromISODate(r.startDate))}
                      {r.startDate !== r.endDate ? ` → ${formatFullDate(fromISODate(r.endDate))}` : ''}
                    </td>
                    <td>{requestWorkdayCount(r.startDate, r.endDate)}</td>
                    <td>
                      <span className={`tag ${STATUS_TAG_CLASS[r.status]}`}>{STATUS_LABEL[r.status]}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <h2 style={{ marginTop: 'var(--space-6)' }}>Historique des heures supplémentaires</h2>
          {myOvertimeRequests.length === 0 ? (
            <p className="text-muted">Aucune demande pour l'instant.</p>
          ) : (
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
                      <span className={`tag ${STATUS_TAG_CLASS[r.status]}`}>{STATUS_LABEL[r.status]}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </main>
  );
}
