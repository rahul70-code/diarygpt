// Browser text-to-speech with a warmer, softer voice.
// Voices differ per device/browser, so we pick the best available one by name.

// Names of pleasant, natural-sounding voices, best first (macOS/iOS, Chrome, Edge/Windows, Android).
const PREFERRED = [
  /samantha/i, /ava\b/i, /allison/i, /serena/i, /karen/i, /moira/i, /tessa/i, /fiona/i, /veena/i,
  /google uk english female/i, /google us english/i,
  /aria/i, /jenny/i, /sonia/i, /libby/i, /natural/i,
  /zira/i, /female/i,
];

let cached: SpeechSynthesisVoice | null = null;

function pickVoice(): SpeechSynthesisVoice | null {
  if (cached) return cached;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  const english = voices.filter((v) => /^en([-_]|$)/i.test(v.lang));
  const pool = english.length ? english : voices;
  for (const re of PREFERRED) {
    const hit = pool.find((v) => re.test(v.name));
    if (hit) return (cached = hit);
  }
  return (cached = pool.find((v) => v.default) ?? pool[0]);
}

// Don't read markdown symbols out loud
function cleanForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_`#>]+/g, "")
    .replace(/\[(.*?)\]\(.*?\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function speak(text: string) {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  const synth = window.speechSynthesis;
  synth.cancel();

  const clean = cleanForSpeech(text);
  if (!clean) return;

  // Short chunks avoid Chrome cutting off long utterances
  const chunks = clean.match(/[^.!?]+[.!?]*\s*/g) ?? [clean];
  const voice = pickVoice();
  for (const chunk of chunks) {
    const utter = new SpeechSynthesisUtterance(chunk.trim());
    if (voice) { utter.voice = voice; utter.lang = voice.lang; }
    utter.rate = 0.9;   // a little slower and calmer
    utter.pitch = 1.15; // a little softer and brighter
    utter.volume = 1;
    synth.speak(utter);
  }
}

// Voices load asynchronously in Chrome: reset the cache when they arrive
if (typeof window !== "undefined" && window.speechSynthesis) {
  window.speechSynthesis.addEventListener?.("voiceschanged", () => { cached = null; });
}
