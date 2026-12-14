import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Menu, X, LayoutDashboard, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AgrohealImages } from "@/constant/Image";
import { supabase } from "@/lib/supabaseClient";
import { getSignupUrl } from "@/lib/referralManager";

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
  const { pathname } = useLocation();

  const isHome = pathname === "/";
  // Only the home page hero is dark; all other pages have light backgrounds and need dark navbar text
  const isDarkHeader = isHome && !isScrolled;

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

  return (
    <nav className={navClassName}>
      <div className="container mx-auto px-4">
        <div className="flex items-center justify-between h-16 md:h-20">
          {/* Logo */}
          <Link to="/" className="flex items-center gap-2 group">
            <img src={AgrohealImages.HeaderLogo} alt="Agroheal" className="w-36 md:w-40" />
          </Link>

          {/* Desktop Navigation */}
          <div className="hidden md:flex items-center gap-8">
            {navLinks.map((link) => (
              <Link
                key={link.name}
                to={link.href}
                className={`relative group px-3 py-2 -mx-3 rounded-full font-medium transition-colors motion-reduce:transition-none ${
                  isDarkHeader
                    ? "text-white/90 hover:text-white"
                    : "text-gray-700 hover:text-green-800"
                }`}
              >
                {/* Cinematic hover pill */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full bg-accent/20 border border-border/50 opacity-0 scale-95 transition-all duration-300 group-hover:opacity-100 group-hover:scale-100 motion-reduce:transition-none motion-reduce:transform-none"
                />
                <span className="inline-flex items-center gap-2">
                  {link.name}
                  {link.href === "/courses" && (
                    <span className="inline-flex items-center rounded-full bg-[#e8b130]/20 border border-[#e8b130]/30 px-2 py-0.5 text-xs font-semibold text-[#e8b130]">
                      Start here
                    </span>
                  )}
                </span>
                <span className="absolute -bottom-1 left-0 w-0 h-0.5 bg-green-700 transition-all duration-300 group-hover:w-full motion-reduce:transition-none" />
              </Link>
            ))}
          </div>

          <div className="hidden md:flex items-center gap-3">
            {isAuthenticated ? (
              <Link to="/dashboard">
                <Button className="bg-emerald-800 text-white hover:bg-emerald-900 font-bold flex items-center gap-2 px-5 py-2 rounded-xl shadow-xs cursor-pointer">
                  <LayoutDashboard className="w-4 h-4" />
                  <span>Dashboard</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              </Link>
            ) : (
              <>
                <Link to="/signin">
                  <Button
                    variant="ghost"
                    className={`font-semibold px-4 py-2 rounded-xl transition-colors cursor-pointer ${
                      isDarkHeader
                        ? "text-white hover:text-white hover:bg-white/10"
                        : "text-gray-700 hover:text-gray-950 hover:bg-gray-100"
                    }`}
                  >
                    Sign In
                  </Button>
                </Link>
                <Link to={getSignupUrl()}>
                  <Button className="bg-emerald-800 text-white hover:bg-emerald-900 font-bold px-6 py-2 rounded-xl shadow-xs cursor-pointer">
                    Get Started
                  </Button>
                </Link>
              </>
            )}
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
