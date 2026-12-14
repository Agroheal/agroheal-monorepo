import type { ReactNode } from "react";
import { CheckCircle2, Circle, Clock, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { MarketplaceProduct, MarketplaceStall } from "@shared";
import { getProductVisibility } from "./stallHelpers";

export type StallTab = "overview" | "products" | "orders" | "details" | "documents";

type StepState = "done" | "waiting" | "todo" | "problem";

interface Step {
  title: string;
  body: string;
  state: StepState;
  action?: { label: string; tab: StallTab };
}

const ICONS: Record<StepState, ReactNode> = {
  done: <CheckCircle2 className="h-5 w-5 text-emerald-600" />,
  waiting: <Clock className="h-5 w-5 text-amber-500" />,
  todo: <Circle className="h-5 w-5 text-gray-300" />,
  problem: <XCircle className="h-5 w-5 text-red-500" />,
};

const STATE_TEXT: Record<StepState, string> = {
  done: "Done",
  waiting: "Waiting for AgroHeal",
  todo: "Your turn",
  problem: "Needs attention",
};

export default function StallSetupGuide({
  stall,
  products,
  ordersToHandle,
  onGo,
}: {
  stall: MarketplaceStall;
  products: MarketplaceProduct[];
  ordersToHandle: number;
  onGo: (tab: StallTab) => void;
}) {
  const verified = stall.verification_status === "verified";
  const rejected = stall.verification_status === "rejected";
  const hasProduct = products.length > 0;
  const hasPhotoProduct = products.some((p) => (p.images?.length ?? 0) > 0);
  const anyApproved = products.some((p) => p.supplier_price != null);
  const anyPending = products.some((p) => p.price_status === "pending");
  const anyPriceRejected = products.some((p) => p.price_status === "rejected");
  const liveCount = products.filter((p) => getProductVisibility(p, stall).tone === "live").length;

  const steps: Step[] = [
    {
      title: "Open your stall",
      body: "You registered as a producer. You can update your details any time.",
      state: "done",
      action: { label: "Edit stall details", tab: "details" },
    },
    {
      title: "AgroHeal verifies your stall",
      body: verified
        ? "Your stall is verified."
        : rejected
          ? "Your stall was not verified. Check your details and documents, then contact AgroHeal support."
          : "AgroHeal is checking your stall. Uploading certificates helps this go faster.",
      state: verified ? "done" : rejected ? "problem" : "waiting",
      action: verified ? undefined : { label: "Upload documents", tab: "documents" },
    },
    {
      title: "Add your products with photos",
      body: hasProduct
        ? hasPhotoProduct
          ? `You have ${products.length} product${products.length === 1 ? "" : "s"}.`
          : "Add photos to your products. Buyers rarely order without one."
        : "Add what you sell: name, photos, the price you want, and how much you have.",
      state: hasPhotoProduct ? "done" : "todo",
      action: { label: hasProduct ? "Manage products" : "Add a product", tab: "products" },
    },
    {
      title: "AgroHeal approves your price",
      body: anyPriceRejected
        ? "A price was not approved. Open the product to see why and propose a new price."
        : anyApproved
          ? anyPending
            ? "Some prices are approved; others are still being reviewed."
            : "Your prices are approved."
          : hasProduct
            ? "AgroHeal is reviewing your price and will agree the final price with you."
            : "Happens after you add a product.",
      state: anyPriceRejected ? "problem" : anyApproved ? "done" : hasProduct ? "waiting" : "todo",
      action: anyPriceRejected ? { label: "See products", tab: "products" } : undefined,
    },
    {
      title: "Your products are live",
      body:
        liveCount > 0
          ? `${liveCount} product${liveCount === 1 ? " is" : "s are"} on sale. Each product shows what is still missing.`
          : "A product goes on sale when your stall is verified, its price is approved and its status is Active.",
      state: liveCount > 0 ? "done" : "todo",
      action: { label: "See products", tab: "products" },
    },
    {
      title: "Deliver orders to the NDC",
      body:
        ordersToHandle > 0
          ? `${ordersToHandle} order${ordersToHandle === 1 ? " needs" : "s need"} your action.`
          : "When a buyer pays the deposit, the order appears under Orders. Deliver it to the NDC (pickup centre) shown. You are paid into your AgroHeal wallet after the NDC accepts the goods and the buyer pays the balance.",
      state: ordersToHandle > 0 ? "todo" : "done",
      action: { label: "Open orders", tab: "orders" },
    },
  ];

  return (
    <Card className="rounded-2xl border-gray-200">
      <CardHeader>
        <CardTitle className="text-base">How selling works</CardTitle>
        <CardDescription>Follow these steps. Each one shows where you are.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="space-y-3">
          {steps.map((s, i) => (
            <li
              key={s.title}
              className="flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-3 sm:flex-row sm:items-center"
            >
              <div className="flex flex-1 items-start gap-3">
                <div className="mt-0.5">{ICONS[s.state]}</div>
                <div>
                  <p className="text-sm font-semibold text-gray-900">
                    {i + 1}. {s.title}{" "}
                    <span className="ml-1 text-xs font-normal text-gray-500">· {STATE_TEXT[s.state]}</span>
                  </p>
                  <p className="text-sm text-gray-600">{s.body}</p>
                </div>
              </div>
              {s.action && (
                <Button size="sm" variant="outline" onClick={() => onGo(s.action!.tab)}>
                  {s.action.label}
                </Button>
              )}
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
