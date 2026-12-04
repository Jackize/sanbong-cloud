# SanBong Cloud: thiết kế bản MVP (lịch sân + trang đặt sân)

Ngày: 2026-12-02 · Trạng thái: chờ duyệt lần cuối

## 1. Mục đích và lý do

SanBong Cloud là SaaS bán cho nhiều chủ sân thể thao ở Việt Nam. Landing page hiện có (`index.html`) đã hứa: "Khách tự đặt online, bạn giữ quyền kiểm soát", "lịch nhận đặt 24/7", "gắn thương hiệu của bạn". Phần sản phẩm phía sau chưa có.

Hai nỗi đau lớn nhất của chủ sân, theo người dùng:
1. Phải trực điện thoại để nhận đặt sân.
2. Bị đặt trùng giờ.

Bản MVP chỉ giải hai nỗi đau này: **lịch sân** cho chủ sân và **trang đặt sân có cọc tự động** cho khách. Môn đầu tiên là **bóng đá**. Thiết kế không được chặn việc thêm môn khác sau này.

## 2. Mục tiêu, không làm, và điều tuyệt đối tránh

**Mục tiêu**
- Khách tự xem giờ trống, chọn sân, trả cọc qua VietQR. Đơn tự chốt khi tiền về, không cần chủ sân thao tác.
- Không bao giờ có hai đơn còn hiệu lực chồng giờ trên cùng một sân, kể cả khi hai khách bấm cùng lúc.
- Chủ sân nhập luôn đơn qua điện thoại và khách vãng lai vào cùng một lịch, để lịch là nguồn sự thật duy nhất.
- Một codebase phục vụ nhiều chủ sân (multi-tenant). Mỗi sân có trang đặt riêng mang thương hiệu của mình.
- Làm trọn bản MVP trong một lượt, không chia đợt (chưa có chủ sân thí điểm, không có hạn gấp).
- Thước đo thành công, khi đã tìm được chủ sân thí điểm: vận hành trọn 2 tuần bằng hệ thống, không có ca trùng giờ nào, và phần lớn đơn giờ vàng đến từ trang đặt online.

**Không làm ở MVP**
- Quản lý nhân viên và phân ca, báo cáo doanh thu chi tiết, giải đấu, hội viên tháng, bán nước và thuê đồ.
- Ghép sân (sân 7 ghép từ các sân 5). Mỗi sân là một đơn vị độc lập.
- Khách cố định / đơn lặp hàng tuần. Chủ sân tạo từng đơn một.
- Miễn cọc cho khách online (theo khách hay toàn sân). Đơn khách tự đặt online luôn phải cọc.
- App native iOS/Android. Chủ sân dùng PWA.
- Sàn chung gom nhiều sân lại.
- Hoàn tiền tự động. Chủ sân tự chuyển trả.
- Thu phí thuê bao SaaS tự động. Bạn thu tay, hệ thống chỉ lưu gói và trạng thái.
- Thông báo cho khách qua Zalo ZNS hoặc SMS.
- Tên miền riêng của chủ sân (ví dụ `sanabc.vn`).

**Tuyệt đối tránh (nếu xảy ra thì coi như thất bại, dù tính năng vẫn "chạy")**
- Đặt trùng giờ.
- SanBong Cloud cầm tiền của khách. Tiền cọc phải vào thẳng tài khoản của chủ sân.
- Bắt khách tạo tài khoản mới được đặt.
- Chủ sân không can thiệp được: chủ sân luôn sửa, hủy, chặn giờ và tự tạo đơn không cọc được.
- Khách chuyển tiền rồi mà đơn biến mất không dấu vết.

## 3. Ràng buộc

- Người dùng là người Việt: giao diện tiếng Việt, tiền VND (số nguyên), múi giờ `Asia/Ho_Chi_Minh`.
- Hạ tầng hiện tại là Docker Compose sau Traefik (Let's Encrypt), có mạng `proxy` dùng chung. Người dùng tự quản lý Traefik trên server (sửa được cấu hình tĩnh). DNS của `sanbong.cloud` nằm ở Cloudflare. Landing page tĩnh vẫn ở `sanbong.cloud`.
- Thanh toán dùng payOS. Mỗi chủ sân tự đăng ký tài khoản payOS gắn với ngân hàng của mình rồi nhập khóa vào hệ thống.
- Phần lớn chủ sân thao tác trên điện thoại, nên giao diện quản lý phải dùng tốt ở màn hình hẹp.

## 4. Các hướng đã cân nhắc

| Hướng | Đánh đổi | Kết quả |
|---|---|---|
| **A. Một app Next.js + PostgreSQL** | Một codebase cho trang đặt, trang quản lý và trang quản trị. Postgres chặn trùng giờ ở tầng database. Chưa có app native, dùng PWA thay. | **Đã chọn** |
| B. API NestJS + web + React Native | Linh hoạt khi lớn, có app native, nhưng khối lượng làm và bảo trì gần gấp ba. | Loại |
| C. Supabase + frontend | Có sẵn đăng nhập và DB, nhưng phần khó nhất (giữ chỗ, webhook payOS, nhả giờ) vẫn phải tự viết, và bị phụ thuộc nền tảng. | Loại |

Lý do chọn A: nhanh nhất để có bản chạy thật cho chủ sân đầu tiên. Nếu sau này cần app native, có thể tách API ra mà không phải viết lại.

Cách thu cọc cũng đã chốt: **VietQR có xác nhận tự động qua payOS**, giữ chỗ 10 phút. Hai cách bị loại là không cọc (chủ sân vẫn phải duyệt tay) và đối chiếu chuyển khoản bằng tay.

## 5. Những gì người dùng đã quyết

- Sản phẩm là SaaS cho nhiều chủ sân, kiểu white-label (mỗi sân một trang riêng), không phải sàn chung.
- MVP gồm lịch sân và trang đặt sân.
- Khách đặt online luôn phải trả cọc, xác nhận tự động qua payOS. Không có tính năng miễn cọc. Đơn do chủ sân hoặc nhân viên tạo thì không qua cọc.
- Kiến trúc theo hướng A.
- Không làm ghép sân và khách cố định ở MVP.
- Làm trọn MVP một lượt.

## 6. Thiết kế

### 6.1 Các phần của hệ thống

| Phần | Địa chỉ | Người dùng |
|---|---|---|
| Landing page (giữ nguyên) | `sanbong.cloud` | Chủ sân tiềm năng |
| Trang đặt sân | `<slug>.sanbong.cloud` | Khách đá bóng |
| Trang quản lý (PWA) | `app.sanbong.cloud` | Chủ sân, nhân viên quầy |
| Trang quản trị | `app.sanbong.cloud/admin` | Đội SanBong (bạn) |

Cả ba phần sau nằm trong một app Next.js (App Router, TypeScript). Middleware đọc host để xác định đang phục vụ tenant nào.

### 6.2 Mô hình dữ liệu (các thực thể chính)

- **Tenant**: một chủ sân (doanh nghiệp). Có `slug` (tên miền con), tên, logo, màu thương hiệu, gói, trạng thái (`trial` / `active` / `suspended`).
- **User**: tài khoản đăng nhập trang quản lý, gắn với một tenant, vai trò `owner` hoặc `staff`. Ngoài ra có vai trò `superadmin` cho đội SanBong.
- **Venue**: một cơ sở sân (địa chỉ, giờ mở cửa theo thứ trong tuần, ảnh, chính sách hủy dạng văn bản). Mỗi tenant có thể có nhiều cơ sở, mỗi cơ sở hiện ra trên trang đặt.
- **Court**: sân con (ví dụ "Sân 5 A"), có loại sân (sân 5, sân 7, sân 11) và môn (`football`, mở rộng sau). Mỗi sân độc lập, không ghép.
- **Price rule**: giá theo giờ cho một loại sân hoặc một sân, áp dụng theo thứ trong tuần và khoảng giờ. Ví dụ: sân 5, T2–T6, 17:00–22:00, 400.000 ₫/giờ.
- **Booking**: sân, khoảng thời gian, tên và SĐT khách, tổng tiền, tiền cọc, nguồn (`online` / `phone` / `walk_in`), trạng thái, mã tra cứu bí mật. Một lần chặn giờ (bảo trì) cũng là một Booking, nguồn `block`.
- **Payment**: gắn với Booking. Gồm mã đơn payOS, số tiền, trạng thái, dữ liệu webhook thô (để đối soát).
- **Tenant payment config**: khóa payOS của chủ sân (client id, api key, checksum key), mã hóa khi lưu, cùng mức cọc (tỷ lệ % hoặc số tiền cố định). Tenant chưa nhập khóa payOS thì trang đặt online chỉ hiện lịch trống và số điện thoại, chưa nhận đặt.

### 6.3 Trạng thái của một đơn

```
           (khách đặt online, cọc bật)
  HOLD ──thanh toán đủ──▶ CONFIRMED ──▶ COMPLETED
   │                         │  └──▶ NO_SHOW
   └─hết 10 phút─▶ EXPIRED   └──▶ CANCELLED
```

- Đơn do chủ sân hoặc nhân viên tạo vào thẳng `CONFIRMED`.
- Chỉ `HOLD` và `CONFIRMED` chiếm giờ trên lịch.

### 6.4 Chặn trùng giờ (phần quan trọng nhất)

- Mỗi Booking lưu khoảng thời gian `period tstzrange` (nửa mở `[start, end)`, nên đơn 18:00–19:00 và 19:00–20:00 không tính là trùng).
- PostgreSQL `EXCLUDE USING gist (court_id WITH =, period WITH &&) WHERE (status IN ('HOLD','CONFIRMED'))` ngay trên bảng booking (cần extension `btree_gist`). Database từ chối mọi đơn chồng giờ, bất kể giao diện có kiểm tra hay không. Ứng dụng bắt lỗi vi phạm này và báo khách "giờ này vừa có người đặt".
- Giữ chỗ hết hạn: một job chạy mỗi phút chuyển các `HOLD` quá hạn sang `EXPIRED`. Ngoài ra, khi tạo đơn mới, transaction sẽ dọn trước các `HOLD` quá hạn trên đúng các sân liên quan, để giờ được nhả ra ngay mà không phải chờ job.

### 6.5 Luồng đặt sân của khách

1. Khách mở `<slug>.sanbong.cloud` và chọn cơ sở, ngày, loại sân.
2. Thấy lưới giờ trống. Độ dài một lần đặt là 60, 90 hoặc 120 phút, chủ sân chọn được phép những độ dài nào. Giờ bắt đầu theo bước 30 phút. Giá hiện ngay theo bảng giá.
3. Nhập tên và SĐT, không cần tài khoản.
4. Hệ thống tạo `HOLD` (10 phút) cùng link thanh toán payOS, rồi hiện mã VietQR kèm đồng hồ đếm ngược.
5. Webhook payOS báo đã thanh toán: kiểm tra chữ ký, xử lý idempotent (nhận lại cùng một webhook không gây hậu quả), đơn chuyển sang `CONFIRMED`.
6. Khách thấy trang xác nhận, có link tra cứu chứa mã bí mật để xem lại hoặc gửi cho đồng đội.

**Tiền về muộn** (sau khi `HOLD` đã hết hạn):
- Nếu giờ đó vẫn trống: tự xác nhận lại đơn.
- Nếu giờ đã bị người khác lấy: đơn chuyển sang trạng thái cần xử lý, báo nổi bật cho chủ sân để liên hệ khách và hoàn tiền.

Không đơn nào có tiền mà biến mất.

### 6.6 Trang quản lý cho chủ sân (PWA)

- **Lịch ngày**: mỗi sân một cột, trục dọc là giờ, màu theo trạng thái. Chạm vào ô trống để tạo đơn (điện thoại, khách vãng lai) hoặc chặn giờ (bảo trì). Chạm vào đơn để xem, sửa, hủy, đánh dấu đã thu phần còn lại hoặc khách không đến. Đơn "tiền về muộn, giờ đã mất" hiện nổi bật đầu trang.
- **Cài đặt**: cơ sở, sân, giờ mở cửa, bảng giá, độ dài đặt cho phép, mức cọc, khóa payOS, thương hiệu (logo, màu, ảnh bìa), tài khoản nhân viên.
- **Thông báo đơn mới**: web push qua PWA, kèm email dự phòng.
- Vai trò `staff` dùng được lịch, nhưng không xem được cài đặt thanh toán và tài khoản.

### 6.7 Trang quản trị cho bạn

- Tạo tenant (slug, chủ sân, tài khoản owner đầu tiên), tạm khóa, mở lại.
- Xem danh sách tenant, gói, trạng thái, số đơn trong tháng.
- Phí thuê bao thu tay, hệ thống chỉ ghi nhận gói và ngày hết hạn.

### 6.8 Hạ tầng

- Các service: `app` (Next.js), `db` (PostgreSQL 16), một worker chạy job dọn `HOLD` (có thể chạy chung process qua cron nội bộ, để builder quyết).
- Traefik route `app.sanbong.cloud` và `*.sanbong.cloud` (trừ `sanbong.cloud`) về `app`. Chứng chỉ wildcard `*.sanbong.cloud` dùng Let's Encrypt **DNS challenge qua Cloudflare**: thêm một certresolver mới trong cấu hình tĩnh của Traefik (provider `cloudflare`, API token chỉ có quyền `Zone:DNS:Edit` trên zone `sanbong.cloud`). Bản ghi DNS wildcard `*` trỏ về server. Tạo tenant mới không cần đụng tới DNS hay chứng chỉ.
- Landing page và API form liên hệ hiện tại giữ nguyên. Nút CTA trên landing có thể trỏ sang form đăng ký dùng thử sau.
- Sao lưu Postgres hằng ngày.

### 6.9 Kiểm thử bắt buộc

- Đặt đồng thời: nhiều request cùng lúc vào cùng một sân và một giờ, chỉ đúng một đơn thành công. Hai đơn nối tiếp nhau (18–19 và 19–20) đều thành công.
- Webhook payOS: chữ ký sai bị từ chối, webhook lặp lại không gây hậu quả, tiền về muộn được xử lý đúng cả hai nhánh.
- Cách ly tenant: tenant A không đọc hay sửa được dữ liệu của tenant B qua bất kỳ route nào.

## 7. Để builder tự quyết

- ORM (gợi ý Drizzle, vì dễ viết migration SQL thô cho exclusion constraint), thư viện auth (gợi ý better-auth, đăng nhập bằng email + mật khẩu), UI kit (gợi ý Tailwind + shadcn/ui).
- Cách chạy job định kỳ, cấu trúc thư mục, cách lưu ảnh logo và ảnh bìa (ổ đĩa hay S3 tương thích).
- Bố cục và giao diện chi tiết của trang đặt và trang quản lý, theo đúng tông màu thương hiệu hiện tại (nền tối, điểm nhấn emerald, font Be Vietnam Pro).
- Cách mã hóa khóa payOS khi lưu (ví dụ AES-GCM với khóa trong biến môi trường).

## 8. Các quyết định tôi tự đặt (người dùng kiểm tra khi đọc)

- Khách không cần OTP. Tiền cọc đã đủ để chống đặt ảo.
- Chủ sân đăng nhập bằng email + mật khẩu, không dùng OTP qua SĐT, để chưa tốn phí SMS.
- Có hai vai trò `owner` và `staff`.
- Thông báo cho chủ sân qua web push + email. Chưa dùng Zalo.
- Giữ chỗ 10 phút, bước giờ 30 phút.
- Giờ mở cửa được phép kéo qua nửa đêm (ví dụ 06:00–01:00). Một đơn có thể kéo qua 00:00 và vẫn thuộc "ngày hoạt động" bắt đầu nó trên lịch.
