import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = path.join(__dirname, "..", "data", "appointments.json");

export interface Appointment {
  id: string;
  patientName: string;
  phone: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM (24h)
  reason: string;
  status: "booked" | "cancelled";
}

const CLINIC_OPEN_HOUR = 9;
const CLINIC_CLOSE_HOUR = 17;
const SLOT_MINUTES = 30;

function loadAppointments(): Appointment[] {
  if (!existsSync(DATA_FILE)) return [];
  return JSON.parse(readFileSync(DATA_FILE, "utf-8"));
}

function saveAppointments(appointments: Appointment[]) {
  writeFileSync(DATA_FILE, JSON.stringify(appointments, null, 2));
}

// Formats a Date as YYYY-MM-DD using its LOCAL calendar date, not UTC.
// toISOString() converts to UTC first, which silently shifts the date backward
// by a day in any timezone ahead of UTC (e.g. Turkey, UTC+3) — that bug once
// made findNextAvailable suggest a slot in the past.
export function toLocalDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isWeekday(date: Date): boolean {
  const day = date.getDay();
  return day >= 1 && day <= 5;
}

function allSlotsForDate(dateStr: string): string[] {
  const slots: string[] = [];
  for (let hour = CLINIC_OPEN_HOUR; hour < CLINIC_CLOSE_HOUR; hour++) {
    for (let min = 0; min < 60; min += SLOT_MINUTES) {
      slots.push(`${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`);
    }
  }
  return slots;
}

export function getAvailableSlots(dateStr: string): { date: string; available: string[]; note?: string } {
  const date = new Date(dateStr + "T00:00:00");
  if (isNaN(date.getTime())) {
    return { date: dateStr, available: [], note: "Invalid date format, expected YYYY-MM-DD" };
  }
  if (!isWeekday(date)) {
    return { date: dateStr, available: [], note: "Clinic is closed on weekends" };
  }
  const appointments = loadAppointments();
  const bookedTimes = new Set(
    appointments.filter((a) => a.date === dateStr && a.status === "booked").map((a) => a.time)
  );
  const available = allSlotsForDate(dateStr).filter((t) => !bookedTimes.has(t));
  return { date: dateStr, available };
}

export function findNextAvailable(fromDateStr: string, daysToScan = 14): { date: string; available: string[] } | { error: string } {
  const from = new Date(fromDateStr + "T00:00:00");
  if (isNaN(from.getTime())) {
    return { error: "Invalid date format, expected YYYY-MM-DD" };
  }
  for (let i = 0; i < daysToScan; i++) {
    const candidate = new Date(from);
    candidate.setDate(from.getDate() + i);
    const candidateStr = toLocalDateString(candidate);
    const { available, note } = getAvailableSlots(candidateStr);
    if (!note && available.length > 0) {
      return { date: candidateStr, available };
    }
  }
  return { error: `No availability found in the next ${daysToScan} days` };
}

export function bookAppointment(input: {
  patientName: string;
  phone: string;
  date: string;
  time: string;
  reason: string;
}): { success: boolean; appointment?: Appointment; error?: string } {
  const { available, note } = getAvailableSlots(input.date);
  if (note) return { success: false, error: note };
  if (!available.includes(input.time)) {
    return { success: false, error: `Time ${input.time} on ${input.date} is not available. Open slots: ${available.join(", ") || "none"}` };
  }
  const appointments = loadAppointments();
  const appointment: Appointment = {
    id: `apt_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    patientName: input.patientName,
    phone: input.phone,
    date: input.date,
    time: input.time,
    reason: input.reason,
    status: "booked",
  };
  appointments.push(appointment);
  saveAppointments(appointments);
  return { success: true, appointment };
}

export function cancelAppointment(input: { appointmentId?: string; patientName?: string; date?: string }): {
  success: boolean;
  cancelled?: Appointment[];
  error?: string;
} {
  const appointments = loadAppointments();
  let matches: Appointment[];
  if (input.appointmentId) {
    matches = appointments.filter((a) => a.id === input.appointmentId && a.status === "booked");
  } else if (input.patientName) {
    matches = appointments.filter(
      (a) =>
        a.status === "booked" &&
        a.patientName.toLowerCase() === input.patientName!.toLowerCase() &&
        (!input.date || a.date === input.date)
    );
  } else {
    return { success: false, error: "Need either appointmentId or patientName to find the appointment" };
  }
  if (matches.length === 0) {
    return { success: false, error: "No matching booked appointment found" };
  }
  for (const m of matches) m.status = "cancelled";
  saveAppointments(appointments);
  return { success: true, cancelled: matches };
}

export function rescheduleAppointment(input: {
  appointmentId?: string;
  patientName?: string;
  oldDate?: string;
  newDate: string;
  newTime: string;
}): { success: boolean; appointment?: Appointment; error?: string } {
  const appointments = loadAppointments();
  let existing: Appointment | undefined;
  if (input.appointmentId) {
    existing = appointments.find((a) => a.id === input.appointmentId && a.status === "booked");
  } else if (input.patientName) {
    existing = appointments.find(
      (a) =>
        a.status === "booked" &&
        a.patientName.toLowerCase() === input.patientName!.toLowerCase() &&
        (!input.oldDate || a.date === input.oldDate)
    );
  }
  if (!existing) {
    return { success: false, error: "No matching booked appointment found to reschedule" };
  }
  const { available, note } = getAvailableSlots(input.newDate);
  if (note) return { success: false, error: note };
  if (!available.includes(input.newTime)) {
    return {
      success: false,
      error: `Time ${input.newTime} on ${input.newDate} is not available. Open slots: ${available.join(", ") || "none"}`,
    };
  }
  existing.date = input.newDate;
  existing.time = input.newTime;
  saveAppointments(appointments);
  return { success: true, appointment: existing };
}

export function getAllAppointments(): Appointment[] {
  return loadAppointments().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

export function findAppointments(input: { patientName?: string; phone?: string }): Appointment[] {
  const appointments = loadAppointments();
  return appointments.filter(
    (a) =>
      a.status === "booked" &&
      (!input.patientName || a.patientName.toLowerCase() === input.patientName.toLowerCase()) &&
      (!input.phone || a.phone === input.phone)
  );
}
