"use client";

import React, { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";

interface Msg {
  role: "user" | "assistant";
  content: string;
}

/**
 * "Ask the model" panel for the entry editor.
 * Streams from POST /api/chat. On a saved entry the answer is grounded in that entry;
 * on a new (unsaved) entry it searches your whole diary instead.
 */
export default function AskModel({ entryId }: { entryId: string | null }) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // A different entry means a different conversation
  useEffect(() => {
    setMessages([]);
    setSessionId(null);
  }, [entryId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages]);

  const send = async () => {
    const message = input.trim();
    const token = localStorage.getItem("dg_token");
    if (!message || streaming || !token) return;

    setInput("");
    setStreaming(true);
    setMessages((prev) => [...prev, { role: "user", content: message }, { role: "assistant", content: "" }]);
    const setAnswer = (content: string) =>
      setMessages((prev) => {
        const next = [...prev];
        next[next.length - 1] = { role: "assistant", content };
        return next;
      });

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ message, sessionId: sessionId ?? undefined, entryId: entryId ?? undefined }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Request failed (${res.status})`);
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error("No response from the server.");
      const decoder = new TextDecoder();
      let buffer = "";
      let answer = "";

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          let data: any;
          try { data = JSON.parse(line.slice(6)); } catch { continue; } // partial chunk
          if (data.error) throw new Error(data.error);
          if (data.delta) { answer += data.delta; setAnswer(answer); }
          if (data.done && data.sessionId) setSessionId(data.sessionId);
        }
      }
      if (!answer) setAnswer("The model returned an empty answer. Try again.");
    } catch (err: any) {
      setAnswer(`⚠️ ${err.message || "Something went wrong."}`);
    } finally {
      setStreaming(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 select-text">
      <p className="text-[11px] text-diary-gray leading-relaxed">
        {entryId ? "Ask about this entry." : "Ask about anything in your diary."}
      </p>

      {messages.length > 0 && (
        <div className="max-h-64 overflow-y-auto flex flex-col gap-2.5 pr-1">
          {messages.map((m, i) => (
            <div
              key={i}
              className={
                m.role === "user"
                  ? "self-end max-w-[90%] bg-diary-charcoal text-white text-xs px-3 py-2 rounded-2xl rounded-br-sm"
                  : "self-start max-w-[95%] bg-[#FDFCF7] border border-diary-border text-diary-charcoal text-xs leading-relaxed px-3 py-2 rounded-2xl rounded-bl-sm whitespace-pre-wrap"
              }
            >
              {m.content || (streaming && i === messages.length - 1 ? "…" : "")}
            </div>
          ))}
          <div ref={endRef} />
        </div>
      )}

      <form
        onSubmit={(e) => { e.preventDefault(); send(); }}
        className="flex items-center gap-2 border border-diary-border rounded-full bg-[#FDFCF7] pl-3 pr-1 py-1"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask the model…"
          disabled={streaming}
          className="flex-1 min-w-0 bg-transparent text-xs text-diary-charcoal placeholder-diary-gray/60 focus:outline-none py-1.5"
        />
        <button
          type="submit"
          disabled={streaming || !input.trim()}
          aria-label="Send"
          className="w-7 h-7 shrink-0 flex items-center justify-center rounded-full bg-diary-charcoal text-white disabled:opacity-40 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
}
