import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  Upload,
  Radio,
  ShieldCheck,
  BarChart3,
  LogOut,
  Video,
  Target,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";

const nav = [
  { to: "/app/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/app/upload", label: "Upload", icon: Upload },
  { to: "/app/live", label: "Live", icon: Radio },
  { to: "/app/moderation", label: "Moderation", icon: ShieldCheck },
  { to: "/app/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/app/threat-policy", label: "Threat policy", icon: Target },
];

export default function Layout() {
  const { logout } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="min-h-screen flex bg-ink-950">
      <aside className="w-64 shrink-0 border-r border-white/5 glass flex flex-col">
        <div className="p-6 flex items-center gap-3 border-b border-white/5">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center glow-border">
            <Video className="w-5 h-5 text-white" />
          </div>
          <div>
            <p className="font-display font-semibold text-white tracking-tight">
              Sentinel
            </p>
            <p className="text-xs text-slate-500">Video intelligence</p>
          </div>
        </div>
        <nav className="flex-1 p-4 space-y-1">
          {nav.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-blue-500/15 text-blue-300 border border-blue-500/20"
                    : "text-slate-400 hover:text-white hover:bg-white/5"
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="p-4 border-t border-white/5">
          <button
            type="button"
            onClick={() => {
              logout();
              navigate("/login");
            }}
            className="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm text-slate-400 hover:text-white hover:bg-white/5"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
        </div>
      </aside>
      <main className="flex-1 overflow-auto">
        <div className="max-w-7xl mx-auto p-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
