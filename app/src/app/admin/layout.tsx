import Link from "next/link";
import type { ReactNode } from "react";
import { requireUser } from "@/server/session";
import { SignOutButton } from "@/components/sign-out-button";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requireUser(["superadmin"]);
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b border-border bg-card">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4">
          <Link href="/admin" className="min-w-0 flex-1 truncate text-base font-semibold">
            SanBong · Quản trị
          </Link>
          <Link
            href="/admin/password"
            className="flex h-10 items-center rounded-md px-2 text-sm text-muted-foreground hover:text-foreground"
          >
            Đổi mật khẩu
          </Link>
          <SignOutButton />
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-4">{children}</main>
    </div>
  );
}
