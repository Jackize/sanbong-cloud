/** Normalizes a Vietnamese mobile number to `0xxxxxxxxx`, or null if invalid. */
export function normalizeVnPhone(input: string): string | null {
  let s = input.replace(/[\s.]/g, "");
  if (s.startsWith("+84")) s = "0" + s.slice(3);
  else if (s.startsWith("84") && s.length === 11) s = "0" + s.slice(2);
  return /^0\d{9}$/.test(s) ? s : null;
}

/** `0912345678` → `09******78`; keeps the shape for anything shorter. */
export function maskPhone(phone: string): string {
  if (phone.length <= 4) return "*".repeat(phone.length);
  return `${phone.slice(0, 2)}******${phone.slice(-2)}`;
}
