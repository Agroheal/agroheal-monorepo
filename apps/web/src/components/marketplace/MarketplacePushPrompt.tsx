import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { showToast } from "@/components/ui/ToastComponent";
import { supabase } from "@/lib/supabaseClient";

const DISMISSED_KEY_PREFIX = "agroheal-marketplace-push-dismissed:";
const DISMISS_FOR_MS = 7 * 24 * 60 * 60 * 1000;

function decodeApplicationServerKey(value: string): ArrayBuffer {
  const padded = value + "=".repeat((4 - (value.length % 4)) % 4);
  const decoded = window.atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  const buffer = new ArrayBuffer(decoded.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < decoded.length; index += 1) {
    bytes[index] = decoded.charCodeAt(index);
  }
  return buffer;
}

function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

async function registerSubscription(userId: string, subscription: PushSubscription) {
  const keys = subscription.toJSON().keys;
  if (!keys?.p256dh || !keys.auth) {
    throw new Error("The browser did not provide the push subscription keys.");
  }

  const { error } = await supabase.rpc("marketplace_register_push_subscription", {
    p_endpoint: subscription.endpoint,
    p_p256dh: keys.p256dh,
    p_auth: keys.auth,
  });
  if (error) throw error;
}

export function MarketplacePushPrompt({ userId }: { userId?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const vapidPublicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;

  useEffect(() => {
    if (!userId || !vapidPublicKey || !isPushSupported()) return;

    let active = true;
    const preparePrompt = async () => {
      const registration = await navigator.serviceWorker.ready;
      if (!active) return;
      let subscription = await registration.pushManager.getSubscription();
      if (!active) return;

      if (Notification.permission === "granted") {
        subscription ??= await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeApplicationServerKey(vapidPublicKey),
        });
        if (!active) return;
        await registerSubscription(userId, subscription);
        return;
      }

      if (Notification.permission !== "default") return;
      const dismissedAt = Number(localStorage.getItem(`${DISMISSED_KEY_PREFIX}${userId}`));
      if (dismissedAt && Date.now() - dismissedAt < DISMISS_FOR_MS) return;
      if (active) setOpen(true);
    };

    void preparePrompt().catch((error) => {
      console.error("[MarketplacePushPrompt] Could not prepare push notifications:", error);
    });

    return () => {
      active = false;
    };
  }, [userId, vapidPublicKey]);

  const dismiss = () => {
    if (userId) {
      localStorage.setItem(`${DISMISSED_KEY_PREFIX}${userId}`, String(Date.now()));
    }
    setOpen(false);
  };

  const enableNotifications = async () => {
    if (!userId || !vapidPublicKey) return;
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        dismiss();
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeApplicationServerKey(vapidPublicKey),
        }));
      await registerSubscription(userId, subscription);

      localStorage.removeItem(`${DISMISSED_KEY_PREFIX}${userId}`);
      setOpen(false);
      showToast({
        title: "Marketplace notifications enabled",
        description: "You’ll get a notification when there’s an update to one of your orders.",
        variant: "success",
      });
    } catch (error) {
      console.error("[MarketplacePushPrompt] Could not enable push notifications:", error);
      showToast({
        title: "Could not enable notifications",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && dismiss()}>
      <DialogContent>
        <DialogHeader>
          <div className="mb-1 flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <BellRing className="h-5 w-5" />
          </div>
          <DialogTitle>Marketplace notifications</DialogTitle>
          <DialogDescription>
            Get a notification when there’s an update to one of your marketplace orders.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={dismiss} disabled={busy}>
            Not now
          </Button>
          <Button
            type="button"
            className="bg-emerald-700 hover:bg-emerald-800"
            onClick={() => void enableNotifications()}
            disabled={busy}
          >
            {busy ? "Setting up…" : "Enable notifications"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
