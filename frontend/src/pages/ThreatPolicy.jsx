import { useCallback, useEffect, useState } from "react";
import { fetchThreatPolicy, updateThreatPolicy } from "../api/client";
import { Loader2, Plus, Save, Target, Trash2 } from "lucide-react";

let _nid = 0;
function nextId() {
  _nid += 1;
  return _nid;
}

export default function ThreatPolicy() {
  /** { _id, keyword, threshold } */
  const [focusRows, setFocusRows] = useState([]);
  const [ignoreText, setIgnoreText] = useState("");
  const [defaultThreshold, setDefaultThreshold] = useState(60);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    fetchThreatPolicy()
      .then((p) => {
        const rules = (p.focus_rules || []).map((r) => ({
          _id: nextId(),
          keyword: r.keyword || "",
          threshold: Number(r.alert_threshold) ?? 60,
        }));
        setFocusRows(rules);
        setIgnoreText((p.ignore_items || []).join("\n"));
        setDefaultThreshold(
          Number(p.default_alert_threshold ?? p.alert_threshold) || 60
        );
      })
      .catch(() => setMessage("Could not load policy."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function addFocusRow() {
    setFocusRows((rows) => [
      ...rows,
      { _id: nextId(), keyword: "", threshold: defaultThreshold },
    ]);
  }

  function removeFocusRow(_id) {
    setFocusRows((rows) => rows.filter((r) => r._id !== _id));
  }

  function updateFocusRow(_id, patch) {
    setFocusRows((rows) =>
      rows.map((r) => (r._id === _id ? { ...r, ...patch } : r))
    );
  }

  async function onSave(e) {
    e.preventDefault();
    setSaving(true);
    setMessage("");
    const focus_rules = focusRows
      .map((r) => ({
        keyword: String(r.keyword || "").trim(),
        alert_threshold: Math.min(100, Math.max(0, Number(r.threshold) || 0)),
      }))
      .filter((r) => r.keyword.length > 0);
    try {
      await updateThreatPolicy({
        focus_rules,
        ignore_items: ignoreText
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        default_alert_threshold: Math.min(
          100,
          Math.max(0, Number(defaultThreshold) || 0)
        ),
      });
      setMessage(
        "Saved. Each focus item uses its own alert threshold; the default applies to new rows and global score alerts."
      );
      load();
    } catch (err) {
      setMessage(err.response?.data?.detail || "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-white tracking-tight flex items-center gap-3">
          <Target className="w-8 h-8 text-blue-400" />
          Threat policy
        </h1>
        <p className="mt-1 text-slate-400 max-w-3xl">
          Add one row per topic the model should treat as high-sensitivity, each with
          its own score threshold for alerts. Use ignore lines to down-rank benign
          contexts. The default threshold still applies to overall score-based alerts
          and as the starting value for new focus rows.
        </p>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-slate-400">
          <Loader2 className="w-5 h-5 animate-spin" />
          Loading…
        </div>
      ) : (
        <form
          onSubmit={onSave}
          className="glass rounded-2xl border border-white/5 p-6 space-y-6 max-w-3xl"
        >
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <label className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                Focus topics (one row each)
              </label>
              <button
                type="button"
                onClick={addFocusRow}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300"
              >
                <Plus className="w-3.5 h-3.5" />
                Add row
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              When the model sees that topic clearly, it adds a matching entry to
              threats (e.g. policy:firearms). Alert fires when score is at or above
              that row&apos;s threshold (or the global default threshold).
            </p>
            <div className="space-y-2">
              {focusRows.length === 0 && (
                <p className="text-sm text-slate-500 py-2">
                  No focus rows — add topics you care about (e.g. guns, fights).
                </p>
              )}
              {focusRows.map((row) => (
                <div
                  key={row._id}
                  className="flex flex-wrap items-end gap-2 rounded-xl border border-white/10 bg-ink-900/50 p-3"
                >
                  <div className="flex-1 min-w-[140px]">
                    <label className="text-[10px] uppercase text-slate-500">
                      Topic / object
                    </label>
                    <input
                      type="text"
                      value={row.keyword}
                      onChange={(e) =>
                        updateFocusRow(row._id, { keyword: e.target.value })
                      }
                      className="mt-1 w-full rounded-lg bg-ink-950 border border-white/10 px-3 py-2 text-sm text-white"
                      placeholder="e.g. firearms"
                    />
                  </div>
                  <div className="w-28">
                    <label className="text-[10px] uppercase text-slate-500">
                      Alert ≥
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={row.threshold}
                      onChange={(e) =>
                        updateFocusRow(row._id, {
                          threshold: e.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-lg bg-ink-950 border border-white/10 px-2 py-2 text-sm text-white tabular-nums"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFocusRow(row._id)}
                    className="p-2 rounded-lg text-slate-500 hover:text-red-400 hover:bg-white/5 shrink-0"
                    aria-label="Remove row"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-500 uppercase tracking-wide">
              Ignore — lower priority unless harm is explicit
            </label>
            <p className="text-xs text-slate-500 mt-1 mb-2">One per line.</p>
            <textarea
              value={ignoreText}
              onChange={(e) => setIgnoreText(e.target.value)}
              rows={5}
              className="w-full rounded-xl bg-ink-900 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-slate-600 font-mono"
              placeholder={"sports equipment\ntoy water guns"}
            />
          </div>

          <div>
            <label className="text-xs font-medium text-slate-500 uppercase tracking-wide">
              Default alert threshold (0–100)
            </label>
            <p className="text-xs text-slate-500 mt-1 mb-2">
              Used for overall score-based alerts and as the default for newly added
              focus rows. Per-row thresholds override for matched policy topics.
            </p>
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              value={defaultThreshold}
              onChange={(e) => setDefaultThreshold(e.target.value)}
              className="w-40 rounded-lg bg-ink-900 border border-white/10 px-3 py-2.5 text-white tabular-nums"
            />
          </div>

          {message && (
            <p
              className={`text-sm rounded-lg px-3 py-2 ${
                message.includes("Saved")
                  ? "bg-emerald-500/10 text-emerald-300 border border-emerald-500/20"
                  : "bg-red-500/10 text-red-300 border border-red-500/20"
              }`}
            >
              {message}
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            Save policy
          </button>
        </form>
      )}
    </div>
  );
}
