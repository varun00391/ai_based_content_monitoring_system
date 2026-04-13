import { useCallback, useEffect, useRef, useState } from "react";
import { uploadVideo, fetchVideos, fetchVideoMediaBlob } from "../api/client";
import {
  UploadCloud,
  FileVideo,
  Loader2,
  Play,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

const MAX_BATCH = 10;

function formatScore(v) {
  if (v.status === "failed") {
    return { text: "—", sub: "Processing failed", muted: true };
  }
  if (v.status === "pending" || v.status === "processing") {
    return { text: "…", sub: "Analyzing", muted: true };
  }
  if (typeof v.threat_score !== "number") {
    return { text: "—", sub: v.status, muted: true };
  }
  return {
    text: v.threat_score.toFixed(1),
    sub: v.status,
    muted: false,
  };
}

function VideoPreviewPanel({ videoId, mediaWithheld }) {
  const [src, setSrc] = useState(null);
  const [err, setErr] = useState("");
  const blobUrlRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setSrc(null);
    setErr("");
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    fetchVideoMediaBlob(videoId)
      .then((blob) => {
        if (cancelled) return;
        const u = URL.createObjectURL(blob);
        blobUrlRef.current = u;
        setSrc(u);
      })
      .catch(() => {
        if (!cancelled) setErr("Could not load video");
      });
    return () => {
      cancelled = true;
      setSrc(null);
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, [videoId]);

  if (err) {
    return <p className="text-sm text-red-400 py-4">{err}</p>;
  }
  if (!src) {
    return (
      <div className="flex items-center justify-center py-12 text-slate-500 text-sm">
        <Loader2 className="w-6 h-6 animate-spin mr-2" />
        Loading video…
      </div>
    );
  }

  return (
    <div className="relative w-full max-h-[min(360px,50vh)] mx-auto rounded-lg overflow-hidden bg-black ring-1 ring-white/10">
      <video
        className={`w-full max-h-[min(360px,50vh)] object-contain block mx-auto ${
          mediaWithheld
            ? "scale-110 blur-[36px] brightness-[0.88] contrast-[0.92]"
            : ""
        }`}
        controls
        playsInline
        preload="metadata"
        src={src}
      />
      {mediaWithheld && (
        <>
          <div
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-slate-950/25 to-slate-950/55"
            aria-hidden
          />
          <div className="pointer-events-none absolute bottom-0 left-0 right-0 px-3 pb-2 pt-8 bg-gradient-to-t from-slate-950/90 to-transparent">
            <p className="text-center text-[11px] leading-snug text-amber-100/95">
              Privacy blur: motion and layout stay visible; fine detail is obscured
              because a threat was flagged. Audio/context use normal controls.
            </p>
          </div>
        </>
      )}
    </div>
  );
}

export default function Upload() {
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  const [batchLog, setBatchLog] = useState([]);
  const [videos, setVideos] = useState([]);
  const [expandedId, setExpandedId] = useState(null);

  const refresh = useCallback(() => {
    fetchVideos().then(setVideos).catch(() => {});
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const needsPoll = videos.some(
    (v) => v.status === "pending" || v.status === "processing"
  );

  useEffect(() => {
    if (!needsPoll) return undefined;
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [needsPoll, refresh]);

  async function onFile(e) {
    const raw = Array.from(e.target.files || []);
    e.target.value = "";
    if (!raw.length) return;

    let files = raw;
    let note = "";
    if (files.length > MAX_BATCH) {
      note = ` Only the first ${MAX_BATCH} files were queued.`;
      files = files.slice(0, MAX_BATCH);
    }

    setUploading(true);
    setMessage("");
    setBatchLog(
      files.map((f) => ({ name: f.name, status: "pending", detail: "" }))
    );

    const results = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setBatchLog((prev) =>
        prev.map((row, j) =>
          j === i ? { ...row, status: "uploading", detail: "" } : row
        )
      );
      try {
        await uploadVideo(file);
        results.push({ ok: true, name: file.name });
        setBatchLog((prev) =>
          prev.map((row, j) =>
            j === i ? { ...row, status: "done", detail: "" } : row
          )
        );
      } catch (err) {
        const status = err.response?.status;
        let detail =
          status === 413
            ? "Too large (413)"
            : err.response?.data?.detail || err.message || "Failed";
        if (typeof detail !== "string") {
          detail = "Failed";
        }
        results.push({ ok: false, name: file.name, detail });
        setBatchLog((prev) =>
          prev.map((row, j) =>
            j === i ? { ...row, status: "error", detail } : row
          )
        );
      }
    }

    const okN = results.filter((r) => r.ok).length;
    const failN = results.length - okN;
    setMessage(
      failN
        ? `Finished: ${okN} uploaded, ${failN} failed.${note}`
        : `Uploaded ${okN} file(s). Analysis runs in the background.${note}`
    );
    setUploading(false);
    refresh();
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-white tracking-tight">
          Upload
        </h1>
        <p className="mt-1 text-slate-400">
          <span className="text-slate-300">Groq</span> vision scores threat from
          sampled frames. You can select{" "}
          <span className="text-slate-300">up to {MAX_BATCH} videos</span> at once.
          Tune rules on the <span className="text-slate-300">Threat policy</span>{" "}
          tab.
        </p>
      </div>

      <label className="block glass rounded-2xl border border-dashed border-white/15 hover:border-blue-500/40 transition-colors cursor-pointer p-14 text-center">
        <input
          type="file"
          multiple
          accept="video/mp4,video/webm,video/quicktime,video/x-msvideo,.mkv"
          className="hidden"
          disabled={uploading}
          onChange={onFile}
        />
        {uploading ? (
          <Loader2 className="w-12 h-12 text-blue-400 mx-auto animate-spin" />
        ) : (
          <UploadCloud className="w-12 h-12 text-blue-400 mx-auto" />
        )}
        <p className="mt-4 font-medium text-white">
          Drop videos or click to browse
        </p>
        <p className="mt-1 text-sm text-slate-500">
          Up to {MAX_BATCH} files per selection — MP4, WebM, MOV, AVI, MKV
        </p>
      </label>

      {batchLog.length > 0 && (
        <ul className="glass rounded-xl border border-white/10 divide-y divide-white/5 text-sm max-w-2xl">
          {batchLog.map((row, i) => (
            <li
              key={`${row.name}-${i}`}
              className="px-4 py-2 flex items-center justify-between gap-3"
            >
              <span className="text-slate-300 truncate font-mono text-xs">
                {row.name}
              </span>
              <span
                className={
                  row.status === "done"
                    ? "text-emerald-400 shrink-0"
                    : row.status === "error"
                      ? "text-red-400 shrink-0"
                      : row.status === "uploading"
                        ? "text-blue-400 shrink-0"
                        : "text-slate-500 shrink-0"
                }
              >
                {row.status === "done" && "Queued"}
                {row.status === "uploading" && "Uploading…"}
                {row.status === "pending" && "Waiting"}
                {row.status === "error" && (row.detail || "Error")}
              </span>
            </li>
          ))}
        </ul>
      )}

      {message && (
        <p
          className={`text-sm px-4 py-2 rounded-lg ${
            message.toLowerCase().includes("failed") ||
            message.includes("failed.")
              ? "bg-amber-500/10 text-amber-200 border border-amber-500/25"
              : "bg-emerald-500/10 text-emerald-300 border border-emerald-500/20"
          }`}
        >
          {typeof message === "string" ? message : JSON.stringify(message)}
        </p>
      )}

      <div className="glass rounded-2xl border border-white/5 overflow-hidden">
        <div className="px-6 py-4 border-b border-white/5">
          <h2 className="font-display font-semibold text-white">
            Your uploads
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            If a threat is flagged, playback uses a strong blur so context and motion
            stay visible without sharp detail.
          </p>
        </div>
        <ul className="divide-y divide-white/5">
          {videos.length === 0 && (
            <li className="px-6 py-8 text-center text-slate-500">
              No videos yet
            </li>
          )}
          {videos.map((v) => {
            const sc = formatScore(v);
            const open = expandedId === v.id;
            return (
              <li key={v.id} className="hover:bg-white/[0.02]">
                <div className="px-6 py-4 flex items-center gap-4">
                  <FileVideo className="w-8 h-8 text-slate-500 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-white font-medium truncate">
                      {v.filename}
                    </p>
                    <p className="text-xs text-slate-500">
                      {sc.sub}
                      {v.summary
                        ? ` · ${
                            v.media_withheld
                              ? v.summary.length > 90
                                ? `${v.summary.slice(0, 90)}…`
                                : v.summary
                              : v.summary.length > 100
                                ? `${v.summary.slice(0, 100)}…`
                                : v.summary
                          }`
                        : ""}
                    </p>
                  </div>
                  <span
                    className={`text-sm font-semibold tabular-nums shrink-0 ${
                      sc.muted
                        ? "text-slate-500"
                        : v.threat_score >= 60
                          ? "text-red-400"
                          : v.threat_score >= 35
                            ? "text-amber-400"
                            : "text-emerald-400"
                    }`}
                  >
                    {sc.text}
                  </span>
                  <button
                    type="button"
                    onClick={() => setExpandedId(open ? null : v.id)}
                    className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/10 text-xs text-slate-300 hover:bg-white/5"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {open ? (
                      <>
                        Hide <ChevronUp className="w-3.5 h-3.5" />
                      </>
                    ) : (
                      <>
                        Watch <ChevronDown className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>
                {open && (
                  <div className="px-6 pb-5 pt-0 border-t border-white/5 bg-ink-900/40">
                    <VideoPreviewPanel
                      videoId={v.id}
                      mediaWithheld={Boolean(v.media_withheld)}
                    />
                    {(v.threats || []).length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {v.threats.map((t) => (
                          <span
                            key={t}
                            className="text-xs px-2 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/20"
                          >
                            {t.replace(/_/g, " ")}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
