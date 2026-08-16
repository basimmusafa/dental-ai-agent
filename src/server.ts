import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runAgent, type ChatMessage } from "./agent.js";
import { getAllAppointments, activeBackend } from "./calendarProvider.js";
import { getSession, appendToSession, clearSession } from "./sessions.js";
import { upsertPatient, getAllPatients } from "./patients.js";
import { sendWhatsAppMessage, extractWhatsAppMessage } from "./whatsapp.js";
import { sendInstagramMessage, extractInstagramMessage } from "./instagram.js";
import { gatherAndSpeak, sayAndHangup, isGoodbye } from "./voice.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: false })); // Twilio sends form-encoded data, not JSON.
app.use(express.static(path.join(__dirname, "..", "public")));

// --- Local test chat (used by the webpage in public/index.html) ---
app.post("/api/chat", async (req, res) => {
  try {
    const history: ChatMessage[] = req.body.history ?? [];
    const reply = await runAgent(history);
    res.json({ reply });
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: err.message ?? "Something went wrong" });
  }
});

// --- Admin dashboard (read-only view of appointments, no login needed for testing) ---
app.get("/api/appointments", async (req, res) => {
  try {
    res.json(await getAllAppointments());
  } catch (err: any) {
    res.status(500).json({ error: err.message ?? "Failed to load appointments" });
  }
});

app.get("/api/patients", (req, res) => {
  res.json(getAllPatients());
});

// ============================================================
// WhatsApp (Meta Cloud API)
// ============================================================

// Verification handshake: Meta calls this once when you set up the webhook.
app.get("/webhooks/whatsapp", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (mode === "subscribe" && token === process.env.META_VERIFY_TOKEN) {
    res.status(200).send(challenge);
  } else {
    res.sendStatus(403);
  }
});

// Incoming WhatsApp messages land here.
app.post("/webhooks/whatsapp", async (req, res) => {
  res.sendStatus(200); // Acknowledge immediately, Meta expects a fast response.
  const incoming = extractWhatsAppMessage(req.body);
  if (!incoming) return; // Not a plain text message (e.g. delivery receipt) — ignore.

  const sessionKey = `whatsapp:${incoming.from}`;
  upsertPatient(incoming.from, {});
  const history = appendToSession(sessionKey, { role: "user", content: incoming.text });
  try {
    const reply = await runAgent(history);
    appendToSession(sessionKey, { role: "assistant", content: reply });
    await sendWhatsAppMessage(incoming.from, reply);
  } catch (err) {
    console.error("[whatsapp] Error handling message:", err);
  }
});

// ============================================================
// Instagram DMs (Meta Graph API — same Meta app as WhatsApp)
// ============================================================

app.get("/webhooks/instagram", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (mode === "subscribe" && token === process.env.META_VERIFY_TOKEN) {
    res.status(200).send(challenge);
  } else {
    res.sendStatus(403);
  }
});

app.post("/webhooks/instagram", async (req, res) => {
  res.sendStatus(200);
  const incoming = extractInstagramMessage(req.body);
  if (!incoming) return;

  const sessionKey = `instagram:${incoming.from}`;
  const history = appendToSession(sessionKey, { role: "user", content: incoming.text });
  try {
    const reply = await runAgent(history);
    appendToSession(sessionKey, { role: "assistant", content: reply });
    await sendInstagramMessage(incoming.from, reply);
  } catch (err) {
    console.error("[instagram] Error handling message:", err);
  }
});

// ============================================================
// Phone calls (Twilio Voice) — no Twilio account needed to test this code,
// only to actually receive a real phone call once one is set up.
// ============================================================

// Twilio hits this the moment someone calls the clinic number.
app.post("/webhooks/voice/incoming", (req, res) => {
  const callSid = req.body.CallSid as string;
  const callerPhone = req.body.From as string | undefined;
  if (callerPhone) upsertPatient(callerPhone, {});
  clearSession(`voice:${callSid}`); // Fresh conversation for a new call.
  res.type("text/xml").send(
    gatherAndSpeak(
      "Hi, thanks for calling the clinic. I'm Aya, the AI receptionist. How can I help you today?",
      "/webhooks/voice/handle-speech"
    )
  );
});

// Twilio posts here after transcribing what the caller just said.
app.post("/webhooks/voice/handle-speech", async (req, res) => {
  const callSid = req.body.CallSid as string;
  const speechText = (req.body.SpeechResult as string) ?? "";
  const sessionKey = `voice:${callSid}`;

  if (!speechText.trim()) {
    res.type("text/xml").send(gatherAndSpeak("Sorry, I didn't catch that — could you say that again?", "/webhooks/voice/handle-speech"));
    return;
  }

  const history = appendToSession(sessionKey, { role: "user", content: speechText });
  try {
    const reply = await runAgent(history);
    appendToSession(sessionKey, { role: "assistant", content: reply });

    if (isGoodbye(speechText)) {
      clearSession(sessionKey);
      res.type("text/xml").send(sayAndHangup(reply));
    } else {
      res.type("text/xml").send(gatherAndSpeak(reply, "/webhooks/voice/handle-speech"));
    }
  } catch (err) {
    console.error("[voice] Error handling call:", err);
    res.type("text/xml").send(sayAndHangup("Sorry, something went wrong on our end. Please call back in a moment."));
  }
});

// Twilio posts here when a call ends (any reason) — clean up its session.
app.post("/webhooks/voice/status", (req, res) => {
  const callSid = req.body.CallSid as string;
  if (callSid) clearSession(`voice:${callSid}`);
  res.sendStatus(200);
});

const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
app.listen(PORT, () => {
  console.log(`Dental AI agent running at http://localhost:${PORT}`);
  console.log(`Calendar backend: ${activeBackend()}${activeBackend() === "local" ? " (Google Calendar not configured yet)" : ""}`);
});
