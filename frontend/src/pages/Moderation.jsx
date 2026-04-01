import { useCallback, useEffect, useState } from "react";
import {
  fetchModerationQueue,
  submitModerationDecision,
} from "../api/client";
import { ShieldCheck } from "lucide-react";

export default function Moderation() {
  const [items, setItems] = useState([]);
  const [notes, setNotes] = useState({});

  const load = useCallback(() => {
    fetchModerationQueue().then(setItems).catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 12000);
    return () => clearInterval(t);
  }, [load]);

  async function decide(id, decision) {
    await submitModerationDecision(id, {
      decision,
      reviewer_notes: notes[id] || "",
    });
    setNotes((n) => ({ ...n, [id]: "" }));
    load();
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-white tracking-tight flex items-center gap-3">
          <ShieldCheck className="w-8 h-8 text-blue-400" />
          Moderation
        </h1>
        <p className="mt-1 text-slate-400">
          Borderline cases queued for human review before final enforcement.
        </p>
      </div>

      <div className="space-y-4">
        {items.length === 0 && (
          <div className="glass rounded-2xl p-10 text-center text-slate-500 border border-white/5">
            Queue is empty. Uploads with ambiguous scores will appear here.
          </div>
        )}
        {items.map((item) => (
          <div
            key={item.id}
            className="glass rounded-2xl p-6 border border-white/5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-white font-semibold">{item.filename}</p>
                <p className="text-xs text-slate-500 mt-1">
                  Video #{item.video_id} · queued {new Date(item.created_at).toLocaleString()}
                </p>
              </div>
              <span className="text-lg font-display font-bold text-amber-400 tabular-nums">
                {item.threat_score?.toFixed?.(1) ?? item.threat_score}
              </span>
            </div>
            <p className="text-sm text-slate-300">{item.summary}</p>
            <div className="flex flex-wrap gap-2">
              {(item.threats || []).map((t) => (
                <span
                  key={t}
                  className="text-xs px-2 py-1 rounded-md bg-white/5 text-slate-300"
                >
                  {t.replace(/_/g, " ")}
                </span>
              ))}
            </div>
            <textarea
              value={notes[item.id] || ""}
              onChange={(e) =>
                setNotes((n) => ({ ...n, [item.id]: e.target.value }))
              }
              placeholder="Reviewer notes (optional)"
              rows={2}
              className="w-full rounded-lg bg-ink-900 border border-white/10 px-3 py-2 text-sm text-white placeholder:text-slate-600"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => decide(item.id, "approve")}
                className="px-4 py-2 rounded-lg bg-emerald-600/80 hover:bg-emerald-600 text-white text-sm font-medium"
              >
                Approve
              </button>
              <button
                type="button"
                onClick={() => decide(item.id, "reject")}
                className="px-4 py-2 rounded-lg bg-red-600/80 hover:bg-red-600 text-white text-sm font-medium"
              >
                Reject
              </button>
              <button
                type="button"
                onClick={() => decide(item.id, "escalate")}
                className="px-4 py-2 rounded-lg bg-amber-600/80 hover:bg-amber-600 text-white text-sm font-medium"
              >
                Escalate
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
