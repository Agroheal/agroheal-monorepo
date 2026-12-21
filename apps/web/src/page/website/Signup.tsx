import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { Mail, Lock, User, Phone, EyeOff, Eye, Tag, ArrowRight, UserCheck, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/lib/supabaseClient";
import { Toaster } from "react-hot-toast";
import { useSearchParams } from "react-router-dom";
import { showToast } from "@/components/ui/ToastComponent";

import * as Sentry from "@sentry/react";
import AuthSidebar from "@/components/webComponents/authSidebar";
import { cleanName, cleanEmail, normalizePhoneNumber, cleanReferralCode, validatePhoneNumber, SUPPORTED_COUNTRY_CODES } from "@shared/dataSanitizers";
import { PasswordRequirementsTracker, checkPasswordRequirements } from "@/components/common/PasswordRequirementsTracker";
import { API_BASE_URL } from "@/config/Index";
import { apiClient } from "@/lib/apiClient";
import { trackMetaPixel } from "@/lib/metaPixel";
import { getActiveReferral, clearStoredReferral, DEFAULT_ROOT_SPONSOR_CODE } from "@/lib/referralManager";
import { AgrohealImages } from "@/constant/Image";

interface SponsorInfo {
  found: boolean;
  id?: string;
  fullName?: string;
  referralCode?: string;
  memberId?: string;
}

const Signup = () => {
  const [searchParams] = useSearchParams();
  const redirectUrl = searchParams.get("redirect") || "/dashboard";
  const navigate = useNavigate();

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        navigate(redirectUrl, { replace: true });
      }
    });
  }, [navigate, redirectUrl]);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [name, setName] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [phone, setPhone] = useState<string>("");
  const [countryCode, setCountryCode] = useState<string>("+234");
  const [password, setPassword] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [isEmailConfirmationPending, setIsEmailConfirmationPending] = useState<boolean>(false);
  const [resending, setResending] = useState<boolean>(false);

  const initialRef = getActiveReferral(searchParams);
  const hasInitialRef = Boolean(initialRef);

  // If referral is detected, populate and verify it. If empty, keep blank so user can enter one or leave optional.
  const [referral, setReferral] = useState<string>(initialRef);
  const [sponsorInfo, setSponsorInfo] = useState<SponsorInfo | null>(null);
  const [isResolvingSponsor, setIsResolvingSponsor] = useState<boolean>(false);
  const [isEditingReferral, setIsEditingReferral] = useState<boolean>(!hasInitialRef);
  const [termsAccepted, setTermsAccepted] = useState<boolean>(false);

  const resolveSponsor = async (codeToResolve: string) => {
    const cleanCode = codeToResolve.trim().toUpperCase();
    if (!cleanCode) {
      setSponsorInfo(null);
      return;
    }
    setIsResolvingSponsor(true);
    try {
      // 1. Direct Supabase RPC (fastest, client-side, security definer)
      const { data, error } = await supabase.rpc("resolve_referral_sponsor", {
        sponsor_input: cleanCode,
      });
      if (!error && data && typeof data === "object") {
        setSponsorInfo(data as SponsorInfo);
        return;
      }

      // 2. Fallback to Express backend endpoint
      const res = await fetch(`${API_BASE_URL.replace(/\/+$/, "")}/auth/resolve-sponsor/${encodeURIComponent(cleanCode)}`);
      if (res.ok) {
        const json = await res.json();
        if (json.data) {
          setSponsorInfo(json.data as SponsorInfo);
          return;
        }
      }
      setSponsorInfo({ found: false });
    } catch (err) {
      console.warn("Could not resolve sponsor:", err);
      setSponsorInfo({ found: false });
    } finally {
      setIsResolvingSponsor(false);
    }
  };

  useEffect(() => {
    if (initialRef) {
      resolveSponsor(initialRef);
    }
  }, [initialRef]);

  useEffect(() => {
    if (!isEditingReferral) return;
    const clean = referral.trim().toUpperCase();
    if (!clean) {
      setSponsorInfo(null);
      return;
    }
    const timer = setTimeout(() => {
      resolveSponsor(clean);
    }, 400);
    return () => clearTimeout(timer);
  }, [referral, isEditingReferral]);

  // console.log("ref param:", searchParams.get("ref"));

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    if (!termsAccepted) {
      setLoading(false);
      showToast({
        variant: "error",
        title: "Terms & Conditions Required",
        description: "Please read and accept Agroheal's Terms of Service and Privacy Policy to proceed.",
      });
      return;
    }

    const cleanedName = cleanName(name);
    if (!cleanedName) {
      setLoading(false);
      showToast({
        variant: "error",
        title: "Full name required",
        description: "Please enter your full name.",
      });
      return;
    }

    let formattedPhone: string | null = null;
    if (phone && phone.trim()) {
      const phoneValidation = validatePhoneNumber(phone, countryCode);
      if (!phoneValidation.isValid) {
        setLoading(false);
        showToast({
          variant: "error",
          title: "Invalid phone number",
          description: phoneValidation.error || "Please enter a valid phone number.",
        });
        return;
      }
      formattedPhone = phoneValidation.normalized;
    }

    const { isValid: isPasswordValid } = checkPasswordRequirements(password);
    if (!isPasswordValid) {
      setLoading(false);
      showToast({
        variant: "error",
        title: "Password requirements not met",
        description: "Password must be at least 8 characters long and contain both letters and numbers.",
      });
      return;
    }

    const formattedEmail = cleanEmail(email);
    const cleanedReferral = cleanReferralCode(referral) || DEFAULT_ROOT_SPONSOR_CODE;

    // Check if email already registered
    const { data: emailExists, error: rpcError } = await supabase.rpc(
      "check_email_exists",
      {
        email_input: formattedEmail,
      }
    );

    if (rpcError) {
      console.error("RPC Error (check_email_exists):", rpcError);
      // We continue to signUp even if RPC fails, as signUp will also check for existing users
    }

    // if email exist call this
    if (emailExists) {
      setLoading(false);
      showToast({
        variant: "error",
        title: "Email already exists",
        description:
          "An account with this email already exists. Please sign in.",
      });
      return;
    }

    // 1️Sign up user
    const { data, error } = await supabase.auth.signUp({
      email: formattedEmail,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/dashboard/checkout?bundle=starter&welcome=true`,
        data: {
          full_name: cleanedName,
          phone: formattedPhone,
          referral_code: cleanedReferral,
        },
      },
    });

    if (error) {
      setLoading(false);
      console.error("Signup Error Details:", error);
      Sentry.captureException(error, {
        extra: {
          action: "signup",
          errorDetails: error,
        },
      });

      showToast({
        variant: "error",
        title: "Signup not successful!",
        description: error.message || "Account failed to create, Retry or check your Network.",
      });
      return;
    }

    const user = data.user;
    if (!user) {
      setLoading(false);
      return;
    }

    if (formattedPhone) {
      const { error: phoneUpdateError } = await supabase
        .from("profiles")
        .update({ phone: formattedPhone })
        .eq("id", user.id);

      if (phoneUpdateError) {
        console.error("Failed to save phone number on profile:", phoneUpdateError);
        Sentry.captureException(phoneUpdateError, {
          extra: { action: "signup_phone_update", userId: user.id },
        });
      }
    }

    setLoading(false);

    if (data.session) {
      // Direct session granted (email confirmation disabled or auto-confirmed)
      showToast({
        variant: "success",
        title: "Signup successful!",
        description: "Your account has been created. Redirecting...",
      });

      Sentry.metrics.count("signup_completed", 1);
      trackMetaPixel("CompleteRegistration");
      clearStoredReferral();
      setTimeout(() => {
        navigate(redirectUrl);
      }, 1000);
    } else {
      // Soft Verification flow: Auto-confirm in Supabase Auth to bypass blocking verification
      try {
        await apiClient.member.autoConfirm(user.id);
        const { error: loginError } = await supabase.auth.signInWithPassword({
          email: formattedEmail,
          password,
        });

        if (!loginError) {
          showToast({
            variant: "success",
            title: "Signup successful!",
            description: "Your account has been created. Redirecting...",
          });

          Sentry.metrics.count("signup_completed", 1);
          trackMetaPixel("CompleteRegistration");
          clearStoredReferral();
          setTimeout(() => {
            navigate(redirectUrl);
          }, 1000);
          return;
        }
      } catch (autoErr) {
        console.warn("[Signup] Auto-confirm bypass failed, showing fallback confirmation screen:", autoErr);
      }

      // Email confirmation is required by Supabase Auth
      setIsEmailConfirmationPending(true);
      clearStoredReferral();
      showToast({
        variant: "success",
        title: "Account created!",
        description: "Please check your email to verify your account.",
      });
    }
  };

  const handleResendVerification = async () => {
    if (!email) return;
    setResending(true);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: cleanEmail(email),
        options: {
          emailRedirectTo: `${window.location.origin}/dashboard`,
        },
      });
      if (error) {
        showToast({
          variant: "error",
          title: "Resend failed",
          description: error.message || "Could not resend verification email.",
        });
      } else {
        showToast({
          variant: "success",
          title: "Verification email resent!",
          description: `A new link has been sent to ${email}.`,
        });
      }
    } catch (err) {
      console.error("Resend error:", err);
    } finally {
      setResending(false);
    }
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
    <div className="flex min-h-screen bg-white md:h-screen md:overflow-hidden">
      <Toaster />

      <div className="flex min-h-screen flex-1 flex-col overflow-y-auto px-6 py-5 sm:px-10 md:min-h-0">
        {/* Logo */}
        <motion.div {...fadeUp(0)} className="flex w-fit items-center">
          <Link to="/" className="flex items-center">
            <img src={AgrohealImages.HeaderLogo} alt="Agroheal" className="h-8 w-auto" />
          </Link>
        </motion.div>

        <div className="flex flex-1 items-center justify-center py-4">
          <div className="w-full max-w-[480px]">
            {isEmailConfirmationPending ? (
              <motion.div
                {...fadeUp(0.1)}
                className="rounded-2xl border border-gray-200 bg-white p-6 text-center shadow-sm"
              >
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gray-100 text-gray-700">
                  <Mail className="h-7 w-7" />
                </div>
                <h1
                  className="mb-2 text-3xl font-bold text-gray-900 sm:text-4xl"
                  style={{ fontFamily: "'Georgia', serif" }}
                >
                  Verify your email
                </h1>
                <p className="mb-4 text-sm leading-relaxed text-gray-500">
                  We've sent a verification link to{" "}
                  <span className="font-semibold text-gray-900">{email}</span>.
                </p>
                <div className="mb-6 space-y-1.5 rounded-xl border border-gray-200 bg-gray-50 p-3.5 text-left text-xs text-gray-600">
                  <p className="font-semibold text-gray-900">Next steps:</p>
                  <p>1. Open your inbox (check Spam or Junk if not found).</p>
                  <p>2. Click the verification link inside the email.</p>
                  <p>3. Return here and sign in to access your dashboard.</p>
                </div>

                <div className="space-y-3">
                  <Link
                    to={`/confirm-email?email=${encodeURIComponent(email)}`}
                    className="block w-full rounded-xl bg-gray-900 py-2.5 text-center text-sm font-medium text-white shadow-sm transition-colors hover:bg-black"
                  >
                    Enter Confirmation Code
                  </Link>
                  <Button
                    onClick={handleResendVerification}
                    variant="outline"
                    className="h-11 w-full rounded-xl border-gray-300 font-medium text-gray-700 hover:bg-gray-50"
                    disabled={resending}
                  >
                    {resending ? "Sending..." : "Resend Verification Email"}
                  </Button>
                  <Link
                    to={redirectUrl !== "/dashboard" ? `/signin?redirect=${encodeURIComponent(redirectUrl)}` : "/signin"}
                    className="block w-full rounded-xl py-2 text-center text-xs font-medium text-gray-500 transition-colors hover:text-gray-900"
                  >
                    Proceed to Sign In
                  </Link>
                </div>
              </motion.div>
            ) : (
              <>
                {/* Heading */}
                <motion.div {...fadeUp(0.1)} className="mb-5 text-center">
                  <h1
                    className="text-3xl font-bold text-gray-900 sm:text-4xl"
                    style={{ fontFamily: "'Georgia', serif" }}
                  >
                    Create your account
                  </h1>
                  <p className="mt-1.5 text-sm text-gray-500">
                    Start your organic farming journey today
                  </p>
                </motion.div>

                {/* Card */}
                <motion.div
                  {...fadeUp(0.2)}
                  className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm"
                >
                  <motion.form className="grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={handleSignup}>
                    {/* Full Name */}
                    <div className="space-y-1.5">
                      <Label htmlFor="name" className="text-xs font-semibold text-gray-600">Full name</Label>
                      <div className="relative">
                        <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                        <Input
                          id="name"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          type="text"
                          placeholder="John Doe"
                          className="pl-10 h-11 bg-gray-50 border-gray-200 rounded-xl text-sm focus:border-gray-400 focus:ring-gray-400/20 transition-all"
                          required
                        />
                      </div>
                    </div>

                    {/* Email */}
                    <div className="space-y-1.5">
                      <Label htmlFor="email" className="text-xs font-semibold text-gray-600">Email address</Label>
                      <div className="relative">
                        <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                        <Input
                          id="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          type="email"
                          placeholder="you@example.com"
                          className="pl-10 h-11 bg-gray-50 border-gray-200 rounded-xl text-sm focus:border-gray-400 focus:ring-gray-400/20 transition-all"
                          required
                        />
                      </div>
                    </div>

                    {/* Phone Number (Optional) */}
                    <div className="space-y-1.5 sm:col-span-2">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="phone" className="text-xs font-semibold text-gray-600">Phone number</Label>
                        <span className="text-[11px] font-medium text-gray-400">(Optional)</span>
                      </div>
                      <div className="flex gap-2">
                        <select
                          value={countryCode}
                          onChange={(e) => setCountryCode(e.target.value)}
                          className="w-[122px] shrink-0 h-11 truncate cursor-pointer rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm font-medium text-gray-700 outline-none transition-all focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20"
                          aria-label="Country Code"
                        >
                          {SUPPORTED_COUNTRY_CODES.map((item) => (
                            <option key={item.code} value={item.code}>
                              {item.flag} {item.code} ({item.country})
                            </option>
                          ))}
                        </select>
                        <div className="relative min-w-0 flex-1">
                          <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                          <Input
                            id="phone"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            type="tel"
                            placeholder={countryCode === "+234" ? "08012345678 (Optional)" : "Phone number (Optional)"}
                            className="w-full pl-10 h-11 bg-gray-50 border-gray-200 rounded-xl text-sm focus:border-gray-400 focus:ring-gray-400/20 transition-all"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Password */}
                    <div className="space-y-1.5">
                      <Label htmlFor="password" className="text-xs font-semibold text-gray-600">Password</Label>
                      <div className="relative">
                        <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                        <Input
                          id="password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          type={showPassword ? "text" : "password"}
                          placeholder="Create a strong password"
                          className="pl-10 pr-10 h-11 bg-gray-50 border-gray-200 rounded-xl text-sm focus:border-gray-400 focus:ring-gray-400/20 transition-all"
                          minLength={8}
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

                    {/* Referral / Sponsor Resolution */}
                    <div className="space-y-1.5">
                      {sponsorInfo?.found && !isEditingReferral ? (
                        <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 shadow-xs transition-all">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5 text-xs font-medium text-gray-700">
                              <UserCheck className="w-3.5 h-3.5 text-gray-500 flex-shrink-0" />
                              <span>You are referred by</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setIsEditingReferral(true)}
                              className="text-[11px] font-medium text-gray-500 underline underline-offset-2 transition-colors hover:text-gray-900 cursor-pointer"
                            >
                              Change referral code
                            </button>
                          </div>
                          <div className="flex items-center justify-between pt-1">
                            <span className="truncate text-sm font-bold text-gray-900">
                              {sponsorInfo.fullName}
                            </span>
                            <span className="ml-2 flex-shrink-0 rounded-md border border-gray-200 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-gray-700">
                              {sponsorInfo.referralCode || sponsorInfo.memberId}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <Label htmlFor="referral" className="truncate text-xs font-semibold text-gray-600">
                              Referral code
                            </Label>
                            <div className="flex items-center gap-2">
                              {sponsorInfo?.found && (
                                <button
                                  type="button"
                                  onClick={() => setIsEditingReferral(false)}
                                  className="text-[11px] font-medium text-gray-500 underline transition-colors hover:text-gray-900 cursor-pointer"
                                >
                                  Keep sponsor
                                </button>
                              )}
                              <span className="text-[11px] font-medium text-gray-400">
                                {hasInitialRef ? "(Referred)" : "(Optional)"}
                              </span>
                            </div>
                          </div>
                          <div className="relative">
                            <Tag className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                            <Input
                              id="referral"
                              value={referral}
                              onChange={(e) => setReferral(e.target.value)}
                              type="text"
                              placeholder="e.g. 1V4PGU or Member ID"
                              className="pl-10 pr-10 h-11 bg-gray-50 border-gray-200 rounded-xl text-sm uppercase tracking-wider focus:border-gray-400 focus:ring-gray-400/20 transition-all"
                            />
                            {isResolvingSponsor && (
                              <Loader2 className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 animate-spin" />
                            )}
                          </div>
                          {/* Real-time verification preview */}
                          {sponsorInfo?.found ? (
                            <div className="flex items-center justify-between px-1 text-[11px] text-gray-600">
                              <span className="flex items-center gap-1 truncate font-medium">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                                Sponsor: <strong className="text-gray-900">{sponsorInfo.fullName}</strong>
                              </span>
                              <button
                                type="button"
                                onClick={() => setIsEditingReferral(false)}
                                className="ml-1 flex-shrink-0 font-semibold text-gray-700 hover:underline"
                              >
                                Done
                              </button>
                            </div>
                          ) : referral && !isResolvingSponsor ? (
                            <div className="flex items-center gap-1 px-1 text-[11px] text-amber-700">
                              <AlertCircle className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" />
                              <span>Code not found. If left blank, you will be assigned to community support.</span>
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>

                    {/* Password strength / requirements */}
                    <div className="sm:col-span-2">
                      <PasswordRequirementsTracker password={password} />
                    </div>

                    {/* Terms checkbox */}
                    <div className="flex items-start gap-2 pt-0.5 sm:col-span-2">
                      <Checkbox
                        id="terms"
                        checked={termsAccepted}
                        onCheckedChange={(checked) => setTermsAccepted(Boolean(checked))}
                        className="mt-0.5 rounded border-gray-300 data-[state=checked]:bg-gray-900 data-[state=checked]:border-gray-900"
                      />
                      <label
                        htmlFor="terms"
                        className="cursor-pointer text-xs leading-tight text-gray-500"
                      >
                        I agree to Agroheal's{" "}
                        <Link
                          to="/legal#terms"
                          className="font-semibold text-gray-900 underline-offset-2 transition-colors hover:underline"
                        >
                          Terms of Service
                        </Link>{" "}
                        and{" "}
                        <Link
                          to="/legal#privacy"
                          className="font-semibold text-gray-900 underline-offset-2 transition-colors hover:underline"
                        >
                          Privacy Policy
                        </Link>
                      </label>
                    </div>

                    {/* Submit Button */}
                    <div className="pt-1 sm:col-span-2">
                      <Button
                        type="submit"
                        size="lg"
                        disabled={loading}
                        className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gray-900 text-base font-bold text-white shadow-sm transition-all duration-200 hover:bg-black group"
                      >
                        {loading ? (
                          <span className="flex items-center gap-2">
                            <div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                            Creating account...
                          </span>
                        ) : (
                          <span className="flex items-center gap-2">
                            Create account
                            <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                          </span>
                        )}
                      </Button>
                    </div>
                  </motion.form>
                </motion.div>

                {/* Privacy notice */}
                <p className="mt-3 text-center text-xs text-gray-400">
                  By continuing, you acknowledge Agroheal's{" "}
                  <Link to="/legal#privacy" className="underline underline-offset-2 transition-colors hover:text-gray-600">
                    Privacy Policy
                  </Link>
                  .
                </p>

                {/* Already have account */}
                <div className="mt-3 text-center text-sm text-gray-500">
                  Already have an account?{" "}
                  <Link
                    to={redirectUrl !== "/dashboard" ? `/signin?redirect=${encodeURIComponent(redirectUrl)}` : "/signin"}
                    className="font-semibold text-gray-900 hover:underline"
                  >
                    Sign in
                  </Link>
                </div>

                {/* Back to home */}
                <div className="mt-2 text-center">
                  <Link
                    to="/"
                    className="text-xs text-gray-400 transition-colors hover:text-gray-600"
                  >
                    ← Back to home
                  </Link>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ── Right panel — product image carousel ── */}
      <AuthSidebar />
    </div>
  );
};

export default Signup;
