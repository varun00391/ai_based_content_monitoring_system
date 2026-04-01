import { useEffect, useState } from "react";
import {
  fetchAnalyticsInsights,
  fetchVideos,
} from "../api/client";
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
  Legend,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";

const COLORS = ["#22c55e", "#eab308", "#f97316", "#ef4444", "#a855f7", "#3b82f6"];

function formatErr(e) {
  const d = e?.response?.data?.detail;
  if (typeof d === "string") return d;
  return "Could not load analytics.";
}

export default function Analytics() {
  const [insights, setInsights] = useState(null);
  const [videos, setVideos] = useState([]);
  const [err, setErr] = useState("");

  const load = () => {
    Promise.all([fetchAnalyticsInsights(), fetchVideos()])
      .then(([ins, vids]) => {
        setInsights(ins);
        setVideos(vids);
        setErr("");
      })
      .catch((e) => setErr(formatErr(e)));
  };

  useEffect(() => {
    load();
  }, []);

  if (err && !insights)
    return (
      <div className="glass rounded-xl border border-red-500/20 bg-red-500/5 p-6 text-red-300 text-sm max-w-xl">
        <p className="font-medium text-red-200">Analytics unavailable</p>
        <p className="mt-2">{err}</p>
        <button
          type="button"
          onClick={load}
          className="mt-4 text-xs text-blue-400 hover:text-blue-300"
        >
          Retry
        </button>
      </div>
    );

  if (!insights)
    return (
      <div className="animate-pulse space-y-4">
        <div className="h-10 bg-white/5 rounded-lg w-1/3" />
        <div className="h-64 bg-white/5 rounded-xl" />
      </div>
    );

  const labelEntries = Object.entries(insights.threat_label_counts || {});
  const barData = labelEntries.map(([name, value]) => ({
    name: name.replace(/_/g, " "),
    value,
  }));

  const pieData =
    insights.videos_total > 0
      ? [
          { name: "Completed", value: insights.videos_completed },
          { name: "Pending / processing", value: insights.videos_pending },
        ].filter((x) => x.value > 0)
      : [{ name: "No uploads yet", value: 1 }];

  const riskFromVideos = (() => {
    const buckets = [
      { label: "0–25", count: 0 },
      { label: "26–50", count: 0 },
      { label: "51–75", count: 0 },
      { label: "76–100", count: 0 },
    ];
    for (const v of videos) {
      if (v.status !== "completed") continue;
      const s = v.threat_score ?? 0;
      if (s <= 25) buckets[0].count += 1;
      else if (s <= 50) buckets[1].count += 1;
      else if (s <= 75) buckets[2].count += 1;
      else buckets[3].count += 1;
    }
    return buckets;
  })();

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-white tracking-tight">
          Analytics
        </h1>
        <p className="mt-1 text-slate-400">
          Metrics from every video you have processed in this workspace.
        </p>
      </div>

      <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          ["Total videos", insights.videos_total],
          ["Completed", insights.videos_completed],
          ["Pending / processing", insights.videos_pending],
          ["Avg score (completed)", insights.avg_threat_score_completed],
        ].map(([k, v]) => (
          <div
            key={k}
            className="glass rounded-xl p-5 border border-white/5"
          >
            <p className="text-xs text-slate-500 uppercase font-medium">{k}</p>
            <p className="mt-2 text-3xl font-display font-bold text-white tabular-nums">
              {v}
            </p>
          </div>
        ))}
      </div>

      <div className="grid md:grid-cols-3 gap-4">
        {[
          ["Alerts triggered", insights.alerts_triggered],
          ["Auto-resolved", insights.auto_resolved_count],
          ["Queued for review", insights.needs_review_count],
        ].map(([k, v]) => (
          <div
            key={k}
            className="glass rounded-xl p-5 border border-white/5"
          >
            <p className="text-xs text-slate-500 uppercase font-medium">{k}</p>
            <p className="mt-2 text-2xl font-display font-bold text-white tabular-nums">
              {v}
            </p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="glass rounded-2xl p-6 border border-white/5">
          <h2 className="font-display font-semibold text-white">
            Processing mix
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Completed vs still in the pipeline
          </p>
          <div className="h-64 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={pieData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={90}
                  paddingAngle={2}
                >
                  {pieData.map((_, i) => (
                    <Cell key={i} fill={COLORS[i % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    background: "#121826",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: 8,
                  }}
                />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass rounded-2xl p-6 border border-white/5">
          <h2 className="font-display font-semibold text-white">
            LLM threat labels (all time)
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Count of flagged categories across completed runs
          </p>
          {barData.length === 0 ? (
            <p className="mt-12 text-center text-slate-500 text-sm">
              No threat labels yet — process videos to populate this chart.
            </p>
          ) : (
            <div className="h-64 mt-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData} layout="vertical" margin={{ left: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis type="number" stroke="#64748b" allowDecimals={false} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={120}
                    stroke="#64748b"
                    fontSize={11}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "#121826",
                      border: "1px solid rgba(255,255,255,0.1)",
                      borderRadius: 8,
                    }}
                  />
                  <Bar dataKey="value" fill="#3b82f6" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      <div className="glass rounded-2xl p-6 border border-white/5">
        <h2 className="font-display font-semibold text-white">
          Completed videos — score bands
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          Same buckets as the dashboard risk chart, from your current library
        </p>
        <div className="h-56 mt-4">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={riskFromVideos}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="label" stroke="#64748b" fontSize={12} />
              <YAxis stroke="#64748b" allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  background: "#121826",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: 8,
                }}
              />
              <Bar dataKey="count" fill="#6366f1" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="glass rounded-2xl p-6 border border-white/5">
        <h2 className="font-display font-semibold text-white">
          All processed videos
        </h2>
        <div className="mt-4 overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-slate-500 border-b border-white/10">
              <tr>
                <th className="py-2 pr-4 font-medium">File</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 pr-4 font-medium">Score</th>
                <th className="py-2 font-medium">Threats</th>
              </tr>
            </thead>
            <tbody>
              {videos.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-slate-500 text-center">
                    No videos uploaded yet.
                  </td>
                </tr>
              )}
              {videos.map((v) => (
                <tr key={v.id} className="border-b border-white/5">
                  <td className="py-2 pr-4 text-slate-200 truncate max-w-[200px]">
                    {v.filename}
                  </td>
                  <td className="py-2 pr-4 text-slate-400">{v.status}</td>
                  <td className="py-2 pr-4 tabular-nums text-slate-300">
                    {typeof v.threat_score === "number"
                      ? v.threat_score.toFixed(1)
                      : "—"}
                  </td>
                  <td className="py-2 text-slate-400 text-xs">
                    {(v.threats || []).join(", ") || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
