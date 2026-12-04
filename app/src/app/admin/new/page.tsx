import Link from "next/link";
import { env } from "@/lib/env";
import { requireUser } from "@/server/session";
import { NewTenantForm } from "./new-tenant-form";

export default async function NewTenantPage() {
  await requireUser(["superadmin"]);
  return (
    <div className="max-w-xl space-y-4">
      <Link href="/admin" className="text-sm text-muted-foreground hover:text-foreground">
        ← Danh sách
      </Link>
      <h1 className="text-lg font-semibold">Tạo chủ sân mới</h1>
      <NewTenantForm rootDomain={env.ROOT_DOMAIN} />
    </div>
  );
}
