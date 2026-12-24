# Bộ tra cứu GDT, MST và BHYT

## Kết quả phân tích ba ứng dụng cũ

Các gói `GDT.zip`, `MST.zip` và `BHYT.zip` chứa bản chạy Windows, không có source `.py` rõ ràng. Các EXE chính được đóng gói bằng PyInstaller/Python 3.11. Phân tích tĩnh bytecode, log, SQLite, workbook xuất và batch file cho thấy cả ba dùng Playwright để điều khiển Chrome, SQLite để lưu hàng đợi, rồi xuất Excel.

| Module | Dữ liệu đầu vào | Trang tra cứu | Dữ liệu kết quả | File xuất cũ |
| --- | --- | --- | --- | --- |
| GDT | MST | `tracuunnt.gdt.gov.vn` | MST đầu vào, tên, CCCD tìm được, thông tin phụ, trạng thái, ngày lấy | `KET_QUA_GDT.xlsx` |
| MST | ID/CCCD | `masothue.com` | ID, mã số thuế/kết quả, trạng thái, ngày lấy | `KQID_Export.xlsx` |
| BHYT | Mã thẻ, họ tên, ngày sinh | Cổng tra cứu BHXH Việt Nam | Dữ liệu tra cứu, trạng thái, ngày lấy | `KETQUA_Export.xlsx` |

### Luồng cũ

- GDT chọn cột có tên chứa `MST`, thêm MST mới vào hàng đợi `wait`, tra cứu tuần tự, rồi ghi `name`, `output_mst`, `extra_info`, `status` và `fetch_date` vào `gdt_records`.
- MST chọn cột ID và có thể đồng bộ kết quả cũ; bản ghi lỗi được đưa về `retry`. Database dùng `mst_records(id, ket_qua, fetch_date, status)`.
- BHYT nhận ID/mã thẻ, tên, ngày sinh và kết quả cũ; bản ghi mới hoặc lỗi được xếp vào `wait`/`retry`. Database dùng `bhyt_records(ma_the, ho_ten, ngay_sinh, ket_qua_1, fetch_date, status)`.
- Cả ba có bước kiểm tra license với dịch vụ ngoài. Source và cấu hình server license không có trong ZIP dưới dạng source thông thường, nên bản Rust không nhúng lại secret trích từ EXE.
- Tool so sánh BHYT truy vấn cột `ketqua_2`, nhưng database và `main.exe` trong ZIP chỉ tạo `ket_qua_1`; phần so sánh cũ không tương thích với schema đi kèm.

## Ranh giới dữ liệu và tra cứu

- Một số workbook đầu vào/đầu ra bắt đầu bằng magic `SCDSA004`, dấu hiệu của container tài liệu được bảo vệ. Bản mới chỉ nhận XLSX đọc được; không tự giải mã hoặc bỏ lớp bảo vệ. Người dùng cần xuất bản XLSX hợp lệ bằng quy trình được cấp quyền. [Tham khảo nhận diện SCDSA](https://github.com/edwardkim/rhwp/issues/1982)
- `GDT.zip` chứa Chrome profile đầy đủ, gồm cookie, dữ liệu đăng nhập và extension state. Bản mới chỉ chuyển các bản ghi SQLite người dùng chọn; không sao chép browser profile hay cookie.
- `BHYT/Worker_Farm_Token.exe` lấy token reCAPTCHA cùng cookie rồi gửi tới một token pool. Bản mới không có CAPTCHA solver, VPN rotation hoặc token pool. Người dùng tự thao tác CAPTCHA trên trang tra cứu và lưu kết quả vào hồ sơ trong app.
- Dữ liệu MST, CCCD và BHYT được lưu cục bộ, không ghi nội dung nhạy cảm vào log.

## Thiết kế bản Rust

- Tauri desktop shell, React UI hiện có thể dùng lại cho các bảng và biểu mẫu; xử lý dữ liệu, SQLite, nhập/xuất và di trú viết bằng Rust.
- Một database chung phân biệt dịch vụ `gdt`, `mst`, `bhyt`; có trạng thái chờ/thử lại/hoàn tất và lịch sử kết quả BHYT lần 1/lần 2.
- Tạo các workspace webview con cho Zalo, Facebook và ba trang tra cứu, mỗi trang có profile bền riêng để giữ cookie và phiên đăng nhập. Tauri hiện cung cấp child webviews cùng `profile_identifier`; API child-view vẫn yêu cầu feature `unstable`, nên phải pin phiên bản và kiểm tra trên Windows trước khi phát hành. [Tài liệu child webview](https://docs.rs/tauri/latest/tauri/webview/struct.WebviewBuilder.html), [profile isolation](https://docs.rs/tauri/latest/tauri/webview/struct.WebviewBuilder.html#method.profile_identifier)
- Trên Windows, app tải gói ZChat 17.7.66 đã được chủ sở hữu cung cấp, bung vào thư mục dữ liệu app và mở dashboard/settings/analytics trong webview Zalo. Tauri chỉ hỗ trợ nạp Chrome extension trên Windows/WebView2; macOS vẫn có tab Zalo web nhưng không có các trang extension.
- Màn hình tra cứu hỗ trợ chọn hồ sơ, sao chép dữ liệu cần nhập, nhập kết quả do người dùng lấy từ website, lưu, thử lại và xuất Excel.
- Di trú từ ba database cũ theo từng file do người dùng chọn; không đóng gói dữ liệu mẫu cá nhân vào source hoặc installer.

Phạm vi hiện tại của crate này là ba công cụ trong ZIP. App Quản Lý Hồ Sơ đang chạy vẫn nằm nguyên ở thư mục gốc trong lúc xây bản Rust mới.

## Chạy bản mới

Trong thư mục `rust-app`:

```sh
npm install
npm run dev
```

Các lệnh build:

```sh
npm run check:rust
npm run build:frontend
npm run build -- --bundles dmg
```

Trên Windows, dùng `npm run build -- --bundles nsis`. Phiên đăng nhập web được lưu riêng cho Zalo, Facebook, GDT, MST và BHYT; Tauri hỗ trợ profile bền riêng trên macOS 14+ và Windows/WebView2 101+. Linux chưa có persistence profile qua API này. Các trang web chạy trong vùng nội dung của app; website có thể yêu cầu người dùng đăng nhập lại theo chính sách riêng của họ.

Trong màn hình từng module, có thể nhập XLSX đọc được, nhập database SQLite cũ tương ứng, thêm mã thủ công, lưu kết quả/lịch sử, đánh dấu thử lại và xuất XLSX. File đầu vào có magic `SCDSA` sẽ được báo là workbook được bảo vệ; app không giải mã file.
