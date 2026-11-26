# My Space dưới dạng Claude artifact

Đóng gói **My Space** (Viết, Vẽ, Khung ảnh), **TanFlow** (chế độ Làm việc) và **Sổ tập Tân**
(chế độ Sức khỏe) thành một Claude artifact. Dữ liệu lưu trên cloud của tài khoản Claude
(khả năng `db` của artifact), ảnh tiến độ lưu trong kho tài sản (`assets`) của artifact.

## Build

Cần ba repo nằm cạnh nhau, đã cài dependency:

```
my-space/            repo này (thư mục artifact/ ở đây)
so-tap-tan/          hoặc đặt SOTAP_DIR
tanflow/             hoặc đặt TANFLOW_DIR
```

```bash
cd artifact
npm install
node build.mjs          # ra dist/: index.html (trang chính) + JS, phông, âm thanh
node test/smoke.mjs     # mở từng chế độ với window.claude giả, chụp màn hình vào .shots/
node test/flow.mjs <Weights.csv> .shots   # viết -> cloud, nhập CSV, xuất .zip, mở "máy mới"
```

Đăng lên claude.ai: trang chính là `dist/index.html`, các file khác liệt kê trong
`dist/files.json` (thư mục gốc `dist/`). Khả năng: `db` (luật: chỉ chủ artifact đọc/ghi),
`assets`, `downloads`.

## Cách hoạt động

- `src/cloud/`: lớp lưu trữ. `table.ts` cắt bản ghi lớn thành mẩu ≤ 60 nghìn ký tự (kho giới
  hạn 256 KiB mỗi tài liệu). `mirror.ts` là hàng đợi đẩy thay đổi từ máy lên kho (gom sau ~1 giây,
  tự thử lại, nhớ hàng đợi qua lần tải lại). `downloads.ts` chuyển mọi nút Tải/Xuất sang hộp thoại
  lưu file của Claude.
- My Space: Dexie (IndexedDB) vẫn là bản làm việc trên máy; `src/myspace/cloud-dexie.ts` tải bản
  trên kho về lúc mở app và đẩy mỗi giao dịch đã ghi xong lên kho. Bảng `ms_documents`,
  `ms_boards`, `ms_folders`, `ms_pages`, `ms_pageDocs`.
- TanFlow: các khoá `focusflow-*` của localStorage, bảng `tf`. Giao diện và ngôn ngữ theo My Space.
  Nhạc YouTube và nền video Pexels (cần máy chủ ngoài, artifact chặn) được thay bằng âm thanh tạo
  bằng Web Audio (`src/tanflow/ambient.ts`) và nền gradient sẵn có.
- Sổ tập Tân: mỗi ngày một bản ghi trong bảng `st_days` (cân nặng, buổi tập, các hiệp, ảnh), thay
  cho Google Sheet. Không còn mật khẩu riêng.
- Ba app có CSS đụng tên nhau: lúc build, CSS của Sổ tập Tân và TanFlow được thu hẹp vào khung
  `.ms-sotap` / `.ms-tanflow` (media query theo bề rộng thành container query, `vh` thành chiều cao
  khung), còn CSS của My Space bị chặn không lọt vào hai khung đó.
- Các file thay thế bản gốc nằm trong `src/sotap`, `src/tanflow`, `src/myspace`; bảng
  `OVERRIDES` trong `build.mjs` liệt kê file nào thay file nào. Mã gốc ba repo không bị sửa.

## Sao lưu, chuyển tài khoản

Cài đặt > Dữ liệu và sao lưu: tải một file `.zip` (định dạng sao lưu gốc của My Space, dữ liệu
TanFlow, số liệu tập dạng JSON và CSV cùng cột với Google Sheet cũ, ảnh). Ở tài khoản Claude mới,
mở artifact rồi Nhập dữ liệu và chọn file `.zip` đó. Ô Nhập cũng nhận file sao lưu My Space cũ,
dữ liệu TanFlow cũ (dán JSON), CSV từ Google Sheet và ảnh đặt tên theo ngày.
