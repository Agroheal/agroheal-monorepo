import { useState, useEffect, type FormEvent } from "react";
import { Loader2, Search, ShieldCheck, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  createMember,
  findAccountByEmail,
  makeMarketplaceStaff,
  type StaffCandidate,
} from "@/lib/adminActions";
import {
  OfflineRegistrationSuccessDialog,
  type OfflineRegistrationCredentials,
} from "@/components/admin/OfflineRegistrationSuccessDialog";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { UserRole, parseUserRole } from "@shared";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRegistered: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}

type Mode = "member" | "staff";

export function CreateMemberDialog({ open, onOpenChange, onRegistered, onSuccess, onError }: Props) {
  const { canAssignRoles, allowedAssignableRoles } = useAdminAuth();
  const canAddStaff = canAssignRoles && allowedAssignableRoles.includes(UserRole.MARKETPLACE_STAFF);

  const [mode, setMode] = useState<Mode>("member");

  // Member mode
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [referrer, setReferrer] = useState("");
  const [loading, setLoading] = useState(false);
  const [tempCredentials, setTempCredentials] = useState<OfflineRegistrationCredentials | null>(null);

  // Staff mode
  const [staffEmail, setStaffEmail] = useState("");
  const [found, setFound] = useState<StaffCandidate | null>(null);
  const [staffMessage, setStaffMessage] = useState("");
  const [staffBusy, setStaffBusy] = useState(false);

  const resetStaff = () => {
    setStaffEmail("");
    setFound(null);
    setStaffMessage("");
    setStaffBusy(false);
  };

  // Clear all form fields whenever the dialog is closed or dismissed
  useEffect(() => {
    if (!open) {
      setMode("member");
      setName("");
      setEmail("");
      setPhone("");
      setReferrer("");
      setLoading(false);
      setTempCredentials(null);
      resetStaff();
    }
  }, [open]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) {
      onError("Full Name and Email are required.");
      return;
    }

    setLoading(true);
    try {
      const result = await createMember({
        full_name: name.trim(),
        email: email.trim(),
        phone: phone.trim() || undefined,
        referral_code: referrer.trim() || undefined,
        role: "member",
      });
      setTempCredentials({
        fullName: name.trim(),
        email: result.email,
        pass: result.temp_password,
        memberId: result.member_id,
      });
      onSuccess(`Member ${name} registered successfully! (Member ID: ${result.member_id || "Assigned"})`);
      setName("");
      setEmail("");
      setPhone("");
      setReferrer("");
      onRegistered();
      onOpenChange(false);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to register new member.");
    } finally {
      setLoading(false);
    }
  };

  const handleFindStaff = async (e: FormEvent) => {
    e.preventDefault();
    setFound(null);
    setStaffMessage("");
    if (!staffEmail.trim()) {
      setStaffMessage("Type the email they use to log in to AgroHeal.");
      return;
    }
    setStaffBusy(true);
    try {
      const account = await findAccountByEmail(staffEmail);
      if (!account) {
        setStaffMessage(
          "No AgroHeal account uses this email. Ask them to sign up for free at agroheal.solutions first, then try again."
        );
        return;
      }
      const current = parseUserRole(account.role);
      if (current === UserRole.MARKETPLACE_STAFF) {
        setStaffMessage(`${account.full_name} is already Marketplace Staff.`);
        return;
      }
      if (current !== UserRole.MEMBER) {
        setStaffMessage(
          `${account.full_name} has the role "${account.role}". Only normal members can be made Marketplace Staff here.`
        );
        return;
      }
      setFound(account);
    } catch (err) {
      setStaffMessage(err instanceof Error ? err.message : "Could not search for that email.");
    } finally {
      setStaffBusy(false);
    }
  };

  const handleMakeStaff = async () => {
    if (!found) return;
    setStaffBusy(true);
    try {
      await makeMarketplaceStaff(found);
      onSuccess(
        `${found.full_name} is now Marketplace Staff. They can log in to the admin portal with their usual email and password.`
      );
      onRegistered();
      onOpenChange(false);
    } catch (err) {
      setStaffMessage(err instanceof Error ? err.message : "Could not make this person staff.");
    } finally {
      setStaffBusy(false);
    }
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    resetStaff();
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="w-[95vw] sm:max-w-md p-4 sm:p-6 bg-card border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-foreground">
              {mode === "member" ? (
                <>
                  <UserPlus className="w-4 h-4 text-primary" /> Register New Member
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4 text-primary" /> Add Marketplace Staff
                </>
              )}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {mode === "member"
                ? "Manually register a member profile. An AGC Member ID and temporary password will be assigned automatically."
                : "Staff can approve stalls, products and prices and record NDC checks. They cannot see money, margins or members."}
            </DialogDescription>
          </DialogHeader>

          {canAddStaff && (
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-muted/40 p-1" role="tablist">
              <Button
                type="button"
                role="tab"
                aria-selected={mode === "member"}
                size="sm"
                variant={mode === "member" ? "default" : "ghost"}
                className="h-8 text-xs"
                onClick={() => switchMode("member")}
              >
                Member
              </Button>
              <Button
                type="button"
                role="tab"
                aria-selected={mode === "staff"}
                size="sm"
                variant={mode === "staff" ? "default" : "ghost"}
                className="h-8 text-xs"
                onClick={() => switchMode("staff")}
              >
                Staff
              </Button>
            </div>
          )}

          {mode === "member" ? (
            <form onSubmit={handleSubmit} className="space-y-3.5 py-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Full Name *</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. John Doe"
                  className="text-xs h-9"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Email Address *</Label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="e.g. john@example.com"
                  className="text-xs h-9"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Phone Number (Optional)</Label>
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. 08012345678"
                  className="text-xs h-9"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Sponsor Referral Code (Optional)</Label>
                <Input
                  value={referrer}
                  onChange={(e) => setReferrer(e.target.value)}
                  placeholder="e.g. 356FV1"
                  className="text-xs h-9 font-mono uppercase"
                />
              </div>

              <DialogFooter className="pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onOpenChange(false)}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={loading}
                  className="text-xs h-9 gap-1.5 bg-primary text-primary-foreground font-medium"
                >
                  {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Register Member
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <div className="space-y-3.5 py-2">
              <p className="rounded-md border border-border bg-muted/40 p-2.5 text-[11px] leading-relaxed text-muted-foreground">
                The person must already have an AgroHeal account. If they don't, ask them to sign up for free at
                agroheal.solutions first. They don't need to pay.
              </p>

              <form onSubmit={handleFindStaff} className="space-y-1.5">
                <Label htmlFor="staff-email" className="text-xs font-medium">
                  Their AgroHeal login email *
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="staff-email"
                    type="email"
                    value={staffEmail}
                    onChange={(e) => {
                      setStaffEmail(e.target.value);
                      setFound(null);
                      setStaffMessage("");
                    }}
                    placeholder="e.g. ada@gmail.com"
                    className="text-xs h-9"
                    autoComplete="off"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    disabled={staffBusy}
                    className="h-9 gap-1.5 text-xs"
                  >
                    {staffBusy && !found ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Search className="h-3.5 w-3.5" />
                    )}
                    Find
                  </Button>
                </div>
              </form>

              {staffMessage && (
                <p className="text-[11px] text-destructive" role="alert">
                  {staffMessage}
                </p>
              )}

              {found && (
                <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-xs">
                  <p className="font-semibold text-foreground">{found.full_name}</p>
                  <p className="text-muted-foreground">{found.email}</p>
                  <p className="mt-1 text-muted-foreground">Currently: normal member</p>
                </div>
              )}

              <DialogFooter className="pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onOpenChange(false)}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!found || staffBusy}
                  onClick={handleMakeStaff}
                  className="text-xs h-9 gap-1.5 bg-primary text-primary-foreground font-medium"
                >
                  {staffBusy && found && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Make Marketplace Staff
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <OfflineRegistrationSuccessDialog
        credentials={tempCredentials}
        onOpenChange={(isOpen) => !isOpen && setTempCredentials(null)}
        onCopied={() => onSuccess("Credentials copied to clipboard")}
      />
    </>
  );
}
