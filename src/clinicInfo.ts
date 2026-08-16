import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.join(__dirname, "..", "data", "clinic-info.json");

// Renders data/clinic-info.json as plain text for the system prompt.
// Editing that JSON file (no code changes) changes what Aya tells patients.
export function getClinicInfoText(): string {
  const info = JSON.parse(readFileSync(FILE, "utf-8"));
  return `Clinic name: ${info.name}
Hours: ${info.hours}
Location: ${info.location}
Languages spoken: ${info.languagesSpoken.join(", ")}
Services offered: ${info.services.join(", ")}
Payment methods accepted: ${info.paymentMethods.join(", ")}
New patients: ${info.newPatients}
Cancellation policy: ${info.cancellationPolicy}
Children: ${info.childrenPolicy}
Emergencies: ${info.emergencyPolicy}
Parking: ${info.parking}`;
}
