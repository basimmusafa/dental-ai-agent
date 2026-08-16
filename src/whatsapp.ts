// Sends an outgoing WhatsApp message via Meta's Cloud API.
// Needs WHATSAPP_ACCESS_TOKEN + WHATSAPP_PHONE_NUMBER_ID in .env (set up once the Meta account exists).
export async function sendWhatsAppMessage(to: string, text: string): Promise<void> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneNumberId) {
    console.warn("[whatsapp] Not configured yet (missing WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID) — skipping send.");
    return;
  }

  const res = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "text",
      text: { body: text },
    }),
  });

  if (!res.ok) {
    console.error("[whatsapp] Failed to send message:", res.status, await res.text());
  }
}

// Pings the clinic's own WhatsApp number whenever a booking/cancel/reschedule happens,
// so staff don't have to keep the admin dashboard open to notice new activity.
export async function notifyClinic(message: string): Promise<void> {
  const clinicPhone = process.env.CLINIC_NOTIFY_PHONE;
  if (!clinicPhone) return; // Not configured — silently skip, this is a nice-to-have, not required.
  await sendWhatsAppMessage(clinicPhone, `📋 ${message}`);
}

// Meta's webhook payload shape for an incoming WhatsApp message.
export interface WhatsAppIncoming {
  from: string;
  text: string;
}

export function extractWhatsAppMessage(body: any): WhatsAppIncoming | null {
  try {
    const value = body.entry?.[0]?.changes?.[0]?.value;
    const message = value?.messages?.[0];
    if (!message || message.type !== "text") return null;
    return { from: message.from, text: message.text.body };
  } catch {
    return null;
  }
}
