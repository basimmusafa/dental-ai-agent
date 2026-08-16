import { google } from "googleapis";
import { toLocalDateString, type Appointment } from "./calendar.js";

const CLINIC_OPEN_HOUR = 9;
const CLINIC_CLOSE_HOUR = 17;
const SLOT_MINUTES = 30;
const SOURCE_TAG = "dental-ai-agent";
export const OAUTH_REDIRECT_URI = "http://localhost:53682/oauth2callback";

function getOAuthClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) return null;
  const client = new google.auth.OAuth2(clientId, clientSecret, OAUTH_REDIRECT_URI);
  client.setCredentials({ refresh_token: refreshToken });
  return client;
}

export function isConfigured(): boolean {
  return getOAuthClient() !== null;
}

function calendar() {
  const auth = getOAuthClient();
  if (!auth) throw new Error("Google Calendar is not configured (missing GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN)");
  return google.calendar({ version: "v3", auth });
}

function calendarId(): string {
  return process.env.GOOGLE_CALENDAR_ID || "primary";
}

function isWeekday(date: Date): boolean {
  const day = date.getDay();
  return day >= 1 && day <= 5;
}

function allSlotsForDate(): string[] {
  const slots: string[] = [];
  for (let hour = CLINIC_OPEN_HOUR; hour < CLINIC_CLOSE_HOUR; hour++) {
    for (let min = 0; min < 60; min += SLOT_MINUTES) {
      slots.push(`${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`);
    }
  }
  return slots;
}

function eventToAppointment(e: any, statusOverride?: "booked" | "cancelled"): Appointment {
  const start = e.start?.dateTime ? new Date(e.start.dateTime) : new Date();
  const priv = e.extendedProperties?.private ?? {};
  return {
    id: e.id,
    patientName: priv.patientName ?? "Unknown",
    phone: priv.phone ?? "",
    date: toLocalDateString(start),
    time: `${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}`,
    reason: priv.reason ?? "",
    status: statusOverride ?? "booked",
  };
}

async function listEventsForDay(dateStr: string) {
  const cal = calendar();
  const start = new Date(dateStr + "T00:00:00");
  const end = new Date(dateStr + "T23:59:59");
  const res = await cal.events.list({
    calendarId: calendarId(),
    timeMin: start.toISOString(),
    timeMax: end.toISOString(),
    singleEvents: true,
    privateExtendedProperty: [`source=${SOURCE_TAG}`],
  });
  return res.data.items ?? [];
}

async function findMatchingEvents(input: { patientName?: string; phone?: string; dateFrom?: string }) {
  const cal = calendar();
  const privateExtendedProperty = [`source=${SOURCE_TAG}`];
  if (input.phone) privateExtendedProperty.push(`phone=${input.phone}`);
  const timeMin = input.dateFrom ? new Date(input.dateFrom + "T00:00:00").toISOString() : new Date().toISOString();
  const timeMax = new Date(Date.now() + 1000 * 60 * 60 * 24 * 365).toISOString();
  const res = await cal.events.list({
    calendarId: calendarId(),
    privateExtendedProperty,
    timeMin,
    timeMax,
    singleEvents: true,
    maxResults: 50,
  });
  let events = res.data.items ?? [];
  if (input.patientName) {
    const target = input.patientName.toLowerCase();
    events = events.filter((e) => (e.extendedProperties?.private?.patientName ?? "").toLowerCase() === target);
  }
  return events;
}

export async function getAvailableSlots(dateStr: string): Promise<{ date: string; available: string[]; note?: string }> {
  const date = new Date(dateStr + "T00:00:00");
  if (isNaN(date.getTime())) return { date: dateStr, available: [], note: "Invalid date format, expected YYYY-MM-DD" };
  if (!isWeekday(date)) return { date: dateStr, available: [], note: "Clinic is closed on weekends" };

  const events = await listEventsForDay(dateStr);
  const bookedTimes = new Set(
    events
      .map((e) => {
        const startStr = e.start?.dateTime;
        if (!startStr) return null;
        const d = new Date(startStr);
        return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      })
      .filter((t): t is string => t !== null)
  );
  const available = allSlotsForDate().filter((t) => !bookedTimes.has(t));
  return { date: dateStr, available };
}

export async function findNextAvailable(
  fromDateStr: string,
  daysToScan = 14
): Promise<{ date: string; available: string[] } | { error: string }> {
  const from = new Date(fromDateStr + "T00:00:00");
  if (isNaN(from.getTime())) return { error: "Invalid date format, expected YYYY-MM-DD" };
  for (let i = 0; i < daysToScan; i++) {
    const candidate = new Date(from);
    candidate.setDate(from.getDate() + i);
    const candidateStr = toLocalDateString(candidate);
    const { available, note } = await getAvailableSlots(candidateStr);
    if (!note && available.length > 0) return { date: candidateStr, available };
  }
  return { error: `No availability found in the next ${daysToScan} days` };
}

export async function bookAppointment(input: {
  patientName: string;
  phone: string;
  date: string;
  time: string;
  reason: string;
}): Promise<{ success: boolean; appointment?: Appointment; error?: string }> {
  const { available, note } = await getAvailableSlots(input.date);
  if (note) return { success: false, error: note };
  if (!available.includes(input.time)) {
    return { success: false, error: `Time ${input.time} on ${input.date} is not available. Open slots: ${available.join(", ") || "none"}` };
  }

  const [hour, min] = input.time.split(":").map(Number);
  const start = new Date(input.date + "T00:00:00");
  start.setHours(hour, min, 0, 0);
  const end = new Date(start.getTime() + SLOT_MINUTES * 60000);

  const cal = calendar();
  const event = await cal.events.insert({
    calendarId: calendarId(),
    requestBody: {
      summary: `${input.reason} — ${input.patientName}`,
      description: `Phone: ${input.phone}\nBooked via AI receptionist`,
      start: { dateTime: start.toISOString() },
      end: { dateTime: end.toISOString() },
      extendedProperties: {
        private: { source: SOURCE_TAG, patientName: input.patientName, phone: input.phone, reason: input.reason },
      },
    },
  });

  return { success: true, appointment: eventToAppointment(event.data) };
}

export async function cancelAppointment(input: {
  appointmentId?: string;
  patientName?: string;
  date?: string;
}): Promise<{ success: boolean; cancelled?: Appointment[]; error?: string }> {
  const cal = calendar();
  let events: any[];
  if (input.appointmentId) {
    events = [{ id: input.appointmentId }];
  } else if (input.patientName) {
    events = await findMatchingEvents({ patientName: input.patientName, dateFrom: input.date });
  } else {
    return { success: false, error: "Need either appointmentId or patientName to find the appointment" };
  }
  if (events.length === 0) return { success: false, error: "No matching booked appointment found" };

  const cancelled: Appointment[] = [];
  for (const e of events) {
    const full = e.extendedProperties ? e : (await cal.events.get({ calendarId: calendarId(), eventId: e.id! })).data;
    await cal.events.delete({ calendarId: calendarId(), eventId: e.id! });
    cancelled.push(eventToAppointment(full, "cancelled"));
  }
  return { success: true, cancelled };
}

export async function rescheduleAppointment(input: {
  appointmentId?: string;
  patientName?: string;
  oldDate?: string;
  newDate: string;
  newTime: string;
}): Promise<{ success: boolean; appointment?: Appointment; error?: string }> {
  const cal = calendar();
  let event: any;
  if (input.appointmentId) {
    event = (await cal.events.get({ calendarId: calendarId(), eventId: input.appointmentId })).data;
  } else if (input.patientName) {
    const events = await findMatchingEvents({ patientName: input.patientName, dateFrom: input.oldDate });
    event = events[0];
  }
  if (!event) return { success: false, error: "No matching booked appointment found to reschedule" };

  const { available, note } = await getAvailableSlots(input.newDate);
  if (note) return { success: false, error: note };
  if (!available.includes(input.newTime)) {
    return {
      success: false,
      error: `Time ${input.newTime} on ${input.newDate} is not available. Open slots: ${available.join(", ") || "none"}`,
    };
  }

  const [hour, min] = input.newTime.split(":").map(Number);
  const start = new Date(input.newDate + "T00:00:00");
  start.setHours(hour, min, 0, 0);
  const end = new Date(start.getTime() + SLOT_MINUTES * 60000);

  const updated = await cal.events.patch({
    calendarId: calendarId(),
    eventId: event.id!,
    requestBody: { start: { dateTime: start.toISOString() }, end: { dateTime: end.toISOString() } },
  });

  return { success: true, appointment: eventToAppointment(updated.data) };
}

export async function findAppointments(input: { patientName?: string; phone?: string }): Promise<Appointment[]> {
  const events = await findMatchingEvents(input);
  return events.map((e) => eventToAppointment(e));
}

export async function getAllAppointments(): Promise<Appointment[]> {
  const cal = calendar();
  const res = await cal.events.list({
    calendarId: calendarId(),
    privateExtendedProperty: [`source=${SOURCE_TAG}`],
    timeMin: new Date(Date.now() - 1000 * 60 * 60 * 24 * 30).toISOString(),
    timeMax: new Date(Date.now() + 1000 * 60 * 60 * 24 * 365).toISOString(),
    singleEvents: true,
    orderBy: "startTime",
    maxResults: 250,
  });
  return (res.data.items ?? []).map((e) => eventToAppointment(e));
}
