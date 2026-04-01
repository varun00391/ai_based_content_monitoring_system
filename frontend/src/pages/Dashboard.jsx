import { useEffect, useState } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
  Line,
  ComposedChart,
} from "recharts";
import { fetchDashboard } from "../api/client";
import { useAuth } from "../context/AuthContext.jsx";
import { Activity, AlertTriangle, CheckCircle2, Gauge } from "lucide-react";

function StatCard({ icon: Icon, label, value, sub }) {
  return (
    <div className="glass rounded-xl px-4 py-3 border border-white/5 min-w-[140px]">
      <div className="flex items-center gap-2 text-slate-400 text-xs font-medium uppercase tracking-wide">
        <Icon className="w-3.5 h-3.5" />
        {label}
      </div>
      <p className="mt-1.5 text-2xl font-display font-bold text-white tabular-nums">
        {value}
      </p>
      {sub && <p className="text-xs text-slate-500 mt-0.5">{sub}</p>}
    </div>
  );
}

function formatLoadError(err) {
  const d = err?.response?.data?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d) && d[0]?.msg) return d.map((x) => x.msg).join("; ");
  if (d && typeof d === "object") return JSON.stringify(d);
  return "Could not load dashboard. Check that the API is running and you are signed in.";
}

export default function Dashboard() {
  const { token } = useAuth();
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!token) return undefined;
    let cancelled = false;
    fetchDashboard()
      .then((d) => {
        if (!cancelled) {
          setData(d);
          setErr("");
        }
      })
      .catch((e) => {
        if (!cancelled) setErr(formatLoadError(e));
      });
    const t = setInterval(() => {
      fetchDashboard()
        .then((d) => {
          if (!cancelled) {
            setData(d);
            setErr("");
          }
        })
        .catch(() => {});
    }, 5000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [token]);

  if (err && !data)
    return (
      <div className="glass rounded-xl border border-red-500/20 bg-red-500/5 p-6 text-red-300 text-sm max-w-xl">
        <p className="font-medium text-red-200">Dashboard unavailable</p>
        <p className="mt-2 text-red-300/90">{err}</p>
      </div>
    );
  if (!data)
    return (
      <div className="animate-pulse space-y-4">
        <div className="h-10 bg-white/5 rounded-lg w-1/3" />
        <div className="h-64 bg-white/5 rounded-xl" />
      </div>
    );

  const { stats, risk_distribution, activity_24h, live_feed } = data;

  return (
    <div className="space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white tracking-tight">
            Dashboard
          </h1>
          <p className="mt-1 text-slate-400">
            Organisation-wide risk posture and live signal overview
          </p>
        </div>
        <div className="flex flex-wrap gap-3 justify-end">
          <StatCard
            icon={Activity}
            label="Videos processed"
            value={stats.videos_processed}
          />
          <StatCard
            icon={AlertTriangle}
            label="Active alerts"
            value={stats.active_alerts}
          />
          <StatCard
            icon={CheckCircle2}
            label="Auto-resolved"
            value={stats.auto_resolved}
          />
          <StatCard
            icon={Gauge}
            label="Avg threat score"
            value={stats.avg_threat_score}
            sub="0–100 scale"
          />
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="glass rounded-2xl p-6 border border-white/5">
          <h2 className="font-display font-semibold text-white text-lg">
            Risk distribution
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Uploaded assets by threat score band
          </p>
          <div className="h-72 mt-6">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={risk_distribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="label" stroke="#64748b" fontSize={12} />
                <YAxis stroke="#64748b" fontSize={12} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    background: "#121826",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: 8,
                  }}
                  labelStyle={{ color: "#e2e8f0" }}
                />
                <Bar
                  dataKey="count"
                  fill="#3b82f6"
                  radius={[6, 6, 0, 0]}
                  name="Videos"
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass rounded-2xl p-6 border border-white/5">
          <h2 className="font-display font-semibold text-white text-lg">
            24-hour activity
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Videos processed, threats detected, alerts sent
          </p>
          <div className="h-72 mt-6">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={activity_24h}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="hour" stroke="#64748b" fontSize={10} />
                <YAxis stroke="#64748b" fontSize={12} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    background: "#121826",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: 8,
                  }}
                />
                <Legend />
                <Bar
                  dataKey="videos_processed"
                  fill="#6366f1"
                  name="Videos"
                  radius={[2, 2, 0, 0]}
                />
                <Line
                  type="monotone"
                  dataKey="threats_detected"
                  stroke="#f87171"
                  strokeWidth={2}
                  dot={false}
                  name="Threats"
                />
                <Line
                  type="monotone"
                  dataKey="alerts_sent"
                  stroke="#fbbf24"
                  strokeWidth={2}
                  dot={false}
                  name="Alerts"
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="glass rounded-2xl border border-white/5 overflow-hidden">
        <div className="px-6 py-4 border-b border-white/5 flex items-center justify-between">
          <div>
            <h2 className="font-display font-semibold text-white text-lg">
              Live feed
            </h2>
            <p className="text-sm text-slate-500">
              Recent videos and active streams with scores. Refreshes every 5s. Analysis
              can take 1–5+ minutes on first run (YOLO model download) or slow Groq vision
              calls; status moves pending → processing → completed.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500 border-b border-white/5">
                <th className="px-6 py-3 font-medium">Source</th>
                <th className="px-6 py-3 font-medium">Type</th>
                <th className="px-6 py-3 font-medium">Status</th>
                <th className="px-6 py-3 font-medium">Threat score</th>
                <th className="px-6 py-3 font-medium">Threats</th>
              </tr>
            </thead>
            <tbody>
              {live_feed.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="px-6 py-8 text-center text-slate-500"
                  >
                    No activity yet. Upload a video or add a live stream.
                  </td>
                </tr>
              )}
              {live_feed.map((row) => (
                <tr
                  key={`${row.type}-${row.id}`}
                  className="border-b border-white/5 hover:bg-white/[0.02]"
                >
                  <td className="px-6 py-3 text-white font-medium">
                    {row.name}
                  </td>
                  <td className="px-6 py-3 text-slate-400 capitalize">
                    {row.type}
                  </td>
                  <td className="px-6 py-3 text-slate-400">{row.status}</td>
                  <td className="px-6 py-3">
                    <span
                      className={`tabular-nums font-semibold ${
                        row.threat_score >= 60
                          ? "text-red-400"
                          : row.threat_score >= 35
                            ? "text-amber-400"
                            : "text-emerald-400"
                      }`}
                    >
                      {Number(row.threat_score).toFixed(1)}
                    </span>
                  </td>
                  <td className="px-6 py-3 text-slate-400">
                    {(row.threats || []).join(", ") || "—"}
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
