import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  Menu,
  X,
  LayoutDashboard,
  ArrowRight,
  Store,
  Search,
  MapPin,
  User,
  ChevronDown,
  Package,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AgrohealImages } from "@/constant/Image";
import { supabase } from "@/lib/supabaseClient";
import { getSignupUrl } from "@/lib/referralManager";
import { MarketplaceCartButton } from "@/components/marketplace/MarketplaceCartButton";
import { MarketplaceWishlistButton } from "@/components/marketplace/MarketplaceWishlistButton";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";

const navLinks = [
  { name: "Home", href: "/" },
  { name: "How It Works", href: "/how-it-works" },
  { name: "Courses", href: "/courses" },
  { name: "Farm Slots", href: "/farm-slots" },
  { name: "Marketplace", href: "/marketplace" },
  { name: "Affiliate", href: "/affiliate" },
];

export default function Header() {
  const [isOpen, setIsOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [location, setLocation] = useState("");
  const accountRef = useRef<HTMLDivElement | null>(null);

  const products = useMarketplaceStore((s) => s.products);
  const stalls = useMarketplaceStore((s) => s.stalls);

  // The marketing hero (dark) now lives at /home; "/" is the light marketplace landing.
  const isHome = pathname === "/home";
  // Only the home page hero is dark; all other pages have light backgrounds and need dark navbar text
  const isDarkHeader = isHome && !isScrolled;

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);

  const locations = useMemo(() => {
    const set = new Set<string>();
    stalls.forEach((s) => {
      if (s.state) set.add(s.state);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [stalls]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setIsAuthenticated(Boolean(session?.user));
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setIsAuthenticated(Boolean(session?.user));
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const onScroll = () => setIsScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Close the account dropdown on any outside click.
  useEffect(() => {
    if (!isAccountOpen) return;
    const onClick = (event: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(event.target as Node)) {
        setIsAccountOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [isAccountOpen]);

  const navClassName = useMemo(
    () =>
      [
        "fixed top-0 left-0 right-0 z-50 transition-all duration-300",
        isDarkHeader
          ? "bg-black/15 text-white border-b border-transparent backdrop-blur-xs"
          : "bg-white/95 text-green-950 border-b border-gray-200/80 shadow-xs backdrop-blur-md",
      ].join(" "),
    [isDarkHeader],
  );

  const handleSearch = (event: FormEvent) => {
    event.preventDefault();
    const params = new URLSearchParams();
    const q = query.trim();
    if (q) params.set("q", q);
    if (category) params.set("category", category);
    if (location) params.set("location", location);
    const qs = params.toString();
    navigate(qs ? `/marketplace?${qs}` : "/marketplace");
  };

  return (
    <nav className={navClassName}>
      {/* Top nav bar */}
      <div className="hidden bg-[#0e1b12] md:block">
        <div className="container mx-auto flex h-8 items-center justify-end gap-4 px-4 lg:gap-6">
          {navLinks.map((link) => (
            <Link
              key={link.name}
              to={link.href}
              className="text-[11px] font-medium text-white/75 transition-colors hover:text-white"
            >
              {link.name}
            </Link>
          ))}
        </div>
      </div>

      <div className="container mx-auto px-4">
        <div className="flex items-center gap-3 h-16 md:h-20 md:gap-6">
          {/* Logo */}
          <Link to="/" className="flex shrink-0 items-center gap-2 group">
            <img src={AgrohealImages.HeaderLogo} alt="Agroheal" className="w-24 sm:w-32 md:w-40" />
          </Link>

          {/* Search */}
          <form onSubmit={handleSearch} className="hidden flex-1 md:flex">
            <div className="flex h-11 w-full items-stretch overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm transition focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/20">
              <div className="flex min-w-0 flex-1 items-center">
                <Search className="ml-3.5 h-4 w-4 shrink-0 text-gray-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search products, brands and stores"
                  className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm text-gray-700 outline-none placeholder:text-gray-400"
                />
              </div>
              <div className="my-2.5 hidden w-px shrink-0 bg-gray-200 lg:block" />
              <div className="hidden shrink-0 items-center lg:flex">
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  aria-label="All categories"
                  className="cursor-pointer bg-transparent pl-3 pr-2 text-sm font-medium text-gray-600 outline-none"
                >
                  <option value="">All categories</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="my-2.5 hidden w-px shrink-0 bg-gray-200 lg:block" />
              <div className="hidden shrink-0 items-center lg:flex">
                <MapPin className="ml-3 h-4 w-4 shrink-0 text-gray-400" />
                <select
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  aria-label="All locations"
                  className="cursor-pointer bg-transparent pl-1.5 pr-2 text-sm font-medium text-gray-600 outline-none"
                >
                  <option value="">All locations</option>
                  {locations.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="shrink-0 bg-emerald-700 px-5 text-sm font-bold text-white transition hover:bg-emerald-800"
              >
                Search
              </button>
            </div>
          </form>

          <div className="ml-auto flex items-center gap-1.5 md:gap-3">
            {/* Account dropdown */}
            <div className="relative" ref={accountRef}>
              <button
                type="button"
                onClick={() => setIsAccountOpen((v) => !v)}
                aria-label="Account menu"
                className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-2.5 py-2 text-sm font-semibold text-gray-700 shadow-xs transition hover:border-gray-300 cursor-pointer lg:px-4"
              >
                <User className="h-4 w-4" />
                <span className="hidden lg:inline">Account</span>
                <ChevronDown
                  className={`hidden h-3.5 w-3.5 transition-transform lg:block ${isAccountOpen ? "rotate-180" : ""}`}
                />
              </button>

              <AnimatePresence>
                {isAccountOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-xl border border-gray-200 bg-white p-2 text-gray-700 shadow-xl"
                  >
                    {isAuthenticated ? (
                      <>
                        <Link
                          to="/dashboard"
                          onClick={() => setIsAccountOpen(false)}
                          className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50"
                        >
                          <LayoutDashboard className="h-4 w-4" />
                          Dashboard
                        </Link>
                        <Link
                          to="/dashboard/marketplace/orders"
                          onClick={() => setIsAccountOpen(false)}
                          className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition hover:bg-gray-50"
                        >
                          <Package className="h-4 w-4" />
                          My orders
                        </Link>
                        <Link
                          to="/dashboard/marketplace/my-stall"
                          onClick={() => setIsAccountOpen(false)}
                          className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition hover:bg-gray-50"
                        >
                          <Store className="h-4 w-4" />
                          My stall
                        </Link>
                      </>
                    ) : (
                      <>
                        <Link
                          to="/signin"
                          onClick={() => setIsAccountOpen(false)}
                          className="block rounded-lg bg-emerald-800 px-3 py-2.5 text-center text-sm font-bold text-white transition hover:bg-emerald-900"
                        >
                          Sign in
                        </Link>
                        <Link
                          to={getSignupUrl()}
                          onClick={() => setIsAccountOpen(false)}
                          className="mt-1 block rounded-lg border border-emerald-800 px-3 py-2.5 text-center text-sm font-bold text-emerald-800 transition hover:bg-emerald-50"
                        >
                          Create account
                        </Link>
                        <div className="my-1 h-px bg-gray-100" />
                        <Link
                          to="/dashboard/marketplace/orders"
                          onClick={() => setIsAccountOpen(false)}
                          className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition hover:bg-gray-50"
                        >
                          <Package className="h-4 w-4" />
                          My orders
                        </Link>
                        <Link
                          to="/dashboard/marketplace/become-producer"
                          onClick={() => setIsAccountOpen(false)}
                          className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition hover:bg-gray-50"
                        >
                          <Store className="h-4 w-4" />
                          Start selling
                        </Link>
                      </>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <MarketplaceWishlistButton />

            <MarketplaceCartButton />
          </div>

          {/* Mobile Menu Button */}
          <button
            className={`md:hidden p-2 rounded-lg transition-colors ${
              isDarkHeader
                ? "text-white hover:bg-white/10"
                : "text-gray-800 hover:bg-gray-100"
            }`}
            onClick={() => setIsOpen(!isOpen)}
            aria-label="Toggle menu"
          >
            {isOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>

        {/* Mobile Menu */}
        <AnimatePresence>
          {isOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className={`md:hidden overflow-hidden ${isScrolled ? "bg-white p-4" : "bg-white p-4 rounded-xl"}`}
            >
              <div className="py-4 space-y-4">
                {navLinks.map((link) => (
                  <Link
                    key={link.name}
                    to={link.href}
                    className="block py-2 text-foreground/90 font-medium hover:text-foreground transition-colors"
                    onClick={() => setIsOpen(false)}
                  >
                    {link.name}
                  </Link>
                ))}

                <div className="pt-4 flex flex-col gap-3">
                  {isAuthenticated ? (
                    <Link to="/dashboard" className="w-full" onClick={() => setIsOpen(false)}>
                      <Button className="w-full bg-emerald-800 hover:bg-emerald-900 text-white font-bold flex items-center justify-center gap-2 py-2.5 rounded-xl shadow-xs">
                        <LayoutDashboard className="w-4 h-4" />
                        <span>Go to Dashboard</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Button>
                    </Link>
                  ) : (
                    <>
                      <Link to="/signin" className="w-full" onClick={() => setIsOpen(false)}>
                        <Button variant="outline" className="w-full border-green-800 text-green-800 hover:bg-green-50 font-semibold py-2.5 rounded-xl">
                          Sign In
                        </Button>
                      </Link>
                      <Link to={getSignupUrl()} className="w-full" onClick={() => setIsOpen(false)}>
                        <Button className="w-full bg-emerald-800 hover:bg-emerald-900 text-white font-bold py-2.5 rounded-xl shadow-xs">
                          Get Started
                        </Button>
                      </Link>
                    </>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </nav>
  );
}
