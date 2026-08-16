import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

// A durable patient record per phone number, so the clinic has a persistent
// history of who a patient is even across separate conversations and channels.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = path.join(__dirname, "..", "data", "patients.json");

export interface Patient {
  phone: string;
  name?: string;
  preferredLanguage?: string;
  firstContact: string;
  lastContact: string;
  notes?: string;
}

function loadPatients(): Patient[] {
  if (!existsSync(DATA_FILE)) return [];
  return JSON.parse(readFileSync(DATA_FILE, "utf-8"));
}

function savePatients(patients: Patient[]) {
  writeFileSync(DATA_FILE, JSON.stringify(patients, null, 2));
}

export function getPatient(phone: string): Patient | undefined {
  return loadPatients().find((p) => p.phone === phone);
}

export function upsertPatient(phone: string, updates: Partial<Omit<Patient, "phone" | "firstContact">>): Patient {
  const patients = loadPatients();
  const now = new Date().toISOString();
  let patient = patients.find((p) => p.phone === phone);
  if (!patient) {
    patient = { phone, firstContact: now, lastContact: now };
    patients.push(patient);
  }
  patient.lastContact = now;
  if (updates.name) patient.name = updates.name;
  if (updates.preferredLanguage) patient.preferredLanguage = updates.preferredLanguage;
  if (updates.notes) patient.notes = updates.notes;
  savePatients(patients);
  return patient;
}

export function getAllPatients(): Patient[] {
  return loadPatients().sort((a, b) => b.lastContact.localeCompare(a.lastContact));
}
