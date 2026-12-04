import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSiteTenant, listSiteVenues } from "@/server/site";

export const dynamic = "force-dynamic";

export default async function SiteHome({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const tenant = await getSiteTenant(slug);
  if (!tenant) notFound();
  if (tenant.status === "suspended") return null; // the layout shows the notice
  const venues = await listSiteVenues(tenant.id);

  if (venues.length === 1) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(await searchParams)) {
      if (typeof v === "string") qs.set(k, v);
    }
    redirect(`/${venues[0].id}${qs.size ? `?${qs}` : ""}`);
  }

  return (
    <main>
      <h1 className="mb-4 text-xl font-semibold">Chọn cơ sở</h1>
      {venues.length === 0 ? (
        <p className="text-muted-foreground">Chưa có cơ sở nào nhận đặt sân.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {venues.map((v) => (
            <li key={v.id}>
              <Link
                href={`/${v.id}`}
                className="flex min-h-14 flex-col justify-center rounded-xl border border-border bg-card px-4 py-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span className="font-medium">{v.name}</span>
                {v.address ? <span className="text-sm text-muted-foreground">{v.address}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
