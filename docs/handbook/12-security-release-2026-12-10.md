# 12 — Release vá bảo mật, vận hành và Caddy ngày 10/12/2026

## 1. Phạm vi

Release gom PR #3 và PR #4 (rebase vào `main`). Đây là release đầy đủ có sửa server, không phải thay file tĩnh như ngày 09/12. Không đổi schema (không thêm bảng/cột), không đổi dependency (`package-lock.json` giữ nguyên).

**PR #3 — vận hành:**
- Workflow backup media có kiểm tuổi snapshot `--max-age-hours 30`. Lịch hằng ngày từng được thêm nhưng đã gỡ cùng ngày (xem mục 7).
- Ping dead-man `BACKUP_HEARTBEAT_URL` cho workflow và `scripts/backup-db.sh`.
- `/api/health?deep=1` (cần `HEALTH_TOKEN`).
- Log lỗi 5xx có route/mã/`X-Request-Id`, đã che URL kết nối và token.
- Sửa nhỏ admin: handler thử lại email bị lặp, đường dẫn `/admin/`, menu tiếng Việt.

**PR #4 — bảo mật và độ tin cậy:**
- Đường dẫn theo tên (`/album/:key`, `/api/albums/:key`, route tải ảnh tương ứng) không mở gallery riêng tư nếu chưa có phiên gallery hoặc phiên admin.
- `/api/site` và dữ liệu nhúng không còn khóa `freelancer*`; lựa chọn trang chủ chỉ giữ album công khai.
- Email xác nhận gửi khách chỉ lặp lại tên đã làm sạch và dịch vụ trong danh sách của form.
- Mở khóa gallery thành công được hoàn lượt; đăng nhập admin không lộ email qua thời gian phản hồi.
- Tải ảnh: giới hạn 180 giây chỉ áp cho bước chuẩn bị; slot nhả trước khi stream; pool riêng cho ảnh portfolio; tên gói ZIP và số thứ tự ảnh nối tiếp; dọn thư mục tạm sót lại sau crash.
- Email: `Idempotency-Key` cho Resend; ghi nhận "đã gửi" lỗi thì không gửi lại ngay; lỗi 401/403 thử lại theo backoff.
- Migration PostgreSQL chạy dưới `pg_advisory_lock`, `lock_timeout` 5 giây; RLS chỉ bật cho bảng còn thiếu.

## 2. Release và bản phục hồi

| Mục | Giá trị |
|---|---|
| Source runtime | `45e4febd07df339d9c33383428f91b99c66a861a` — `docs: record Caddy client IP configuration behind Cloudflare` |
| Release folder | `20261210T053946291Z-c3ebf040` |
| Kích hoạt | 10/12/2026 lúc 13:00:49, giờ Việt Nam (06:00:49 UTC) |
| CI | PR #3 run 48470157096, PR #4 sau rebase run 48480834089: `test` (PostgreSQL 16) và `browser-smoke` **success** |
| Source rollback | `/var/www/chicongphoto-releases/rollback-20261210-active-ae74fd2` (source `ae74fd2` + giao diện `bc15069`) |
| `.env` trước release | `/root/chicongphoto.env.before-20261210-45e4feb` (0600) |
| Baseline trên VPS | `/var/backups/chicongphoto/production-baseline-20261210-45e4feb` — run `2026-12-10T05-41-17-464Z-7370f2f7-…`, **4.355 object**, verify đạt |
| Bản sao ngoài VPS | `../_chicong-local-archive/production-baseline-20261210-45e4feb/` trên máy thực hiện; verify đạt 4.355 object |
| Lease | `/var/backups/chicongphoto/activation-20261210-45e4feb-lease.json`, đã unlock |

**Trình tự đã chạy:**
1. Sao lưu source và `.env`.
2. Bật ba cờ pause, restart web, kiểm feedback API trả 503.
3. Lấy lease 2 giờ, `drain`, dừng `chicong-drive`.
4. Baseline vào bản sao hard link của baseline 30/10: tái dùng blob cũ, tải thêm ảnh mới, mất khoảng 11 phút. Verify trên VPS, rsync `--link-dest` về máy local và verify lại.
5. Dừng web, rsync source từ release (giữ `.env`/`node_modules`), đặt `DRIVE_SYNC_ENABLED=false` và thêm `HOST=127.0.0.1`.
6. Khởi động web, kiểm DB/media/route.
7. Bật worker, kiểm heartbeat.
8. Trả `DRIVE_SYNC_ENABLED=true` và ba cờ pause về `false`, restart.
9. Unlock lease, ghi `ACTIVATED`, `pm2 save`.

**Sự cố trong lượt:** thư mục trong gói release có quyền `700`, và `rsync -a` giữ nguyên quyền đó. Bước kiểm quyền của user `chicong-drive` dừng script khi web đang tắt. Đã `chmod 755` các thư mục `studio`, `scripts`, `certs`, kiểm lại bằng user worker rồi khởi động. Web gián đoạn khoảng 1–2 phút trong bước thay source. **Lần sau:** sau rsync luôn chuẩn hóa quyền thư mục, hoặc dùng `rsync -a --chmod=D755,F644`.

## 3. Kiểm tra sau kích hoạt (LIVE)

- **Qua domain thật:**
  - Trang chủ, `/portfolio`, `/about`, `/contact`, `/admin`, freelancer, `/api/health`, `/api/site` trả 200.
  - `/api/admin/albums` trả 401; session chưa đăng nhập trả `authenticated:false`.
  - Ảnh public giải mã WebP với `private,no-cache`.
  - `main.js` mới (menu "Bộ ảnh / Giới thiệu / Liên hệ") phục vụ đúng. Trình duyệt có thể giữ bản cũ tối đa khoảng 4 giờ do Browser Cache TTL của Cloudflare; bản cũ vẫn tương thích với server mới.
- **DB sau migration:**
  - 10 album (7 công khai, 2 riêng tư, 1 nháp), 1.546 ảnh, 31 lựa chọn, 1 inquiry, 0 handover/feedback/outbox.
  - Inventory media 4.355 object, thiếu 0, không có object thừa; khớp baseline.
- **Bản vá slug:** **cả 2 gallery riêng tư hiện có đều không đặt mật khẩu.** Trước release, gallery có thể mở bằng cách đoán slug. Sau release, `/api/albums/<slug>` và `/album/<slug>` trả 404, còn `/api/gallery/<id>` vẫn 200.
- **`/api/site`:** 0 khóa `freelancer*`.
- **Feedback:** khi pause trả 503 `FEEDBACK_PAUSED`; sau mở lại, link sai trả 403 `LINK_UNAVAILABLE`.
- **Node:** chỉ nghe `127.0.0.1:4173`. Worker `active`, heartbeat `idle`. Media control không owner, không writer/unknown/cleanup.

## 4. Caddy (cùng ngày, trước release)

`X-Forwarded-For` trước đây là IP edge Cloudflare, nên rate limit bị tính chung theo edge. Caddy đã được đổi sang `trusted_proxies` (dải Cloudflare) + `client_ip_headers CF-Connecting-IP` + `{client_ip}`; chi tiết và bản cũ xem ở [Hosting](../../HOSTING.md). Đã kiểm: request qua Cloudflare và request vào thẳng origin kèm `CF-Connecting-IP` giả đều tới Node với IP thật của người gọi.

## 5. Còn mở

- **Cấu hình chưa có giá trị:** `HEALTH_TOKEN` (web), `BACKUP_HEARTBEAT_URL` (GitHub environment `website-backup` và `.env` VPS cho cron SQL), uptime monitor. Workflow backup đã có lịch từ khi merge vào `main`; lượt chạy theo lịch đầu tiên cần được xem kết quả.
- **2 gallery riêng tư không mật khẩu:** ai có link `/gallery/<id>` vẫn xem/chọn/tải được, đúng thiết kế. Cân nhắc đặt mật khẩu nếu cần giới hạn người xem.
- **Nghiệm thu chưa làm:** email inbox thật, full cloud restore, kill/reboot worker giữa import, benchmark JPEG.

## 6. Release hiệu năng `9b574fd` (cùng ngày)

Release thứ hai trong ngày, gồm PR #6:
- `settings` được cache trong bộ nhớ ở production 30 giây; tiến trình web xóa cache ngay khi ghi cài đặt hoặc ảnh chân dung.
- `findAlbum` gộp thành 1 query.
- Pool PostgreSQL của web lên 6 (`DATABASE_POOL_MAX`); worker và công cụ vận hành giữ 3.

Không đổi schema hay dependency. Đo trước release: mỗi query tới Supabase Seoul mất khoảng 93 ms từ VPS Hà Nội.

| Mục | Giá trị |
|---|---|
| Source runtime | `9b574fdaf82023dfa865f6f417914cf5ce40d46d` — `perf: cut database round trips on public pages` |
| Release folder | `20261210T063614318Z-8b21176e` |
| Kích hoạt | 10/12/2026 lúc 13:58:35 giờ Việt Nam (06:58:35 UTC) |
| CI | run 48488168436: `test` và `browser-smoke` **success** |
| Source rollback | `/var/www/chicongphoto-releases/rollback-20261210-active-45e4feb` |
| `.env` trước release | `/root/chicongphoto.env.before-20261210-9b574fd` |
| Baseline | `/var/backups/chicongphoto/production-baseline-20261210-9b574fd`, run `2026-12-10T06-46-31-164Z-61ae7e0f-…`, 4.355 object, verify đạt trên VPS và bản sao `../_chicong-local-archive/production-baseline-20261210-9b574fd/` |

**Sự cố trong lượt:**
- **Lượt backup đầu bị ngắt giữa chừng.** Kết nối SSH của máy thực hiện bị đứt nên tiến trình trên VPS dừng theo. Run `2026-12-10T06-37-20-612Z-…` nằm lại ở trạng thái `copying`, chưa ghi snapshot và **không được dùng**. Lease vẫn còn hiệu lực; đã chạy lại bằng `nohup` (log `/root/baseline-9b574fd.log`) và đạt.
- **Thay source chạy bằng script tách khỏi SSH:** `/root/activate-9b574fd.sh`, log `/root/activate-9b574fd.log`. Script dùng `rsync --chmod=D755,F644` và tự khôi phục source rollback nếu một bước lỗi. Lượt này không cần đến rollback. Từ nay mọi bước dài trên VPS đều chạy theo cách này.

**LIVE sau kích hoạt:**
- **Dữ liệu và media:** DB 10 album, 1.546 ảnh, 31 lựa chọn, 1 inquiry. Inventory 4.355 object, thiếu 0.
- **Route, worker và lease:** các route chính trả 200, admin chưa đăng nhập trả 401, link feedback sai trả 403. Worker heartbeat `idle`, lease đã unlock.
- **Thời gian xử lý của server** (đo trên VPS, trung bình 3 lần):

| Route | Trước | Sau |
|---|---|---|
| Trang chủ | ~290 ms | ~179 ms |
| `/portfolio` | ~285 ms | ~176 ms |
| `/contact` | ~281 ms | ~172 ms |
| `/api/site` | 187 ms | 86 ms |
| `/api/portfolio` (lượt ấm) | 264–336 ms | ~196 ms |
| `/api/albums/:slug` | — | ~190 ms |

- **Trình duyệt, trang album, khi trình duyệt đã có sẵn ảnh:**
  - Thời gian trung bình mỗi ảnh giảm từ 747 ms còn 289 ms; chậm nhất từ 1.212 ms còn 851 ms.
  - LCP chưa cải thiện (khoảng 3 giây): trang chỉ hiển thị sau khi tải xong 27 module JS và hai API.
  - Lượt đầu với cache trống: LCP khoảng 5,9 giây.

**Còn mở về hiệu năng:**
- Nhóm 2: nhúng dữ liệu album vào HTML, chỉ tải module admin khi vào `/admin`, đánh version cho JS/CSS để cache lâu.
- Nhóm 3: thêm bản ảnh cỡ trung khoảng 1400px cho lưới ảnh.
- Cân nhắc chuyển DB sang vùng gần Việt Nam hơn.

## 7. Cấu hình sau release và phát hiện về backup tự động

- **Health check sâu:** đã đặt `HEALTH_TOKEN` (ngẫu nhiên, 32 byte) trong `.env` trên VPS và restart web. `/api/health?deep=1`:
  - Thiếu token: trả 401.
  - Có token (header Bearer hoặc query), gọi trực tiếp lẫn qua Cloudflare: trả 200. Cả 5 mục `database`, `storage`, `inquiryEmail`, `feedbackEmail`, `driveWorker` đều `ok`.
  - Token chỉ nằm trên VPS. Lấy bằng `ssh chicong-vps 'grep ^HEALTH_TOKEN= /var/www/chicongphoto/.env'` để cấu hình uptime monitor; không đưa token vào Git hay chat.
- **Workflow backup media chưa từng hoạt động.** Chạy tay chế độ `status` ([run 48492548811](https://github.com/conghc98vn/chicong-studio/actions/runs/48492548811)) thất bại với `Missing BACKUP_DRIVE_CLIENT_ID`.
  - Environment `website-backup` tồn tại nhưng **không có secret hay variable nào**, và repo cũng không có.
  - Đây là lượt chạy đầu tiên của workflow. Các "backup ngoài VPS" trước đây là baseline chạy tay từ VPS hoặc máy local, không qua GitHub Actions.
  - Chủ dự án quyết định **tạm chưa cần backup tự động**. Lịch 21:00 UTC đã được gỡ khỏi workflow, chỉ còn chạy tay. Khi bật lại, cần chọn nơi giữ credential cho runner backup: GitHub environment, hoặc chạy trên VPS bằng systemd timer.
- **Chưa cấu hình:** `BACKUP_HEARTBEAT_URL` và uptime monitor, vì cần tài khoản healthchecks.io và UptimeRobot của chủ dự án.
