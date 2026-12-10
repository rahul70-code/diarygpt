/**
 * "Me" profile: a short summary of the user, kept up to date from their diary entries and
 * injected into chat prompts as background. Stored encrypted; the user can read, edit,
 * pin facts, rebuild, clear or switch off automatic updates (routes/profile.js).
 */
import { Entries } from "../db/models/entries.js";
import { Profiles } from "../db/models/profiles.js";
import { generateText } from "./llm.js";
import { encrypt, decrypt } from "./encryption.js";
import { PROFILE_UPDATE_PROMPT, profileBlock } from "./prompts.js";

export const MAX_SUMMARY_CHARS = 4500;
export const MAX_PINNED_CHARS = 1500;
const BATCH_ENTRIES = 6;          // entries sent to the model per call
const BATCH_CHARS = 9000;         // ...and a character budget per call
const ENTRY_CHARS = 2500;         // long entries are truncated for the profile
const DEBOUNCE_MS = Number(process.env.PROFILE_DEBOUNCE_MS ?? 20_000);

const running = new Map();   // userId -> true while an update is in progress
const rerun = new Set();     // update requested while one was running
const timers = new Map();    // userId -> debounce timer

function parseHashes(value) {
  try {
    const arr = JSON.parse(value || "[]");
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function toView(row) {
  return {
    summary: row?.summary_encrypted ? decrypt(row.summary_encrypted) : "",
    pinned: row?.pinned_encrypted ? decrypt(row.pinned_encrypted) : "",
    autoUpdate: row ? Number(row.auto_update) !== 0 : true,
    updatedAt: row?.updated_at ?? null,
    entriesCovered: row ? parseHashes(row.covered_hashes).length : 0,
  };
}

export async function getProfile(userId) {
  const view = toView(await Profiles.getByUser(userId));
  return { ...view, busy: running.has(userId) };
}

/** Text block to append to a system prompt, or "" when the user has no profile. */
export async function profileForPrompt(userId) {
  try {
    const { summary, pinned } = toView(await Profiles.getByUser(userId));
    return profileBlock({ summary, pinned });
  } catch (err) {
    console.warn("[profile] could not load profile:", err.message);
    return "";
  }
}

export async function saveEdits(userId, { summary, pinned, autoUpdate }) {
  const data = {};
  if (typeof summary === "string") {
    const s = summary.trim().slice(0, MAX_SUMMARY_CHARS);
    data.summary_encrypted = s ? encrypt(s) : null;
  }
  if (typeof pinned === "string") {
    const p = pinned.trim().slice(0, MAX_PINNED_CHARS);
    data.pinned_encrypted = p ? encrypt(p) : null;
  }
  if (typeof autoUpdate === "boolean") data.auto_update = autoUpdate ? 1 : 0;
  return toView(await Profiles.save(userId, data));
}

/** Forget the generated summary and what has been folded in. Pinned facts are kept. */
export async function clearSummary(userId) {
  return toView(await Profiles.save(userId, { summary_encrypted: null, covered_hashes: "[]" }));
}

function cleanModelOutput(text) {
  return String(text || "")
    .replace(/^```[a-z]*\n?/i, "")
    .replace(/\n?```$/i, "")
    .trim()
    .slice(0, MAX_SUMMARY_CHARS);
}

function formatEntry(e) {
  const when = String(e.written_at || "").slice(0, 10);
  return `[${when}] ${e.title}\n${e.body.slice(0, ENTRY_CHARS)}`;
}

/** Split entries (oldest first) into batches that fit one model call. */
function toBatches(entries) {
  const batches = [];
  let cur = [];
  let chars = 0;
  for (const e of entries) {
    const size = Math.min(e.body.length, ENTRY_CHARS) + 40;
    if (cur.length && (cur.length >= BATCH_ENTRIES || chars + size > BATCH_CHARS)) {
      batches.push(cur);
      cur = [];
      chars = 0;
    }
    cur.push(e);
    chars += size;
  }
  if (cur.length) batches.push(cur);
  return batches;
}

/**
 * Fold new (or all, when `rebuild`) entries into the profile.
 * Never throws: failures are logged and retried on the next trigger.
 * @returns {Promise<{ updated: boolean, folded: number }>}
 */
export async function updateProfile(userId, { rebuild = false, force = false } = {}) {
  if (running.has(userId)) {
    rerun.add(userId);
    return { updated: false, folded: 0 };
  }
  running.set(userId, true);
  try {
    const row = await Profiles.getByUser(userId);
    if (!force && !rebuild && row && Number(row.auto_update) === 0) return { updated: false, folded: 0 };

    let summary = rebuild ? "" : row?.summary_encrypted ? decrypt(row.summary_encrypted) : "";
    let covered = rebuild ? [] : parseHashes(row?.covered_hashes);

    const rows = await Entries.getAllByUser(userId);
    const pending = rows
      .filter((r) => !covered.includes(r.content_hash))
      .sort((a, b) => String(a.written_at).localeCompare(String(b.written_at)))
      .map((r) => ({
        hash: r.content_hash,
        title: decrypt(r.title_encrypted),
        body: decrypt(r.body_encrypted),
        written_at: r.written_at,
      }));
    if (!pending.length) return { updated: false, folded: 0 };

    let folded = 0;
    for (const batch of toBatches(pending)) {
      const message =
        `CURRENT PROFILE:\n${summary || "(empty)"}\n\nNEW DIARY ENTRIES (oldest first):\n\n` +
        batch.map(formatEntry).join("\n\n---\n\n");
      const next = cleanModelOutput(await generateText(PROFILE_UPDATE_PROMPT, message));
      if (!next) throw new Error("model returned an empty profile");
      summary = next;
      covered = [...covered, ...batch.map((b) => b.hash)];
      folded += batch.length;
      // Save after every batch so progress survives a later failure
      await Profiles.save(userId, { summary_encrypted: encrypt(summary), covered_hashes: JSON.stringify(covered) });
    }
    console.log(`[profile] updated for user ${userId.slice(0, 8)} (${folded} entries folded in)`);
    return { updated: true, folded };
  } catch (err) {
    console.warn(`[profile] update failed (will retry on the next trigger): ${err.message}`);
    return { updated: false, folded: 0 };
  } finally {
    running.delete(userId);
    if (rerun.delete(userId)) scheduleProfileUpdate(userId);
  }
}

/** Debounced: five quick saves cause a single update. Keeps the request's AI-provider context. */
export function scheduleProfileUpdate(userId) {
  clearTimeout(timers.get(userId));
  const t = setTimeout(() => {
    timers.delete(userId);
    updateProfile(userId).catch(() => {});
  }, DEBOUNCE_MS);
  t.unref?.();
  timers.set(userId, t);
}
