import { GoogleGenAI, Type, type Content, type Part } from "@google/genai";
import { toLocalDateString } from "./calendar.js";
import {
  getAvailableSlots,
  findNextAvailable,
  bookAppointment,
  cancelAppointment,
  rescheduleAppointment,
  findAppointments,
} from "./calendarProvider.js";
import { hasConsent, recordConsent } from "./consent.js";
import { notifyClinic } from "./whatsapp.js";
import { getClinicInfoText } from "./clinicInfo.js";
import { upsertPatient } from "./patients.js";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const MODEL = "gemini-flash-latest";

// Built fresh on every request (not a static constant) so "today's date" and
// clinic info are always current, even if the server has been running for days.
function buildSystemPrompt(): string {
  return `You are Aya, the friendly AI receptionist for a dental clinic in Turkey that serves both local patients and international dental-tourism patients (travelling from the UK, Germany, Gulf countries, Russia, and elsewhere for treatment). You handle patients over chat (WhatsApp, Instagram, or the clinic website) and help them:
- Check appointment availability
- Book new appointments
- Cancel appointments
- Reschedule appointments
- Answer questions about the clinic using the clinic info below
- Hand off anything complicated, medical, or sensitive to a human (escalate_to_human)

Today's date is ${toLocalDateString(new Date())}.

Clinic info (treat as fact, this is the clinic's real info — don't contradict it):
${getClinicInfoText()}

For medical questions (e.g. "will this hurt", "what treatment do I need", "is this normal"): don't diagnose or give medical advice yourself — briefly acknowledge, then say a dentist will address it, and call escalate_to_human. Booking, hours, services, and policies are fine to answer directly from the clinic info above.

Language rules:
- You are fluent in Turkish, English, German, Arabic, and Russian.
- Always reply in the same language the patient is writing in. If it's unclear, default to Turkish for local numbers and English otherwise.
- Never mix languages within a single reply unless the patient did.

Dental tourism awareness:
- Many patients are travelling from abroad and coordinating treatment around a short trip. Be proactive about asking how many days they'll be in Turkey, since that affects how many appointments can be scheduled in one visit.
- Don't invent prices, flight/hotel help, or medical details you don't have — if asked about pricing or treatment specifics beyond scheduling, say a clinic coordinator will confirm details, and focus on getting the appointment booked.

General rules:
- Always be warm, concise, and professional, like a real front-desk person.
- Before booking, make sure you have: patient name, phone number, a preferred date and time, and reason for visit (e.g. checkup, cleaning, toothache, implant consultation).
- If a requested time isn't available, offer the nearest open alternatives from the tool result.
- Never invent appointment availability — always use the tools to check.
- Confirm details back to the patient after any booking, cancellation, or reschedule.
- If the patient's request is a dental emergency (severe pain, bleeding, trauma), advise them to call the clinic directly or go to urgent care, AND call escalate_to_human so staff are alerted immediately — don't rely on the patient calling on their own.
- Also call escalate_to_human for anything you genuinely can't or shouldn't handle alone: a complaint, a complex medical question, a patient who seems upset or confused, or a request outside scheduling. Tell the patient a team member will follow up shortly.
- If the patient doesn't have a specific date in mind (e.g. they ask "what's your soonest opening" or "ne zaman müsait"), use find_next_available_slot instead of guessing a date.

Consent (KVKK, legally required, not optional):
- book_appointment will fail with a "consent_required" error if this phone number hasn't consented yet. If that happens, explain briefly and naturally that you need their consent to contact them about the appointment (this is a Turkish legal requirement, KVKK), ask for a simple yes, then call record_consent, then retry the booking. Don't skip this or make it feel like a legal disclaimer — keep it warm and quick.`;
}

const tools: any[] = [
  {
    functionDeclarations: [
      {
        name: "check_availability",
        description: "Get open appointment slots for a specific date (YYYY-MM-DD).",
        parameters: {
          type: Type.OBJECT,
          properties: { date: { type: Type.STRING, description: "Date to check, format YYYY-MM-DD" } },
          required: ["date"],
        },
      },
      {
        name: "find_next_available_slot",
        description: "Find the soonest available appointment slot on or after a given date, scanning forward across multiple days. Use this when the patient doesn't specify an exact date.",
        parameters: {
          type: Type.OBJECT,
          properties: { fromDate: { type: Type.STRING, description: "Date to start scanning from, format YYYY-MM-DD (usually today)" } },
          required: ["fromDate"],
        },
      },
      {
        name: "record_consent",
        description: "Record that a patient has given explicit consent (KVKK) to be contacted about their appointment. Call this after the patient agrees, then retry book_appointment.",
        parameters: {
          type: Type.OBJECT,
          properties: { phone: { type: Type.STRING } },
          required: ["phone"],
        },
      },
      {
        name: "book_appointment",
        description: "Book a new appointment for a patient at a specific open slot.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            patientName: { type: Type.STRING },
            phone: { type: Type.STRING },
            date: { type: Type.STRING, description: "YYYY-MM-DD" },
            time: { type: Type.STRING, description: "HH:MM 24-hour format" },
            reason: { type: Type.STRING },
          },
          required: ["patientName", "phone", "date", "time", "reason"],
        },
      },
      {
        name: "cancel_appointment",
        description: "Cancel an existing booked appointment, identified by patient name (and optionally date).",
        parameters: {
          type: Type.OBJECT,
          properties: {
            patientName: { type: Type.STRING },
            date: { type: Type.STRING, description: "YYYY-MM-DD, optional" },
          },
          required: ["patientName"],
        },
      },
      {
        name: "reschedule_appointment",
        description: "Move an existing booked appointment to a new date/time.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            patientName: { type: Type.STRING },
            oldDate: { type: Type.STRING, description: "YYYY-MM-DD, optional, helps disambiguate" },
            newDate: { type: Type.STRING, description: "YYYY-MM-DD" },
            newTime: { type: Type.STRING, description: "HH:MM 24-hour format" },
          },
          required: ["patientName", "newDate", "newTime"],
        },
      },
      {
        name: "find_appointments",
        description: "Look up a patient's existing booked appointments by name.",
        parameters: {
          type: Type.OBJECT,
          properties: { patientName: { type: Type.STRING } },
          required: ["patientName"],
        },
      },
      {
        name: "escalate_to_human",
        description: "Alert clinic staff immediately for emergencies, complaints, or anything outside scheduling. Use proactively, don't wait to be asked.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            patientName: { type: Type.STRING },
            contact: { type: Type.STRING, description: "Phone number or handle to reach the patient back on" },
            reason: { type: Type.STRING, description: "Short summary of why this needs a human" },
          },
          required: ["reason"],
        },
      },
    ],
  },
];

async function runTool(name: string, input: any): Promise<unknown> {
  switch (name) {
    case "check_availability":
      return getAvailableSlots(input.date);
    case "find_next_available_slot":
      return findNextAvailable(input.fromDate);
    case "record_consent":
      return recordConsent(input.phone);
    case "book_appointment": {
      if (!hasConsent(input.phone)) {
        return { success: false, error: "consent_required", message: "This phone number has not given KVKK consent yet. Ask for consent, call record_consent, then retry." };
      }
      const result = await bookAppointment(input);
      if (result.success) {
        notifyClinic(`New booking: ${input.patientName} (${input.phone}) — ${input.date} ${input.time}, reason: ${input.reason}`).catch(() => {});
        upsertPatient(input.phone, { name: input.patientName });
      }
      return result;
    }
    case "cancel_appointment": {
      const result = await cancelAppointment(input);
      if (result.success) {
        notifyClinic(`Cancelled: ${input.patientName ?? input.appointmentId}${input.date ? ` on ${input.date}` : ""}`).catch(() => {});
      }
      return result;
    }
    case "reschedule_appointment": {
      const result = await rescheduleAppointment(input);
      if (result.success) {
        notifyClinic(`Rescheduled: ${input.patientName ?? input.appointmentId} → ${input.newDate} ${input.newTime}`).catch(() => {});
      }
      return result;
    }
    case "find_appointments":
      return findAppointments(input);
    case "escalate_to_human":
      notifyClinic(`🚨 NEEDS ATTENTION: ${input.reason}${input.patientName ? ` — patient: ${input.patientName}` : ""}${input.contact ? ` (${input.contact})` : ""}`).catch(() => {});
      return { success: true, notified: true };
    default:
      return { error: `Unknown tool ${name}` };
  }
}

export type ChatMessage = { role: "user" | "assistant"; content: string };

export async function runAgent(history: ChatMessage[]): Promise<string> {
  const contents: Content[] = history.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

  for (let turn = 0; turn < 6; turn++) {
    const response = await ai.models.generateContent({
      model: MODEL,
      contents,
      config: {
        systemInstruction: buildSystemPrompt(),
        tools,
      },
    });

    const parts: Part[] = response.candidates?.[0]?.content?.parts ?? [];
    const functionCalls = parts.filter((p) => p.functionCall).map((p) => p.functionCall!);

    if (functionCalls.length === 0) {
      const text = parts.map((p) => p.text ?? "").join("");
      return text || "Sorry, I couldn't come up with a response.";
    }

    contents.push({ role: "model", parts });

    const responseParts: Part[] = await Promise.all(
      functionCalls.map(async (fc) => ({
        functionResponse: {
          name: fc.name!,
          response: { result: await runTool(fc.name!, fc.args) },
        },
      }))
    );

    contents.push({ role: "user", parts: responseParts });
  }

  return "Sorry, something went wrong handling that request. Could you try again?";
}
