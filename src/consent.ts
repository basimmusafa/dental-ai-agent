import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

// Turkey's KVKK law requires explicit consent before a clinic can message a patient
// about their health/appointments. This tracks that consent per phone number so
// booking can be gated on it, instead of just trusting the AI to remember to ask.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = path.join(__dirname, "..", "data", "consent.json");

interface ConsentRecord {
  phone: string;
  consentedAt: string;
}

function loadConsents(): ConsentRecord[] {
  if (!existsSync(DATA_FILE)) return [];
  return JSON.parse(readFileSync(DATA_FILE, "utf-8"));
}

function saveConsents(records: ConsentRecord[]) {
  writeFileSync(DATA_FILE, JSON.stringify(records, null, 2));
}

export function hasConsent(phone: string): boolean {
  return loadConsents().some((r) => r.phone === phone);
}

export function recordConsent(phone: string): { success: true } {
  const records = loadConsents();
  if (!records.some((r) => r.phone === phone)) {
    records.push({ phone, consentedAt: new Date().toISOString() });
    saveConsents(records);
  }
  return { success: true };
}
