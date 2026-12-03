import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { auth } from "@/server/auth";
import { db } from "@/server/db/client";
import { session } from "@/server/db/schema";
import { createStaffUser, createSuperadmin, createTenantWithOwner } from "@/server/tenants";
import { resetDb } from "../helpers/db";

// The "Đổi mật khẩu" form calls better-auth's changePassword (POST /api/auth/change-password).
async function signIn(email: string, password: string) {
  const { headers, response } = await auth.api.signInEmail({ body: { email, password }, returnHeaders: true });
  // Send back the signed session cookie exactly as the browser would.
  const cookie = (headers.get("set-cookie") ?? "").split(";")[0];
  return { token: response.token, userId: response.user.id, headers: new Headers({ cookie }) };
}

beforeEach(resetDb);

describe("change password", () => {
  it.each(["owner", "staff", "superadmin"] as const)(
    "%s can change their password; old password stops working and other sessions are revoked",
    async (role) => {
      const email = `${role}@abc.vn`;
      const oldPw = "matkhau-cu-123";
      const newPw = "matkhau-moi-456";
      if (role === "superadmin") {
        await createSuperadmin(email, oldPw);
      } else {
        const { tenantId } = await createTenantWithOwner({
          slug: "sanabc", name: "Sân ABC", phone: "0900000000",
          ownerEmail: role === "owner" ? email : "chu@abc.vn", ownerName: "Chủ", ownerPassword: oldPw,
        });
        if (role === "staff") await createStaffUser(tenantId, { email, name: "NV", password: oldPw });
      }
      const other = await signIn(email, oldPw);
      const current = await signIn(email, oldPw);

      await auth.api.changePassword({
        body: { currentPassword: oldPw, newPassword: newPw, revokeOtherSessions: true },
        headers: current.headers,
      });

      await expect(signIn(email, oldPw)).rejects.toThrow();
      expect((await signIn(email, newPw)).userId).toBe(current.userId);
      const tokens = (await db.select().from(session).where(eq(session.userId, current.userId))).map((s) => s.token);
      expect(tokens).not.toContain(other.token);
    },
  );

  it("rejects a wrong current password and a new password outside 8–128", async () => {
    await createSuperadmin("sa@abc.vn", "matkhau-cu-123");
    const { headers } = await signIn("sa@abc.vn", "matkhau-cu-123");
    await expect(
      auth.api.changePassword({ body: { currentPassword: "sai-mat-khau", newPassword: "matkhau-moi-456" }, headers }),
    ).rejects.toThrow();
    await expect(
      auth.api.changePassword({ body: { currentPassword: "matkhau-cu-123", newPassword: "ngan" }, headers }),
    ).rejects.toThrow();
    await expect(
      auth.api.changePassword({ body: { currentPassword: "matkhau-cu-123", newPassword: "x".repeat(129) }, headers }),
    ).rejects.toThrow();
    expect((await signIn("sa@abc.vn", "matkhau-cu-123")).token).toBeTruthy();
  });
});
