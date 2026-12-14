// Opens the Flutterwave popup for a marketplace payment and resolves with the
// Flutterwave transaction id once the buyer has paid. The payment is only
// trusted after the marketplace-verify-payment Edge Function has checked it.
import { FLUTTERWAVE_KEYS } from "@/config/Index";

async function ensureFlutterwaveScript(): Promise<boolean> {
  if (typeof window !== "undefined" && (window as any).FlutterwaveCheckout) {
    return true;
  }
  return new Promise((resolve) => {
    let script = document.getElementById("flutterwave-script") as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement("script");
      script.id = "flutterwave-script";
      script.src = "https://checkout.flutterwave.com/v3.js";
      script.async = true;
      document.body.appendChild(script);
    }
    let done = false;
    const finish = (ok: boolean) => {
      if (!done) {
        done = true;
        resolve(ok);
      }
    };
    script.addEventListener("load", () => finish(true));
    script.addEventListener("error", () => finish(false));
    const interval = setInterval(() => {
      if ((window as any).FlutterwaveCheckout) {
        clearInterval(interval);
        finish(true);
      }
    }, 100);
    setTimeout(() => {
      clearInterval(interval);
      finish(Boolean((window as any).FlutterwaveCheckout));
    }, 6000);
  });
}

export type FlutterwaveOutcome =
  | { status: "paid"; transactionId: string }
  | { status: "closed" }
  | { status: "failed" };

export async function payWithFlutterwave(params: {
  txRef: string;
  amount: number;
  title: string;
  description: string;
  customer: { email: string; phone?: string | null; name?: string | null };
}): Promise<FlutterwaveOutcome> {
  const loaded = await ensureFlutterwaveScript();
  if (!loaded || !(window as any).FlutterwaveCheckout) {
    throw new Error("Payment window failed to load. Check your connection and try again.");
  }

  const publicKey =
    (typeof FLUTTERWAVE_KEYS === "string" && FLUTTERWAVE_KEYS) ||
    import.meta.env.VITE_FLUTTERWAVE_PUBLIC_KEY ||
    "";

  return new Promise<FlutterwaveOutcome>((resolve) => {
    let settled = false;
    const settle = (outcome: FlutterwaveOutcome) => {
      if (!settled) {
        settled = true;
        resolve(outcome);
      }
    };

    (window as any).FlutterwaveCheckout({
      public_key: publicKey,
      tx_ref: params.txRef,
      amount: params.amount,
      currency: "NGN",
      payment_options: "card, banktransfer, ussd",
      customer: {
        email: params.customer.email,
        phone_number: params.customer.phone ?? "",
        name: params.customer.name ?? "",
      },
      customizations: { title: params.title, description: params.description },
      onclose: () => settle({ status: "closed" }),
      callback: (response: any) => {
        const ok = response?.status === "successful" || response?.status === "completed";
        const txId = response?.transaction_id ?? response?.id;
        settle(ok && txId ? { status: "paid", transactionId: String(txId) } : { status: "failed" });
      },
    });
  });
}
