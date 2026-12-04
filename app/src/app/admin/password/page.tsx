import Link from "next/link";
import { requireUser } from "@/server/session";
import { ChangePasswordForm } from "@/components/change-password-form";

export default async function AdminPasswordPage() {
  await requireUser(["superadmin"]);
  return (
    <div className="space-y-4">
      <Link href="/admin" className="text-sm text-muted-foreground hover:text-foreground">
        ← Danh sách
      </Link>
      <h1 className="text-lg font-semibold">Đổi mật khẩu</h1>
      <ChangePasswordForm />
    </div>
  );
}
