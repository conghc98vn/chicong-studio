# 11 — Thanh lựa chọn gallery gọn, cập nhật production ngày 09/12/2026

## 1. Phạm vi thay đổi

- Gallery khách: thanh dưới (số ảnh đã lưu, chỉ xem ảnh đã lưu, tải ảnh) giữ **một hàng dạng viên thuốc** trên mọi bề rộng; bỏ khối CSS mobile ép thanh xuống hai hàng.
- Bỏ nút **Gửi lựa chọn** và dòng trạng thái “Studio đã nhận…” khỏi gallery, cùng luồng gửi phía client (`submitSelection`, `updateSubmissionUI`).
- Không đổi server, schema, dependency hoặc API. Endpoint `POST /api/gallery/:id/submit` vẫn còn và vẫn kiểm revision; lưu/bỏ lưu, đồng bộ nhiều tab và tải JPG/ZIP giữ nguyên.

**Hệ quả nghiệp vụ:** khách không còn tạo submission từ giao diện, nên gallery mới không bật khóa “thay đổi Drive cần studio duyệt”. Gallery đã có submission từ trước vẫn giữ cờ duyệt. Studio xem lựa chọn qua bộ lọc **Khách chọn** và xuất CSV như cũ.

## 2. Release

| Mục | Giá trị |
|---|---|
| Source | `bc150692a55e0423a31caef94b27dfa1248c4a1c` — `feat: compact client gallery toolbar and remove submit button` |
| Release stage | `20261209T104529768Z-f980536e` (`npm run deploy:vps -- --stage`) |
| Kích hoạt | 09/12/2026 khoảng 17:50, giờ Việt Nam |
| File thay trên live | `studio/web/main.js`, `studio/web/public.css` |
| Rollback | `/var/www/chicongphoto-releases/rollback-20261209-web-c865df9/studio/web/`; nhật ký `/var/www/chicongphoto/WEB-HOTFIX.log` |

**Cách kích hoạt khác quy trình đầy đủ ở [Hosting](../../HOSTING.md):** so từng file giữa release stage và `/var/www/chicongphoto` chỉ khác đúng hai file tĩnh trên. Express phục vụ `/app` từ đĩa (`maxAge:0`), nên hai file được sao lưu rồi thay tại chỗ (giữ quyền `644 root:root`, kiểm SHA-256 khớp bản stage). Không dừng/restart PM2 hoặc worker, không lấy maintenance lease, không chụp baseline DB/media, không chạy migration, không đổi cờ pause. `release-manifest.json` trên live vẫn trỏ release `20261030T030925409Z-79812111`; phần server đang chạy vẫn là source `ae74fd2`.

Chỉ áp dụng cách thay file tĩnh này khi so sánh chứng minh không có file server/tool/dependency nào khác. Mọi thay đổi khác vẫn theo quy trình kích hoạt đầy đủ.

## 3. Kiểm thử

- `npm test` local: **533 test, 481 pass, 52 skip, 0 fail**; `npm run check`: **220 file** đạt.
- Browser local (Playwright ngoài project): `gallery-layout-isolation`, `gallery-sync-browser`, `album-password-form`, `gallery-download-browser` đạt; ảnh chụp 390px xác nhận thanh một hàng.
- `drive-sync-browser` local dừng ở bước liên kết Drive phía admin (strict-mode locator), trước đoạn test đã sửa; chưa chạy được phần gửi lựa chọn qua API trong lượt local.
- [GitHub Actions run 48284745594](https://github.com/conghc98vn/chicong-studio/actions/runs/48284745594) đúng SHA `bc15069`: `test` và `browser-smoke` **success**.

## 4. LIVE smoke

- `https://chicongphoto.vn/api/health` trả 200.
- `/app/main.js` và `/app/public.css` qua domain thật phục vụ bản mới (không còn `submit-selection`/`data-submission-status`).
- Cloudflare trả `cache-control: public, max-age=14400`: trình duyệt đã mở gallery có thể giữ file cũ tối đa khoảng 4 giờ; bản cũ vẫn hoạt động bình thường.

Chưa mở gallery thật của khách bằng mật khẩu để xem trực tiếp; không sửa dữ liệu khách, không chạy Drive import, không gửi email.
