import { Link } from "react-router-dom";
import {
  Shield,
  Zap,
  Eye,
  Users,
  ArrowRight,
  Activity,
} from "lucide-react";

export default function Landing() {
  return (
    <div className="min-h-screen bg-grid-fade">
      <header className="border-b border-white/5 backdrop-blur-md sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <span className="font-display font-semibold text-white text-lg">
            Sentinel
          </span>
          <div className="flex items-center gap-4">
            <Link
              to="/login"
              className="text-sm text-slate-400 hover:text-white transition-colors"
            >
              Sign in
            </Link>
            <Link
              to="/register"
              className="text-sm px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium transition-colors"
            >
              Get started
            </Link>
          </div>
        </div>
      </header>

      <section className="max-w-6xl mx-auto px-6 pt-24 pb-20">
        <div className="max-w-3xl">
          <p className="text-blue-400 text-sm font-medium tracking-wide uppercase mb-4">
            Enterprise video intelligence
          </p>
          <h1 className="font-display text-5xl sm:text-6xl font-bold text-white leading-tight tracking-tight">
            Real-time moderation for{" "}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-indigo-400">
              every stream
            </span>
          </h1>
          <p className="mt-6 text-lg text-slate-400 leading-relaxed">
            Monitor uploads and live RTSP/IP cameras with configurable threat
            detection—violence, weapons, unsafe behaviour, adult content, and
            more. Quantified threat scores, instant operator alerts, and human
            review for borderline cases.
          </p>
          <div className="mt-10 flex flex-wrap gap-4">
            <Link
              to="/register"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold transition-colors glow-border"
            >
              Start free trial
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/login"
              className="inline-flex items-center px-6 py-3 rounded-xl border border-white/10 text-slate-300 hover:bg-white/5 font-medium transition-colors"
            >
              Sign in
            </Link>
          </div>
        </div>

        <div className="mt-24 grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {[
            {
              icon: Eye,
              title: "Live & VOD",
              desc: "RTSP, IP cameras, and uploaded assets in one console.",
            },
            {
              icon: Zap,
              title: "Instant alerts",
              desc: "Threat scores and notifications the moment risk is detected.",
            },
            {
              icon: Shield,
              title: "Human-in-the-loop",
              desc: "Queue borderline content for expert review before decisions.",
            },
            {
              icon: Activity,
              title: "LLM reasoning",
              desc: "Groq-powered models interpret pipeline signals and policies.",
            },
          ].map(({ icon: Icon, title, desc }) => (
            <div
              key={title}
              className="glass rounded-2xl p-6 hover:border-blue-500/20 transition-colors"
            >
              <Icon className="w-8 h-8 text-blue-400 mb-4" />
              <h3 className="font-display font-semibold text-white">{title}</h3>
              <p className="mt-2 text-sm text-slate-400 leading-relaxed">
                {desc}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-20 glass rounded-2xl p-10 border border-white/5">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-8">
            <div className="flex items-start gap-4">
              <Users className="w-10 h-10 text-indigo-400 shrink-0" />
              <div>
                <h2 className="font-display text-2xl font-semibold text-white">
                  Built for security & trust teams
                </h2>
                <p className="mt-2 text-slate-400 max-w-xl">
                  Role-ready workflows, audit-friendly summaries, and analytics
                  that scale from a single site to global operations.
                </p>
              </div>
            </div>
            <Link
              to="/register"
              className="shrink-0 inline-flex items-center justify-center px-6 py-3 rounded-xl bg-white text-ink-950 font-semibold hover:bg-slate-100 transition-colors"
            >
              Create account
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/5 py-8 text-center text-sm text-slate-500">
        © {new Date().getFullYear()} Sentinel. Demo platform.
      </footer>
    </div>
  );
}
