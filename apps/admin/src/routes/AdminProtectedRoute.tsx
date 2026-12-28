import { useEffect } from "react";
import { Outlet } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { supabase } from "@/lib/supabaseClient";
import { resolveMemberConsoleUrl } from "@/components/layout/AdminLayout";

/**
 * The admin console has no login page of its own. Everyone signs in once on the
 * member site; the member login routes staff here. Unauthenticated or
 * unauthorised visits therefore bounce straight to the unified member login.
 */
function redirectToMemberLogin() {
  window.location.replace(`${resolveMemberConsoleUrl()}/login`);
}

/** Rendered for the legacy /signin path so it forwards to the unified login. */
export function AdminSignInRedirect() {
  useEffect(() => {
    redirectToMemberLogin();
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <Loader2 className="h-6 w-6 animate-spin text-primary" />
    </div>
  );
}

export default function AdminProtectedRoute() {
  const { session, loading, canAccessAdmin } = useAdminAuth();

  useEffect(() => {
    if (loading) return;
    if (!session) {
      redirectToMemberLogin();
      return;
    }
    if (!canAccessAdmin) {
      supabase.auth
        .signOut()
        .catch(() => undefined)
        .finally(redirectToMemberLogin);
    }
  }, [loading, session, canAccessAdmin]);

  if (loading || !session || !canAccessAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  return <Outlet />;
}
