import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { E2E_DATABASE_URL, E2E_PORT } from "../../playwright.config";

const pool = new Pool({ connectionString: E2E_DATABASE_URL });
test.afterAll(() => pool.end());

/** Tomorrow's calendar date in +07:00 as YYYY-MM-DD. */
function tomorrowOpDate(): string {
  return new Date(Date.now() + 7 * 3600_000 + 24 * 3600_000).toISOString().slice(0, 10);
}

test("khách đặt sân 19:00 ngày mai, thanh toán cọc, slot biến mất", async ({ page, request }) => {
  const date = tomorrowOpDate();

  await page.goto("/");
  // single venue: the tenant page lands on the venue page
  await expect(page.getByRole("heading", { name: "Cơ sở Demo" })).toBeVisible();

  // `next dev` compiles on demand: let the page hydrate before interacting.
  await page.waitForLoadState("networkidle");

  await page.locator(`a[href*="date=${date}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`date=${date}`));
  await page.waitForLoadState("networkidle");
  const court = page.getByRole("group", { name: "Sân 5 A" });
  await court.getByRole("button", { name: /^19:00/ }).click();

  await page.getByLabel("Tên của bạn").fill("Nguyễn Văn A");
  await page.getByLabel("Số điện thoại").fill("0912345678");
  await expect(page.getByText("Chính sách hủy")).toBeVisible();
  await page.getByRole("button", { name: "Đặt sân" }).click();

  await expect(page).toHaveURL(/\/dat-san\/[\w-]+$/);
  await expect(page.getByRole("img", { name: "Mã QR thanh toán" })).toBeVisible();
  await expect(page.getByTestId("countdown")).toHaveText(/^\d{2}:\d{2}$/);

  const token = new URL(page.url()).pathname.split("/").pop()!;
  const { rows } = await pool.query(
    `select p.order_code, p.amount, b.tenant_id
       from payments p join bookings b on b.id = p.booking_id
      where b.lookup_token = $1`,
    [token],
  );
  expect(rows).toHaveLength(1);
  const res = await request.post(`http://demo.localhost:${E2E_PORT}/api/payos/webhook/${rows[0].tenant_id}`, {
    data: {
      signature: "valid",
      data: { orderCode: Number(rows[0].order_code), amount: rows[0].amount, code: "00" },
    },
  });
  expect(res.ok()).toBe(true);

  await expect(page.getByText("Đã đặt sân thành công")).toBeVisible({ timeout: 5_000 });

  await page.goto(`/?date=${date}`);
  await expect(page.getByRole("group", { name: "Sân 5 A" })).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Sân 5 A" }).getByRole("button", { name: /^19:00/ }),
  ).toHaveCount(0);
  // the other five-a-side court is still free at 19:00
  await expect(
    page.getByRole("group", { name: "Sân 5 B" }).getByRole("button", { name: /^19:00/ }),
  ).toHaveCount(1);
});
