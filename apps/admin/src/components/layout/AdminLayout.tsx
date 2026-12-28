import { Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import { useEffect } from "react";
import {
  LayoutDashboard,
  Users,
  CreditCard,
  Settings as SettingsIcon,
  Sprout,
  LogOut,
  Landmark,
  Award,
  Trophy,
  GraduationCap,
  FileText,
  ShieldCheck,
  PackageCheck,
  Store,
  Calendar,
  LifeBuoy,
  ClipboardList,
  Home,
  X,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { supabase } from "@/lib/supabaseClient";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { AdminTierToggle } from "@/components/admin/AdminTierToggle";
import { getAccessibleConsoles, getRoleTitle } from "@shared";

interface NavItem {
  label: string;
  path: string;
  icon: any;
  superAdminOnly?: boolean;
  requireTreasury?: boolean;
  hideForSupport?: boolean;
  hideForCoordinator?: boolean;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const navGroups: NavGroup[] = [
  {
    title: "Overview",
    items: [
      { label: "Dashboard", path: "/", icon: LayoutDashboard },
    ],
  },
  {
    title: "Community & Network",
    items: [
      { label: "Members Directory", path: "/members", icon: Users, hideForCoordinator: true },
      { label: "Leaderboard & Ranks", path: "/leaderboard", icon: Trophy, hideForCoordinator: true },
    ],
  },
  {
    title: "Operations & Logistics",
    items: [
      { label: "Orders & Fulfillment", path: "/fulfillment", icon: PackageCheck, hideForCoordinator: true },
      { label: "Farm Management", path: "/farm-assignments", icon: Sprout },
    ],
  },
  {
    title: "Marketplace",
    items: [
      { label: "Producer Stalls", path: "/marketplace/stalls", icon: Store, hideForCoordinator: true },
      { label: "Marketplace Products", path: "/marketplace/products", icon: PackageCheck, hideForCoordinator: true },
      { label: "Marketplace Orders", path: "/marketplace/orders", icon: CreditCard, hideForCoordinator: true },
    ],
  },
  {
    title: "NDC Network",
    items: [
      { label: "NDC Centres", path: "/ndc/centres", icon: Landmark, hideForCoordinator: true },
      { label: "NDC Applications", path: "/ndc/applications", icon: ClipboardList, hideForCoordinator: true },
    ],
  },
  {
    title: "Finance & Treasury",
    items: [
      { label: "Treasury & Solvency", path: "/treasury", icon: Landmark, requireTreasury: true, hideForCoordinator: true },
      { label: "Corporate Revenue Trail", path: "/treasury/corporate-revenue", icon: FileText, requireTreasury: true, hideForCoordinator: true },
      { label: "Transactions & Payments", path: "/payments", icon: CreditCard, hideForCoordinator: true },
      { label: "GreenCard Instalments", path: "/instalments", icon: Calendar, hideForCoordinator: true },
      { label: "Audit Trail", path: "/audit", icon: ShieldCheck, hideForCoordinator: true },
      { label: "Core Drivers Pool", path: "/core-drivers", icon: Award, superAdminOnly: true, hideForSupport: true, hideForCoordinator: true },
    ],
  },
  {
    title: "Content Management (CMS)",
    items: [
      { label: "Announcements & Legal", path: "/content", icon: FileText, hideForCoordinator: true },
      { label: "Academy & Courses", path: "/courses", icon: GraduationCap, hideForCoordinator: true },
    ],
  },
  {
    title: "Support",
    items: [
      { label: "Customer Support", path: "/support", icon: LifeBuoy },
    ],
  },
  {
    title: "System",
    items: [
      { label: "Platform Settings", path: "/settings", icon: SettingsIcon, hideForSupport: true, hideForCoordinator: true },
    ],
  },
];

const MARKETPLACE_PATH_PREFIX = "/marketplace/";
const MARKETPLACE_STAFF_HOME = "/marketplace/stalls";
const NDC_PATH_PREFIX = "/ndc/";
const NDC_STAFF_HOME = "/ndc/centres";

// "One login, many consoles": the switch back to the member dashboard. Env
// override wins; otherwise derive from the current host so it works in
// production with no extra config (admin.agroheal.solutions → www).
export function resolveMemberConsoleUrl(): string {
  const configured = import.meta.env.VITE_MEMBER_URL as string | undefined;
  if (configured) return configured;
  if (typeof window === "undefined") return "https://www.agroheal.solutions";
  const { protocol, hostname } = window.location;
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return `${protocol}//localhost:5174`;
  }
  return `${protocol}//www.${hostname.replace(/^admin\./, "")}`;
}

function isItemActive(path: string, pathname: string) {
  return path === "/" ? pathname === "/" : pathname.startsWith(path);
}

function AdminSidebarInner({
  visibleGroups,
  currentTitle,
  initials,
  profile,
  handleSignOut,
}: {
  visibleGroups: NavGroup[];
  currentTitle: string;
  initials: string;
  profile: any;
  handleSignOut: () => void;
}) {
  const { isMobile, openMobile, setOpenMobile } = useSidebar();
  const location = useLocation();

  // One login, many consoles: every staff account can switch back to the
  // member dashboard.
  const memberConsoleUrl = resolveMemberConsoleUrl();
  const consoleKeys = getAccessibleConsoles({
    role: profile?.role,
    email: profile?.email,
  }).map((c) => c.key);
  const showMemberSwitch = consoleKeys.includes("member");
  const roleTitle = getRoleTitle(profile?.role);

  // Automatically close mobile drawer when navigating
  useEffect(() => {
    if (isMobile && openMobile) {
      setOpenMobile(false);
    }
  }, [location.pathname]);

  return (
    <>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <div className="flex items-center justify-between px-2 py-1.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 ring-1 ring-primary/20">
                <Sprout className="h-4 w-4 text-primary" />
              </div>
              <div className="flex flex-col leading-tight group-data-[collapsible=icon]:hidden">
                <span className="text-sm font-semibold text-foreground">Agroheal</span>
                <span className="text-xs font-medium text-primary">{roleTitle}</span>
              </div>
            </div>
            {/* Dedicated accessible touch-friendly Close button on mobile */}
            {isMobile && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-foreground shrink-0 cursor-pointer"
                onClick={() => setOpenMobile(false)}
                title="Close sidebar"
                aria-label="Close sidebar"
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        </SidebarHeader>

        <SidebarContent>
          {visibleGroups.map((group) => (
            <SidebarGroup key={group.title} className="py-1">
              <SidebarGroupLabel className="text-[10px] uppercase tracking-wider text-muted-foreground/70 px-2 py-1 group-data-[collapsible=icon]:hidden">
                {group.title}
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {group.items.map((item) => {
                    const active = isItemActive(item.path, location.pathname);
                    return (
                      <SidebarMenuItem key={item.path}>
                        <SidebarMenuButton asChild isActive={active} tooltip={item.label}>
                          <NavLink
                            to={item.path}
                            end={item.path === "/"}
                            onClick={() => {
                              if (isMobile) {
                                setOpenMobile(false);
                              }
                            }}
                          >
                            <item.icon className="h-4 w-4 shrink-0" />
                            <span>{item.label}</span>
                          </NavLink>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </SidebarContent>

        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton onClick={handleSignOut} tooltip="Sign out">
                <LogOut />
                <span>Sign Out</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>

      <SidebarInset className="min-w-0">
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 sm:gap-3 border-b border-border px-3 sm:px-4 bg-background">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <SidebarTrigger className="h-9 w-9 touch-manipulation sm:h-7 sm:w-7" />
            <h1 className="text-sm font-medium text-foreground truncate">{currentTitle}</h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {showMemberSwitch && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 cursor-pointer gap-1.5 px-2.5 text-xs"
                onClick={() => {
                  window.location.href = memberConsoleUrl;
                }}
                title="Switch to Member Dashboard"
              >
                <Home className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Member</span>
              </Button>
            )}
            <AdminTierToggle />
            <div className="flex items-center gap-2 pl-2 border-l border-border/60">
              <span className="hidden rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary lg:inline">
                {roleTitle}
              </span>
              <span className="hidden text-sm text-muted-foreground lg:inline">{profile?.full_name}</span>
              <Avatar className="h-7 w-7">
                <AvatarFallback className="bg-primary/15 text-xs text-primary">{initials}</AvatarFallback>
              </Avatar>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6 bg-background">
          <Outlet />
        </main>
      </SidebarInset>
    </>
  );
}

export default function AdminLayout() {
  const { profile, isSupport, isCoordinator, hasTreasuryAccess, isSuperDeveloper, isMarketplaceStaff, isNdcStaff } = useAdminAuth();
  const location = useLocation();

  // Marketplace Staff may only use the Marketplace pages. Any other page
  // (dashboard, members, treasury…) sends them to Producer Stalls.
  const isOffMarketplacePage = !location.pathname.startsWith(MARKETPLACE_PATH_PREFIX);

  // NDC Staff may only use the NDC Network pages. Any other page sends them
  // to NDC Centres. Kept separate from Marketplace Staff.
  const isOffNdcPage = !location.pathname.startsWith(NDC_PATH_PREFIX);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    // No dedicated admin login page: send staff back to the unified member login.
    window.location.replace(`${resolveMemberConsoleUrl()}/login`);
  };

  const isSuperAdmin =
    isSuperDeveloper ||
    profile?.role === "super_admin";

  // Filter groups and items by user permissions
  const visibleGroups = navGroups
    .map((group) => {
      const filteredItems = group.items.filter((item) => {
        if (isMarketplaceStaff) return item.path.startsWith(MARKETPLACE_PATH_PREFIX);
        if (isNdcStaff) return item.path.startsWith(NDC_PATH_PREFIX);
        if (item.superAdminOnly && !isSuperAdmin) return false;
        if (item.requireTreasury && !hasTreasuryAccess) return false;
        if (item.hideForSupport && isSupport) return false;
        if (item.hideForCoordinator && isCoordinator) return false;
        return true;
      });

      return {
        ...group,
        items: filteredItems,
      };
    })
    .filter((group) => group.items.length > 0);

  const allVisibleItems = visibleGroups.flatMap((g) => g.items);
  const currentTitle =
    allVisibleItems.find((item) => isItemActive(item.path, location.pathname))?.label ?? "Dashboard";

  const initials = (profile?.full_name || profile?.email || "A").slice(0, 2).toUpperCase();

  if (isMarketplaceStaff && isOffMarketplacePage) {
    return <Navigate to={MARKETPLACE_STAFF_HOME} replace />;
  }

  if (isNdcStaff && isOffNdcPage) {
    return <Navigate to={NDC_STAFF_HOME} replace />;
  }

  return (
    <SidebarProvider>
      <AdminSidebarInner
        visibleGroups={visibleGroups}
        currentTitle={currentTitle}
        initials={initials}
        profile={profile}
        handleSignOut={handleSignOut}
      />
    </SidebarProvider>
  );
}
