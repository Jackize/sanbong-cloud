import { beforeEach, describe, expect, it, vi } from "vitest";

// Pages must enforce the role themselves: layouts can be skipped in partial RSC renders.
const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  listTenants: vi.fn(),
}));
vi.mock("@/server/session", async () => {
  const actual = await vi.importActual<typeof import("@/server/session")>("@/server/session");
  return { ...actual, requireUser: mocks.requireUser };
});
vi.mock("@/server/tenants", async () => {
  const actual = await vi.importActual<typeof import("@/server/tenants")>("@/server/tenants");
  return { ...actual, listTenantsWithMonthlyCounts: mocks.listTenants };
});

import AdminPage from "@/app/admin/page";
import NewTenantPage from "@/app/admin/new/page";
import AdminPasswordPage from "@/app/admin/password/page";

beforeEach(() => {
  mocks.requireUser.mockReset();
  mocks.listTenants.mockReset();
  mocks.listTenants.mockResolvedValue([]);
});

describe("admin pages", () => {
  it.each([
    ["/admin", AdminPage],
    ["/admin/new", NewTenantPage],
    ["/admin/password", AdminPasswordPage],
  ])("%s requires a superadmin before rendering", async (_path, Page) => {
    mocks.requireUser.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(Page()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.requireUser).toHaveBeenCalledWith(["superadmin"]);
    expect(mocks.listTenants).not.toHaveBeenCalled();
  });

  it("/admin renders for a superadmin", async () => {
    mocks.requireUser.mockResolvedValue({ userId: "u", tenantId: null, role: "superadmin" });
    await expect(AdminPage()).resolves.toBeTruthy();
    expect(mocks.listTenants).toHaveBeenCalledTimes(1);
  });
});
