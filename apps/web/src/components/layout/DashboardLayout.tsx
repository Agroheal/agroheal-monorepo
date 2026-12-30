import { Outlet, useLocation, useNavigate, NavLink } from "react-router-dom";
import { useEffect, useState, useMemo, useCallback } from "react";
import {
  LayoutDashboard,
  Sprout,
  Wallet,
  GitBranch,
  IdCard,
  BookOpen,
  LogOut,
  Menu,
  X,
  ChevronRight,
  ChevronDown,
  HelpCircle,
  ShoppingBag,
  CornerDownRight,
  PanelLeft,
  Landmark,
  ShieldCheck,
  CreditCard,
  Users,
  PlusCircle,
  ArrowLeft,
  Lock,
  EllipsisVertical,
} from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { Toaster } from "react-hot-toast";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "@/hooks/useAuth";
import NotificationBell from "./NotificationBell";
import HowItWorksContent from "@/components/webComponents/HowItWorksContent";
import UserAvatar from "@/components/ui/UserAvatar";
import BroadcastAnnouncementModal from "@/components/dashboard/BroadcastAnnouncementModal";
import { CutoverCountdownBanner } from "@/components/common/CutoverCountdownBanner";
import EmailVerificationBanner from "@/components/dashboard/EmailVerificationBanner";
import { InstalmentTrackerWidget } from "@/components/dashboard/InstalmentTrackerWidget";
import { InstalmentReminderModal } from "@/components/dashboard/InstalmentReminderModal";
import { MarketplacePushPrompt } from "@/components/marketplace/MarketplacePushPrompt";

const normalizePath = (path: string) => path.replace(/\/+$/, "") || "/";

interface SubNavItem {
  label: string;
  path: string;
}

// Producer pages that require an active Green Card membership. Locked until
// the member pays for the membership/registration.
const MEMBERSHIP_LOCKED_PATHS = new Set<string>([
  "/dashboard/marketplace/become-producer",
  "/dashboard/marketplace/my-stall",
]);

interface NavGroup {
  id: string;
  label: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  exact?: boolean;
  subItems?: SubNavItem[];
  badge?: string;
  disabled?: boolean;
  alwaysExpanded?: boolean;
}

import { isLegacyMember } from "@shared/businessRules";
import { getAccessibleConsoles } from "@shared";
import { ADMIN_CONSOLE_URL } from "@/config/Index";

// ── Consolidated Information Hierarchy ──
// 1. Overview (#1)
// 2. Learning Academy (#2)
// 3. Farm Operations (Slot Management, Practice Slots, Farm Accounts)
// 4. My Network (Producer Network, Consumer Network) - alwaysExpanded
// 5. Wallet & Ledger (Penultimate)
// 6. Profile & Settings (My Green Card)
// 7. Help & Support (Knowledge Base, Customer Service)
const getNavGroups = (isLegacy = false): NavGroup[] => [
  {
    id: "overview",
    label: "Overview",
    path: "/dashboard",
    icon: LayoutDashboard,
    exact: true,
  },
  {
    id: "academy",
    label: "Learning Academy",
    path: "/dashboard/courses",
    icon: BookOpen,
  },
  {
    id: "farm-operations",
    label: "Farm Operations",
    path: "/dashboard/farm-operations/buy-slots",
    icon: Sprout,
    subItems: [
      {
        label: "Browse & Buy Slots",
        path: "/dashboard/farm-operations/buy-slots",
      },
      {
        label: "Manage My Farm Slots",
        path: "/dashboard/farm-operations/my-slots",
      },
    ],
  },
  {
    id: "network",
    label: "My Network",
    path: "/dashboard/my-network",
    icon: GitBranch,
    subItems: [
      { label: "Producer Network", path: "/dashboard/my-network/producer" },
      { label: "Consumer Network", path: "/dashboard/my-network/consumer" },
    ],
  },
  {
    id: "marketplace",
    label: "Marketplace",
    path: "/dashboard/marketplace/orders",
    icon: ShoppingBag,
    subItems: [
      { label: "Browse Marketplace", path: "/marketplace" },
      { label: "My Cart", path: "/dashboard/marketplace/cart" },
      { label: "My Wishlist", path: "/dashboard/marketplace/wishlist" },
      { label: "My Orders", path: "/dashboard/marketplace/orders" },
      { label: "Become a Producer", path: "/dashboard/marketplace/become-producer" },
      { label: "My Stall", path: "/dashboard/marketplace/my-stall" },
      { label: "NDC Portal", path: "/ndc" },
      { label: "Become an NDC", path: "/become-ndc" },
    ],
  },
  {
    id: "finances",
    label: "Wallet & Ledger",
    path: "/dashboard/transactions",
    icon: Wallet,
  },
  {
    id: "account",
    label: "Profile & Settings",
    path: "/dashboard/profile",
    icon: IdCard,
    subItems: [
      { label: "My Green Card", path: "/dashboard/profile/green-card" },
    ],
  },
  {
    id: "help-support",
    label: "Help & Support",
    path: "/dashboard/help/knowledge-base",
    icon: HelpCircle,
    subItems: [
      { label: "Knowledge Base", path: "/dashboard/help/knowledge-base" },
      { label: "Customer Service", path: "/dashboard/help/customer-service" },
    ],
  },
];

const getLegacyNavGroups = (): NavGroup[] => [
  {
    id: "legacy-home",
    label: "Group Farm Accounts",
    path: "/legacy/group-farm-accounts",
    icon: Landmark,
    exact: true,
  },
  {
    id: "legacy-create-farm",
    label: "Create Farm Group",
    path: "/legacy/create-farm-group",
    icon: PlusCircle,
  },
  {
    id: "legacy-mushroom",
    label: "Mushroom Village",
    path: "/legacy/mushroom-village",
    icon: Sprout,
  },
  {
    id: "legacy-other-payments",
    label: "Other Payments",
    path: "/legacy/other-payments",
    icon: CreditCard,
  },
  {
    id: "legacy-kin",
    label: "Next of Kin Records",
    path: "/legacy/kin",
    icon: Users,
  },
  {
    id: "legacy-roadmap",
    label: "Roadmap & Guide",
    path: "/legacy/roadmap-guide",
    icon: BookOpen,
  },
  {
    id: "legacy-wallet",
    label: "Legacy Wallet & Ledger",
    path: "/legacy/dashboard/transactions",
    icon: Wallet,
  },
  {
    id: "return-modern",
    label: "Modern Dashboard",
    path: "/dashboard",
    icon: ArrowLeft,
  },
];

const HIDDEN_ROUTES = ["/signin", "/signup"];

const getPageTitle = (currentPath: string): string => {
  if (currentPath === "/dashboard" || currentPath === "/dashboard/") {
    return "Overview";
  }

  if (
    currentPath === "/dashboard/how-it-works" ||
    currentPath === "/dashboard/roadmap-guide"
  ) {
    return "How Agroheal Works";
  }

  if (currentPath === "/dashboard/my-network") {
    return "My Network · 5×7 Organogram";
  }
  if (
    currentPath === "/dashboard/my-network/producer" ||
    currentPath === "/dashboard/my-network/producer-network" ||
    currentPath === "/dashboard/producer-network"
  ) {
    return "Producer Network";
  }
  if (
    currentPath === "/dashboard/my-network/consumer" ||
    currentPath === "/dashboard/my-network/consumer-network" ||
    currentPath === "/dashboard/consumer-network"
  ) {
    return "Consumer Network";
  }
  if (currentPath === "/dashboard/marketplace/cart") {
    return "Marketplace · My Cart";
  }
  if (currentPath === "/dashboard/marketplace/wishlist") {
    return "Marketplace · My Wishlist";
  }
  if (currentPath === "/dashboard/marketplace/orders") {
    return "Marketplace · My Orders";
  }
  if (currentPath === "/dashboard/marketplace/become-producer") {
    return "Marketplace · Become a Producer";
  }
  if (currentPath === "/dashboard/marketplace/my-stall") {
    return "Marketplace · My Stall";
  }
  if (currentPath.startsWith("/marketplace")) {
    return "Green Card Marketplace";
  }
  if (
    currentPath === "/dashboard/farm-operations/buy-slots" ||
    currentPath === "/dashboard/buy-slots" ||
    currentPath === "/dashboard/slots"
  ) {
    return "Browse & Buy Farm Slots";
  }
  if (
    currentPath === "/dashboard/farm-operations/my-slots" ||
    currentPath === "/dashboard/my-slots" ||
    currentPath === "/dashboard/manage-slots" ||
    currentPath === "/dashboard/slots-subscription"
  ) {
    return "Manage My Farm Slots";
  }
  if (
    currentPath === "/dashboard/profile/green-card" ||
    currentPath === "/dashboard/green-card"
  ) {
    return "My Green Card";
  }

  if (
    currentPath === "/legacy" ||
    currentPath === "/legacy/group-farm-accounts" ||
    currentPath === "/dashboard/group-farm-accounts"
  ) {
    return "Legacy · Group Farm Accounts";
  }
  if (currentPath === "/legacy/create-farm-group") {
    return "Legacy · Create Farm Group";
  }
  if (currentPath === "/legacy/mushroom-village") {
    return "Legacy · Mushroom Village";
  }
  if (currentPath === "/legacy/other-payments") {
    return "Legacy · Other Payments";
  }
  if (currentPath === "/legacy/kin") {
    return "Legacy · Next of Kin Records";
  }
  if (currentPath === "/legacy/roadmap-guide") {
    return "Legacy · Roadmap & Guide";
  }
  if (
    currentPath === "/legacy/transactions" ||
    currentPath === "/legacy/dashboard/transactions" ||
    currentPath === "/legacy/wallet"
  ) {
    return "Legacy · Preserved Wallet & Ledger";
  }

  const allNavGroups = getNavGroups(true);
  for (const group of allNavGroups) {
    if (group.subItems) {
      const match = group.subItems.find(
        (sub) =>
          currentPath === sub.path || currentPath.startsWith(sub.path + "/"),
      );
      if (match) return match.label;
    }
    if (
      currentPath === group.path ||
      currentPath.startsWith(group.path + "/")
    ) {
      return group.label;
    }
  }
  return "Dashboard";
};

// ── Shared Sidebar Navigation Component ──
const SidebarContent = ({
  normalizedPath,
  onLogout,
  handleClose,
  userName,
  userEmail,
  avatarUrl,
  isCollapsed = false,
  onToggleCollapse,
  isLegacy = false,
  hiddenPaths,
  lockedPaths,
}: {
  normalizedPath: string;
  onLogout: () => void;
  handleClose: () => void;
  userName?: string;
  userEmail?: string;
  avatarUrl?: string | null;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  isLegacy?: boolean;
  hiddenPaths?: Set<string>;
  lockedPaths?: Set<string>;
}) => {
  const isLegacyRoute = normalizedPath.startsWith("/legacy");
  const navGroups = useMemo(() => {
    const groups = isLegacyRoute ? getLegacyNavGroups() : getNavGroups(isLegacy);
    if (!hiddenPaths || hiddenPaths.size === 0) return groups;
    return groups.map((g) =>
      g.subItems
        ? { ...g, subItems: g.subItems.filter((s) => !hiddenPaths.has(s.path)) }
        : g,
    );
  }, [isLegacyRoute, isLegacy, hiddenPaths]);

  // Determine which group contains the active path
  const activeGroupId = useMemo(() => {
    for (const group of navGroups) {
      if (group.exact) {
        if (normalizedPath === group.path) return group.id;
      } else {
        if (
          normalizedPath === group.path ||
          normalizedPath.startsWith(group.path + "/")
        ) {
          return group.id;
        }
        if (
          group.subItems?.some(
            (sub) =>
              normalizedPath === sub.path ||
              normalizedPath.startsWith(sub.path + "/"),
          )
        ) {
          return group.id;
        }
      }
    }
    return null;
  }, [normalizedPath, navGroups]);

  // Track accordion expand/collapse state per group (open by default for network & farm-operations)
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => ({
    "farm-operations": true,
    network: true,
    marketplace: true,
  }));

  // Auto-expand the active group when route changes
  useEffect(() => {
    if (activeGroupId) {
      setOpenGroups((prev) => ({ ...prev, [activeGroupId]: true }));
    }
  }, [activeGroupId]);

  const toggleGroup = useCallback((groupId: string) => {
    setOpenGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  }, []);

  return (
    <div className="flex flex-col h-full select-none text-emerald-100">
      {/* Brand Header */}
      <div className={`flex items-center ${isCollapsed ? "justify-center px-2 py-4" : "gap-3 px-5 py-4"} border-b border-emerald-800/50 bg-[#0a1e12]/80 shrink-0`}>
        <div
          onClick={onToggleCollapse}
          className="w-9 h-9 rounded-xl bg-emerald-950/80 border border-emerald-500/40 p-1 flex items-center justify-center shadow-md ring-1 ring-white/15 shrink-0 cursor-pointer hover:border-emerald-400 transition-colors"
          title={isCollapsed ? "Click to Expand Sidebar" : "AgroHeal Member Portal"}
        >
          <img
            src="/apple-touch-icon.png"
            alt="AgroHeal"
            className="w-7 h-7 object-contain"
          />
        </div>
        {!isCollapsed && (
          <div className="min-w-0 flex-1">
            <span className="text-white font-black text-sm tracking-tight block leading-tight truncate">
              {isLegacyRoute ? "AgroHeal Legacy System" : "AgroHeal Member Portal"}
            </span>
            <span className={`text-[10px] font-bold tracking-wider uppercase block truncate ${isLegacyRoute ? "text-amber-400" : "text-emerald-400"}`}>
              {isLegacyRoute ? "Founding Records" : (import.meta.env.PROD ? "Web App" : ((import.meta.env.VITE_APP_LABEL as string) || "Inv App"))}
            </span>
          </div>
        )}
      </div>

      {/* Navigation Groups with sleek custom scrollbar */}
      <nav className={`flex-1 ${isCollapsed ? "px-2" : "px-3"} py-3 space-y-1.5 overflow-y-auto scrollbar-thin scrollbar-thumb-emerald-700/50 hover:scrollbar-thumb-emerald-600/70 scrollbar-track-transparent`}>
        {navGroups.map((group) => {
          const Icon = group.icon;
          const hasChildren = Boolean(
            group.subItems && group.subItems.length > 0,
          );
          const isGroupActive = activeGroupId === group.id;
          const isOpen = Boolean(openGroups[group.id]);

          // Collapsed Icon-Only View
          if (isCollapsed) {
            return (
              <NavLink
                key={group.id}
                to={group.path}
                end={group.exact}
                onClick={(e) => {
                  handleClose();
                  if (group.id === "return-modern" && isLegacyRoute) {
                    e.preventDefault();
                    window.location.href = group.path;
                  }
                }}
                title={group.label}
                className={({ isActive }) =>
                  `flex items-center justify-center p-2.5 rounded-xl transition-all duration-150 ${
                    isActive || isGroupActive
                      ? "bg-white text-emerald-950 shadow-sm"
                      : "text-emerald-100/90 hover:bg-emerald-800/40 hover:text-white"
                  }`
                }
              >
                {({ isActive }) => (
                  <Icon
                    className={`w-5 h-5 shrink-0 ${
                      isActive || isGroupActive ? "text-emerald-800" : "text-emerald-300/80"
                    }`}
                  />
                )}
              </NavLink>
            );
          }

          // Exact single link (Overview, Learning Academy, etc.)
          if (!hasChildren) {
            return (
              <NavLink
                key={group.id}
                to={group.path}
                end={group.exact}
                onClick={(e) => {
                  handleClose();
                  if (group.id === "return-modern" && isLegacyRoute) {
                    e.preventDefault();
                    window.location.href = group.path;
                  }
                }}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium transition-all duration-150 ${
                    isActive
                      ? "bg-white text-emerald-950 shadow-sm font-semibold"
                      : "text-emerald-100/90 hover:bg-emerald-800/40 hover:text-white"
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? "text-emerald-700" : "text-emerald-300/80"
                        }`}
                      />
                      <span className="truncate">{group.label}</span>
                    </div>
                    {group.badge ? (
                      <span
                        className={`text-[9px] uppercase tracking-wider font-bold px-2 py-0.5 rounded-full shrink-0 ${
                          isActive
                            ? "bg-emerald-100 text-emerald-900 border border-emerald-300"
                            : "bg-emerald-900/90 text-emerald-300 border border-emerald-700/60"
                        }`}
                      >
                        {group.badge}
                      </span>
                    ) : isActive ? (
                      <ChevronRight className="w-4 h-4 text-emerald-700 shrink-0" />
                    ) : null}
                  </>
                )}
              </NavLink>
            );
          }

          // Group with Sub-items (collapsible accordion with direct navigation)
          return (
            <div key={group.id} className="space-y-0.5">
              <div
                className={`flex items-center justify-between rounded-xl overflow-hidden transition-all duration-150 ${
                  isGroupActive
                    ? "bg-emerald-800/50 text-white font-medium"
                    : "text-emerald-100/90 hover:bg-emerald-800/30 hover:text-white"
                }`}
              >
                <NavLink
                  to={group.path}
                  onClick={() => {
                    if (!isOpen) {
                      toggleGroup(group.id);
                    }
                    handleClose();
                  }}
                  className="flex items-center gap-3 px-3.5 py-2.5 flex-1 min-w-0 text-xs sm:text-sm font-medium"
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isGroupActive ? "text-emerald-300" : "text-emerald-300/80"
                    }`}
                  />
                  <span className="truncate">{group.label}</span>
                </NavLink>

                {/* Accordion toggle button */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    toggleGroup(group.id);
                  }}
                  className="p-2.5 rounded-r-xl text-emerald-300/70 hover:text-white hover:bg-emerald-700/40 transition-colors"
                  aria-label={`Toggle ${group.label} sub-items`}
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${
                      isOpen
                        ? "rotate-180 text-emerald-200"
                        : "text-emerald-400/60"
                    }`}
                  />
                </button>
              </div>

              {/* Sub-items animated list */}
              <AnimatePresence initial={false}>
                {isOpen && group.subItems && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2, ease: "easeInOut" }}
                    className="overflow-hidden pl-7 pr-1 py-1 space-y-1"
                  >
                    {group.subItems.map((sub) => {
                      const isSubActive =
                        normalizedPath === sub.path ||
                        normalizedPath.startsWith(sub.path + "/");
                      return (
                        <NavLink
                          key={sub.path}
                          to={sub.path}
                          onClick={(e) => {
                            handleClose();
                            if (sub.path.startsWith("/legacy") && !isLegacyRoute) {
                              e.preventDefault();
                              window.location.href = sub.path;
                            }
                          }}
                          className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                            isSubActive
                              ? "bg-white text-emerald-950 font-semibold shadow-xs"
                              : "text-emerald-200/80 hover:bg-emerald-800/40 hover:text-white"
                          }`}
                        >
                          <CornerDownRight
                            className={`w-3 h-3 shrink-0 ${isSubActive ? "text-emerald-800" : "text-emerald-400/60"}`}
                          />
                          <span className="flex-1 truncate block">{sub.label}</span>
                          {lockedPaths?.has(sub.path) && (
                            <Lock
                              className={`w-3 h-3 shrink-0 ${isSubActive ? "text-emerald-800/70" : "text-amber-400/80"}`}
                            />
                          )}
                        </NavLink>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </nav>

      {/* User Profile & Integrated Sign Out Footer */}
      <div className={`p-3 border-t border-emerald-800/50 bg-[#0a1e12]/70 shrink-0 ${isCollapsed ? "flex flex-col items-center gap-2" : ""}`}>
        {isCollapsed ? (
          <div className="flex flex-col items-center gap-2">
            <NavLink
              to="/dashboard/profile"
              onClick={handleClose}
              title={userName || "Profile & Settings"}
            >
              <UserAvatar
                src={avatarUrl}
                name={userName}
                email={userEmail}
                sizeClassName="w-8 h-8"
                textClassName="text-xs font-bold"
                roundedClassName="rounded-full"
                className="border border-emerald-500/40 shrink-0 hover:border-emerald-300 transition-colors"
              />
            </NavLink>
            <button
              type="button"
              onClick={onLogout}
              title="Sign Out"
              aria-label="Sign Out"
              className="p-1.5 rounded-lg text-emerald-300/70 hover:text-rose-300 hover:bg-rose-500/20 transition-all shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-emerald-900/30 border border-emerald-800/50 hover:border-emerald-700/60 transition-colors">
            <NavLink
              to="/dashboard/profile"
              onClick={handleClose}
              className="flex items-center gap-2.5 min-w-0 flex-1 group"
            >
              <UserAvatar
                src={avatarUrl}
                name={userName}
                email={userEmail}
                sizeClassName="w-8 h-8"
                textClassName="text-xs font-bold"
                roundedClassName="rounded-full"
                className="border border-emerald-500/40 shrink-0"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-white truncate leading-tight group-hover:text-emerald-300 transition-colors">
                  {userName || "Agroheal Member"}
                </p>
                <p className="text-[10px] text-emerald-300/75 truncate leading-tight mt-0.5">
                  Profile & Settings
                </p>
              </div>
            </NavLink>

            <button
              type="button"
              onClick={onLogout}
              title="Sign Out"
              aria-label="Sign Out"
              className="p-2 rounded-lg text-emerald-300/70 hover:text-rose-300 hover:bg-rose-500/20 border border-transparent hover:border-rose-500/30 transition-all shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

const DashboardLayout = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const { session, profile, hasGreenCard, isAdmin, isSuperAdmin, isCoordinator, role } = useAuth();

  const normalizedPath = normalizePath(pathname);

  // Marketplace sidebar links depend on what the member actually is:
  // stall owners see "My Stall" (not "Become a Producer"), and only
  // assigned NDC operators see "NDC Console". Re-checked when the member
  // moves around the marketplace so a newly created stall shows up.
  const userId = profile?.id;
  const mktPathKey = normalizedPath.startsWith("/dashboard/marketplace") ? normalizedPath : "";
  const [mktRoles, setMktRoles] = useState<{ hasStall: boolean; isNdcOperator: boolean }>({
    hasStall: false,
    isNdcOperator: false,
  });
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      const [stall, ndc] = await Promise.all([
        supabase
          .from("marketplace_stalls")
          .select("id", { count: "exact", head: true })
          .eq("owner_id", userId),
        supabase
          .from("ndc_centres")
          .select("id", { count: "exact", head: true })
          .eq("operator_id", userId),
      ]);
      if (cancelled) return;
      setMktRoles({
        hasStall: !stall.error && (stall.count ?? 0) > 0,
        isNdcOperator: !ndc.error && (ndc.count ?? 0) > 0,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, mktPathKey]);
  const hiddenNavPaths = useMemo(() => {
    const hidden = new Set<string>();
    hidden.add(
      mktRoles.hasStall
        ? "/dashboard/marketplace/become-producer"
        : "/dashboard/marketplace/my-stall",
    );
    if (!mktRoles.isNdcOperator) hidden.add("/ndc");
    if (mktRoles.isNdcOperator) hidden.add("/become-ndc");
    return hidden;
  }, [mktRoles]);

  // One login, many consoles — show a switch tab to the Admin / NDC console
  // when this account holds more than just the member dashboard.
  const consoleKeys = useMemo(
    () =>
      getAccessibleConsoles({
        role,
        isNdcOperator: mktRoles.isNdcOperator,
      }).map((c) => c.key),
    [role, mktRoles.isNdcOperator],
  );
  const showAdminSwitch = consoleKeys.includes("admin");
  const showNdcSwitch = consoleKeys.includes("ndc");

  // Producer pages stay locked (with a lock badge) until the member has paid
  // for an active Green Card membership.
  const membershipLockedPaths = useMemo(
    () =>
      hasGreenCard || isAdmin || isSuperAdmin || isCoordinator
        ? undefined
        : MEMBERSHIP_LOCKED_PATHS,
    [hasGreenCard, isAdmin, isSuperAdmin, isCoordinator],
  );

  useEffect(() => {
    if (pathname !== normalizedPath) {
      navigate(normalizedPath, { replace: true });
    }
  }, [pathname, normalizedPath, navigate]);

  // Close drawers on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (howItWorksOpen) setHowItWorksOpen(false);
        if (mobileActionsOpen) setMobileActionsOpen(false);
        if (mobileSidebarOpen) setMobileSidebarOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileSidebarOpen, howItWorksOpen, mobileActionsOpen]);

  const handleClose = useCallback(() => {
    setMobileSidebarOpen(false);
  }, []);

  const hiddenPath = HIDDEN_ROUTES.includes(normalizedPath);

  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });

  const toggleDesktopSidebar = useCallback(() => {
    setDesktopSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("sidebar_collapsed", String(next));
      } catch {}
      return next;
    });
  }, []);

  const [isImpersonated, setIsImpersonated] = useState(false);

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get("impersonated") === "true") {
      try {
        sessionStorage.setItem("agroheal_impersonated", "true");
      } catch {}
      setIsImpersonated(true);
    } else {
      try {
        if (sessionStorage.getItem("agroheal_impersonated") === "true") {
          setIsImpersonated(true);
        }
      } catch {}
    }
  }, [location.search]);

  const handleExitImpersonation = async () => {
    try {
      sessionStorage.removeItem("agroheal_impersonated");
      await supabase.auth.signOut();
    } catch {}
    const adminUrl = ADMIN_CONSOLE_URL;
    window.location.href = adminUrl;
  };

  async function handleLogout() {
    try {
      await supabase.auth.signOut();
      navigate("/", { replace: true });
    } catch (error) {
      console.error("Logout error:", error);
      navigate("/", { replace: true });
    }
  }

  if (hiddenPath) return <Outlet />;

  const currentTitle = getPageTitle(normalizedPath);

  const isFullscreen = new URLSearchParams(location.search).get("view") === "fullscreen";

  if (isFullscreen) {
    return (
      <div className="h-screen h-[100dvh] w-full bg-gray-50 flex flex-col overflow-hidden fixed inset-0">
        <main className="flex-1 overflow-auto overscroll-contain">
          <Outlet
            context={{
              setHowItWorksOpen,
              openHowItWorks: () => setHowItWorksOpen(true),
            }}
          />
        </main>
      </div>
    );
  }

  const isLegacy = Boolean(
    (profile as any)?.is_legacy ||
      isLegacyMember((profile as any)?.created_at) ||
      (profile as any)?.role === "admin" ||
      (profile as any)?.role === "superadmin" ||
      (profile as any)?.role === "coordinator"
  );

  return (
    <div className="flex h-screen h-[100dvh] w-full bg-gray-50 overflow-hidden fixed inset-0">
      <MarketplacePushPrompt userId={userId} />
      {/* ── DESKTOP SIDEBAR — collapsible on lg+ (w-20 collapsed vs w-64/72 expanded, zero scrollbar) ── */}
      <aside className={`hidden lg:flex flex-col ${desktopSidebarCollapsed ? "w-20" : "w-64 xl:w-72"} bg-[#0c2415] border-r border-emerald-900/60 shadow-xl shrink-0 h-full overflow-hidden transition-all duration-300 ease-in-out`}>
        <SidebarContent
          normalizedPath={normalizedPath}
          onLogout={handleLogout}
          handleClose={handleClose}
          userName={profile?.full_name}
          userEmail={profile?.email || session?.user?.email}
          avatarUrl={profile?.avatar_url}
          isCollapsed={desktopSidebarCollapsed}
          onToggleCollapse={toggleDesktopSidebar}
          isLegacy={isLegacy}
          hiddenPaths={hiddenNavPaths}
          lockedPaths={membershipLockedPaths}
        />
      </aside>

      {/* ── MOBILE DRAWER — drawer on small screens only ── */}
      <AnimatePresence>
        {mobileSidebarOpen && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-xs z-40 lg:hidden"
              onClick={() => setMobileSidebarOpen(false)}
            />

            {/* Drawer */}
            <motion.aside
              initial={{ x: -300 }}
              animate={{ x: 0 }}
              exit={{ x: -300 }}
              transition={{ duration: 0.25, ease: "easeInOut" }}
              className="fixed left-0 top-0 h-full w-72 max-w-[85vw] bg-[#0c2415] z-50 shadow-2xl border-r border-emerald-900/60 lg:hidden flex flex-col overflow-hidden"
            >
              {/* Close button */}
              <button
                onClick={() => setMobileSidebarOpen(false)}
                className="absolute top-4 right-4 p-1.5 rounded-lg text-emerald-300 hover:text-white hover:bg-emerald-800/50 transition-colors z-50"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>

              <SidebarContent
                normalizedPath={normalizedPath}
                onLogout={handleLogout}
                handleClose={handleClose}
                userName={profile?.full_name}
                userEmail={profile?.email || session?.user?.email}
                avatarUrl={profile?.avatar_url}
                isLegacy={isLegacy}
                hiddenPaths={hiddenNavPaths}
                lockedPaths={membershipLockedPaths}
              />
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* ── HOW IT WORKS RESPONSIVE SLIDE-OVER DRAWER ── */}
      <AnimatePresence>
        {howItWorksOpen && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50"
              onClick={() => setHowItWorksOpen(false)}
            />

            {/* Slide-over Container */}
            <motion.aside
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              className="fixed right-0 top-0 h-full w-full max-w-2xl bg-white z-50 shadow-2xl flex flex-col overflow-hidden border-l border-gray-200"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 bg-[#0c2415] text-white shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-emerald-700/80 flex items-center justify-center">
                    <HelpCircle className="w-4 h-4 text-emerald-300" />
                  </div>
                  <div>
                    <h2 className="text-sm sm:text-base font-bold text-white leading-tight">
                      How Agroheal Works
                    </h2>
                    <p className="text-[11px] text-emerald-300">
                      Learn, Practice & Earn Community Roadmap
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => setHowItWorksOpen(false)}
                  className="p-1.5 rounded-lg text-emerald-300 hover:text-white hover:bg-emerald-800/60 transition-colors"
                  aria-label="Close guide"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Body */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 no-scrollbar bg-gray-50/50">
                <HowItWorksContent
                  variant="modal"
                  onNavigate={() => setHowItWorksOpen(false)}
                />
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* ── MOBILE QUICK ACTIONS BOTTOM SHEET ── */}
      <AnimatePresence>
        {mobileActionsOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-black/50 backdrop-blur-xs z-[60] lg:hidden"
              onClick={() => setMobileActionsOpen(false)}
            />
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 32, stiffness: 320 }}
              className="fixed inset-x-0 bottom-0 z-[61] lg:hidden rounded-t-2xl bg-white shadow-2xl pb-[env(safe-area-inset-bottom)]"
            >
              <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-gray-200" />
              <div className="flex items-center justify-between px-5 pt-3 pb-1">
                <span className="text-sm font-bold text-gray-900">More Actions</span>
                <button
                  type="button"
                  onClick={() => setMobileActionsOpen(false)}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
                  aria-label="Close menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="px-3 pb-4 pt-1 space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setMobileActionsOpen(false);
                    setHowItWorksOpen(true);
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-medium text-gray-700 hover:bg-emerald-50 hover:text-emerald-900 transition-colors"
                >
                  <HelpCircle className="w-4 h-4 text-emerald-600" />
                  How AgroHeal Works
                </button>

                {showAdminSwitch && (
                  <button
                    type="button"
                    onClick={() => {
                      window.location.href = ADMIN_CONSOLE_URL;
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-medium text-gray-700 hover:bg-emerald-50 hover:text-emerald-900 transition-colors"
                  >
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    Admin Console
                  </button>
                )}

                {showNdcSwitch && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileActionsOpen(false);
                      navigate("/ndc");
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-medium text-gray-700 hover:bg-emerald-50 hover:text-emerald-900 transition-colors"
                  >
                    <Landmark className="w-4 h-4 text-emerald-600" />
                    NDC Console
                  </button>
                )}

                {isLegacy && (
                  <button
                    type="button"
                    onClick={() => {
                      const onLegacy = normalizedPath.startsWith("/legacy");
                      window.location.href = onLegacy
                        ? "/dashboard"
                        : "/legacy/group-farm-accounts";
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-medium text-gray-700 hover:bg-emerald-50 hover:text-emerald-900 transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4 text-emerald-600" />
                    {normalizedPath.startsWith("/legacy")
                      ? "Switch to Modern Dashboard"
                      : "Switch to Legacy Records"}
                  </button>
                )}

                <NavLink
                  to="/dashboard/profile"
                  onClick={() => setMobileActionsOpen(false)}
                  className="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-medium text-gray-700 hover:bg-emerald-50 hover:text-emerald-900 transition-colors"
                >
                  <IdCard className="w-4 h-4 text-emerald-600" />
                  Profile & Settings
                </NavLink>

                <button
                  type="button"
                  onClick={() => {
                    setMobileActionsOpen(false);
                    handleLogout();
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-semibold text-red-600 hover:bg-red-50 transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* ── MAIN CONTENT AREA ── */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Super Admin Impersonation Sticky Banner */}
        {isImpersonated && (
          <div className="bg-amber-500 text-amber-950 px-4 py-2 text-xs font-semibold flex items-center justify-between gap-3 shadow-xs z-30 shrink-0">
            <div className="flex items-center gap-2">
              <span className="px-1.5 py-0.5 rounded bg-amber-900 text-amber-100 font-bold text-[10px] tracking-wide">
                IMPERSONATION SESSION
              </span>
              <span>
                Viewing as <strong>{profile?.full_name || "Member"}</strong> ({profile?.email || session?.user?.email}).
              </span>
            </div>
            <button
              type="button"
              onClick={handleExitImpersonation}
              className="px-2.5 py-1 rounded bg-amber-950 text-white hover:bg-black text-xs font-bold transition-all cursor-pointer shadow-xs"
            >
              Exit Session
            </button>
          </div>
        )}

        {/* Top bar */}
        <header className="bg-white border-b border-gray-200 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4 z-20 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {/* Hamburger for mobile/tablet */}
            <button
              onClick={() => setMobileSidebarOpen(true)}
              className="p-2 -ml-1 rounded-lg border border-gray-200 hover:bg-gray-100 transition-colors text-gray-700 lg:hidden shrink-0"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Desktop Sidebar Collapse Toggle */}
            <button
              type="button"
              onClick={toggleDesktopSidebar}
              className="hidden lg:flex p-2 -ml-1 rounded-lg border border-gray-200 hover:bg-gray-100 transition-colors text-gray-700 shrink-0"
              title={desktopSidebarCollapsed ? "Expand Sidebar (Wider Nav)" : "Collapse Sidebar (Full Page Width)"}
              aria-label="Toggle navigation sidebar"
            >
              <PanelLeft className="w-4 h-4 text-gray-700" />
            </button>

            {/* Mobile Quick User DP in top-left */}
            <NavLink
              to="/dashboard/profile"
              className="lg:hidden shrink-0"
              title="View Profile"
            >
              <UserAvatar
                src={profile?.avatar_url}
                name={profile?.full_name}
                email={profile?.email || session?.user?.email}
                sizeClassName="w-8 h-8"
                textClassName="text-[11px] font-bold"
                roundedClassName="rounded-full"
                className="ring-1 ring-emerald-600/30"
              />
            </NavLink>

            {/* Page title */}
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-gray-900 truncate">
                {currentTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Primary actions — inline on lg+, condensed into the mobile menu below lg */}
            <div className="hidden items-center gap-2 sm:gap-3 lg:flex">
            {/* Dedicated Legacy / Modern Mode View Switcher (Forces hard reload to align entire data) */}
            {isLegacy && (
              <div className="flex items-center p-0.5 rounded-xl bg-gray-100 border border-gray-200 shadow-2xs">
                <button
                  type="button"
                  onClick={() => {
                    if (normalizedPath.startsWith("/legacy")) {
                      window.location.href = "/dashboard";
                    }
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    !normalizedPath.startsWith("/legacy")
                      ? "bg-emerald-700 text-white shadow-xs"
                      : "text-gray-600 hover:text-gray-900"
                  }`}
                  title="Switch to Modern Dashboard"
                >
                  <LayoutDashboard className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Modern</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!normalizedPath.startsWith("/legacy")) {
                      window.location.href = "/legacy/group-farm-accounts";
                    }
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    normalizedPath.startsWith("/legacy")
                      ? "bg-amber-600 text-white shadow-xs font-extrabold"
                      : "text-gray-600 hover:text-gray-900"
                  }`}
                  title="Switch to Legacy Founding Records Portal"
                >
                  <Landmark className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Legacy</span>
                </button>
              </div>
            )}

            {/* One login, many consoles — switch to Admin / NDC console */}
            {(showAdminSwitch || showNdcSwitch) && (
              <div className="flex items-center p-0.5 rounded-xl bg-gray-100 border border-gray-200 shadow-2xs">
                {showAdminSwitch && (
                  <button
                    type="button"
                    onClick={() => {
                      window.location.href = ADMIN_CONSOLE_URL;
                    }}
                    className="px-2.5 py-1 rounded-lg text-xs font-bold text-gray-600 hover:text-gray-900 transition-all cursor-pointer flex items-center gap-1.5"
                    title="Switch to the Admin Console"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Admin</span>
                  </button>
                )}
                {showNdcSwitch && (
                  <button
                    type="button"
                    onClick={() => navigate("/ndc")}
                    className="px-2.5 py-1 rounded-lg text-xs font-bold text-gray-600 hover:text-gray-900 transition-all cursor-pointer flex items-center gap-1.5"
                    title="Switch to the NDC Console"
                  >
                    <Landmark className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">NDC</span>
                  </button>
                )}
              </div>
            )}

            {/* How It Works Header Button */}
            <button
              onClick={() => setHowItWorksOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200/80 text-xs font-semibold transition-all shadow-xs"
              title="How Agroheal Works Guide"
            >
              <HelpCircle className="w-3.5 h-3.5 text-emerald-700" />
              <span className="hidden sm:inline">How It Works</span>
            </button>

            {/* Top Bar Text Logout Button */}
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-gray-600 hover:text-red-700 hover:bg-red-50 border border-gray-200/80 hover:border-red-200 text-xs font-semibold transition-all cursor-pointer shadow-2xs"
              title="Sign Out of Member Portal"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
            </div>

            {/* Notification Bell — always visible */}
            <NotificationBell />

            {/* Desktop User DP Profile Badge */}
            <NavLink
              to="/dashboard/profile"
              className="hidden sm:flex items-center gap-2.5 pl-2.5 py-1 border-l border-gray-200 hover:opacity-85 transition-opacity"
              title="Manage Profile & Settings"
            >
              <UserAvatar
                src={profile?.avatar_url}
                name={profile?.full_name}
                email={profile?.email || session?.user?.email}
                sizeClassName="w-8 h-8"
                textClassName="text-[11px] font-bold"
                roundedClassName="rounded-full"
                className="ring-2 ring-emerald-500/25 shadow-xs"
              />
              <div className="text-left hidden md:block">
                <p className="text-xs font-semibold text-gray-800 leading-tight truncate max-w-[130px]">
                  {profile?.full_name || "Member Account"}
                </p>
                <p className="text-[10px] text-emerald-600 font-semibold leading-tight">
                  View Profile
                </p>
              </div>
            </NavLink>

            {/* Mobile overflow actions trigger */}
            <button
              type="button"
              onClick={() => setMobileActionsOpen(true)}
              className="lg:hidden inline-flex items-center justify-center p-2 rounded-lg border border-gray-200 hover:bg-gray-100 transition-colors text-gray-700 shrink-0"
              aria-label="More actions"
              title="More actions"
            >
              <EllipsisVertical className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Soft-Verification Non-Blocking Email Banner */}
        <EmailVerificationBanner />

        {/* Global Cutover Notice on all dashboard sub-pages */}
        {normalizedPath !== "/dashboard" && (
          <div className="px-4 sm:px-6 pt-3">
            <CutoverCountdownBanner variant="compact" />
          </div>
        )}

        {/* Page Content Viewport */}
        <main className="flex-1 overflow-y-auto bg-gray-50/60 overscroll-contain">
          {/* Active Instalment Plan Tracker Widget (Renders inside scrollable main container on overview) */}
          {normalizedPath === "/dashboard" && (
            <div className="px-4 sm:px-6 lg:px-8 pt-3">
              <InstalmentTrackerWidget />
            </div>
          )}

          <Outlet
            context={{
              setHowItWorksOpen,
              openHowItWorks: () => setHowItWorksOpen(true),
            }}
          />
        </main>
      </div>


      {/* Marketplace pages use showToast() but have no <Toaster/> of their own. */}
      {mktPathKey && <Toaster position="top-right" />}

      {/* Unskippable 5-Second Broadcast Announcement Modal */}
      <BroadcastAnnouncementModal />

      {/* Instalment Payment Reminder Modal (Pops up on refresh & sign-in while uncompleted, leaves when fully paid) */}
      <InstalmentReminderModal />
    </div>
  );
};

export default DashboardLayout;
