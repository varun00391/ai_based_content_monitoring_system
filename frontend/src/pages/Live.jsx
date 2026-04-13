import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchStreams,
  createStream,
  toggleStream,
  analyzeBrowserFrame,
  fetchThreatPolicy,
} from "../api/client";
import { Radio, Plus, Wifi, WifiOff, Video, Square } from "lucide-react";

export default function Live() {
  const [streams, setStreams] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("rtsp://example.com/stream");
  const [busy, setBusy] = useState(false);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const intervalRef = useRef(null);
  const analyzingRef = useRef(false);

  const [camOn, setCamOn] = useState(false);
  const [camErr, setCamErr] = useState("");
  const [camResult, setCamResult] = useState(null);
  const [alertThreshold, setAlertThreshold] = useState(60);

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
    fetchThreatPolicy()
      .then((p) =>
        setAlertThreshold(
          Number(p.default_alert_threshold ?? p.alert_threshold) || 60
        )
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 8000);
    return () => clearInterval(t);
  }, [refresh]);

  const stopBrowserCam = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    const v = videoRef.current;
    if (v?.srcObject) {
      v.srcObject.getTracks().forEach((tr) => tr.stop());
      v.srcObject = null;
    }
    setCamOn(false);
    analyzingRef.current = false;
  }, []);

  useEffect(() => () => stopBrowserCam(), [stopBrowserCam]);

  async function captureAndSend() {
    const v = videoRef.current;
    const c = canvasRef.current;
    if (!v?.videoWidth || !c || analyzingRef.current) return;
    analyzingRef.current = true;
    try {
      const max = 640;
      const scale = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight));
      c.width = Math.floor(v.videoWidth * scale);
      c.height = Math.floor(v.videoHeight * scale);
      const ctx = c.getContext("2d");
      ctx.drawImage(v, 0, 0, c.width, c.height);
      const dataUrl = c.toDataURL("image/jpeg", 0.85);
      const base64 = dataUrl.split(",")[1];
      if (!base64) return;
      const res = await analyzeBrowserFrame({
        image_base64: base64,
        label: "Browser camera",
      });
      setCamResult(res);
    } catch (e) {
      setCamErr(e.response?.data?.detail || e.message || "Analysis failed");
    } finally {
      analyzingRef.current = false;
    }
  }

  async function startBrowserCam() {
    setCamErr("");
    setCamResult(null);
    stopBrowserCam();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 } },
        audio: false,
      });
      const el = videoRef.current;
      if (!el) return;
      el.srcObject = stream;
      await el.play();
      setCamOn(true);
      await captureAndSend();
      intervalRef.current = setInterval(captureAndSend, 4500);
    } catch (e) {
      setCamErr(
        e?.name === "NotAllowedError"
          ? "Camera permission denied."
          : e?.message || "Could not open camera."
      );
    }
  }

  const selected = streams.find((s) => s.id === selectedId) || null;

  const camMasked = Boolean(camResult?.media_withheld);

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
          (RTSP, HTTP/MJPEG, RTMP), or use{" "}
          <span className="text-slate-300">the camera on this device</span> below —
          frames are sent to the API for the
          same Groq threat scoring. USB webcam on the server: use index{" "}
          <span className="font-mono text-slate-300">0</span> or{" "}
          <span className="font-mono text-slate-300">/dev/video0</span>.
        </p>
      </div>

      <div className="glass rounded-2xl p-6 border border-white/5 space-y-4">
        <div className="flex items-center gap-2">
          <Video className="w-5 h-5 text-blue-400" />
          <h2 className="font-display text-lg font-semibold text-white">
            This device camera
          </h2>
        </div>
        <p className="text-xs text-slate-500">
          Uses your browser camera; snapshots are analyzed on the server (configure
          alert threshold on Threat policy). Typical interval ~4.5s.
        </p>
        <div className="flex flex-wrap gap-3">
          {!camOn ? (
            <button
              type="button"
              onClick={startBrowserCam}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold"
            >
              <Video className="w-4 h-4" />
              Start camera &amp; analysis
            </button>
          ) : (
            <button
              type="button"
              onClick={stopBrowserCam}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-white/15 text-slate-200 hover:bg-white/5 text-sm font-semibold"
            >
              <Square className="w-4 h-4" />
              Stop camera
            </button>
          )}
        </div>
        {camErr && (
          <p className="text-sm text-red-400 border border-red-500/20 rounded-lg px-3 py-2 bg-red-500/10">
            {camErr}
          </p>
        )}
        <div className="grid md:grid-cols-2 gap-4 items-start">
          <div className="rounded-xl overflow-hidden bg-black border border-white/10 aspect-video relative">
            <video
              ref={videoRef}
              className={`w-full h-full object-cover transition-[filter,transform] duration-300 ${
                camMasked
                  ? "scale-110 blur-[34px] brightness-[0.88] contrast-[0.92]"
                  : ""
              }`}
              playsInline
              muted
            />
            <canvas ref={canvasRef} className="hidden" />
            {camMasked && (
              <>
                <div
                  className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-slate-950/20 to-slate-950/50"
                  aria-hidden
                />
                <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-10 px-3 pb-2 pt-10 bg-gradient-to-t from-slate-950/88 to-transparent">
                  <p className="text-center text-[11px] leading-snug text-amber-100/95">
                    Live feed blurred: you still see motion and framing; sharp detail
                    is hidden after a threat signal. Analysis continues on the server.
                  </p>
                </div>
              </>
            )}
            {!camOn && (
              <div className="absolute inset-0 flex items-center justify-center text-slate-500 text-sm p-4 text-center">
                Camera preview appears when you start.
              </div>
            )}
          </div>
          <div className="space-y-3 min-h-[120px]">
            {camResult ? (
              <>
                <p className="text-xs text-slate-500 uppercase">Latest score</p>
                <p
                  className={`text-4xl font-display font-bold tabular-nums ${
                    camResult.user_alert_triggered
                      ? "text-red-400"
                      : camResult.threat_score >= alertThreshold * 0.6
                        ? "text-amber-400"
                        : "text-emerald-400"
                  }`}
                >
                  {Number(camResult.threat_score).toFixed(1)}
                </p>
                <p className="text-xs text-slate-500">
                  Your default threshold: {alertThreshold}{" "}
                  {camResult.user_alert_triggered
                    ? "· alert triggered"
                    : "· no alert"}
                </p>
                <div className="flex flex-wrap gap-2">
                  {(camResult.threats || []).length === 0 ? (
                    <span className="text-sm text-slate-500">No threat labels</span>
                  ) : (
                    camResult.threats.map((t) => (
                      <span
                        key={t}
                        className="px-2.5 py-1 rounded-lg bg-red-500/15 text-red-300 text-xs font-medium border border-red-500/20"
                      >
                        {t.replace(/_/g, " ")}
                      </span>
                    ))
                  )}
                </div>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {camMasked && camResult.summary && camResult.summary.length > 160
                    ? `${camResult.summary.slice(0, 160)}…`
                    : camResult.summary}
                </p>
                {camMasked && (
                  <p className="text-[11px] text-slate-500 pt-1">
                    Summary may be shortened while the preview is blurred.
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-slate-500">
                {camOn
                  ? "Waiting for first analysis…"
                  : "Start the camera to stream frames for moderation scoring."}
              </p>
            )}
          </div>
        </div>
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
                    Browser preview for RTSP needs transcoding (e.g. HLS). Scores
                    update from server-side capture.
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
