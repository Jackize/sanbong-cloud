import type { ReactNode } from "react";
import { requireUser } from "@/server/session";
import { SettingsNav } from "@/components/settings-nav";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const s = await requireUser(["owner", "staff"]);
  const items = [
    { href: "/settings/venue", label: "Cơ sở" },
    { href: "/settings/courts", label: "Sân" },
    { href: "/settings/prices", label: "Bảng giá" },
    { href: "/settings/branding", label: "Thương hiệu" },
    ...(s.role === "owner"
      ? [
          { href: "/settings/payment", label: "Thanh toán" },
          { href: "/settings/staff", label: "Nhân viên" },
        ]
      : []),
    { href: "/settings/password", label: "Mật khẩu" },
  ];
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Cài đặt</h1>
      <SettingsNav items={items} />
      <div className="max-w-2xl">{children}</div>
    </div>
  );
}
