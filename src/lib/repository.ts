import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { useEffect, useMemo, useState } from 'react';
import { db } from './firebase';
import type {
  AbsenceRequest,
  AbsenceType,
  AllocationOverride,
  Booking,
  DayHalf,
  OvertimeRequest,
  Person,
  Project,
  PublicHoliday,
  TimesheetAllocation,
  TimesheetDay,
} from '../types';
import { DEMO_PEOPLE, DEMO_PROJECTS, DEMO_BOOKINGS, DEMO_REQUESTS, DEMO_OVERTIME_REQUESTS, DEMO_HOLIDAYS } from '../data/demoData';

function useCollectionData<T>(name: string): { data: T[]; loading: boolean } {
  const [data, setData] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      query(collection(db, name)),
      (snapshot) => {
        setData(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as T));
        setLoading(false);
      },
      (error) => {
        console.error(`Erreur de lecture Firestore (${name}):`, error);
        setLoading(false);
      },
    );
    return unsubscribe;
  }, [name]);

  return { data, loading };
}

export function usePeople(): { data: Person[]; loading: boolean } {
  const { data, loading } = useCollectionData<Person>('people');
  // Firestore's own order (roughly creation order) isn't useful to a human
  // scanning a list — every screen that lists people wants them sorted the
  // same, readable way.
  const sorted = useMemo(() => [...data].sort((a, b) => a.name.localeCompare(b.name, 'fr')), [data]);
  return { data: sorted, loading };
}
export function useProjects(): { data: Project[]; loading: boolean } {
  const { data, loading } = useCollectionData<Project>('projects');
  const sorted = useMemo(() => [...data].sort((a, b) => a.name.localeCompare(b.name, 'fr')), [data]);
  return { data: sorted, loading };
}
export const useBookings = () => useCollectionData<Booking>('bookings');
export const useRequests = () => useCollectionData<AbsenceRequest>('requests');
export const useOvertimeRequests = () => useCollectionData<OvertimeRequest>('overtimeRequests');
export const useTimesheets = () => useCollectionData<TimesheetDay>('timesheets');
export const useAllocationOverrides = () => useCollectionData<AllocationOverride>('allocationOverrides');
export const usePublicHolidays = () => useCollectionData<PublicHoliday>('publicHolidays');

export async function createBooking(booking: Omit<Booking, 'id'>) {
  await addDoc(collection(db, 'bookings'), booking);
}

export async function deleteBooking(id: string) {
  await deleteDoc(doc(db, 'bookings', id));
}

export async function updateBookingDates(
  id: string,
  startDate: string,
  endDate: string,
  startHalf: DayHalf,
  endHalf: DayHalf,
) {
  await updateDoc(doc(db, 'bookings', id), { startDate, endDate, startHalf, endHalf });
}

/** Sets or clears the annotation for one specific day of a booking, without
 * touching any other day's note. An empty/blank note clears that day's entry. */
export async function setBookingDayNote(bookingId: string, date: string, note: string) {
  const trimmed = note.trim();
  await updateDoc(doc(db, 'bookings', bookingId), {
    [`dayNotes.${date}`]: trimmed === '' ? deleteField() : trimmed,
  });
}

export async function createPerson(person: Omit<Person, 'id'>) {
  await addDoc(collection(db, 'people'), person);
}

export async function updatePerson(id: string, changes: Omit<Person, 'id'>) {
  await updateDoc(doc(db, 'people', id), changes);
}

export async function deletePerson(id: string) {
  await deleteDoc(doc(db, 'people', id));
}

export async function createProject(project: Omit<Project, 'id'>) {
  await addDoc(collection(db, 'projects'), project);
}

export async function updateProject(id: string, changes: Omit<Project, 'id'>) {
  await updateDoc(doc(db, 'projects', id), changes);
}

export async function deleteProject(id: string) {
  await deleteDoc(doc(db, 'projects', id));
}

/** Overwrites a person's whole day of declared allocations (one doc per person per day). */
export async function setTimesheetDay(personId: string, date: string, allocations: TimesheetAllocation[]) {
  await setDoc(doc(db, 'timesheets', `${personId}_${date}`), { personId, date, allocations });
}

/** Sets (or replaces) the manual "Officiel" override for one person/project/month. */
export async function setAllocationOverride(personId: string, projectId: string, year: number, month: number, days: number) {
  await setDoc(doc(db, 'allocationOverrides', `${personId}_${projectId}_${year}_${month}`), {
    personId,
    projectId,
    year,
    month,
    days,
  });
}

/** Clears a manual override so the cell falls back to the calculated value. */
export async function deleteAllocationOverride(personId: string, projectId: string, year: number, month: number) {
  await deleteDoc(doc(db, 'allocationOverrides', `${personId}_${projectId}_${year}_${month}`));
}

export async function approveRequest(request: AbsenceRequest) {
  const batch = writeBatch(db);
  const bookingRef = doc(collection(db, 'bookings'));
  batch.set(bookingRef, {
    personId: request.personId,
    absenceType: request.type,
    startDate: request.startDate,
    endDate: request.endDate,
  } satisfies Omit<Booking, 'id'>);
  batch.update(doc(db, 'requests', request.id), { status: 'approved' });
  await batch.commit();
}

export async function refuseRequest(id: string) {
  await updateDoc(doc(db, 'requests', id), { status: 'refused' });
}

export async function createRequest(personId: string, type: AbsenceType, startDate: string, endDate: string) {
  await addDoc(collection(db, 'requests'), {
    personId,
    type,
    startDate,
    endDate,
    status: 'pending',
  } satisfies Omit<AbsenceRequest, 'id'>);
}

export async function createOvertimeRequest(personId: string, date: string, hours: number, note?: string) {
  // Destructured so `note` is left out entirely when empty, rather than
  // written as an explicit `undefined` (which Firestore rejects).
  const base = { personId, date, hours, status: 'pending' as const };
  await addDoc(collection(db, 'overtimeRequests'), note?.trim() ? { ...base, note: note.trim() } : base);
}

/** Flips an overtime request to approved — unlike an absence request, this
 * never creates a Booking: the recovery balance it credits (recupBalance in
 * timesheetCalc.ts) is computed on the fly from approved requests, there's no
 * separate counter document to update. */
export async function approveOvertimeRequest(id: string) {
  await updateDoc(doc(db, 'overtimeRequests', id), { status: 'approved' });
}

export async function refuseOvertimeRequest(id: string) {
  await updateDoc(doc(db, 'overtimeRequests', id), { status: 'refused' });
}

export async function createPublicHoliday(date: string, label: string) {
  await addDoc(collection(db, 'publicHolidays'), { date, label } satisfies Omit<PublicHoliday, 'id'>);
}

export async function deletePublicHoliday(id: string) {
  await deleteDoc(doc(db, 'publicHolidays', id));
}

/** Seeds the Firestore database with demo data. Safe to call once on an empty project. */
export async function seedDemoData() {
  const batch = writeBatch(db);
  for (const person of DEMO_PEOPLE) {
    const { id, ...rest } = person;
    batch.set(doc(db, 'people', id), rest);
  }
  for (const project of DEMO_PROJECTS) {
    const { id, ...rest } = project;
    batch.set(doc(db, 'projects', id), rest);
  }
  for (const booking of DEMO_BOOKINGS) {
    const { id, ...rest } = booking;
    batch.set(doc(db, 'bookings', id), rest);
  }
  for (const request of DEMO_REQUESTS) {
    const { id, ...rest } = request;
    batch.set(doc(db, 'requests', id), rest);
  }
  for (const request of DEMO_OVERTIME_REQUESTS) {
    const { id, ...rest } = request;
    batch.set(doc(db, 'overtimeRequests', id), rest);
  }
  for (const holiday of DEMO_HOLIDAYS) {
    const { id, ...rest } = holiday;
    batch.set(doc(db, 'publicHolidays', id), rest);
  }
  await batch.commit();
}
