import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { uploadVideo, fetchVideos, fetchVideoMediaBlob } from "../api/client";
import {
  UploadCloud,
  FileVideo,
  Loader2,
  Play,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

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

function DetectionOverlayLayer({ videoRef, boxes }) {
  const [geo, setGeo] = useState(null);

  const measure = useCallback(() => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const crw = v.clientWidth;
    const crh = v.clientHeight;
    const vw = v.videoWidth;
    const vh = v.videoHeight;
    const scale = Math.min(crw / vw, crh / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    const ox = (crw - dw) / 2;
    const oy = (crh - dh) / 2;
    setGeo({ ox, oy, dw, dh });
  }, [videoRef]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return undefined;
    measure();
    v.addEventListener("loadedmetadata", measure);
    v.addEventListener("resize", measure);
    window.addEventListener("resize", measure);
    return () => {
      v.removeEventListener("loadedmetadata", measure);
      v.removeEventListener("resize", measure);
      window.removeEventListener("resize", measure);
    };
  }, [videoRef, measure, boxes]);

  if (!geo || !boxes?.length) return null;

  return (
    <>
      {boxes.map((b, i) => (
        <div
          key={i}
          className={`absolute border-2 rounded-sm ${
            b.highlight
              ? "border-red-400 shadow-[0_0_14px_rgba(248,113,113,0.45)]"
              : "border-cyan-400/75"
          }`}
          style={{
            left: geo.ox + b.xn1 * geo.dw,
            top: geo.oy + b.yn1 * geo.dh,
            width: Math.max(4, (b.xn2 - b.xn1) * geo.dw),
            height: Math.max(4, (b.yn2 - b.yn1) * geo.dh),
          }}
        >
          <span className="absolute -top-6 left-0 whitespace-nowrap text-[10px] leading-none px-1.5 py-0.5 rounded bg-black/85 text-white font-medium border border-white/15">
            {b.label}{" "}
            {typeof b.conf === "number" ? `${Math.round(b.conf * 100)}%` : ""}
          </span>
        </div>
      ))}
    </>
  );
}

function VideoPlayerWithDetections({ src, detections }) {
  const videoRef = useRef(null);
  const [boxes, setBoxes] = useState([]);

  const pickBoxes = useCallback(
    (t) => {
      const dets = detections || [];
      if (!dets.length) {
        setBoxes([]);
        return;
      }
      let best = dets[0];
      let bestAbs = Math.abs(dets[0].time_sec - t);
      for (let i = 1; i < dets.length; i++) {
        const k = dets[i];
        const a = Math.abs(k.time_sec - t);
        if (a < bestAbs) {
          bestAbs = a;
          best = k;
        }
      }
      if (bestAbs > 2.5) setBoxes([]);
      else setBoxes(best.boxes || []);
    },
    [detections]
  );

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return undefined;
    const onTime = () => pickBoxes(video.currentTime);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("seeked", onTime);
    video.addEventListener("loadeddata", onTime);
    return () => {
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("seeked", onTime);
      video.removeEventListener("loadeddata", onTime);
    };
  }, [src, pickBoxes]);

  return (
    <div className="relative w-full rounded-lg overflow-hidden bg-black">
      <video
        ref={videoRef}
        className="w-full max-h-[min(360px,50vh)] object-contain block mx-auto"
        controls
        playsInline
        preload="metadata"
        src={src}
      />
      <div className="absolute inset-0 pointer-events-none overflow-hidden rounded-lg">
        <DetectionOverlayLayer videoRef={videoRef} boxes={boxes} />
      </div>
      {(detections || []).some((k) => (k.boxes || []).length > 0) && (
        <p className="text-[11px] text-slate-500 px-1 pt-2">
          Bounding boxes: YOLOv8 (COCO). Red highlight ties to LLM threat context
          and score; cyan shows other confident detections on sampled frames (seek
          near those timestamps).
        </p>
      )}
    </div>
  );
}

function VideoPreviewPanel({ videoId, detections }) {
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
  return <VideoPlayerWithDetections src={src} detections={detections} />;
}

export default function Upload() {
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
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
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setMessage("");
    try {
      await uploadVideo(file);
      setMessage(
        "Upload received — analysis runs in the background; scores and boxes update when complete."
      );
      refresh();
    } catch (err) {
      const status = err.response?.status;
      if (status === 413) {
        setMessage(
          "File too large for the server or proxy (HTTP 413). Use a smaller clip or raise client_max_body_size / upload limits in nginx."
        );
        return;
      }
      const d = err.response?.data?.detail;
      const msg =
        typeof d === "string"
          ? d
          : Array.isArray(d)
            ? d.map((x) => x.msg || JSON.stringify(x)).join("; ")
            : err.message || "Upload failed";
      setMessage(msg);
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-white tracking-tight">
          Upload
        </h1>
        <p className="mt-1 text-slate-400">
          <span className="text-slate-300">Groq Llama 4 Scout</span> scores threat
          from sampled frames. <span className="text-slate-300">YOLOv8</span> draws
          bounding boxes on those same samples (aligned to playback time). If
          ultralytics is not installed, boxes will be empty but scoring still works.
        </p>
      </div>

      <label className="block glass rounded-2xl border border-dashed border-white/15 hover:border-blue-500/40 transition-colors cursor-pointer p-14 text-center">
        <input
          type="file"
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
          Drop a video or click to browse
        </p>
        <p className="mt-1 text-sm text-slate-500">
          MP4, WebM, MOV, AVI, MKV — max size limited by server config
        </p>
      </label>

      {message && (
        <p
          className={`text-sm px-4 py-2 rounded-lg ${
            message.includes("failed") || message.includes("detail")
              ? "bg-red-500/10 text-red-300 border border-red-500/20"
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
            Watch with detection overlay. Score updates after analysis; boxes use
            keyframe times (~every segment of the video).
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
                            v.summary.length > 100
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
                      detections={v.detections || []}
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
