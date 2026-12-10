#!/usr/bin/env node
// Loads scripts/sample-entries.json into a running DairyGPT server as a test user.
//   node scripts/load-sample-entries.js                     -> asks for email + password, uses http://localhost:3000
//   node scripts/load-sample-entries.js https://my.site     -> optional: a different server (e.g. your Render URL)
// Use a throwaway test account, not your real journal.
import { readFileSync } from "fs";
import readline from "readline";

const BASE_URL = (process.argv[2] || process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const entries = JSON.parse(readFileSync(new URL("./sample-entries.json", import.meta.url), "utf-8"));

function ask(question, { hidden = false } = {}) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) rl._writeToOutput = (text) => { if (text.includes(question)) rl.output.write(text); };
  return new Promise((resolve) => rl.question(question, (answer) => { rl.close(); if (hidden) console.log(); resolve(answer.trim()); }));
}

const EMAIL = process.env.EMAIL || (await ask("Test account email: "));
const PASSWORD = process.env.PASSWORD || (await ask("Password (min 8 chars, hidden): ", { hidden: true }));
if (!EMAIL || !PASSWORD) { console.error("Email and password are required."); process.exit(1); }
console.log(`Loading ${entries.length} entries into ${BASE_URL} …\n`);

async function post(path, body, token) {
  const res = await fetch(BASE_URL + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

let auth;
try {
  auth = await post("/api/auth/login", { email: EMAIL, password: PASSWORD });
} catch {
  console.error(`Could not reach ${BASE_URL}. Is the server running? (npm run dev in the DairyGPT folder)`);
  process.exit(1);
}
if (auth.status === 401) auth = await post("/api/auth/register", { email: EMAIL, password: PASSWORD });
if (!auth.data.token) { console.error("Could not sign in or register:", auth.status, auth.data.error); process.exit(1); }

for (const e of entries) {
  const writtenAt = new Date(Date.now() - e.daysAgo * 86_400_000).toISOString();
  const { status, data } = await post("/api/diary", { title: e.title, body: e.body, writtenAt }, auth.data.token);
  console.log(status === 201 ? "saved " : `FAILED(${status}) `, e.title, status === 201 ? "" : data.error);
  await new Promise((r) => setTimeout(r, 1500)); // be gentle with the free model/embedding quotas
}
console.log("\nDone. Analysis and embeddings finish in the background over the next minute.");
