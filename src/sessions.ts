import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { ChatMessage } from "./agent.js";

// Keeps conversation history per external user (WhatsApp number, Instagram user id, phone call id, etc.)
// so the AI remembers what was said earlier — and persists it to disk so a server
// restart (or laptop reboot) doesn't wipe an in-progress conversation.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = path.join(__dirname, "..", "data", "sessions.json");

function loadAll(): Record<string, ChatMessage[]> {
  if (!existsSync(DATA_FILE)) return {};
  return JSON.parse(readFileSync(DATA_FILE, "utf-8"));
}

function saveAll(sessions: Record<string, ChatMessage[]>) {
  writeFileSync(DATA_FILE, JSON.stringify(sessions, null, 2));
}

export function getSession(key: string): ChatMessage[] {
  const sessions = loadAll();
  return sessions[key] ?? [];
}

export function appendToSession(key: string, message: ChatMessage): ChatMessage[] {
  const sessions = loadAll();
  const history = sessions[key] ?? [];
  history.push(message);
  sessions[key] = history;
  saveAll(sessions);
  return history;
}

export function clearSession(key: string): void {
  const sessions = loadAll();
  delete sessions[key];
  saveAll(sessions);
}
