import Link from "next/link";
import type { ReactNode } from "react";
import { Settings } from "lucide-react";
import { requireUser } from "@/server/session";
import { getTenant } from "@/server/dashboard";
import { SignOutButton } from "@/components/sign-out-button";
import { PushToggle } from "@/components/push-toggle";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const s = await requireUser(["owner", "staff"]);
  const tenant = await getTenant(s.tenantId!);
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b border-border bg-card">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4">
          <Link href="/" className="min-w-0 flex-1 truncate text-base font-semibold">
            {tenant?.name ?? "SanBong"}
          </Link>
          <Link
            href="/settings/venue"
            className="flex h-10 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:text-foreground"
          >
            <Settings className="size-4" />
            <span>Cài đặt</span>
          </Link>
          <SignOutButton />
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-4 pt-2 empty:hidden">
        <PushToggle vapidPublicKey={env.VAPID_PUBLIC_KEY ?? null} />
      </div>
      <main className="mx-auto max-w-6xl px-4 py-4">{children}</main>
    </div>
  );
}
