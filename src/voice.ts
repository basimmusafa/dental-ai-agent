// Builds the XML ("TwiML") that tells Twilio what to say and do on a phone call.
// No Twilio account needed to write/test this code — it's just XML generation.
// Once a Twilio phone number exists, its webhook is pointed at /webhooks/voice/incoming.

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const VOICE_NAME = "Polly.Joanna"; // A natural-sounding Twilio text-to-speech voice.

// Speaks `text`, then listens for the caller's next sentence and posts it to `actionUrl`.
export function gatherAndSpeak(text: string, actionUrl: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" action="${escapeXml(actionUrl)}" method="POST" speechTimeout="auto">
    <Say voice="${VOICE_NAME}">${escapeXml(text)}</Say>
  </Gather>
  <Say voice="${VOICE_NAME}">Sorry, I didn't catch that. Goodbye for now.</Say>
</Response>`;
}

// Speaks `text` and ends the call (used for goodbyes).
export function sayAndHangup(text: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${VOICE_NAME}">${escapeXml(text)}</Say>
  <Hangup/>
</Response>`;
}

export function isGoodbye(text: string): boolean {
  const t = text.toLowerCase();
  return ["bye", "goodbye", "that's all", "thats all", "hang up", "nothing else"].some((phrase) =>
    t.includes(phrase)
  );
}
