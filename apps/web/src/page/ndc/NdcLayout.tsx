import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import type { ComponentType } from "react";
import {
  Building2,
  ChevronDown,
  ChevronLeft,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Network,
  Package,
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

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate("/signin");
  };

  const tabs = TABS.filter((t) => !t.hqOnly || isHeadquarters);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:gap-3 sm:px-6">
          <Link to="/ndc" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm">
              <Building2 className="h-5 w-5" />
            </span>
            <span className="hidden sm:block">
              <span className="block text-sm font-bold leading-tight text-slate-900">NDC Portal</span>
              <span className="block text-[11px] leading-tight text-slate-400">Distribution network</span>
            </span>
          </Link>

          <div className="ml-2 flex items-center gap-2">
            {centres.length > 1 ? (
              <div className="relative">
                <select
                  value={selectedCentre?.id ?? ""}
                  onChange={(e) => setSelectedCentre(e.target.value)}
                  className="h-9 max-w-[110px] appearance-none truncate rounded-lg border border-slate-200 bg-white pl-3 pr-8 text-sm font-medium text-slate-700 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 sm:max-w-[220px]"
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
              <span className="hidden max-w-[200px] truncate text-sm font-semibold text-slate-700 sm:block">
                {selectedCentre?.name ?? "No centre"}
              </span>
            )}
            <Badge
              variant="outline"
              className={cn(
                "hidden whitespace-nowrap sm:inline-flex",
                isHeadquarters
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700"
                  : "border-sky-500/40 bg-sky-500/10 text-sky-700",
              )}
            >
              {isHeadquarters ? "Headquarters" : "Sub-centre"}
            </Badge>
          </div>

          <div className="flex-1" />

          <Badge className="hidden whitespace-nowrap border-emerald-500/40 bg-emerald-500/10 text-emerald-700 sm:inline-flex" variant="outline">
            {getRoleTitle(profile?.role)}
          </Badge>
          <span className="hidden text-sm text-slate-500 md:block">{profile?.full_name ?? profile?.email}</span>
          <Link
            to="/dashboard"
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
            title="Back to member dashboard"
          >
            <ChevronLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Dashboard</span>
            <span className="sm:hidden">Back</span>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-red-600"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>

        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <nav className="-mb-px flex gap-1 overflow-x-auto pb-2">
            {tabs.map((t) => (
              <NavLink
                key={t.to}
                to={t.to}
                end={t.end}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors",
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
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <Outlet />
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
