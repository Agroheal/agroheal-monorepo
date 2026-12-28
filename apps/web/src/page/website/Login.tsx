import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { motion } from "framer-motion";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Mail, Lock, EyeOff, Eye, ArrowRight } from "lucide-react";
import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabaseClient";
import { Toaster } from "react-hot-toast";
import { showToast } from "@/components/ui/ToastComponent";
import AuthSidebar from "@/components/webComponents/authSidebar";
import * as Sentry from "@sentry/react";
import { getSignupUrl } from "@/lib/referralManager";
import { AgrohealImages } from "@/constant/Image";
import { canAccessAdminPortal, isNdcOperator } from "@shared";
import { ADMIN_CONSOLE_URL } from "@/config/Index";

const Login = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectUrl = searchParams.get("redirect") || "/dashboard";
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [emailNotConfirmed, setEmailNotConfirmed] = useState<boolean>(false);
  const [resending, setResending] = useState<boolean>(false);

  // One login, many consoles. Staff land in the admin console, operators in
  // the NDC console, everyone else in the member dashboard (or ?redirect=).
  const routeAfterSignIn = async (userId: string) => {
    const { data } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", userId)
      .maybeSingle();
    const role = data?.role ?? null;

    if (canAccessAdminPortal(role)) {
      window.location.href = ADMIN_CONSOLE_URL;
      return;
    }
    if (isNdcOperator(role)) {
      navigate("/ndc", { replace: true });
      return;
    }
    navigate(redirectUrl, { replace: true });
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        routeAfterSignIn(session.user.id);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate, redirectUrl]);

  const handleResendFromLogin = async () => {
    if (!email) {
      showToast({
        variant: "error",
        title: "Email required",
        description: "Please enter your email address to resend confirmation.",
      });
      return;
    }
    setResending(true);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: email.trim().toLowerCase(),
        options: {
          emailRedirectTo: `${window.location.origin}/dashboard/checkout?bundle=starter&welcome=true`,
        },
      });
      if (error) {
        showToast({
          variant: "error",
          title: "Resend failed",
          description: error.message || "Could not resend confirmation email.",
        });
      } else {
        showToast({
          variant: "success",
          title: "Verification email sent!",
          description: `A fresh confirmation link was sent to ${email}.`,
        });
      }
    } catch (err) {
      console.error("Resend error:", err);
    } finally {
      setResending(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    setLoading(false);

    if (error) {
      Sentry.captureException(error, {
        extra: {
          action: "login",
        },
      });

      const isUnconfirmed = error.message.toLowerCase().includes("email not confirmed");
      if (isUnconfirmed) {
        setEmailNotConfirmed(true);
        showToast({
          variant: "error",
          title: "Email not confirmed",
          description: "Please check your inbox to confirm your email before signing in.",
        });
      } else {
        setEmailNotConfirmed(false);
        showToast({
          variant: "error",
          title: "Sign in failed",
          description:
            error.message || "Check that your email and password are correct. Also check your internet connection.",
        });
      }
      return;
    }

    setEmailNotConfirmed(false);
    const notify = () =>
      showToast({
        variant: "success",
        title: "Sign in successful!",
        description: "Signed in successfully, redirecting...",
      });
    Sentry.metrics.count("login_completed", 1);
    notify();
    const userId = data?.user?.id;
    setTimeout(() => {
      if (userId) {
        routeAfterSignIn(userId);
      } else {
        navigate(redirectUrl);
      }
    }, 1200);
  };

  const fadeUp = (delay = 0) => ({
    initial: { opacity: 0, y: 18 },
    animate: { opacity: 1, y: 0 },
    transition: {
      duration: 0.5,
      delay,
      ease: [0.22, 1, 0.36, 1] as [number, number, number, number],
    },
  });

  return (
    <div className="flex min-h-screen bg-white">
      <Toaster />

      <div className="flex min-h-screen flex-1 flex-col overflow-y-auto px-6 py-6 sm:px-10">
        {/* Logo */}
        <motion.div {...fadeUp(0)} className="flex w-fit items-center">
          <Link to="/" className="flex items-center">
            <img src={AgrohealImages.HeaderLogo} alt="Agroheal" className="h-8 w-auto" />
          </Link>
        </motion.div>

        <div className="flex flex-1 items-center justify-center py-8">
          <div className="w-full max-w-[400px]">
            {/* Heading */}
            <motion.div {...fadeUp(0.1)} className="mb-6 text-center">
              <h1
                className="text-3xl font-bold text-gray-900 sm:text-4xl"
                style={{ fontFamily: "'Georgia', serif" }}
              >
                Welcome back
              </h1>
              <p className="mt-2 text-sm text-gray-500">
                Sign in to continue your farming journey
              </p>
            </motion.div>

            {/* Card */}
            <motion.div
              {...fadeUp(0.2)}
              className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm"
            >
              <form className="space-y-4" onSubmit={handleLogin}>
                {/* Email */}
                <div className="space-y-1.5">
                  <Label
                    htmlFor="email"
                    className="text-xs font-semibold text-gray-600"
                  >
                    Email address
                  </Label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <Input
                      id="email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="pl-10 h-11 bg-gray-50 border-gray-200 rounded-xl text-sm focus:border-gray-400 focus:ring-gray-400/20 transition-all"
                      required
                    />
                  </div>
                </div>

                {/* Password */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label
                      htmlFor="password"
                      className="text-xs font-semibold text-gray-600"
                    >
                      Password
                    </Label>
                    <Link
                      to="/forgot-password"
                      className="text-xs text-gray-500 hover:text-gray-900 font-medium transition-colors"
                    >
                      Forgot password?
                    </Link>
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <Input
                      id="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      type={showPassword ? "text" : "password"}
                      placeholder="••••••••"
                      className="pl-10 pr-10 h-11 bg-gray-50 border-gray-200 rounded-xl text-sm focus:border-gray-400 focus:ring-gray-400/20 transition-all"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Email Not Confirmed Banner */}
                {emailNotConfirmed && (
                  <motion.div
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-xs space-y-2"
                  >
                    <div className="font-semibold flex items-center gap-1.5 text-amber-950">
                      <Mail className="w-4 h-4 text-amber-600 shrink-0" />
                      Email Confirmation Required
                    </div>
                    <p className="leading-relaxed text-amber-800">
                      Your email has not been confirmed yet. Please verify your email via the link or code sent to your inbox, or request a fresh confirmation link.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleResendFromLogin}
                        disabled={resending}
                        className="flex-1 text-xs h-9 border-amber-300 bg-white hover:bg-amber-100 text-amber-900 font-semibold rounded-lg"
                      >
                        {resending ? "Sending fresh link..." : "Resend Email"}
                      </Button>
                      <Link
                        to={`/confirm-email?email=${encodeURIComponent(email)}`}
                        className="flex-1 inline-flex items-center justify-center text-xs h-9 bg-amber-800 hover:bg-amber-700 text-white font-semibold rounded-lg text-center"
                      >
                        Enter Code
                      </Link>
                    </div>
                  </motion.div>
                )}

                {/* Submit */}
                <div className="pt-1">
                  <Button
                    type="submit"
                    disabled={loading}
                    className="w-full h-12 bg-gray-900 hover:bg-black text-white font-bold rounded-xl text-base transition-all duration-200 shadow-sm flex items-center justify-center gap-2 group"
                  >
                    {loading ? (
                      <span className="flex items-center gap-2">
                        <div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                        Signing in...
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        Sign in
                        <ArrowRight className="w-4.5 h-4.5 group-hover:translate-x-0.5 transition-transform" />
                      </span>
                    )}
                  </Button>
                </div>
              </form>
            </motion.div>

            {/* Privacy notice */}
            <motion.p
              {...fadeUp(0.3)}
              className="mt-4 text-center text-xs text-gray-400"
            >
              By continuing, you acknowledge Agroheal's{" "}
              <Link
                to="/legal#privacy"
                className="underline underline-offset-2 hover:text-gray-600 transition-colors"
              >
                Privacy Policy
              </Link>
              .
            </motion.p>

            {/* Sign up */}
            <motion.p
              {...fadeUp(0.4)}
              className="mt-5 text-center text-sm text-gray-500"
            >
              Don't have an account?{" "}
              <Link
                to={getSignupUrl(redirectUrl !== "/dashboard" ? redirectUrl : undefined)}
                className="text-gray-900 font-semibold hover:underline"
              >
                Sign up
              </Link>
            </motion.p>

            {/* Back to home */}
            <motion.div {...fadeUp(0.5)} className="text-center mt-3">
              <Link
                to="/"
                className="text-xs text-gray-400 hover:text-gray-600 transition-colors"
              >
                ← Back to home
              </Link>
            </motion.div>
          </div>
        </div>
      </div>

      {/* ── Right panel — product image carousel ── */}
      <AuthSidebar />
    </div>
  );
};

export default Login;
