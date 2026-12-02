# SanBong Cloud MVP (lịch sân + trang đặt sân) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Một app Next.js multi-tenant: chủ sân quản lý lịch sân, khách tự đặt sân trên trang riêng của từng sân và trả cọc VietQR qua payOS, database không bao giờ cho đặt trùng giờ.

**Architecture:** Một app Next.js (App Router) trong thư mục `app/` của repo, phục vụ 3 host: `<slug>.sanbong.cloud` (trang đặt), `app.sanbong.cloud` (trang quản lý PWA + `/admin`). Middleware đọc host rồi rewrite sang route group tương ứng. PostgreSQL giữ mọi ràng buộc nghiệp vụ quan trọng (exclusion constraint chống trùng giờ). Logic nghiệp vụ nằm trong `src/server/*` (thuần TypeScript, test được không cần Next), UI chỉ gọi các hàm đó qua server actions / route handlers.

**Tech Stack:** Next.js 15 + React 19 + TypeScript, PostgreSQL 16 (`btree_gist`), Drizzle ORM + drizzle-kit, better-auth (email + mật khẩu), Tailwind CSS 4 + shadcn/ui, `@payos/node`, `web-push`, Resend (email), Vitest (unit + integration với Postgres thật), Playwright (1 luồng e2e), Docker Compose + Traefik.

**Spec:** `docs/superpowers/specs/2026-12-02-sanbong-mvp-booking-design.md`

## Global Constraints

- Giao diện tiếng Việt. Tiền là VND, kiểu số nguyên (`integer`), không có số lẻ.
- Múi giờ cố định `Asia/Ho_Chi_Minh` = UTC+07:00 (không có DST). Lưu `timestamptz`, mọi tính toán "ngày hoạt động" theo +07:00.
- Giữ chỗ (`HOLD`) đúng **10 phút**.
- Giờ bắt đầu theo bước **30 phút**. Độ dài cho phép mặc định `[60, 90, 120]` phút, chủ sân chọn tập con.
- Khoảng thời gian là nửa mở `[start, end)`: 18:00–19:00 và 19:00–20:00 **không** trùng.
- Chỉ `HOLD` và `CONFIRMED` chiếm giờ.
- Đơn khách đặt online **luôn** phải cọc. Đơn do chủ sân/nhân viên tạo vào thẳng `CONFIRMED`, không cọc. Không có tính năng miễn cọc.
- Tiền cọc vào thẳng tài khoản payOS của chủ sân. SanBong không cầm tiền.
- Khách không cần tài khoản, không OTP: chỉ tên + SĐT.
- Chủ sân đăng nhập email + mật khẩu. Vai trò: `owner`, `staff`, `superadmin`. `staff` không xem/sửa cài đặt thanh toán và tài khoản.
- Không có: ghép sân, khách cố định/đơn lặp, quản lý nhân viên/ca, báo cáo chi tiết, app native, hoàn tiền tự động, Zalo/SMS, tên miền riêng.
- Màu thương hiệu (từ `styles.css`): canvas `#060d18`, surface `#0f1d32`, ink `#f0f4f8`, ink-soft `#8fa3b8`, accent `#34d399`, accent-ink `#04140f`. Font `Be Vietnam Pro`.
- Slug dành riêng, không cho tenant dùng: `app`, `www`, `api`, `admin`, `mail`, `static`.
- Landing page và `api/` (form liên hệ) giữ nguyên, không sửa.

## Review Focus

1. **Một SĐT/IP giữ chỗ hàng loạt giờ vàng rồi không trả tiền** → mỗi SĐT tối đa 2 `HOLD` còn hạn trên một tenant; lần thứ 3 bị từ chối với thông báo rõ. (Test ở Task 4.)
2. **Webhook payOS báo số tiền thấp hơn tiền cọc, hoặc orderCode không tồn tại** → số tiền thiếu: đơn sang `NEEDS_ATTENTION` lý do `amount_mismatch`; orderCode lạ: trả 200 và bỏ qua, không lỗi 500 (payOS sẽ retry vô hạn nếu lỗi). (Test ở Task 6.)
3. **Giờ mở cửa qua nửa đêm (06:00–01:00)** → ngày hoạt động thứ Bảy hiện cả slot 00:00–00:30 sáng Chủ nhật, và đơn 23:30–00:30 được đặt bình thường. (Test ở Task 3.)
4. **Chủ sân sửa giờ một đơn chồng lên đơn khác** → báo "Giờ này đã có đơn", không lỗi 500, đơn cũ giữ nguyên. (Test ở Task 4.)
5. **Một khoảng giờ không có quy tắc giá nào** → slot đó không hiện là đặt được (không bao giờ báo giá 0 ₫). (Test ở Task 3.)

---

## File Structure

```
app/
  package.json, tsconfig.json, next.config.ts, drizzle.config.ts, vitest.config.ts, playwright.config.ts
  Dockerfile, .env.example
  drizzle/                         # migrations sinh bởi drizzle-kit + 0001_booking_exclusion.sql viết tay
  src/
    middleware.ts                  # host → rewrite
    instrumentation.ts             # setInterval sweepExpiredHolds
    lib/
      env.ts                       # đọc + validate biến môi trường (zod)
      host.ts                      # parseHost
      time.ts                      # +07:00, ngày hoạt động
      phone.ts                     # chuẩn hóa SĐT VN
      money.ts                     # formatVnd
      crypto.ts                    # AES-256-GCM cho khóa payOS
    server/
      db/schema.ts, db/client.ts
      auth.ts                      # better-auth instance
      session.ts                   # requireUser
      tenants.ts                   # tenant CRUD (superadmin), getTenantBySlug
      venues.ts                    # venue, court, price rule CRUD
      pricing.ts                   # quotePrice, computeDeposit
      availability.ts              # listSlots
      bookings.ts                  # createHold, createManualBooking, updateBooking, transitions, sweep
      payments/gateway.ts          # interface PaymentGateway + PayOSGateway
      payments/service.ts          # startOnlineBooking, handlePayosWebhook, savePaymentConfig
      notify.ts                    # notifyOwner (web push + email)
    app/
      site/[slug]/...              # trang đặt sân (public)
      (dash)/...                   # trang quản lý (app host)
      admin/...                    # superadmin
      api/payos/webhook/[tenantId]/route.ts
      api/public/bookings/[token]/route.ts
      api/auth/[...all]/route.ts
    components/                    # UI dùng chung (calendar grid, slot grid…)
  tests/
    helpers/db.ts                  # resetDb, seed factories
    unit/*.test.ts
    integration/*.test.ts
    e2e/booking.spec.ts
docker-compose.yml                 # thêm service app, db, db-backup
docs/deploy/traefik-cloudflare.md
```

---

### Task 1: Khung dự án, database và bộ test

**Files:**
- Create: `app/package.json`, `app/tsconfig.json`, `app/next.config.ts` (`output: "standalone"`), `app/drizzle.config.ts`, `app/vitest.config.ts`, `app/.env.example`, `app/docker-compose.dev.yml`, `app/src/lib/env.ts`, `app/src/server/db/client.ts`, `app/tests/helpers/db.ts`, `app/tests/integration/db.test.ts`
- Modify: `.gitignore` (thêm `app/node_modules`, `app/.next`, `app/.env`)

**Interfaces:**
- Produces:
  - `env` từ `src/lib/env.ts`: `{ DATABASE_URL, ROOT_DOMAIN, APP_URL, BETTER_AUTH_SECRET, PAYOS_CONFIG_KEY (32 byte base64), RESEND_API_KEY, MAIL_FROM, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT }`. Dev: `ROOT_DOMAIN=localhost:3000`, `APP_URL=http://app.localhost:3000`.
  - `db` (Drizzle, `node-postgres`) từ `src/server/db/client.ts`.
  - `resetDb(): Promise<void>` (TRUNCATE mọi bảng app, RESTART IDENTITY CASCADE) trong `tests/helpers/db.ts`.
  - Scripts: `dev`, `build`, `start`, `test` (vitest run), `test:e2e`, `db:generate`, `db:migrate`.
- `docker-compose.dev.yml`: `postgres:16` cổng 5432, DB `sanbong` và `sanbong_test`.
- Vitest integration chạy tuần tự (`fileParallelism: false`) với `DATABASE_URL` trỏ `sanbong_test`, `globalSetup` chạy migrate.

- [ ] **Step 1:** `npx create-next-app@latest app --ts --tailwind --app --src-dir --eslint --use-npm`, thêm drizzle-orm, drizzle-kit, pg, zod, vitest; khởi tạo shadcn/ui với màu ở Global Constraints làm CSS variables và font Be Vietnam Pro qua `next/font/google` (subset `vietnamese`).
- [ ] **Step 2: Viết test `db.test.ts`**: `it("connects and has btree_gist", ...)` → `select extname from pg_extension where extname='btree_gist'` trả 1 dòng.
- [ ] **Step 3:** Chạy `docker compose -f app/docker-compose.dev.yml up -d && cd app && npm test` → FAIL (chưa có extension/migration).
- [ ] **Step 4:** Tạo migration đầu `drizzle/0000_init.sql` với `CREATE EXTENSION IF NOT EXISTS btree_gist;`, globalSetup chạy migrate.
- [ ] **Step 5:** `npm test` → PASS. `npm run build` → thành công.
- [ ] **Step 6: Commit** `chore(app): scaffold Next.js app, Postgres and test harness`

---

### Task 2: Schema và ràng buộc chống trùng giờ

**Files:**
- Create: `app/src/server/db/schema.ts`, `app/drizzle/0001_booking_exclusion.sql` (viết tay), `app/tests/helpers/factories.ts`, `app/tests/integration/schema.test.ts`

**Interfaces:**
- Produces bảng (tên cột snake_case trong DB, camelCase trong Drizzle), tất cả `id uuid default gen_random_uuid()`:
  - `tenants`: `slug text unique not null`, `name`, `phone`, `logoUrl`, `coverUrl`, `brandColor text default '#34d399'`, `plan text default 'trial'`, `status` enum `tenant_status('trial','active','suspended')`, `planExpiresAt timestamptz null`, `createdAt`.
  - better-auth tables (`user`, `session`, `account`, `verification`) theo schema better-auth sinh ra; `user` thêm `tenantId uuid null references tenants`, `role` enum `user_role('owner','staff','superadmin')`.
  - `venues`: `tenantId`, `name`, `address`, `phone`, `cancellationPolicy text`, `openingHours jsonb` kiểu `OpeningHours`, `allowedDurations integer[] default '{60,90,120}'`, `sortOrder`.
  - `courts`: `tenantId`, `venueId`, `name`, `courtType` enum `court_type('five','seven','eleven')`, `sport` enum `sport('football')`, `active bool default true`, `sortOrder`.
  - `priceRules`: `tenantId`, `venueId`, `courtType court_type null`, `courtId uuid null`, `daysOfWeek integer[]` (0=CN…6=T7), `startMinute int`, `endMinute int` (0–1440, `endMinute > startMinute`), `pricePerHour int > 0`.
  - `bookings`: `tenantId`, `courtId`, `period tstzrange not null`, `customerName`, `customerPhone`, `totalPrice int`, `depositAmount int default 0`, `source` enum `booking_source('online','phone','walk_in','block')`, `status` enum `booking_status('HOLD','CONFIRMED','COMPLETED','NO_SHOW','CANCELLED','EXPIRED','NEEDS_ATTENTION')`, `attentionReason text null` (`'late_payment_slot_taken' | 'amount_mismatch'`), `holdExpiresAt timestamptz null`, `lookupToken text unique not null`, `note text`, `createdByUserId text null`, `createdAt`, `updatedAt`.
  - `payments`: `tenantId`, `bookingId`, `orderCode bigint unique default nextval('payment_order_code_seq')`, `amount int`, `status` enum `payment_status('PENDING','PAID','CANCELLED')`, `checkoutUrl`, `qrCode text`, `rawWebhook jsonb`, `paidAt`.
  - `tenantPaymentConfigs`: `tenantId pk`, `payosClientIdEnc`, `payosApiKeyEnc`, `payosChecksumKeyEnc` (text), `depositType` enum `deposit_type('percent','fixed')`, `depositValue int`.
  - `pushSubscriptions`: `userId`, `tenantId`, `endpoint text unique`, `p256dh`, `auth`.
  - Type exports từ `schema.ts`: `Tenant`, `Venue`, `Court`, `PriceRule`, `Booking`, `Payment` (= `typeof <table>.$inferSelect`), `CourtType`, `Role`, `BookingStatus`.
  - `type OpeningHours = Record<'0'|'1'|'2'|'3'|'4'|'5'|'6', { open: string; close: string } | null>` (chuỗi `"HH:mm"`, `close <= open` nghĩa là qua nửa đêm) export từ `schema.ts`.
- `0001_booking_exclusion.sql`:
  ```sql
  ALTER TABLE bookings ADD CONSTRAINT bookings_no_overlap
    EXCLUDE USING gist (court_id WITH =, period WITH &&)
    WHERE (status IN ('HOLD','CONFIRMED'));
  ALTER TABLE bookings ADD CONSTRAINT bookings_period_bounds CHECK (lower_inc(period) AND NOT upper_inc(period));
  CREATE SEQUENCE IF NOT EXISTS payment_order_code_seq START 100000;
  ```
- Factories: `makeTenant(overrides?)`, `makeVenue(tenantId, overrides?)`, `makeCourt(tenantId, venueId, overrides?)`, `insertBooking(partial)` trả về hàng đã insert.

- [ ] **Step 1: Viết test `schema.test.ts`** (dùng factories, insert thẳng SQL):
  - `rejects overlapping active bookings on same court` → insert CONFIRMED 18:00–19:00, rồi HOLD 18:30–19:30 cùng sân → lỗi có `code === '23P01'`.
  - `allows adjacent bookings` → 18:00–19:00 và 19:00–20:00 đều thành công.
  - `ignores inactive statuses` → CANCELLED 18:00–19:00 rồi CONFIRMED 18:00–19:00 thành công; tương tự EXPIRED và NEEDS_ATTENTION.
  - `allows same time on different courts`.
  - `rejects activating a booking into an occupied slot` → UPDATE một EXPIRED sang CONFIRMED khi đã có CONFIRMED chồng → `23P01`.
- [ ] **Step 2:** `npm test -- schema` → FAIL.
- [ ] **Step 3:** Viết `schema.ts`, `npm run db:generate`, thêm `0001_booking_exclusion.sql` vào journal của drizzle (hoặc dùng `drizzle-kit generate --custom`).
- [ ] **Step 4:** `npm test -- schema` → PASS.
- [ ] **Step 5: Commit** `feat(app): database schema with no-overlap exclusion constraint`

---

### Task 3: Thời gian, giá và giờ trống

**Files:**
- Create: `app/src/lib/time.ts`, `app/src/lib/phone.ts`, `app/src/lib/money.ts`, `app/src/server/pricing.ts`, `app/src/server/availability.ts`, `app/tests/unit/time.test.ts`, `app/tests/unit/pricing.test.ts`, `app/tests/integration/availability.test.ts`

**Interfaces:**
- Consumes: `OpeningHours`, bảng `venues`, `courts`, `priceRules`, `bookings` (Task 2).
- Produces:
  - `time.ts`: `type OpDate = string` (`"YYYY-MM-DD"`); `operatingWindow(hours: OpeningHours, date: OpDate): { start: Date; end: Date } | null`; `localMinuteOfDay(d: Date): number`; `localDayOfWeek(d: Date): number`; `todayOpDate(now?: Date): OpDate`; `formatLocalTime(d: Date): string` (`"HH:mm"`).
  - `phone.ts`: `normalizeVnPhone(input: string): string | null` → bỏ khoảng trắng/dấu chấm, `+84`/`84` → `0`, hợp lệ khi khớp `^0\d{9}$`.
  - `money.ts`: `formatVnd(n: number): string` → `"400.000 ₫"`.
  - `pricing.ts`: `quotePrice(rules: PriceRule[], court: { id: string; courtType: CourtType }, start: Date, end: Date): number | null`; `computeDeposit(total: number, cfg: { depositType: 'percent' | 'fixed'; depositValue: number }): number`.
  - `availability.ts`: `type Slot = { courtId: string; start: Date; end: Date; price: number }`; `listSlots(tenantId: string, venueId: string, date: OpDate, durationMin: number, now?: Date): Promise<Slot[]>`.
- Quy tắc giá: tính theo từng phút; mỗi phút lấy rule có `courtId` khớp trước, sau đó rule theo `courtType`; ngày-trong-tuần và phút lấy theo giờ địa phương của chính phút đó (phút sau nửa đêm dùng thứ của ngày mới). Có phút nào không có rule → `null`. Tổng = Σ `pricePerHour/60` mỗi phút, làm tròn đến 1.000 ₫ gần nhất.
- Cọc: `percent` → `ceil(total * value / 100 / 1000) * 1000`; `fixed` → `min(value, total)`.
- `listSlots`: các giờ bắt đầu cách nhau 30 phút từ `window.start`, đặt được khi `end <= window.end`, `start > now`, `durationMin ∈ venue.allowedDurations`, sân `active`, không chồng booking `HOLD` (còn hạn) / `CONFIRMED`, và `quotePrice` khác `null`. Sắp theo `courts.sortOrder` rồi `start`.

- [ ] **Step 1: Viết test `time.test.ts`**:
  - `operatingWindow({..."6": {open:"06:00", close:"01:00"}}, "2026-12-05")` → start `2026-12-05T06:00+07:00`, end `2026-12-06T01:00+07:00`.
  - Ngày đóng cửa (`null`) → `null`.
  - `normalizeVnPhone("+84 912.345.678") === "0912345678"`; `normalizeVnPhone("12345") === null`.
  - `formatVnd(400000) === "400.000 ₫"`.
- [ ] **Step 2: Viết test `pricing.test.ts`**:
  - Rule sân 5 mọi ngày 06:00–17:00 300.000, 17:00–24:00 400.000: đơn 16:30–17:30 → 350.000.
  - Rule theo `courtId` 500.000 ghi đè rule theo `courtType` cho cùng giờ.
  - Đơn 23:30–00:30 thứ Bảy với rule T7 23:00–24:00 và CN 00:00–01:00 khác giá → cộng đúng hai phần.
  - Khoảng giờ không có rule → `null` (Review Focus 5).
  - `computeDeposit(350000, {depositType:'percent', depositValue:30}) === 105000`; `computeDeposit(200000, {depositType:'fixed', depositValue:300000}) === 200000`.
- [ ] **Step 3: Viết test `availability.test.ts`** (DB):
  - Venue 06:00–01:00, 2 sân, booking CONFIRMED 18:00–19:00 ở sân A, duration 60 → sân A không có slot 17:30, 18:00, 18:30; có 19:00; sân B có 18:00.
  - HOLD đã hết hạn không chặn slot.
  - Ngày hoạt động thứ Bảy có slot sân A `00:00` Chủ nhật với duration 60 (Review Focus 3).
  - Slot không có giá không xuất hiện.
  - `durationMin` không thuộc `allowedDurations` → mảng rỗng.
- [ ] **Step 4:** `npm test -- time pricing availability` → FAIL.
- [ ] **Step 5:** Cài đặt các hàm theo Interfaces.
- [ ] **Step 6:** `npm test -- time pricing availability` → PASS.
- [ ] **Step 7: Commit** `feat(app): operating hours, pricing and slot availability`

---

### Task 4: Dịch vụ đặt sân

**Files:**
- Create: `app/src/server/bookings.ts`, `app/tests/integration/bookings.test.ts`

**Interfaces:**
- Consumes: `quotePrice`, `computeDeposit`, `normalizeVnPhone`, `operatingWindow` (Task 3).
- Produces (mọi hàm nhận `tenantId` đầu tiên và chỉ đụng tới dữ liệu của tenant đó):
  - Lỗi: `class SlotTakenError`, `class HoldLimitError`, `class InvalidBookingError(message: string)`, `class InvalidTransitionError`.
  - `type CreateHoldInput = { courtId: string; start: Date; durationMin: number; customerName: string; customerPhone: string; deposit: { depositType: 'percent' | 'fixed'; depositValue: number } }`; `type BookingWithCourt = Booking & { court: Court }`.
  - `createHold(tenantId, input: CreateHoldInput, now?: Date): Promise<Booking>` → `status='HOLD'`, `source='online'`, `holdExpiresAt = now + 10 phút`, `lookupToken` = 24 byte ngẫu nhiên base64url.
  - `createManualBooking(tenantId, userId, input: { courtId; start: Date; durationMin: number; customerName; customerPhone; source: 'phone' | 'walk_in' | 'block'; totalPrice?: number; note?: string }): Promise<Booking>` → `CONFIRMED`, `depositAmount=0`; `totalPrice` mặc định lấy `quotePrice` (hoặc 0 nếu `null` hay `source='block'`); với `block` tên/SĐT không bắt buộc.
  - `updateBooking(tenantId, bookingId, patch: { courtId?; start?: Date; durationMin?; customerName?; customerPhone?; totalPrice?; note? }): Promise<Booking>`.
  - `transitionBooking(tenantId, bookingId, to: 'CANCELLED' | 'COMPLETED' | 'NO_SHOW' | 'CONFIRMED'): Promise<Booking>`; chuyển hợp lệ: `CONFIRMED→CANCELLED|COMPLETED|NO_SHOW`, `HOLD→CANCELLED`, `NEEDS_ATTENTION→CANCELLED|CONFIRMED` (sang CONFIRMED có thể ném `SlotTakenError`, xóa `attentionReason`). Khác → `InvalidTransitionError`.
  - `sweepExpiredHolds(now?: Date): Promise<number>` → chuyển mọi `HOLD` có `holdExpiresAt < now` sang `EXPIRED` (toàn hệ thống), trả số dòng.
  - `listBookingsForDay(tenantId, venueId, date: OpDate): Promise<BookingWithCourt[]>` (mọi trạng thái trừ `EXPIRED`).
  - `getBookingByToken(token: string): Promise<(Booking & { court, venue, tenant }) | null>`.
- `createHold` và `createManualBooking`/`updateBooking` chạy trong một transaction: (1) `UPDATE bookings SET status='EXPIRED' WHERE court_id=$court AND status='HOLD' AND hold_expires_at < now() AND period && $range`; (2) kiểm tra hợp lệ; (3) INSERT/UPDATE; bắt lỗi Postgres `23P01` → ném `SlotTakenError`.
- Kiểm tra hợp lệ của `createHold`: SĐT chuẩn hóa được, tên 1–80 ký tự sau trim, `durationMin ∈ allowedDurations`, `start` cách 30 phút, nằm trọn trong `operatingWindow` của ngày hoạt động chứa nó, `start > now`, sân thuộc tenant và `active`, `quotePrice` khác `null`. Sai → `InvalidBookingError` với thông điệp tiếng Việt.
- Giới hạn giữ chỗ: nếu SĐT đã có ≥ 2 `HOLD` còn hạn trong tenant → `HoldLimitError`.

- [ ] **Step 1: Viết test `bookings.test.ts`**:
  - `createHold sets 10 minute expiry and deposit` → `holdExpiresAt - now === 600_000`, `depositAmount` khớp `computeDeposit`.
  - `concurrent holds on same slot: exactly one wins` → `Promise.allSettled` 10 lần `createHold` cùng sân/giờ → đúng 1 fulfilled, 9 rejected `SlotTakenError`.
  - `expired hold is released inline` → HOLD hết hạn (now giả lập +11 phút), `createHold` cùng slot thành công và HOLD cũ thành `EXPIRED`.
  - `third active hold for same phone is rejected` → `HoldLimitError` (Review Focus 1); SĐT viết dạng `+84…` vẫn tính là cùng số.
  - `rejects start outside opening hours`, `rejects non-30-minute start`, `rejects past start` → `InvalidBookingError`.
  - `manual booking over an online hold fails` → `SlotTakenError`.
  - `updateBooking into an occupied slot throws SlotTakenError and leaves the booking unchanged` (Review Focus 4).
  - `transition CONFIRMED→NO_SHOW ok; COMPLETED→CANCELLED throws InvalidTransitionError`.
  - `tenant isolation` → `updateBooking(tenantB, bookingOfTenantA, …)` ném `InvalidBookingError("Không tìm thấy đơn")`.
  - `sweepExpiredHolds returns count and flips status`.
- [ ] **Step 2:** `npm test -- bookings` → FAIL.
- [ ] **Step 3:** Cài đặt `bookings.ts` theo Interfaces.
- [ ] **Step 4:** `npm test -- bookings` → PASS.
- [ ] **Step 5: Commit** `feat(app): booking service with holds, limits and conflict handling`

---

### Task 5: Tenant, định tuyến theo host và đăng nhập

**Files:**
- Create: `app/src/lib/host.ts`, `app/src/middleware.ts`, `app/src/server/auth.ts`, `app/src/app/api/auth/[...all]/route.ts`, `app/src/server/session.ts`, `app/src/server/tenants.ts`, `app/src/app/(dash)/login/page.tsx`, `app/tests/unit/host.test.ts`, `app/tests/integration/tenants.test.ts`

**Interfaces:**
- Produces:
  - `parseHost(host: string, rootDomain: string): { kind: 'root' } | { kind: 'app' } | { kind: 'tenant'; slug: string } | { kind: 'unknown' }`.
  - Middleware: `tenant` → rewrite `/site/<slug><path>`; `app` → giữ nguyên path (route group `(dash)` và `/admin`); chặn truy cập trực tiếp `/site/*` từ host `app`; `root`/`unknown` → 404.
  - better-auth: `emailAndPassword: { enabled: true, disableSignUp: true }`, drizzle adapter, `user.additionalFields: { tenantId, role }`, cookie chỉ trên host `app`.
  - `requireUser(roles?: Role[]): Promise<{ userId: string; tenantId: string | null; role: Role }>` → chưa đăng nhập: redirect `/login`; sai vai trò: `notFound()`. Tenant `suspended` → đăng xuất và báo "Tài khoản đang tạm ngưng".
  - `tenants.ts`: `RESERVED_SLUGS`; `isValidSlug(s: string): boolean` (`^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$`, không thuộc reserved); `createTenantWithOwner(input: { slug; name; phone; ownerEmail; ownerName; ownerPassword }): Promise<{ tenantId; userId }>`; `createStaffUser(tenantId, input: { email; name; password }): Promise<string>`; `setTenantStatus(id, status)`; `getTenantBySlug(slug): Promise<Tenant | null>`; `listTenantsWithMonthlyCounts(month: string /* 'YYYY-MM' */): Promise<Array<Tenant & { bookingCount: number }>>`.
  - Script `npm run create-superadmin -- <email> <password>` (`scripts/create-superadmin.ts`).

- [ ] **Step 1: Viết test `host.test.ts`**: với `rootDomain="sanbong.cloud"`: `"sanabc.sanbong.cloud"` → tenant `sanabc`; `"app.sanbong.cloud"` → app; `"sanbong.cloud"` → root; `"www.sanbong.cloud"` → unknown; `"evil.com"` → unknown; `"SanABC.sanbong.cloud:443"` → tenant `sanabc`. Với `rootDomain="localhost:3000"`: `"sanabc.localhost:3000"` → tenant.
- [ ] **Step 2: Viết test `tenants.test.ts`**: `createTenantWithOwner` tạo tenant `trial` + user `owner` đăng nhập được (gọi `auth.api.signInEmail`); slug trùng hoặc `app` → lỗi; `isValidSlug("-abc") === false`; `listTenantsWithMonthlyCounts` chỉ đếm đơn `CONFIRMED|COMPLETED|NO_SHOW` trong tháng.
- [ ] **Step 3:** `npm test -- host tenants` → FAIL.
- [ ] **Step 4:** Cài đặt theo Interfaces; trang `/login` (email, mật khẩu, nút "Đăng nhập").
- [ ] **Step 5:** `npm test -- host tenants` → PASS. Chạy `npm run dev`, tạo superadmin, mở `http://app.localhost:3000/login` đăng nhập được.
- [ ] **Step 6: Commit** `feat(app): host-based tenancy, auth and roles`

---

### Task 6: Thanh toán payOS

**Files:**
- Create: `app/src/lib/crypto.ts`, `app/src/server/payments/gateway.ts`, `app/src/server/payments/service.ts`, `app/src/app/api/payos/webhook/[tenantId]/route.ts`, `app/tests/unit/crypto.test.ts`, `app/tests/integration/payments.test.ts`, `app/tests/helpers/fake-gateway.ts`

**Interfaces:**
- Consumes: `createHold`, `getBookingByToken`, các lỗi (Task 4).
- Tạo luôn `app/src/server/notify.ts` dạng stub: `export type OwnerEvent = { type: 'booking_confirmed' | 'booking_needs_attention'; bookingId: string }` và `export async function notifyOwner(tenantId: string, ev: OwnerEvent): Promise<void> {}`. Task 9 cài đặt thật.
- Produces:
  - `crypto.ts`: `encryptSecret(plain: string): string`, `decryptSecret(enc: string): string` (AES-256-GCM, khóa `env.PAYOS_CONFIG_KEY`, định dạng `iv.tag.cipher` base64url).
  - `gateway.ts`:
    ```ts
    export interface PaymentGateway {
      createLink(i: { orderCode: number; amount: number; description: string; returnUrl: string; cancelUrl: string; expiredAt: number /* unix s */ }): Promise<{ checkoutUrl: string; qrCode: string }>;
      verifyWebhook(body: unknown): Promise<{ orderCode: number; amount: number; code: string }>; // throw nếu chữ ký sai
      confirmWebhookUrl(url: string): Promise<void>;
    }
    export function gatewayForTenant(tenantId: string): Promise<PaymentGateway | null>; // null nếu chưa cấu hình
    ```
    `PayOSGateway` bọc `@payos/node` (theo API của phiên bản cài đặt). `description` ≤ 9 ký tự: `"SB" + orderCode` cắt 9 ký tự.
  - `service.ts`:
    - `savePaymentConfig(tenantId, input: { clientId; apiKey; checksumKey; depositType; depositValue }): Promise<void>` → mã hóa, lưu, rồi `confirmWebhookUrl(`${APP_URL}/api/payos/webhook/${tenantId}`)`; payOS từ chối → ném lỗi "Khóa payOS không hợp lệ", không lưu.
    - `getPaymentConfigSummary(tenantId): Promise<{ configured: boolean; depositType; depositValue } >` (không bao giờ trả khóa).
    - `startOnlineBooking(tenantId, input: Omit<CreateHoldInput,'deposit'>): Promise<{ lookupToken: string }>` → tạo HOLD, tạo payment `PENDING`, gọi `createLink` với `expiredAt = holdExpiresAt`, `returnUrl`/`cancelUrl` = `https://<slug>.<ROOT_DOMAIN>/dat-san/<lookupToken>`. `createLink` lỗi → HOLD sang `EXPIRED`, ném `InvalidBookingError("Không tạo được mã thanh toán, vui lòng thử lại")`.
    - `handlePayosWebhook(tenantId, body: unknown): Promise<'ok' | 'ignored'>`.
  - Route webhook: luôn trả HTTP 200 JSON `{ success: true }` trừ khi chữ ký sai (400).
- Luật `handlePayosWebhook` (một transaction, khóa dòng payment `FOR UPDATE`):
  1. `verifyWebhook` sai → ném (route trả 400).
  2. orderCode không thuộc tenant → `'ignored'`.
  3. Payment đã `PAID` → `'ignored'` (idempotent).
  4. Lưu `rawWebhook`, payment `PAID`, `paidAt`.
  5. `amount < booking.depositAmount` → booking `NEEDS_ATTENTION`, `attentionReason='amount_mismatch'`.
  6. Booking `HOLD` → `CONFIRMED`.
  7. Booking `EXPIRED` → thử UPDATE sang `CONFIRMED`; gặp `23P01` → `NEEDS_ATTENTION`, `attentionReason='late_payment_slot_taken'`.
  8. Sau commit: `notifyOwner(tenantId, { type: 'booking_confirmed' | 'booking_needs_attention', bookingId })`.

- [ ] **Step 1: Viết test `crypto.test.ts`**: mã hóa rồi giải mã ra đúng chuỗi; hai lần mã hóa cùng chuỗi cho kết quả khác nhau; sửa 1 ký tự → `decryptSecret` ném lỗi.
- [ ] **Step 2: Viết `fake-gateway.ts`** (`FakeGateway implements PaymentGateway`, ghi lại các lời gọi, `verifyWebhook` chấp nhận body có `signature === 'valid'`) và cách tiêm vào `service.ts` (`setGatewayFactoryForTests`).
- [ ] **Step 3: Viết test `payments.test.ts`**:
  - `startOnlineBooking creates HOLD + PENDING payment with expiredAt = holdExpiresAt`.
  - `webhook confirms a HOLD`.
  - `duplicate webhook is ignored` → lần 2 trả `'ignored'`, `notifyOwner` gọi đúng 1 lần.
  - `bad signature rejected` → route trả 400, booking vẫn HOLD.
  - `late payment, slot still free → CONFIRMED`.
  - `late payment, slot taken → NEEDS_ATTENTION late_payment_slot_taken`.
  - `underpaid → NEEDS_ATTENTION amount_mismatch` (Review Focus 2).
  - `unknown orderCode → 'ignored' and HTTP 200` (Review Focus 2).
  - `createLink failure expires the hold`.
  - `savePaymentConfig rejected by payOS stores nothing`; `getPaymentConfigSummary` không chứa khóa.
- [ ] **Step 4:** `npm test -- crypto payments` → FAIL.
- [ ] **Step 5:** Cài đặt theo Interfaces.
- [ ] **Step 6:** `npm test -- crypto payments` → PASS.
- [ ] **Step 7: Commit** `feat(app): payOS deposits with webhook confirmation and late-payment handling`

---

### Task 7: Trang đặt sân cho khách

**Files:**
- Create: `app/src/app/site/[slug]/layout.tsx`, `.../page.tsx` (chọn cơ sở), `.../[venueId]/page.tsx` (chọn ngày, loại sân, độ dài, lưới giờ), `.../[venueId]/actions.ts`, `.../dat-san/[token]/page.tsx` (thanh toán / xác nhận / tra cứu), `app/src/app/api/public/bookings/[token]/route.ts`, `app/src/components/slot-grid.tsx`, `app/playwright.config.ts`, `app/tests/e2e/booking.spec.ts`

**Interfaces:**
- Consumes: `getTenantBySlug` (Task 5), `listSlots` (Task 3), `startOnlineBooking`, `getPaymentConfigSummary` (Task 6), `getBookingByToken` (Task 4).
- Produces:
  - Server action `bookSlot(formData) → { ok: true; token } | { ok: false; error: string }`, map lỗi: `SlotTakenError` → "Giờ này vừa có người đặt, vui lòng chọn giờ khác"; `HoldLimitError` → "Số điện thoại này đang giữ 2 giờ chưa thanh toán"; `InvalidBookingError` → message của nó.
  - `GET /api/public/bookings/[token]` → `{ status, holdExpiresAt, court, start, end, totalPrice, depositAmount }` (không có SĐT đầy đủ: che thành `09******78`).
- Hành vi trang:
  - Layout dùng logo, ảnh bìa, `brandColor` của tenant. Tenant `suspended` hoặc không tồn tại → trang "Sân này tạm ngưng nhận đặt online" (404 cho không tồn tại).
  - Tenant chưa cấu hình payOS → vẫn hiện lưới giờ trống, nút đặt thay bằng "Gọi đặt sân: <phone venue>" (`tel:` link).
  - Lưới giờ: chọn ngày (hôm nay + 13 ngày), loại sân, độ dài; mỗi slot hiện giờ và giá.
  - Form: tên, SĐT, hiển thị tổng tiền, tiền cọc, chính sách hủy của cơ sở.
  - Trang `dat-san/[token]`: `HOLD` → mã QR + nút mở `checkoutUrl` + đếm ngược tới `holdExpiresAt`, poll API mỗi 3 giây; `CONFIRMED` → "Đã đặt sân thành công" + chi tiết + nút sao chép link; `EXPIRED` → "Hết thời gian giữ chỗ" + nút đặt lại; `NEEDS_ATTENTION` → "Đã nhận tiền, chủ sân sẽ liên hệ bạn"; `CANCELLED` → "Đơn đã hủy".
  - Dùng tốt ở màn hình 360px.

- [ ] **Step 1: Viết test e2e `booking.spec.ts`** (Playwright, `baseURL` `http://demo.localhost:3000`, seed tenant `demo` có payOS, server chạy với `PAYMENT_GATEWAY=fake`):
  - Mở trang, chọn sân và giờ 19:00 ngày mai, nhập tên + SĐT, bấm "Đặt sân" → thấy mã QR và đồng hồ đếm ngược.
  - Gửi webhook giả (`POST /api/payos/webhook/<tenantId>` body `signature: 'valid'`) → trong 5 giây trang hiện "Đã đặt sân thành công".
  - Quay lại lưới giờ: slot 19:00 sân đó không còn.
- [ ] **Step 2:** `npm run test:e2e` → FAIL.
- [ ] **Step 3:** Thêm `PAYMENT_GATEWAY=fake` vào `gatewayForTenant` (chỉ khi `NODE_ENV !== 'production'`), seed script `scripts/seed-demo.ts`, rồi cài đặt các trang theo Interfaces.
- [ ] **Step 4:** `npm run test:e2e` → PASS. Kiểm tra thủ công ở viewport 360px.
- [ ] **Step 5: Commit** `feat(app): public booking site with VietQR payment page`

---

### Task 8: Trang quản lý cho chủ sân

**Files:**
- Create: `app/src/server/venues.ts`, `app/src/app/(dash)/layout.tsx`, `(dash)/page.tsx` (lịch ngày), `(dash)/actions.ts`, `(dash)/settings/{venue,courts,prices,payment,branding,staff}/page.tsx` + `actions.ts`, `app/src/components/day-calendar.tsx`, `app/tests/integration/venues.test.ts`, `app/tests/integration/dash-actions.test.ts`

**Interfaces:**
- Consumes: `requireUser` (Task 5), hàm trong `bookings.ts` (Task 4), `savePaymentConfig`, `getPaymentConfigSummary` (Task 6), `createStaffUser` (Task 5).
- Produces `venues.ts`: `listVenues(tenantId)`, `upsertVenue(tenantId, input: { id?; name; address; phone; cancellationPolicy; openingHours: OpeningHours; allowedDurations: number[] })`, `listCourts(tenantId, venueId)`, `upsertCourt(tenantId, input: { id?; venueId; name; courtType; active; sortOrder })`, `listPriceRules(tenantId, venueId)`, `replacePriceRules(tenantId, venueId, rules: Omit<PriceRule,'id'|'tenantId'|'venueId'>[])`, `updateBranding(tenantId, input: { name; phone; brandColor; logo?: File; cover?: File })` (ảnh lưu vào `UPLOAD_DIR` (volume), phục vụ qua `/uploads/*`, tối đa 2 MB, chỉ jpg/png/webp).
- Validation: `allowedDurations ⊆ {60,90,120}` và không rỗng; `openingHours` đúng `"HH:mm"` bước 30 phút; price rule `0 ≤ startMinute < endMinute ≤ 1440`, `pricePerHour > 0`; `brandColor` dạng `#rrggbb`.
- Server actions dashboard (đều gọi `requireUser(['owner','staff'])` và dùng `tenantId` từ session, không bao giờ từ form): `createBookingAction`, `updateBookingAction`, `transitionBookingAction`, `blockTimeAction`. Settings actions `payment` và `staff` gọi `requireUser(['owner'])`.
- Hành vi trang:
  - Lịch ngày: chọn cơ sở + ngày; mỗi sân một cột, trục dọc giờ trong `operatingWindow`, ô 30 phút; màu: HOLD vàng nhạt, CONFIRMED accent, COMPLETED xám, NO_SHOW đỏ nhạt, block gạch chéo. Chạm ô trống → sheet tạo đơn (tên, SĐT, độ dài, nguồn `phone`/`walk_in`, giá gợi ý sửa được) hoặc "Chặn giờ". Chạm đơn → sheet chi tiết: sửa, hủy, "Hoàn thành", "Khách không đến".
  - Đầu trang: banner đỏ liệt kê mọi đơn `NEEDS_ATTENTION` của tenant kèm lý do tiếng Việt và SĐT khách để gọi; nút "Xác nhận giữ đơn" (→ CONFIRMED, có thể lỗi `SlotTakenError`) và "Đã hoàn tiền, hủy đơn" (→ CANCELLED).
  - Lịch tự làm mới mỗi 30 giây.
  - Menu cài đặt ẩn mục "Thanh toán" và "Nhân viên" với `staff`.
  - Dùng tốt ở màn hình 360px (cột sân cuộn ngang, cột giờ dính bên trái).

- [ ] **Step 1: Viết test `venues.test.ts`**: `upsertVenue` từ chối `allowedDurations: [45]`; `replacePriceRules` từ chối `startMinute >= endMinute`; `replacePriceRules` thay toàn bộ rule cũ; `updateBranding` từ chối `brandColor: "red"`; các hàm với `tenantId` khác không đọc được dữ liệu tenant khác.
- [ ] **Step 2: Viết test `dash-actions.test.ts`** (gọi action với session giả lập qua `vi.mock('@/server/session')`): staff gọi action lưu cấu hình thanh toán → bị chặn; action tạo đơn bỏ qua `tenantId` gửi trong form và dùng tenant của session; `createBookingAction` chồng giờ trả `{ ok:false, error:"Giờ này đã có đơn" }` (Review Focus 4).
- [ ] **Step 3:** `npm test -- venues dash-actions` → FAIL.
- [ ] **Step 4:** Cài đặt `venues.ts`, actions và các trang.
- [ ] **Step 5:** `npm test -- venues dash-actions` → PASS. Kiểm tra thủ công: đăng nhập demo owner, tạo đơn điện thoại, chặn giờ, xử lý một đơn `NEEDS_ATTENTION` tạo bằng SQL.
- [ ] **Step 6: Commit** `feat(app): owner dashboard with day calendar and settings`

---

### Task 9: Thông báo và PWA

**Files:**
- Modify: `app/src/server/notify.ts` (stub từ Task 6)
- Create: `app/src/app/manifest.ts`, `app/public/sw.js`, `app/public/icons/*` (từ `logo-icon.svg`), `app/src/components/push-toggle.tsx`, `app/src/app/(dash)/push/actions.ts`, `app/tests/integration/notify.test.ts`

**Interfaces:**
- Consumes: bảng `pushSubscriptions`, `user`; stub `notify.ts` và lời gọi `notifyOwner` từ Task 6.
- Produces:
  - `type OwnerEvent = { type: 'booking_confirmed' | 'booking_needs_attention'; bookingId: string }`.
  - `notifyOwner(tenantId: string, ev: OwnerEvent): Promise<void>` → gửi web push tới mọi subscription của user thuộc tenant (title "Đơn mới: Sân 5 A · 19:00 T7 06/12" hoặc "Cần xử lý: tiền về nhưng giờ đã mất"), url mở `/?date=<OpDate>`; gửi email qua Resend tới mọi `owner` của tenant. Subscription trả 404/410 → xóa. Lỗi gửi không bao giờ ném ra ngoài (chỉ log).
  - Actions `subscribePush(sub: PushSubscriptionJSON)`, `unsubscribePush(endpoint: string)`.
  - Manifest: `name: "SanBong Cloud"`, `start_url: "/"`, `display: "standalone"`, `background_color: "#060d18"`, `theme_color: "#060d18"`, icons 192/512.
- `push-toggle` hiển thị ở layout dashboard: "Bật thông báo đơn mới". Trên iOS chưa cài PWA → hướng dẫn "Thêm vào Màn hình chính" trước.

- [ ] **Step 1: Viết test `notify.test.ts`** (mock `web-push` và Resend client): `booking_confirmed` gửi push tới 2 subscription của tenant A, không gửi tới tenant B; gửi email tới owner, không gửi tới staff; subscription trả 410 bị xóa; `web-push` ném lỗi → `notifyOwner` vẫn resolve.
- [ ] **Step 2:** `npm test -- notify` → FAIL.
- [ ] **Step 3:** Cài đặt `notify.ts` thay cho stub, thêm manifest, service worker (xử lý `push` và `notificationclick`), toggle.
- [ ] **Step 4:** `npm test -- notify` → PASS. Toàn bộ `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(app): web push and email notifications, installable PWA`

---

### Task 10: Trang quản trị cho đội SanBong

**Files:**
- Create: `app/src/app/admin/layout.tsx`, `admin/page.tsx` (danh sách), `admin/new/page.tsx`, `admin/actions.ts`, `app/tests/integration/admin-actions.test.ts`

**Interfaces:**
- Consumes: `requireUser(['superadmin'])`, `createTenantWithOwner`, `setTenantStatus`, `listTenantsWithMonthlyCounts` (Task 5).
- Produces actions: `createTenantAction(formData)`, `setTenantStatusAction(tenantId, status)`, `updatePlanAction(tenantId, { plan: string; planExpiresAt: string | null })`.
- Trang: bảng tenant (slug có link tới trang đặt, tên, gói, ngày hết hạn tô đỏ nếu đã qua, trạng thái, số đơn tháng này), nút "Tạm khóa"/"Mở lại"; form tạo tenant (slug, tên sân, SĐT, email + tên chủ sân, mật khẩu tạm sinh ngẫu nhiên hiển thị một lần).

- [ ] **Step 1: Viết test `admin-actions.test.ts`**: owner gọi `createTenantAction` → bị chặn; superadmin tạo tenant thành công; tạm khóa tenant → `getTenantBySlug` trả status `suspended` và `requireUser` của owner tenant đó bị từ chối.
- [ ] **Step 2:** `npm test -- admin-actions` → FAIL.
- [ ] **Step 3:** Cài đặt.
- [ ] **Step 4:** `npm test -- admin-actions` → PASS.
- [ ] **Step 5: Commit** `feat(app): superadmin tenant management`

---

### Task 11: Dọn giữ chỗ định kỳ và triển khai

**Files:**
- Create: `app/src/instrumentation.ts`, `app/Dockerfile`, `app/docker-entrypoint.sh`, `docs/deploy/traefik-cloudflare.md`
- Modify: `docker-compose.yml` (thêm `app`, `db`, `db-backup`), `.env.example` (thêm biến của app)

**Interfaces:**
- Consumes: `sweepExpiredHolds` (Task 4), migrations (Task 1–2).
- `instrumentation.ts`: khi `NEXT_RUNTIME === 'nodejs'`, `setInterval(sweepExpiredHolds, 60_000)`, bắt mọi lỗi và log.
- `Dockerfile`: multi-stage, Next standalone, `node:22-alpine`; entrypoint chạy `drizzle-kit migrate` (hoặc migrator của drizzle-orm) rồi `node server.js`.
- `docker-compose.yml`:
  - `db`: `postgres:16-alpine`, volume `pgdata`, chỉ mạng `internal`.
  - `db-backup`: `prodrigestivill/postgres-backup-local`, `SCHEDULE=@daily`, giữ 7 ngày / 4 tuần / 6 tháng, volume `./backups`.
  - `app`: build `./app`, `env_file: app/.env`, volume `./uploads:/data/uploads`, mạng `proxy` + `internal`, nhãn Traefik:
    - `traefik.http.routers.sanbong-app.rule=Host(\`app.sanbong.cloud\`) || HostRegexp(\`^[a-z0-9-]+\\.sanbong\\.cloud$\`)` (cú pháp Traefik v3; với v2 dùng `HostRegexp(\`{sub:[a-z0-9-]+}.sanbong.cloud\`)`)
    - `tls.certresolver=cloudflare`, `tls.domains[0].main=sanbong.cloud`, `tls.domains[0].sans=*.sanbong.cloud`, chuyển hướng HTTP→HTTPS như router hiện có.
- `docs/deploy/traefik-cloudflare.md` (tiếng Việt): tạo API token Cloudflare quyền `Zone:DNS:Edit` chỉ zone `sanbong.cloud`; thêm vào cấu hình tĩnh Traefik:
  ```yaml
  certificatesResolvers:
    cloudflare:
      acme:
        email: <email>
        storage: /letsencrypt/acme-cloudflare.json
        dnsChallenge:
          provider: cloudflare
          resolvers: ["1.1.1.1:53", "1.0.0.1:53"]
  ```
  với biến môi trường `CF_DNS_API_TOKEN` cho container Traefik; thêm bản ghi DNS `A *` và `A app` trỏ về IP server (DNS only hoặc proxied đều được); khởi động lại Traefik; tạo superadmin bằng `docker compose exec app node scripts/create-superadmin.js <email> <password>`; khôi phục từ backup.

- [ ] **Step 1: Viết test** `tests/integration/sweep.test.ts`: `sweepExpiredHolds` chạy hai lần liên tiếp không lỗi, lần hai trả 0.
- [ ] **Step 2:** `npm test -- sweep` → PASS (hàm đã có từ Task 4; test này khóa hành vi idempotent mà job định kỳ dựa vào).
- [ ] **Step 3:** Viết `instrumentation.ts`, `Dockerfile`, entrypoint, sửa compose, viết tài liệu triển khai.
- [ ] **Step 4:** `docker compose build app && docker compose up -d db app` trên máy local (bỏ nhãn Traefik bằng override) → `curl -H "Host: demo.localhost" localhost:3000` trả 200 sau khi seed; log app có dòng migrate thành công.
- [ ] **Step 5:** `cd app && npm test && npm run test:e2e` → toàn bộ PASS.
- [ ] **Step 6: Commit** `chore: hold sweeper, Docker image, compose and Traefik/Cloudflare deploy guide`
