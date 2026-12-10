"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import { RefreshCw, Trash2, Save, ShieldCheck } from "lucide-react";

interface Profile {
  summary: string;
  pinned: string;
  autoUpdate: boolean;
  updatedAt: string | null;
  entriesCovered: number;
  busy: boolean;
}

const MAX_SUMMARY = 4500;
const MAX_PINNED = 1500;

export default function MePage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [summary, setSummary] = useState("");
  const [pinned, setPinned] = useState("");
  const [status, setStatus] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const dirty = useRef(false);

  const authHeaders = useCallback(() => {
    const token = localStorage.getItem("dg_token");
    return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
  }, []);

  const load = useCallback(async (keepEdits = false) => {
    const res = await fetch("/api/profile", { headers: authHeaders() });
    if (res.status === 401) { router.push("/login"); return null; }
    if (!res.ok) throw new Error("Couldn't load your profile.");
    const data: Profile = await res.json();
    setProfile(data);
    if (!keepEdits || !dirty.current) {
      setSummary(data.summary);
      setPinned(data.pinned);
      dirty.current = false;
    }
    return data;
  }, [authHeaders, router]);

  useEffect(() => {
    if (!localStorage.getItem("dg_token")) { router.push("/login"); return; }
    load().catch((e) => setStatus({ type: "error", text: e.message })).finally(() => setLoading(false));
  }, [load, router]);

  // While the server is rebuilding or updating, poll until it's done
  useEffect(() => {
    if (!profile?.busy) return;
    const t = setInterval(() => { load(true).catch(() => {}); }, 3000);
    return () => clearInterval(t);
  }, [profile?.busy, load]);

  const put = async (body: Record<string, unknown>, okText: string) => {
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch("/api/profile", { method: "PUT", headers: authHeaders(), body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't save.");
      setProfile(data);
      if ("summary" in body || "pinned" in body) dirty.current = false;
      setStatus({ type: "ok", text: okText });
    } catch (e) {
      setStatus({ type: "error", text: e instanceof Error ? e.message : "Couldn't save." });
    } finally {
      setSaving(false);
    }
  };

  const rebuild = async () => {
    if (!confirm("Rebuild your profile from all entries? Your edits to the summary will be replaced. Pinned facts are kept.")) return;
    setStatus(null);
    const res = await fetch("/api/profile/rebuild", { method: "POST", headers: authHeaders() });
    if (!res.ok) { setStatus({ type: "error", text: "Couldn't start the rebuild." }); return; }
    setProfile(await res.json());
    setStatus({ type: "ok", text: "Rebuilding from your entries. This can take a minute." });
  };

  const clear = async () => {
    if (!confirm("Forget the generated summary? Pinned facts are kept.")) return;
    const res = await fetch("/api/profile", { method: "DELETE", headers: authHeaders() });
    if (!res.ok) { setStatus({ type: "error", text: "Couldn't clear the summary." }); return; }
    const data: Profile = await res.json();
    setProfile(data);
    setSummary(data.summary);
    dirty.current = false;
    setStatus({ type: "ok", text: "Summary cleared." });
  };

  if (loading) {
    return (
      <div className="flex h-screen bg-diary-cream items-center justify-center font-sans">
        <div className="w-5 h-5 border-2 border-diary-rust border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const updated = profile?.updatedAt ? new Date(profile.updatedAt).toLocaleString() : null;

  return (
    <div className="flex h-screen overflow-hidden bg-diary-cream font-sans">
      <Sidebar />
      <main className="flex-1 overflow-y-auto p-8 max-w-4xl mx-auto w-full">
        <div className="border-b border-diary-border/80 pb-6 mb-8">
          <div className="text-[10px] font-mono font-bold tracking-widest uppercase text-diary-gray mb-1.5">
            What the assistant remembers
          </div>
          <h1 className="font-serif text-3xl font-bold text-diary-charcoal">Me</h1>
          <p className="text-xs text-diary-gray font-mono mt-1">
            A short summary of you, built from your entries. It helps the chat know your people, work and goals.
          </p>
        </div>

        <div className="flex flex-col gap-8 pb-20">
          {/* Pinned facts */}
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-bold uppercase tracking-wider text-diary-charcoal">Pinned facts</h2>
            <p className="text-xs text-diary-gray">Things you want it to always know. It never changes these.</p>
            <textarea
              value={pinned}
              onChange={(e) => { setPinned(e.target.value); dirty.current = true; }}
              maxLength={MAX_PINNED}
              rows={4}
              placeholder="e.g. My name is Asha. I work night shifts. I'd rather not talk about my ex."
              className="w-full p-4 rounded-2xl border border-diary-border bg-[#FAF8F3]/60 text-sm text-diary-charcoal focus:outline-none focus:border-diary-rust"
            />
          </section>

          {/* Generated summary */}
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold uppercase tracking-wider text-diary-charcoal">Summary from your diary</h2>
              <span className="text-[10px] font-mono text-diary-gray">
                {profile?.busy
                  ? "Updating…"
                  : `${profile?.entriesCovered ?? 0} entries covered${updated ? ` · updated ${updated}` : ""}`}
              </span>
            </div>
            <textarea
              value={summary}
              onChange={(e) => { setSummary(e.target.value); dirty.current = true; }}
              maxLength={MAX_SUMMARY}
              rows={16}
              placeholder={profile?.busy ? "Building your profile…" : "Nothing yet. It appears after you write an entry, or press Rebuild."}
              className="w-full p-4 rounded-2xl border border-diary-border bg-[#FAF8F3]/60 text-sm font-mono leading-relaxed text-diary-charcoal focus:outline-none focus:border-diary-rust"
            />
            <p className="text-xs text-diary-gray">
              Made by an AI from your entries, so it can be wrong. Edit anything. Your edits are used as it updates.
            </p>
          </section>

          {/* Auto-update */}
          <label className="flex items-center gap-3 text-sm text-diary-charcoal cursor-pointer">
            <input
              type="checkbox"
              className="accent-diary-rust"
              checked={profile?.autoUpdate ?? true}
              disabled={saving}
              onChange={(e) => put({ autoUpdate: e.target.checked }, e.target.checked ? "Automatic updates on." : "Automatic updates off.")}
            />
            Keep updating it automatically when I write or edit entries
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => put({ summary, pinned }, "Saved.")}
              disabled={saving}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-diary-rust text-white text-sm font-medium disabled:opacity-50"
            >
              <Save className="w-4 h-4" /> {saving ? "Saving…" : "Save"}
            </button>
            <button
              onClick={rebuild}
              disabled={saving || profile?.busy}
              className="flex items-center gap-2 px-4 py-2 rounded-lg border border-diary-border text-sm text-diary-charcoal hover:bg-[#FAF8F3] disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${profile?.busy ? "animate-spin" : ""}`} /> Rebuild from entries
            </button>
            <button
              onClick={clear}
              disabled={saving || profile?.busy}
              className="flex items-center gap-2 px-4 py-2 rounded-lg border border-diary-border text-sm text-diary-charcoal hover:bg-[#FAF8F3] disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" /> Clear summary
            </button>
            {status && (
              <span className={`text-xs font-mono ${status.type === "ok" ? "text-diary-green" : "text-red-600"}`}>{status.text}</span>
            )}
          </div>

          <div className="flex items-start gap-2 text-xs text-diary-gray border-t border-diary-border/60 pt-4">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Stored encrypted. When you chat, it is sent to your chosen AI model as background, the same as your entries are.
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}
