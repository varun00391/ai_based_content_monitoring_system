import { useCallback, useEffect, useState } from "react";
import { fetchStreams, createStream, toggleStream } from "../api/client";
import { Radio, Plus, Wifi, WifiOff } from "lucide-react";

export default function Live() {
  const [streams, setStreams] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("rtsp://example.com/stream");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    fetchStreams().then((data) => {
      setStreams(data);
      setSelectedId((prev) => {
        if (prev && data.some((s) => s.id === prev)) return prev;
        const first = data.find((s) => s.active);
        return first?.id ?? data[0]?.id ?? null;
      });
    });
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 8000);
    return () => clearInterval(t);
  }, [refresh]);

  const selected = streams.find((s) => s.id === selectedId) || null;

  async function addStream(e) {
    e.preventDefault();
    if (!name.trim() || !url.trim()) return;
    setBusy(true);
    try {
      await createStream({ name: name.trim(), source_url: url.trim() });
      setName("");
      setUrl("rtsp://example.com/stream");
      refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-white tracking-tight">
          Live
        </h1>
        <p className="mt-1 text-slate-400">
          Add a URL the <span className="text-slate-300">backend</span> can open
          (RTSP, HTTP/MJPEG, RTMP). The server samples frames every ~12s and runs
          Groq on real pixels. USB webcam: use index{" "}
          <span className="font-mono text-slate-300">0</span> (local run) or expose{" "}
          <span className="font-mono text-slate-300">/dev/video0</span> in Docker.
        </p>
      </div>

      <form
        onSubmit={addStream}
        className="glass rounded-2xl p-6 border border-white/5 flex flex-col md:flex-row gap-4 md:items-end"
      >
        <div className="flex-1 grid sm:grid-cols-2 gap-4">
          <div>
            <label className="text-xs text-slate-500 font-medium">
              Feed name
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-lg bg-ink-900 border border-white/10 px-3 py-2.5 text-white"
              placeholder="Lobby camera A"
            />
          </div>
          <div>
            <label className="text-xs text-slate-500 font-medium">
              Stream URL or camera index
            </label>
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="mt-1 w-full rounded-lg bg-ink-900 border border-white/10 px-3 py-2.5 text-white font-mono text-sm"
              placeholder="rtsp://user:pass@192.168.1.50:554/stream1"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          Add feed
        </button>
      </form>

      <div className="grid lg:grid-cols-5 gap-6">
        <div className="lg:col-span-2 glass rounded-2xl border border-white/5 overflow-hidden">
          <div className="px-4 py-3 border-b border-white/5 flex items-center gap-2">
            <Radio className="w-4 h-4 text-blue-400" />
            <span className="font-medium text-white text-sm">
              Connected feeds
            </span>
          </div>
          <ul className="max-h-[420px] overflow-y-auto divide-y divide-white/5">
            {streams.length === 0 && (
              <li className="px-4 py-10 text-center text-slate-500 text-sm">
                No live feeds. Add an RTSP/HTTP URL or camera index; the backend
                pulls frames on a timer and scores them with Groq.
              </li>
            )}
            {streams.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(s.id)}
                  className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors ${
                    selectedId === s.id
                      ? "bg-blue-500/10 border-l-2 border-blue-500"
                      : "hover:bg-white/[0.03] border-l-2 border-transparent"
                  }`}
                >
                  {s.active ? (
                    <Wifi className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <WifiOff className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-white truncate">{s.name}</p>
                    <p className="text-xs text-slate-500 truncate font-mono">
                      {s.source_url}
                    </p>
                    <p className="text-xs mt-1">
                      <span
                        className={
                          s.threat_score >= 60
                            ? "text-red-400"
                            : s.threat_score >= 35
                              ? "text-amber-400"
                              : "text-emerald-400"
                        }
                      >
                        Score {s.threat_score?.toFixed?.(1) ?? s.threat_score}
                      </span>
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-3 glass rounded-2xl border border-white/5 p-6 min-h-[420px]">
          {!selected ? (
            <p className="text-slate-500 text-sm">
              Select a feed to view live feedback.
            </p>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                <p className="text-xs uppercase tracking-wide text-slate-500">
                  Selected live feedback
                </p>
                <h2 className="font-display text-xl font-bold text-white mt-1">
                  {selected.name}
                </h2>
                <p className="text-xs font-mono text-slate-500 mt-1 break-all">
                  {selected.source_url}
                </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await toggleStream(selected.id);
                    refresh();
                  }}
                  className="shrink-0 px-4 py-2 rounded-lg border border-white/10 text-sm text-slate-300 hover:bg-white/5"
                >
                  {selected.active ? "Pause feed" : "Resume feed"}
                </button>
              </div>

              <div className="aspect-video rounded-xl bg-ink-900 border border-white/10 flex items-center justify-center relative overflow-hidden">
                <div className="absolute inset-0 bg-gradient-to-br from-blue-500/10 to-transparent" />
                <div className="relative text-center z-10 px-6">
                  <p className="text-slate-400 text-sm">
                    Browser preview needs HLS/WebRTC transcoding for RTSP. For a
                    quick picture, use an HTTP MJPEG URL or open the same RTSP URL
                    in VLC. Scores here still update from server-side capture.
                  </p>
                  <p className="mt-3 text-4xl font-display font-bold tabular-nums text-white">
                    {selected.threat_score?.toFixed?.(1) ?? selected.threat_score}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">Current threat score</p>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500 uppercase">
                  Active threat labels
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(selected.threats || []).length === 0 ? (
                    <span className="text-sm text-slate-500">None detected</span>
                  ) : (
                    selected.threats.map((t) => (
                      <span
                        key={t}
                        className="px-2.5 py-1 rounded-lg bg-red-500/15 text-red-300 text-xs font-medium border border-red-500/20"
                      >
                        {t.replace(/_/g, " ")}
                      </span>
                    ))
                  )}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500 uppercase">
                  Latest model summary
                </p>
                <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                  {selected.last_frame_summary || "Waiting for first tick…"}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
