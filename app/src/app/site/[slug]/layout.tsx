import type { CSSProperties, ReactNode } from "react";
import { notFound } from "next/navigation";
import { getSiteTenant } from "@/server/site";

const HEX = /^#[0-9a-f]{6}$/i;

/** Readable text color on top of the brand color. */
function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return lum > 0.4 ? "#04140f" : "#f0f4f8";
}

export default async function SiteLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const tenant = await getSiteTenant(slug);
  if (!tenant) notFound();

  if (tenant.status === "suspended") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 px-4 text-center">
        <h1 className="text-xl font-semibold">{tenant.name}</h1>
        <p className="text-muted-foreground">Sân này tạm ngưng nhận đặt online</p>
      </main>
    );
  }

  const brand = HEX.test(tenant.brandColor) ? tenant.brandColor : "#34d399";
  const style = {
    "--primary": brand,
    "--primary-foreground": inkOn(brand),
    "--ring": brand,
    "--accent": brand,
  } as CSSProperties;

  return (
    <div style={style} className="min-h-dvh">
      <header className="border-b border-border bg-card">
        {tenant.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={tenant.coverUrl} alt="" className="h-28 w-full object-cover sm:h-40" />
        ) : null}
        <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3">
          {tenant.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={tenant.logoUrl} alt="" className="size-10 rounded-lg object-cover" />
          ) : (
            <span
              aria-hidden
              className="flex size-10 items-center justify-center rounded-lg bg-primary text-lg font-bold text-primary-foreground"
            >
              {tenant.name.slice(0, 1).toUpperCase()}
            </span>
          )}
          <span className="text-lg font-semibold">{tenant.name}</span>
        </div>
      </header>
      <div className="mx-auto max-w-2xl px-4 py-5">{children}</div>
    </div>
  );
}
