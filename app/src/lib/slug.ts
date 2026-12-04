export const RESERVED_SLUGS = ["app", "www", "api", "admin", "mail", "static"] as const;

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/;

/** Edge-safe (no DB imports): shared by the host parser, middleware and tenant creation. */
export function isValidSlug(s: string): boolean {
  return SLUG_RE.test(s) && !(RESERVED_SLUGS as readonly string[]).includes(s);
}
