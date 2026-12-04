import { listVenues } from "@/server/venues";

/** Resolves the `?venue=` choice for settings pages; `new` (or no venues) means "create". */
export async function pickVenue(tenantId: string, param: string | undefined) {
  const venues = await listVenues(tenantId);
  if (param === "new") return { venues, venue: null };
  return { venues, venue: venues.find((v) => v.id === param) ?? venues[0] ?? null };
}
