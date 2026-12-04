"use client";

import { LogOut } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { unsubscribePush } from "@/app/(dash)/push/actions";

/**
 * Best effort: drop this device's push subscription (server row and browser subscription)
 * so a shared counter device stops receiving customer details after sign-out.
 */
async function dropPushSubscription() {
  try {
    if (!("serviceWorker" in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await unsubscribePush(sub.endpoint).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  } catch {
    // never block sign-out
  }
}

export function SignOutButton() {
  return (
    <button
      onClick={async () => {
        await dropPushSubscription();
        await authClient.signOut();
        window.location.assign("/login");
      }}
      className="flex h-10 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:text-foreground"
    >
      <LogOut className="size-4" />
      <span className="hidden sm:inline">Đăng xuất</span>
      <span className="sr-only sm:hidden">Đăng xuất</span>
    </button>
  );
}
