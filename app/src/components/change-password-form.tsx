"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field, inputCls } from "@/components/fields";
import { authClient } from "@/lib/auth-client";

/** Changes the signed-in user's password via better-auth and signs out every other device. */
export function ChangePasswordForm() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const currentPassword = String(fd.get("currentPassword") ?? "");
    const newPassword = String(fd.get("newPassword") ?? "");
    const confirm = String(fd.get("confirmPassword") ?? "");
    setMsg(null);
    if (newPassword.length < 8 || newPassword.length > 128) {
      return setMsg({ ok: false, text: "Mật khẩu mới phải từ 8 đến 128 ký tự" });
    }
    if (newPassword !== confirm) return setMsg({ ok: false, text: "Mật khẩu nhập lại không khớp" });
    start(async () => {
      try {
        const { error } = await authClient.changePassword({
          currentPassword,
          newPassword,
          revokeOtherSessions: true,
        });
        if (!error) {
          form.reset();
          setMsg({ ok: true, text: "Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất." });
        } else if (error.code === "INVALID_PASSWORD") {
          setMsg({ ok: false, text: "Mật khẩu hiện tại không đúng" });
        } else if (error.code === "PASSWORD_TOO_SHORT" || error.code === "PASSWORD_TOO_LONG") {
          setMsg({ ok: false, text: "Mật khẩu mới phải từ 8 đến 128 ký tự" });
        } else {
          setMsg({ ok: false, text: "Không đổi được mật khẩu, vui lòng thử lại" });
        }
      } catch {
        setMsg({ ok: false, text: "Không đổi được mật khẩu, vui lòng thử lại" });
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className="max-w-md space-y-3">
      <Field label="Mật khẩu hiện tại">
        <input name="currentPassword" type="password" required maxLength={128} autoComplete="current-password" className={inputCls} />
      </Field>
      <Field label="Mật khẩu mới (8–128 ký tự)">
        <input name="newPassword" type="password" required minLength={8} maxLength={128} autoComplete="new-password" className={inputCls} />
      </Field>
      <Field label="Nhập lại mật khẩu mới">
        <input name="confirmPassword" type="password" required minLength={8} maxLength={128} autoComplete="new-password" className={inputCls} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending} className="h-10 px-4">
          {pending ? "Đang lưu…" : "Đổi mật khẩu"}
        </Button>
        {msg ? (
          <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-primary" : "text-sm text-destructive"}>
            {msg.text}
          </p>
        ) : null}
      </div>
    </form>
  );
}
