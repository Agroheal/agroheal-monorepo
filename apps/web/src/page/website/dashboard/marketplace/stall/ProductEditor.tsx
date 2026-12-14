import { useCallback, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Info, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { showToast } from "@/components/ui/ToastComponent";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { removeMarketplaceFile } from "@/lib/marketplaceUploads";
import { formatNaira } from "@shared/businessRules";
import {
  PRODUCT_TIER_LABELS,
  type MarketplaceProduct,
  type MarketplaceProductStatus,
  type MarketplaceStall,
  type ProductTier,
} from "@shared";
import PhotoUploader from "./PhotoUploader";
import CharCounter from "./CharCounter";
import {
  PRODUCT_DESCRIPTION_MAX,
  PRODUCT_STATUSES,
  errorMessage,
  PRODUCT_STATUS_HELP,
  PRODUCT_STATUS_LABELS,
  selectClass,
  slugify,
  textareaClass,
} from "./stallHelpers";

interface FormState {
  name: string;
  category: string;
  description: string;
  unit: string;
  proposed_price: string;
  available_quantity: string;
  harvest_schedule: string;
  tier: ProductTier;
  status: MarketplaceProductStatus;
  images: string[];
}

function toForm(p: MarketplaceProduct | null): FormState {
  return {
    name: p?.name ?? "",
    category: p?.category ?? "",
    description: p?.description ?? "",
    unit: p?.unit ?? "kg",
    proposed_price: p ? String(p.proposed_price ?? p.supplier_price ?? "") : "",
    available_quantity: p ? String(p.available_quantity ?? "") : "",
    harvest_schedule: p?.harvest_schedule ?? "",
    tier: p?.tier ?? "verified",
    status: p?.status ?? "draft",
    images: p?.images ?? [],
  };
}

function Section({
  step,
  title,
  hint,
  children,
}: {
  step: number;
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="space-y-4 rounded-2xl border border-gray-200 bg-white p-4 sm:p-5">
      <legend className="sr-only">{title}</legend>
      <div className="flex items-start gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">
          {step}
        </span>
        <div>
          <h4 className="text-sm font-semibold text-gray-900">{title}</h4>
          <p className="text-xs text-gray-500">{hint}</p>
        </div>
      </div>
      {children}
    </fieldset>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="text-xs font-medium text-red-600">{message}</p>;
}

interface ProductEditorProps {
  stall: MarketplaceStall;
  /** null = add a new product */
  product: MarketplaceProduct | null;
  onClose: () => void;
}

export default function ProductEditor({ stall, product, onClose }: ProductEditorProps) {
  const { saveProduct } = useMarketplaceStore();
  const [form, setForm] = useState<FormState>(() => toForm(product));
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [saving, setSaving] = useState(false);
  const [photosBusy, setPhotosBusy] = useState(false);

  // Photos uploaded while this form is open. If the seller cancels, we delete
  // them again so no orphan files are left in storage.
  const uploadedThisSession = useRef<string[]>([]);

  const isOrganicStall = stall.tier === "organic";
  const priceNum = Number(form.proposed_price);
  const priceChanged =
    !!product && form.proposed_price !== "" && priceNum !== Number(product.proposed_price ?? product.supplier_price ?? NaN);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const addPhoto = useCallback((url: string) => {
    uploadedThisSession.current.push(url);
    setForm((f) => ({ ...f, images: [...f.images, url] }));
  }, []);

  const validate = (): boolean => {
    const next: typeof errors = {};
    if (!form.name.trim()) next.name = "Give your product a name.";
    if (form.description.length > PRODUCT_DESCRIPTION_MAX)
      next.description = `Keep the description under ${PRODUCT_DESCRIPTION_MAX} characters.`;
    if (!form.unit.trim()) next.unit = "Say how you sell it, e.g. kg, bag or crate.";
    if (!(priceNum > 0)) next.proposed_price = "Enter the amount you want per unit (more than ₦0).";
    const qty = Number(form.available_quantity);
    if (form.available_quantity === "" || !(qty >= 0)) next.available_quantity = "Enter how many units you have (0 or more).";
    if (form.status === "active" && form.images.length === 0)
      next.images = "Add at least one photo before setting the product to Active.";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleCancel = () => {
    // Remove photos uploaded in this session that were never saved.
    for (const url of uploadedThisSession.current) void removeMarketplaceFile(url);
    uploadedThisSession.current = [];
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (photosBusy) {
      showToast({ title: "Please wait for the photos to finish uploading", variant: "warning" });
      return;
    }
    if (!validate()) {
      showToast({ title: "Please fix the highlighted fields", variant: "warning" });
      return;
    }
    setSaving(true);
    try {
      await saveProduct({
        id: product?.id,
        stall_id: stall.id,
        name: form.name.trim(),
        slug: slugify(form.name),
        category: form.category.trim() || null,
        description: form.description.trim() || null,
        tier: isOrganicStall ? form.tier : "verified",
        unit: form.unit.trim(),
        proposed_price: priceNum,
        available_quantity: Number(form.available_quantity),
        harvest_schedule: form.harvest_schedule.trim() || null,
        images: form.images,
        status: form.status,
      });

      // Saved: clean up photos the seller removed (old ones and new ones).
      const kept = new Set(form.images);
      const removed = [...(product?.images ?? []), ...uploadedThisSession.current].filter(
        (url) => !kept.has(url),
      );
      for (const url of removed) void removeMarketplaceFile(url);
      uploadedThisSession.current = [];

      showToast({
        title: product ? "Product updated" : "Product added",
        description:
          !product || priceChanged
            ? "Your price has been sent to AgroHeal for approval."
            : undefined,
        variant: "success",
      });
      onClose();
    } catch (err) {
      showToast({
        title: "Could not save product",
        description: errorMessage(err),
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-4 rounded-2xl border border-emerald-100 bg-emerald-50/40 p-3 sm:p-4"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold text-gray-900">
          {product ? `Edit "${product.name}"` : "Add a new product"}
        </h3>
        <Button type="button" variant="ghost" size="icon" onClick={handleCancel} aria-label="Close">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <Section step={1} title="What are you selling?" hint="This is what buyers read first.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="pf-name">Product name *</Label>
            <Input
              id="pf-name"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              placeholder="e.g. Fresh tomatoes"
            />
            <FieldError message={errors.name} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pf-category">Category</Label>
            <Input
              id="pf-category"
              value={form.category}
              onChange={(e) => set("category", e.target.value)}
              placeholder="e.g. Vegetables"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pf-harvest">When is it available?</Label>
            <Input
              id="pf-harvest"
              value={form.harvest_schedule}
              onChange={(e) => set("harvest_schedule", e.target.value)}
              placeholder="e.g. Weekly, or from March"
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="pf-desc">Description</Label>
            <textarea
              id="pf-desc"
              rows={4}
              maxLength={PRODUCT_DESCRIPTION_MAX}
              className={textareaClass}
              value={form.description}
              onChange={(e) => set("description", e.target.value.slice(0, PRODUCT_DESCRIPTION_MAX))}
              placeholder="Size, quality, how it was grown, how it is packed…"
            />
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs text-gray-500">
                Describe the product in words. Add pictures under Photos, not as links here.
              </p>
              <CharCounter value={form.description} max={PRODUCT_DESCRIPTION_MAX} />
            </div>
            <FieldError message={errors.description} />
          </div>
        </div>
      </Section>

      <Section
        step={2}
        title="Photos"
        hint="Clear photos sell better. The first photo is the cover buyers see in the list."
      >
        <PhotoUploader
          stallId={stall.id}
          photos={form.images}
          onChange={(images) => set("images", images)}
          onAdd={addPhoto}
          onBusyChange={setPhotosBusy}
        />
        <FieldError message={errors.images} />
      </Section>

      <Section
        step={3}
        title="Price and stock"
        hint="Tell us what you want to be paid. AgroHeal sets the selling price after agreeing it with you."
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="pf-unit">Sold per *</Label>
            <Input
              id="pf-unit"
              value={form.unit}
              onChange={(e) => set("unit", e.target.value)}
              placeholder="kg, bag, crate"
            />
            <FieldError message={errors.unit} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pf-price">You want per {form.unit.trim() || "unit"} (₦) *</Label>
            <Input
              id="pf-price"
              type="number"
              min="0"
              inputMode="decimal"
              value={form.proposed_price}
              onChange={(e) => set("proposed_price", e.target.value)}
            />
            <FieldError message={errors.proposed_price} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pf-qty">How many {form.unit.trim() || "units"} do you have? *</Label>
            <Input
              id="pf-qty"
              type="number"
              min="0"
              inputMode="decimal"
              value={form.available_quantity}
              onChange={(e) => set("available_quantity", e.target.value)}
            />
            <FieldError message={errors.available_quantity} />
          </div>
        </div>

        <div className="flex gap-2 rounded-xl bg-white p-3 text-xs text-gray-600 ring-1 ring-gray-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <div className="space-y-1">
            {product?.supplier_price != null ? (
              <p>
                Approved now: you get <strong>{formatNaira(product.supplier_price)}</strong>, buyers pay{" "}
                <strong>{formatNaira(product.price_per_unit)}</strong> per {product.unit}.
              </p>
            ) : (
              <p>Your product cannot be bought until AgroHeal approves the price.</p>
            )}
            {priceChanged && (
              <p className="font-medium text-amber-700">
                You changed the price. It will go back to AgroHeal for approval; the current approved
                price stays in use until then.
              </p>
            )}
          </div>
        </div>
      </Section>

      <Section step={4} title="Ready to sell?" hint="Choose who can see this product.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="pf-status">Status</Label>
            <select
              id="pf-status"
              className={selectClass}
              value={form.status}
              onChange={(e) => set("status", e.target.value as MarketplaceProductStatus)}
            >
              {PRODUCT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {PRODUCT_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
            <p className="text-xs text-gray-500">{PRODUCT_STATUS_HELP[form.status]}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pf-tier">Quality label</Label>
            {isOrganicStall ? (
              <select
                id="pf-tier"
                className={selectClass}
                value={form.tier}
                onChange={(e) => set("tier", e.target.value as ProductTier)}
              >
                {(Object.keys(PRODUCT_TIER_LABELS) as ProductTier[]).map((t) => (
                  <option key={t} value={t}>
                    {PRODUCT_TIER_LABELS[t]}
                  </option>
                ))}
              </select>
            ) : (
              <>
                <Input id="pf-tier" value={PRODUCT_TIER_LABELS.verified} disabled />
                <p className="text-xs text-gray-500">
                  The Organic label is only available once AgroHeal certifies your stall as organic.
                </p>
              </>
            )}
          </div>
        </div>
      </Section>

      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          disabled={saving || photosBusy}
          className="bg-emerald-600 hover:bg-emerald-700"
        >
          {saving ? "Saving…" : photosBusy ? "Uploading photos…" : product ? "Save changes" : "Add product"}
        </Button>
        <Button type="button" variant="outline" onClick={handleCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
