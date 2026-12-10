import { Router } from "express";
import { getProfile, saveEdits, clearSummary, updateProfile, MAX_SUMMARY_CHARS, MAX_PINNED_CHARS } from "../services/profile.js";

const router = Router();

// GET /api/profile — the user's "Me" profile
router.get("/", async (req, res) => {
  try {
    res.json(await getProfile(req.user.id));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// PUT /api/profile — edit the summary, pinned facts, or the auto-update switch
router.put("/", async (req, res) => {
  try {
    const { summary, pinned, autoUpdate } = req.body ?? {};
    if (typeof summary === "string" && summary.length > MAX_SUMMARY_CHARS)
      return res.status(400).json({ error: `Summary is limited to ${MAX_SUMMARY_CHARS} characters.` });
    if (typeof pinned === "string" && pinned.length > MAX_PINNED_CHARS)
      return res.status(400).json({ error: `Pinned facts are limited to ${MAX_PINNED_CHARS} characters.` });
    await saveEdits(req.user.id, { summary, pinned, autoUpdate });
    res.json(await getProfile(req.user.id));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// POST /api/profile/rebuild — regenerate from all entries (runs in the background)
router.post("/rebuild", async (req, res) => {
  const current = await getProfile(req.user.id).catch(() => null);
  if (current?.busy) return res.status(202).json({ ...current, started: false });
  updateProfile(req.user.id, { rebuild: true, force: true }).catch(() => {});
  res.status(202).json({ ...(current ?? {}), busy: true, started: true });
});

// DELETE /api/profile — forget the generated summary (pinned facts stay)
router.delete("/", async (req, res) => {
  try {
    await clearSummary(req.user.id);
    res.json(await getProfile(req.user.id));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

export default router;
