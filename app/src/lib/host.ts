import { isValidSlug } from "@/lib/slug";

export type HostKind =
  | { kind: "root" }
  | { kind: "app" }
  | { kind: "tenant"; slug: string }
  | { kind: "unknown" };


/** Classifies a Host header against the root domain (which may include a port, e.g. `localhost:3000`). */
export function parseHost(host: string, rootDomain: string): HostKind {
  const h = host.trim().toLowerCase();
  const root = rootDomain.trim().toLowerCase();
  // A default port on the request host is equivalent to none.
  const normalize = (v: string) => v.replace(/:(80|443)$/, "");
  const hostN = root.includes(":") ? h : normalize(h);
  if (hostN === root) return { kind: "root" };
  const suffix = `.${root}`;
  if (!hostN.endsWith(suffix)) return { kind: "unknown" };
  const label = hostN.slice(0, -suffix.length);
  if (label === "app") return { kind: "app" };
  if (!isValidSlug(label)) return { kind: "unknown" };
  return { kind: "tenant", slug: label };
}
