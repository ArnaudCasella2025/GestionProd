import { formatFullDate, fromISODate } from '../../lib/dates';
import { resolveTestPersonId, useTestRole } from '../../lib/testRole';
import { ABSENCE_LABELS, type AbsenceRequest, type OvertimeRequest, type Person } from '../../types';

interface RequestsModalProps {
  requests: AbsenceRequest[];
  overtimeRequests: OvertimeRequest[];
  peopleById: Map<string, Person>;
  onApprove: (request: AbsenceRequest) => void;
  onRefuse: (id: string) => void;
  onApproveOvertime: (request: OvertimeRequest) => void;
  onRefuseOvertime: (id: string) => void;
  onClose: () => void;
}

export function RequestsModal({
  requests,
  overtimeRequests,
  peopleById,
  onApprove,
  onRefuse,
  onApproveOvertime,
  onRefuseOvertime,
  onClose,
}: RequestsModalProps) {
  const { role, personId } = useTestRole();
  const testPersonId = resolveTestPersonId(personId, [...peopleById.values()]);
  // Admin sees every pending request. Everyone else sees their own pending
  // request (to track it) plus, for a Responsable, the ones sent to them as
  // manager — a plain User only ever sees their own. Shared by both absence
  // and overtime requests — they're decided on by the exact same people.
  function isVisible(requestPersonId: string): boolean {
    if (role === 'admin') return true;
    if (requestPersonId === testPersonId) return true;
    return role === 'responsable' && peopleById.get(requestPersonId)?.managerId === testPersonId;
  }
  // Whether the CURRENT viewer can act on a given row — never on your own
  // request (even an Admin's), only on a report's request as their manager.
  function canDecideOnPerson(requestPersonId: string): boolean {
    if (requestPersonId === testPersonId) return false;
    if (role === 'admin') return true;
    return role === 'responsable' && peopleById.get(requestPersonId)?.managerId === testPersonId;
  }

  const pending = requests.filter((r) => r.status === 'pending' && isVisible(r.personId));
  const pendingOvertime = overtimeRequests.filter((r) => r.status === 'pending' && isVisible(r.personId));
  const canDecide = pending.some((r) => canDecideOnPerson(r.personId)) || pendingOvertime.some((r) => canDecideOnPerson(r.personId));

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" style={{ width: 'min(640px, 100%)' }}>
        <div className="dialog-title">Demandes</div>
        {!canDecide && (
          <p className="text-muted" style={{ marginTop: 0 }}>
            Consultation seule — la validation est réservée à la direction de production.
          </p>
        )}

        <h3 style={{ marginBottom: 'var(--space-2)' }}>Absences</h3>
        {pending.length === 0 ? (
          <p className="text-muted">Aucune demande d'absence en attente.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Employé</th>
                <th>Type</th>
                <th>Période</th>
                {canDecide && <th />}
              </tr>
            </thead>
            <tbody>
              {pending.map((request) => {
                const person = peopleById.get(request.personId);
                const isOwnRequest = request.personId === testPersonId;
                const decidable = canDecideOnPerson(request.personId);
                return (
                  <tr key={request.id}>
                    <td>
                      {person?.name ?? '—'}
                      {isOwnRequest && <span className="text-muted"> (moi)</span>}
                    </td>
                    <td>
                      <span className="tag tag-accent">{ABSENCE_LABELS[request.type]}</span>
                    </td>
                    <td>
                      {formatFullDate(fromISODate(request.startDate))}
                      {request.startDate !== request.endDate ? ` → ${formatFullDate(fromISODate(request.endDate))}` : ''}
                    </td>
                    {canDecide &&
                      (decidable ? (
                        <td>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <button type="button" className="btn btn-primary" onClick={() => onApprove(request)}>
                              Valider
                            </button>
                            <button type="button" className="btn btn-secondary" onClick={() => onRefuse(request.id)}>
                              Refuser
                            </button>
                          </div>
                        </td>
                      ) : (
                        <td />
                      ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        <h3 style={{ marginTop: 'var(--space-5)', marginBottom: 'var(--space-2)' }}>Heures supplémentaires</h3>
        {pendingOvertime.length === 0 ? (
          <p className="text-muted">Aucune demande d'heures sup. en attente.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Employé</th>
                <th>Date</th>
                <th>Heures</th>
                <th>Motif</th>
                {canDecide && <th />}
              </tr>
            </thead>
            <tbody>
              {pendingOvertime.map((request) => {
                const person = peopleById.get(request.personId);
                const isOwnRequest = request.personId === testPersonId;
                const decidable = canDecideOnPerson(request.personId);
                return (
                  <tr key={request.id}>
                    <td>
                      {person?.name ?? '—'}
                      {isOwnRequest && <span className="text-muted"> (moi)</span>}
                    </td>
                    <td>{formatFullDate(fromISODate(request.date))}</td>
                    <td>{request.hours} h</td>
                    <td className="text-muted">{request.note ?? '—'}</td>
                    {canDecide &&
                      (decidable ? (
                        <td>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <button type="button" className="btn btn-primary" onClick={() => onApproveOvertime(request)}>
                              Valider
                            </button>
                            <button type="button" className="btn btn-secondary" onClick={() => onRefuseOvertime(request.id)}>
                              Refuser
                            </button>
                          </div>
                        </td>
                      ) : (
                        <td />
                      ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        <div className="dialog-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
