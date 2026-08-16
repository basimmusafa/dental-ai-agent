// One-time setup: run this once after adding GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env.
// It opens a consent screen, catches the redirect, and prints/saves a refresh token.
// Usage: npx tsx src/scripts/googleAuth.ts
import "dotenv/config";
import { google } from "googleapis";
import express from "express";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { OAUTH_REDIRECT_URI } from "../googleCalendar.js";

const clientId = process.env.GOOGLE_CLIENT_ID;
const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

if (!clientId || !clientSecret) {
  console.error("Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET in .env — add those first (see plain-English steps).");
  process.exit(1);
}

const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, OAUTH_REDIRECT_URI);
const authUrl = oauth2Client.generateAuthUrl({
  access_type: "offline",
  prompt: "consent", // forces a refresh_token even on repeat runs
  scope: ["https://www.googleapis.com/auth/calendar"],
});

console.log("\nOpen this URL in your browser and approve access:\n");
console.log(authUrl);
console.log("\nWaiting for you to approve...\n");

const port = 53682;
const app = express();

const server = app.listen(port, () => {});

app.get("/oauth2callback", async (req, res) => {
  const code = req.query.code as string;
  if (!code) {
    res.send("No code received — something went wrong. Check the terminal and try again.");
    return;
  }
  try {
    const { tokens } = await oauth2Client.getToken(code);
    res.send("<h2>Success — you can close this tab and go back to the terminal.</h2>");

    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const envPath = path.join(__dirname, "..", "..", ".env");
    let envContent = readFileSync(envPath, "utf-8");

    const setLine = (content: string, key: string, value: string) => {
      const line = `${key}=${value}`;
      const regex = new RegExp(`^${key}=.*$`, "m");
      return regex.test(content) ? content.replace(regex, line) : content + `\n${line}\n`;
    };

    envContent = setLine(envContent, "GOOGLE_REFRESH_TOKEN", tokens.refresh_token ?? "");
    writeFileSync(envPath, envContent);

    console.log("Saved GOOGLE_REFRESH_TOKEN to .env. Google Calendar is now connected!");
    console.log("Restart the dental-ai-agent server to pick it up.");
  } catch (err: any) {
    console.error("Failed to exchange code for tokens:", err.message);
    res.send("Something went wrong — check the terminal.");
  } finally {
    setTimeout(() => server.close(), 1000);
  }
});
