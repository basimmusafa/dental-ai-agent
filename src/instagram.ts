// Sends an outgoing Instagram DM via Meta's Graph API.
// Needs INSTAGRAM_ACCESS_TOKEN + INSTAGRAM_PAGE_ID in .env (set up once Instagram is connected to the same Meta app).
export async function sendInstagramMessage(recipientId: string, text: string): Promise<void> {
  const token = process.env.INSTAGRAM_ACCESS_TOKEN;
  const pageId = process.env.INSTAGRAM_PAGE_ID;
  if (!token || !pageId) {
    console.warn("[instagram] Not configured yet (missing INSTAGRAM_ACCESS_TOKEN / INSTAGRAM_PAGE_ID) — skipping send.");
    return;
  }

  const res = await fetch(`https://graph.facebook.com/v21.0/${pageId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      recipient: { id: recipientId },
      message: { text },
    }),
  });

  if (!res.ok) {
    console.error("[instagram] Failed to send message:", res.status, await res.text());
  }
}

// Meta's webhook payload shape for an incoming Instagram DM.
export interface InstagramIncoming {
  from: string;
  text: string;
}

export function extractInstagramMessage(body: any): InstagramIncoming | null {
  try {
    const messaging = body.entry?.[0]?.messaging?.[0];
    const text = messaging?.message?.text;
    const from = messaging?.sender?.id;
    if (!text || !from) return null;
    return { from, text };
  } catch {
    return null;
  }
}
