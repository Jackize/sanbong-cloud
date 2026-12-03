# Triển khai SanBong sau Traefik + Cloudflare

Ứng dụng đặt sân chạy ở `app.sanbong.cloud` và mỗi chủ sân ở một tên miền con `<slug>.sanbong.cloud`.
Mỗi tên miền con cần chứng chỉ, nên dùng chứng chỉ wildcard `*.sanbong.cloud` qua DNS challenge của Cloudflare
(HTTP challenge không cấp được wildcard). Router của trang landing (`sanbong.cloud`) vẫn dùng resolver `letsencrypt` hiện có.

## 1. Tạo API token Cloudflare

1. Cloudflare Dashboard, My Profile, API Tokens, Create Token, Custom token.
2. Quyền: `Zone` / `DNS` / `Edit`. Phạm vi zone: chỉ zone `sanbong.cloud`.
3. Lưu token, chỉ hiển thị một lần.

## 2. Cấu hình Traefik (cấu hình tĩnh)

Thêm resolver `cloudflare` bên cạnh `letsencrypt`:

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

Đặt biến môi trường cho container Traefik (không commit token vào git):

```
CF_DNS_API_TOKEN=<token ở bước 1>
```

Khởi động lại Traefik để nạp cấu hình. Traefik v3 dùng cú pháp `HostRegexp(`^[a-z0-9-]+\.sanbong\.cloud$`)`
như trong `docker-compose.yml`; với Traefik v2 thay bằng `HostRegexp(`{sub:[a-z0-9-]+}.sanbong.cloud`)`.

## 3. DNS

Trong zone `sanbong.cloud` thêm hai bản ghi `A` trỏ về IP server:

| Loại | Tên | Giá trị |
| ---- | --- | ------- |
| A    | `*`   | IP server |
| A    | `app` | IP server |

Bật proxy (đám mây cam) hoặc chỉ DNS (đám mây xám) đều được. Nếu bật proxy, đặt SSL/TLS mode của Cloudflare
là Full (strict).

## 4. Biến môi trường

Không ghi đè `.env` gốc: file đó đang chứa cấu hình của service `api` (form liên hệ: `RESEND_API_KEY`, `MAIL_TO`, ...)
và không được chứa mật khẩu database. Mật khẩu Postgres đặt trong file riêng `db.env`, chỉ `db` và `db-backup` đọc.

```
cp -n app/.env.example app/.env      # -n: không ghi đè nếu đã có
cp -n db.env.example db.env
chmod 600 app/.env db.env
```

Sửa `db.env`: đặt `POSTGRES_PASSWORD` (chỉ chữ và số). Sửa `app/.env` (xem khối "Production" cuối file mẫu):
`DATABASE_URL=postgres://sanbong:<POSTGRES_PASSWORD>@db:5432/sanbong`, `ROOT_DOMAIN=sanbong.cloud`,
`APP_URL=https://app.sanbong.cloud`, `BETTER_AUTH_SECRET` và `PAYOS_CONFIG_KEY` (`openssl rand -base64 32`).
`UPLOAD_DIR` do `docker-compose.yml` đặt (`/data/uploads`). Resend và VAPID là tùy chọn.
Lưu ý: `POSTGRES_PASSWORD` chỉ được đặt khi tạo volume `pgdata` lần đầu; đổi sau đó phải đổi bằng `ALTER USER`.

Thư mục dữ liệu trên host (container app chạy bằng user không phải root, uid 1001):

```
mkdir -p uploads backups
sudo chown 1001:1001 uploads
```

Thư mục `backups` cần ghi được bởi user của container `db-backup` (ví dụ `chmod 777 backups` nếu gặp lỗi quyền).

## 5. Chạy

```
docker compose up -d --build app db db-backup
docker compose logs -f app     # thấy "Migrations applied" rồi "[sweeper] started"
```

Container `app` tự chạy migration khi khởi động, và dọn các đơn giữ chỗ hết hạn mỗi 60 giây.
Database chỉ nằm trong mạng riêng `sanbong-db` (cùng `app` và `db-backup`); `web` và `api` không truy cập được.

## 6. Tạo superadmin

```
docker compose exec app node scripts/create-superadmin.js <email> <password>
```

Đăng nhập tại `https://app.sanbong.cloud/login`, rồi tạo chủ sân ở `/admin`.

## 7. Sao lưu và khôi phục

`db-backup` chạy mỗi ngày (`@daily`), lưu vào `./backups`, giữ 7 ngày, 4 tuần, 6 tháng.
Bản sao lưu là SQL thuần nén gzip, không có lệnh xóa bảng cũ, nên phải khôi phục vào database trống.

```
docker compose stop app db-backup
docker compose exec db psql -U sanbong -d postgres -c 'DROP DATABASE sanbong' -c 'CREATE DATABASE sanbong'
gunzip -c backups/daily/sanbong-<ngày>.sql.gz | docker compose exec -T db psql -U sanbong -d sanbong
docker compose start app db-backup
```

Không được có kết nối nào khác tới database `sanbong` khi chạy `DROP DATABASE` (nếu không sẽ báo lỗi
"being accessed by other users"): vì vậy dừng `app` và `db-backup` trước, và không mở `psql` nào khác.
Image backup được ghim tag `prodrigestivill/postgres-backup-local:16` để pg_dump cùng phiên bản với Postgres 16.
Nếu khôi phục một bản sao lưu cũ tạo bằng pg_dump mới hơn (image không ghim tag), psql có thể báo lỗi vô hại
`unrecognized configuration parameter "transaction_timeout"`; dữ liệu vẫn được khôi phục đầy đủ.
Bảng `drizzle` được khôi phục cùng dữ liệu nên migration không chạy lại khi `app` khởi động.
Ảnh tải lên nằm ở `./uploads`, cần sao lưu riêng.
