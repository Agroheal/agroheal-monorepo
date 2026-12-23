import { Link } from "react-router-dom";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MarketplaceEmptyState } from "./MarketplaceEmptyState";

/**
 * Shown in place of the producer stall pages (Become a Producer, My Stall) when
 * the member has no active Green Card membership. Locks the whole producer
 * section until the membership/registration payment is made.
 */
export function MembershipLockedView() {
  return (
    <div className="mx-auto max-w-3xl p-4 pb-16 sm:p-6 lg:p-8">
      <MarketplaceEmptyState
        icon={Lock}
        title="Membership required"
        description="You need an active Green Card membership before you can open a producer stall or list products on the marketplace."
        action={
          <Button asChild className="bg-emerald-600 hover:bg-emerald-700">
            <Link to="/dashboard/checkout?bundle=starter">Pay for membership</Link>
          </Button>
        }
      />
    </div>
  );
}
