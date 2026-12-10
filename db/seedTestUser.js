/**
 * Default test user with 10 fictional diary entries, created automatically at server start
 * when TEST_USER_EMAIL and TEST_USER_PASSWORD are set (see render.yaml).
 *
 * Idempotent: the user and each entry are created only if missing, and missing analysis /
 * embeddings are retried on the next start, so restarts never duplicate anything.
 * The data is fictional. The credentials are public, so never put real entries in this account.
 */
import { readFileSync } from "fs";
import { createHash } from "crypto";
import argon2 from "argon2";
import { v4 as uuidv4 } from "uuid";
import { Users } from "./models/users.js";
import { Entries } from "./models/entries.js";
import { Analysis } from "./models/analysis.js";
import { Embeddings } from "./models/embeddings.js";
import { analyzeEntry } from "../services/llm.js";
import { generateEmbedding } from "../services/embedding.js";
import { encrypt } from "../services/encryption.js";
import { updateProfile } from "../services/profile.js";

const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

export async function seedTestUser() {
  const email = process.env.TEST_USER_EMAIL;
  const password = process.env.TEST_USER_PASSWORD;
  if (!email || !password) return;

  const samples = JSON.parse(readFileSync(new URL("./sampleEntries.json", import.meta.url), "utf-8"));

  let user = await Users.getByEmail(email);
  if (!user) {
    user = await Users.create({
      id: uuidv4(),
      email,
      encryption_key_hash: await argon2.hash(password),
      storage_mode: process.env.STORAGE_MODE || "local",
      embedding_provider: process.env.EMBEDDING_PROVIDER || "ollama",
    });
    console.log(`[seed] created test user ${email}`);
  }

  // 1. Entries first, so they show up in the UI immediately
  const existing = await Entries.getAllByUser(user.id);
  const entries = [];
  for (const s of samples) {
    const hash = sha256(s.body);
    let entry = existing.find((e) => e.content_hash === hash);
    if (!entry) {
      entry = await Entries.create({
        id: uuidv4(),
        user_id: user.id,
        title_encrypted: encrypt(s.title),
        body_encrypted: encrypt(s.body),
        content_hash: hash,
        written_at: new Date(Date.now() - s.daysAgo * 86_400_000).toISOString(),
      });
    }
    entries.push({ entry, sample: s });
  }
  console.log(`[seed] ${entries.length} sample entries present for ${email}`);

  // 2. Mood analysis + embeddings, only where missing (retried on the next start if a model is down)
  for (const { entry, sample } of entries) {
    if (!(await Analysis.getByEntry(entry.id))) {
      let a;
      try {
        a = await analyzeEntry(sample.body);
      } catch (err) {
        console.warn(`[seed] model analysis failed for "${sample.title}" (${err.message}); using built-in mood tags`);
      }
      await Analysis.create({
        id: uuidv4(),
        entry_id: entry.id,
        mood: a?.mood || sample.expectedMood,
        themes: Array.isArray(a?.themes) && a.themes.length ? a.themes : sample.themes,
        reflection_encrypted: encrypt(typeof a?.reflection === "string" ? a.reflection : ""),
        follow_up_question: typeof a?.followUpQuestion === "string" ? a.followUpQuestion : null,
      });
    }
    if ((await Embeddings.getByEntry(entry.id)).length === 0) {
      try {
        const vector = await generateEmbedding(sample.body);
        await Embeddings.create({
          id: uuidv4(),
          entry_id: entry.id,
          embedding: vector,
          model_used: process.env.EMBEDDING_PROVIDER || "ollama",
          chunk_text_encrypted: encrypt(sample.body),
          chunk_index: 0,
        });
      } catch (err) {
        console.warn(`[seed] embedding failed for "${sample.title}": ${err.message} (will retry on next start)`);
      }
    }
    await pause(1000); // stay gentle with free-tier rate limits
  }
  // 3. "Me" profile from the sample entries (only folds in entries not yet covered)
  await updateProfile(user.id);
  console.log("[seed] test user ready");
}
