import { useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import type { ComponentType } from "react";
import {
  Building2,
  ChevronDown,
  ChevronLeft,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  Network,
  Package,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/lib/supabaseClient";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { getRoleTitle } from "@shared";
import { NdcProvider, useNdc } from "./NdcContext";

interface TabDef {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  end?: boolean;
  hqOnly?: boolean;
}

const TABS: TabDef[] = [
  { to: "/ndc", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/ndc/orders", label: "Orders", icon: Package },
  { to: "/ndc/applications", label: "Applications", icon: ClipboardList, hqOnly: true },
  { to: "/ndc/centres", label: "Centres", icon: Network },
];

const NdcChrome = () => {
  const { centres, selectedCentre, setSelectedCentre, isHeadquarters } = useNdc();
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate("/signin");
  };

  const tabs = TABS.filter((t) => !t.hqOnly || isHeadquarters);
  const closeMenu = () => setMenuOpen(false);

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      {/* Mobile top bar */}
      <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/85 px-4 backdrop-blur lg:hidden">
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" />
        </button>
        <Link to="/ndc" className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm">
            <Building2 className="h-4 w-4" />
          </span>
          <span className="text-sm font-bold text-slate-900">NDC Portal</span>
        </Link>
      </header>

      {/* Backdrop for the mobile drawer */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={closeMenu}
          aria-hidden
        />
      )}

      {/* Sidebar: drawer on mobile, static on desktop */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-72 max-w-[80%] flex-col border-r border-slate-200 bg-white transition-transform lg:static lg:w-64 lg:max-w-none lg:translate-x-0",
          menuOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-100 px-4">
          <Link to="/ndc" className="flex items-center gap-2.5" onClick={closeMenu}>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm">
              <Building2 className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-sm font-bold leading-tight text-slate-900">NDC Portal</span>
              <span className="block text-[11px] leading-tight text-slate-400">Distribution network</span>
            </span>
          </Link>
          <button
            type="button"
            onClick={closeMenu}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
            aria-label="Close menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-1.5 border-b border-slate-100 p-3">
          <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Centre</p>
          {centres.length > 1 ? (
            <div className="relative">
              <select
                value={selectedCentre?.id ?? ""}
                onChange={(e) => setSelectedCentre(e.target.value)}
                className="h-9 w-full appearance-none truncate rounded-lg border border-slate-200 bg-white pl-3 pr-8 text-sm font-medium text-slate-700 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
              >
                {centres.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            </div>
          ) : (
            <p className="truncate px-1 text-sm font-semibold text-slate-700">
              {selectedCentre?.name ?? "No centre"}
            </p>
          )}
          <Badge
            variant="outline"
            className={cn(
              "ml-1 whitespace-nowrap",
              isHeadquarters
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700"
                : "border-sky-500/40 bg-sky-500/10 text-sky-700",
            )}
          >
            {isHeadquarters ? "Headquarters" : "Sub-centre"}
          </Badge>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {tabs.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.end}
              onClick={closeMenu}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  isActive
                    ? "bg-emerald-50 text-emerald-700"
                    : "text-slate-500 hover:bg-slate-100 hover:text-slate-900",
                )
              }
            >
              <t.icon className="h-4 w-4" />
              {t.label}
            </NavLink>
          ))}
        </nav>

        <div className="shrink-0 space-y-2 border-t border-slate-100 p-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-700">
                {profile?.full_name ?? profile?.email ?? "Operator"}
              </p>
              <p className="truncate text-[11px] text-slate-400">{getRoleTitle(profile?.role)}</p>
            </div>
          </div>
          <Link
            to="/dashboard"
            onClick={closeMenu}
            className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <ChevronLeft className="h-4 w-4" />
            Back to dashboard
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
};

export default function NdcLayout() {
  return (
    <NdcProvider>
      <NdcChrome />
    </NdcProvider>
  );
}
