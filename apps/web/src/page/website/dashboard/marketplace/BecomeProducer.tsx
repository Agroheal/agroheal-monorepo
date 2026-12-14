import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Sprout } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/useAuth";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { showToast } from "@/components/ui/ToastComponent";
import CharCounter from "./stall/CharCounter";
import { STALL_BIO_MAX } from "./stall/stallHelpers";
import {
  NIGERIA_STATES,
  getLgasForState,
  STALL_TYPE_LABELS,
  type StallType,
} from "@shared";

const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

const textareaClass =
  "w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

const STALL_TYPES = Object.keys(STALL_TYPE_LABELS) as StallType[];

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const EMPTY_FORM = {
  display_name: "",
  stall_type: "individual_farmer" as StallType,
  state: "",
  lga: "",
  address: "",
  bio: "",
};

export default function BecomeProducer() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { myStall, producerLoading, fetchMyStall, saveStall } =
    useMarketplaceStore();

  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const userId = profile?.id;

  useEffect(() => {
    if (userId) fetchMyStall(userId);
  }, [userId, fetchMyStall]);

  useEffect(() => {
    if (myStall) navigate("/dashboard/marketplace/my-stall", { replace: true });
  }, [myStall, navigate]);

  const lgaOptions = useMemo(() => getLgasForState(form.state), [form.state]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!userId) {
      showToast({
        title: "Sign in required",
        description: "Please sign in to open a producer stall.",
        variant: "error",
      });
      return;
    }
    if (!form.display_name.trim()) {
      showToast({
        title: "Stall name required",
        description: "Enter a display name for your stall.",
        variant: "warning",
      });
      return;
    }

    setSaving(true);
    try {
      await saveStall({
        owner_id: userId,
        display_name: form.display_name.trim(),
        slug: slugify(form.display_name),
        stall_type: form.stall_type,
        state: form.state || null,
        lga: form.lga || null,
        address: form.address || null,
        bio: form.bio || null,
      });
      showToast({
        title: "Stall created",
        description: "Your producer stall is pending verification.",
        variant: "success",
      });
      navigate("/dashboard/marketplace/my-stall", { replace: true });
    } catch (err: any) {
      showToast({
        title: "Could not create stall",
        description: err?.message ?? "Please try again.",
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  if (producerLoading && !myStall) {
    return (
      <div className="mx-auto max-w-3xl p-4 sm:p-6 lg:p-8">
        <div className="h-64 animate-pulse rounded-2xl bg-gray-100" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
          <Sprout className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-gray-900">
            Become a Producer
          </h1>
          <p className="text-sm text-gray-500">
            Open a Green Card Marketplace stall to list your produce.
          </p>
        </div>
      </div>

      <Card className="rounded-2xl border-gray-200">
        <CardHeader>
          <CardTitle className="text-base">Stall details</CardTitle>
          <CardDescription>
            Your stall is reviewed and verified before it becomes visible to
            buyers.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="display_name">Stall display name</Label>
              <Input
                id="display_name"
                value={form.display_name}
                onChange={(e) =>
                  setForm((p) => ({ ...p, display_name: e.target.value }))
                }
                placeholder="e.g. Greenfield Organics"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="stall_type">Stall type</Label>
              <select
                id="stall_type"
                className={selectClass}
                value={form.stall_type}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    stall_type: e.target.value as StallType,
                  }))
                }
              >
                {STALL_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {STALL_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="state">State</Label>
                <select
                  id="state"
                  className={selectClass}
                  value={form.state}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      state: e.target.value,
                      lga: "",
                    }))
                  }
                >
                  <option value="">Select state</option>
                  {NIGERIA_STATES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="lga">LGA</Label>
                <select
                  id="lga"
                  className={selectClass}
                  value={form.lga}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, lga: e.target.value }))
                  }
                  disabled={!form.state}
                >
                  <option value="">Select LGA</option>
                  {lgaOptions.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="address">Address</Label>
              <Input
                id="address"
                value={form.address}
                onChange={(e) =>
                  setForm((p) => ({ ...p, address: e.target.value }))
                }
                placeholder="Farm or business address"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bio">About your stall</Label>
              <textarea
                id="bio"
                rows={4}
                maxLength={STALL_BIO_MAX}
                className={textareaClass}
                value={form.bio}
                onChange={(e) =>
                  setForm((p) => ({ ...p, bio: e.target.value.slice(0, STALL_BIO_MAX) }))
                }
                placeholder="Tell buyers what you grow or process."
              />
              <CharCounter value={form.bio} max={STALL_BIO_MAX} />
            </div>

            <Button
              type="submit"
              disabled={saving}
              className="w-full bg-emerald-600 hover:bg-emerald-700"
            >
              {saving ? "Creating stall..." : "Create producer stall"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
