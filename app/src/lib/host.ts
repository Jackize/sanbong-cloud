export type HostKind =
  | { kind: "root" }
  | { kind: "app" }
  | { kind: "tenant"; slug: string }
  | { kind: "unknown" };

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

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
  if (!LABEL.test(label)) return { kind: "unknown" };
  if (label === "app") return { kind: "app" };
  if (label === "www") return { kind: "unknown" };
  return { kind: "tenant", slug: label };
}
