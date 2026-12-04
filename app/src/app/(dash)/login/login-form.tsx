"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function LoginForm({ suspended }: { suspended: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const f = new FormData(e.currentTarget);
    const { data, error } = await authClient.signIn.email({
      email: String(f.get("email")),
      password: String(f.get("password")),
    });
    if (error || !data) {
      setBusy(false);
      setError("Email hoặc mật khẩu không đúng");
      return;
    }
    const role = (data.user as { role?: string | null }).role;
    window.location.assign(role === "superadmin" ? "/admin" : "/");
  }

  const input = "w-full rounded-md border bg-transparent px-3 py-2 text-sm";
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={onSubmit} className="w-full max-w-sm space-y-4">
        <h1 className="text-2xl font-semibold">Đăng nhập</h1>
        {suspended && <p role="alert" className="text-sm text-red-500">Tài khoản đang tạm ngưng</p>}
        <label className="block space-y-1 text-sm">
          <span>Email</span>
          <input name="email" type="email" required autoComplete="email" className={input} />
        </label>
        <label className="block space-y-1 text-sm">
          <span>Mật khẩu</span>
          <input name="password" type="password" required autoComplete="current-password" className={input} />
        </label>
        {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
        <Button type="submit" disabled={busy} className="w-full">Đăng nhập</Button>
      </form>
    </main>
  );
}
