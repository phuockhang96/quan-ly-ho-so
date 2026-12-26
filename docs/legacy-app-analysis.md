# Tra cứu hồ sơ trên Windows

## Chuyển dữ liệu từ các công cụ cũ

Trong **Tra cứu GDT / MST / BHYT**, chọn công cụ rồi bấm **Nhập ZIP / SQLite**. Có thể chọn trực tiếp gói cũ hoặc tệp cơ sở dữ liệu bên trong. Nếu đã có tệp chuyển dữ liệu tổng hợp của Quản Lý Hồ Sơ, chỉ cần chọn tệp đó một lần ở bất kỳ tab tra cứu nào. Thông báo sẽ liệt kê các tab vừa nhập.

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

- **GDT** nhận MST hoặc ID. Chọn **Điền hồ sơ tiếp theo**, nhập CAPTCHA trên trang rồi gửi tra cứu. Ứng dụng tự theo dõi trang và mở kết quả trong biểu mẫu để kiểm tra. Chọn **Lưu và điền hồ sơ tiếp** để chuyển sang mã sau. Nếu có nhiều dòng kết quả, dùng **Nhập tay** để chọn đúng thông tin.
- **Mã số thuế** nhận ID, MA_SO, CMND hoặc CCCD. Trang web chạy ẩn trong tab này. Bấm **Chạy tự động** để xử lý hồ sơ chờ trước, sau đó đến hồ sơ thử lại. Khi gặp trang yêu cầu kiểm tra hoặc chưa xác định được kết quả, hàng đợi tạm dừng. Bấm **Dừng tra cứu** hoặc rời tab để dừng. Hàng đã lưu vẫn nằm trong lịch sử.
- **BHYT** nhận mã thẻ, tên và ngày sinh, kể cả các cột ID, NAME và DOB. Có thể điền từng hồ sơ, xác nhận trên trang, lấy kết quả và lưu hai lần tra cứu. **So sánh lần 1/2** chỉ so sánh các hồ sơ có đủ hai kết quả và xuất những dòng khác nhau ra `So_Sanh_Khac_Biet.xlsx`. Bảng kết quả thông thường vẫn có sáu cột như bản cũ.

## Phạm vi phục dựng

Có thể đối chiếu cấu trúc SQLite, các tệp khởi chạy, Excel và bytecode Python 3.11 trong ba gói gốc. Mã dịch ngược của chương trình chính BHYT bị thiếu một số nhánh. Công cụ so sánh cũ dùng cột kết quả thứ hai nhưng bảng SQLite trong gói chỉ có cột thứ nhất. Bản tích hợp lưu thêm kết quả thứ hai cho tính năng so sánh.

Phiên bản tích hợp dùng cửa sổ chính và cơ sở dữ liệu chung của Quản Lý Hồ Sơ. Bản này yêu cầu xác nhận CAPTCHA trực tiếp trên trang, chưa có tra cứu BHYT tự động và không chạy các chương trình nền, cấu hình VPN hoặc hồ sơ Chrome trong gói cũ.
