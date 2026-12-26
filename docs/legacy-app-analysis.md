# Tra cứu hồ sơ trên Windows

## Chuyển dữ liệu từ các công cụ cũ

Trong **Tra cứu MST / GDT / BHYT**, chọn công cụ rồi bấm **Nhập ZIP / SQLite**. Có thể chọn trực tiếp gói cũ hoặc tệp cơ sở dữ liệu bên trong. Nếu đã có tệp chuyển dữ liệu tổng hợp của Quản Lý Hồ Sơ, chỉ cần chọn tệp đó một lần ở bất kỳ tab tra cứu nào. Thông báo sẽ liệt kê các tab vừa nhập.

| Tab | Tệp đọc từ ZIP | Tệp kết quả mặc định |
| --- | --- | --- |
| GDT | `GDT/tool_core/gdt_data.db` | `KET_QUA_GDT.xlsx` |
| Mã số thuế | `MST/core/mst_data.db` | `KQID_Export.xlsx` |
| BHYT | `BHYT/core/bhyt_data.db` | `KETQUA_Export.xlsx` |

Ứng dụng đọc cơ sở dữ liệu trong bộ nhớ, tạo bản sao lưu dữ liệu hiện tại trước khi nhập và bỏ qua các mã đã có kết quả khi nhập SQLite. Tất cả các bảng trong tệp tổng hợp được nhập trong cùng một giao dịch. Nếu có lỗi khi đọc một bảng, các thay đổi trong giao dịch bị hủy. Không cần giải nén thư mục Chrome hay chạy chương trình cũ.

**Nhập Excel** đọc trang nhập liệu đầu tiên. Bấm **Tải mẫu Excel** trong mỗi tab để lưu mẫu có đúng tiêu đề cột. Tệp mẫu có thêm trang hướng dẫn và ví dụ riêng, ứng dụng chỉ đọc trang nhập liệu. Hãy giữ cột mã ở định dạng văn bản để giữ các số 0 ở đầu. Nếu tệp được bảo vệ bằng SCDSA, hãy dùng bản XLSX đã xuất từ ứng dụng gốc hoặc nhập cơ sở dữ liệu tương ứng.

Trước khi nhập một danh sách mới, có thể bấm **Xóa toàn bộ danh sách** trong tab hiện tại. Ứng dụng hỏi xác nhận, tạo bản sao lưu rồi xóa hồ sơ và lịch sử của riêng tab đó.

Sau mỗi đợt nhập ở tab **Hồ sơ**, ứng dụng lọc CCCD có đúng 9 chữ số từ hợp đồng thuộc đợt vừa nhập, rồi tự thêm các mã mới vào hàng đợi **Mã số thuế**. Mã đã có trong hàng đợi được giữ nguyên để tránh tạo trùng. Bấm **Chạy tự động** trong tab Mã số thuế để bắt đầu tra cứu.

## Tra cứu và lưu kết quả

Mặc định mở tab Mã số thuế trước, sau đó GDT, BHYT. Bấm **Chạy tự động** ở bất kỳ tab nào. Mỗi tab có một hàng đợi ở tiến trình chính: hồ sơ mới trước, hồ sơ thử lại sau; dữ liệu đã lưu giữ nguyên. Đổi tab hoặc mở phần khác trong app không dừng hàng đợi. Xem tiến độ và dừng riêng từng hàng đợi ngay thanh bên. Lỗi kết nối và timeout được thử lại có thời gian chờ tăng dần; kết quả mơ hồ phải được kiểm tra.

- **GDT** nhận MST hoặc ID; CMND/CCCD 9 hoặc 12 chữ số được điền vào ô định danh của cổng GDT. App điền từng hồ sơ, chờ người dùng nhập mã xác nhận và bấm Tra cứu trên trang chính thức, tự đọc MST/tên/cơ quan/trạng thái, lưu và chuyển hồ sơ sau. Nhiều kết quả được đưa vào nhóm cần kiểm tra.
- **Mã số thuế** chạy nền như trước: tra cứu, đối chiếu, tự lưu, tự thử lại khi lỗi tạm thời.
- **BHYT** nhận mã thẻ hoặc mã định danh, họ tên và ngày sinh. App tự điền cả ba trường, chờ xác minh và gửi tra cứu chính thức, đọc và lưu kết quả, chuyển hồ sơ tiếp theo. Khi tra cứu lại hồ sơ đã có kết quả lần 1, giữ nguyên lần 1 và lưu vào lần 2. **So sánh lần 1/2** xuất những hồ sơ khác nhau ra `So_Sanh_Khac_Biet.xlsx`.

GDT và BHYT có bước xác minh do cổng nhà nước yêu cầu. Ứng dụng không giải CAPTCHA, đọc mã/token hoặc bỏ qua xác minh; click trang xác minh để hoàn thành bước đó rồi hàng đợi tiếp tục. Nếu có API chính thức được cấp cho tổ chức, có thể tích hợp riêng theo tài liệu và phạm vi quyền truy cập.

## Phạm vi phục dựng

Có thể đối chiếu cấu trúc SQLite, các tệp khởi chạy, Excel và bytecode Python 3.11 trong ba gói gốc. Mã dịch ngược của chương trình chính BHYT bị thiếu một số nhánh. Công cụ so sánh cũ dùng cột kết quả thứ hai nhưng bảng SQLite trong gói chỉ có cột thứ nhất. Bản tích hợp lưu thêm kết quả thứ hai cho tính năng so sánh.

Phiên bản tích hợp dùng cửa sổ chính và cơ sở dữ liệu chung của Quản Lý Hồ Sơ. Bản này yêu cầu xác nhận CAPTCHA trực tiếp trên trang và chạy hàng đợi độc lập ở tiến trình chính; không chạy các chương trình nền, cấu hình VPN hoặc hồ sơ Chrome trong gói cũ.
