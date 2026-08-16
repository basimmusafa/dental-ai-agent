// Single entry point for booking logic. Delegates to Google Calendar once it's
// configured (GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN in .env); until then, falls
// back to the local JSON calendar so the system keeps working without it.
import * as local from "./calendar.js";
import * as googleCal from "./googleCalendar.js";
import type { Appointment } from "./calendar.js";

const useGoogle = googleCal.isConfigured();

export function activeBackend(): "google" | "local" {
  return useGoogle ? "google" : "local";
}

export async function getAvailableSlots(dateStr: string) {
  return useGoogle ? googleCal.getAvailableSlots(dateStr) : local.getAvailableSlots(dateStr);
}

export async function findNextAvailable(fromDateStr: string, daysToScan = 14) {
  return useGoogle ? googleCal.findNextAvailable(fromDateStr, daysToScan) : local.findNextAvailable(fromDateStr, daysToScan);
}

export async function bookAppointment(input: { patientName: string; phone: string; date: string; time: string; reason: string }) {
  return useGoogle ? googleCal.bookAppointment(input) : local.bookAppointment(input);
}

export async function cancelAppointment(input: { appointmentId?: string; patientName?: string; date?: string }) {
  return useGoogle ? googleCal.cancelAppointment(input) : local.cancelAppointment(input);
}

export async function rescheduleAppointment(input: {
  appointmentId?: string;
  patientName?: string;
  oldDate?: string;
  newDate: string;
  newTime: string;
}) {
  return useGoogle ? googleCal.rescheduleAppointment(input) : local.rescheduleAppointment(input);
}

export async function findAppointments(input: { patientName?: string; phone?: string }): Promise<Appointment[]> {
  return useGoogle ? googleCal.findAppointments(input) : local.findAppointments(input);
}

export async function getAllAppointments(): Promise<Appointment[]> {
  return useGoogle ? googleCal.getAllAppointments() : local.getAllAppointments();
}
