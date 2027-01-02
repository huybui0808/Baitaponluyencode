# ONLUYENC++

ONLUYENC++ là website luyện lập trình C++20, hướng đến người học từ nhập môn đến các chủ đề nâng cao. Website cung cấp danh sách bài tập theo phần, đề bài, ví dụ, test mẫu, trình biên dịch chạy trong trình duyệt, lưu tiến độ, hồ sơ thành viên, bảng xếp hạng và công cụ quản trị bài tập.

## Chạy local ổn định

Trong thư mục dự án, chạy `node tools/serve-local.mjs` rồi mở `http://localhost:5500/`. Nếu cổng đang dùng, chạy `node tools/serve-local.mjs --port=5501` và mở `http://localhost:5501/`. Máy chủ chỉ lắng nghe trên máy hiện tại và không tự tải lại trang. Sau khi sửa tệp, làm mới trang bằng tay. Dừng máy chủ bằng `Ctrl+C`.

Nếu dùng VS Code Live Server, cấu hình trong `.vscode/settings.json` bỏ qua thư mục tạm và bản dựng. Khởi động lại Live Server để nhận cấu hình mới.

Với Five Server, `fiveserver.config.js` bỏ qua log và thư mục tự sinh khi theo dõi tệp. Dừng rồi bật lại Five Server để nạp cấu hình.

## Chuyển file C++ giữa các máy

Trong trình soạn bài hoặc trình soạn riêng, chọn **Chuyển file → Gửi bằng mã → Tạo mã chuyển file**. Ghi lại mã và nhập ở **Nhận bằng mã** trên máy khác. Sau khi nhận, có thể tải `.cpp` hoặc mở trong trình soạn. Hai máy cần kết nối Internet và dùng HTTPS hoặc localhost.

Để chuyển khi mất mạng, chọn **Chuyển file → Ngoại tuyến** trên cả hai máy. Máy gửi chọn **Tạo mã ngoại tuyến**, sau đó sao chép mã, tải file `.onluyen`, chia sẻ qua thiết bị nếu trình duyệt hỗ trợ, hoặc hiện QR. Máy nhận dán mã, chọn file hoặc quét từng khung QR. File lớn có thể vượt giới hạn QR và vẫn chuyển được bằng file `.onluyen`. Mỗi file C++ tối đa 1 MB.

Mã ngoại tuyến chứa toàn bộ mã nguồn và có thể dài. Chọn **Dùng mã không nén cho trình duyệt cũ** nếu máy nhận không đọc được mã nén. Mã này không được mã hóa hay xác thực người gửi. Chỉ chia sẻ với người tin cậy. Chế độ ngoại tuyến cần trang và tài nguyên đã được lưu trên cả hai máy từ lần truy cập có mạng. Camera cần quyền truy cập và HTTPS hoặc localhost.

Có thể chọn tối đa 20 bài hoặc tệp, tổng mã nguồn 1 MB. Với chế độ máy chủ, mã dùng được trong 12 giờ và không giới hạn lượt nhận hoặc mở. Sau khi hết hạn, máy chủ xóa bản ghi chứa mã định danh và tệp mã hóa trong lượt dọn định kỳ tiếp theo. Cloudflare D1 có thể lưu lịch sử khôi phục theo gói dịch vụ. Tệp đã tải về và mã ngoại tuyến vẫn nằm trên thiết bị. Mã nguồn được mã hóa trong trình duyệt trước khi tải lên Cloudflare. Giữ kín mã vì người có mã có thể nhận file. File nhận không tự chạy.

**Tùy chọn Gmail** vẫn cho phép tải `.cpp` và mở bản nháp Gmail khi cần. Gửi trực tiếp bằng Gmail hiện chưa được bật.

Trong trình soạn bài hoặc trình soạn riêng, chọn **Gửi qua Gmail**. Nút **Tải .cpp và mở Gmail** tải mã nguồn và mở thư mới; chọn biểu tượng kẹp giấy trong Gmail để đính kèm file vừa tải. Ở máy nhận, tải file về rồi dùng **Chọn .cpp** hoặc **Mở tệp** để nạp lại.

Tiêu đề mặc định ghi tên bài hoặc tên file và có thể sửa trước khi gửi. Tiêu đề rõ ràng giúp nhận biết thư nhưng không bảo đảm thư vào hộp thư đến. Kiểm tra tài khoản và người nhận khi dùng máy chung. File .cpp chỉ chứa mã nguồn, không gồm dữ liệu stdin hay kết quả chạy.

Có thể sửa nội dung thư từ mẫu “Kính gửi bạn”. Nút **Báo lỗi** mở bản nháp gửi đến `buitrunghuy0808@gmail.com`. Người dùng xem lại trước khi gửi. Báo lỗi không tự đính kèm mã nguồn.

Khi triển khai **Gửi trực tiếp qua Gmail**, chủ website cần bật Gmail API trong Google Cloud, cấu hình màn hình đồng ý OAuth và tạo OAuth client loại **Web application**. Thêm origin của website vào Authorized JavaScript origins, rồi điền **client ID** công khai vào `js/gmail-config.js`. Không đưa client secret vào frontend. Quyền `gmail.send` có thể cần Google xác minh khi phát hành rộng rãi; ở chế độ thử nghiệm, thêm tài khoản thử nghiệm trong Google Cloud. Giao diện hiện chưa gọi luồng OAuth này.

Các bước cấu hình cho localhost và website công khai

1. Mở Google Cloud Console, tạo hoặc chọn project, vào **APIs & Services → Library** và bật **Gmail API**.
2. Trong **Google Auth Platform**, cấu hình **Branding** và **Audience**. Chọn **External** nếu có người dùng Gmail ngoài tổ chức. Khi ở **Testing**, thêm Gmail của người gửi vào **Test users**.
3. Trong **Data Access**, thêm quyền `https://www.googleapis.com/auth/gmail.send`.
4. Vào **Clients → Create client → Web application**. Trong **Authorized JavaScript origins**, thêm `http://localhost` và origin đúng cổng đang chạy, ví dụ `http://localhost:5500`. Nếu dùng `127.0.0.1`, thêm origin tương ứng. Khi triển khai, thêm origin HTTPS của website.
5. Sao chép **Client ID** vào `GMAIL_CLIENT_ID` trong `js/gmail-config.js`. Tải lại trang và thử bằng tài khoản đã thêm vào Test users.

Gửi cho nhiều người dùng có thể cần xác minh OAuth của Google. Giữ client secret ngoài mã frontend và repository.

## Chấm bài và quyền riêng tư

- Chương trình C++ được biên dịch và chạy bằng WebAssembly trong trình duyệt, không gửi mã nguồn đến dịch vụ biên dịch trực tuyến.
- Khi chấm một bài, website chạy toàn bộ test được cấu hình cho bài đó và tổng hợp kết quả. Chạy thử input riêng không cập nhật điểm bài.
- Bộ chấm phân biệt kết quả đúng, sai, lỗi biên dịch, lỗi chạy, quá thời gian và trường hợp đúng thuật toán nhưng sai cách trình bày.
- Test mẫu giúp người học tự kiểm tra. Vì chương trình và dữ liệu chấm chạy phía trình duyệt, đây là công cụ luyện tập; không nên dùng làm hệ thống thi có test bí mật.
- Supabase phục vụ tài khoản, tiến độ, lịch sử nộp và danh mục bài đã xuất bản. Quyền đọc mã nguồn bài nộp cần được bảo vệ bằng chính sách/RPC phía cơ sở dữ liệu.

## Triển khai Cloudflare Workers

- Trong Workers Builds, kết nối repository và chọn nhánh `main`, thư mục gốc là `/`, lệnh deploy là `npx wrangler deploy`. `wrangler.jsonc` tự chạy `node cloudflare-build.mjs` trước khi triển khai.
- Script tạo `cloudflare-assets/` từ tài nguyên web và kiểm tra các import, tệp cache offline, manifest trước khi tải lên. Có thể chạy riêng bằng `node cloudflare-build.mjs` để kiểm tra.
- Hai tệp compiler lớn được Worker chuyển tiếp từ GitHub Pages. Cần bật GitHub Pages cho repository và giữ các tệp compiler tương ứng tại địa chỉ đã cấu hình trong `cloudflare-worker.js`.
- Sau khi deploy, kiểm tra trang chủ và `/editor.html`, đăng nhập rồi chấm đủ một bài để xác nhận lịch sử và điểm được lưu trên Supabase.
- Trước khi triển khai luồng chuyển tệp mới, chủ dự án cần áp dụng các migration D1 `cloudflare/transfer-migrations/0005_file_transfer_opens.sql` và `cloudflare/transfer-migrations/0006_file_transfer_ttl.sql` theo thứ tự. Đồng bộ bản nháp theo tài khoản cần migration Supabase `supabase/migrations/20270101182148_account_code_drafts.sql`.
- Migration 0006 chỉ rút hạn các bản 24 giờ nhận diện được qua thời hạn còn lại. Bản cũ không có giờ tạo nên các bản chưa xác định được giữ đến hạn đã lưu, tránh xóa nhầm mã 12 giờ mới. Sau khi áp dụng, mã tạo mới hết hạn sau 12 giờ và được dọn ở lượt định kỳ tiếp theo.

## Thành phần chính

- `index.html`, `css/`, `js/`: giao diện, điều hướng, trình soạn thảo và logic ứng dụng.
- `data/part*.json`: bộ bài tập dự phòng cho chế độ offline; `data/manifest.json` khai báo các phần.
- `workers/`, `vendor/cpp-compiler/`: Web Worker và compiler C++20 chạy tại thiết bị.
- `sw.js`: cache tài nguyên để hỗ trợ sử dụng offline sau lần tải đầu.
- `cloudflare-worker.js`, `wrangler.jsonc`: phục vụ tài nguyên compiler lớn trên Cloudflare.

Không đưa khóa bí mật, file môi trường, dữ liệu tài khoản, SQL quản trị hoặc tài liệu nội bộ lên repository công khai. Publishable key phía trình duyệt không thay thế chính sách RLS; không đặt service-role key ở frontend.

## Vai trò của AI và quản trị viên

Quản trị viên xác định mục tiêu, quy tắc sản phẩm, nội dung bài, tiêu chí chấm và duyệt kết quả. AI đã hỗ trợ đọc cấu trúc dự án, đề xuất và sửa một số phần giao diện, JavaScript, dữ liệu bài tập, kiểm tra và tài liệu theo yêu cầu. Không thể đưa ra tỷ lệ phần trăm đáng tin cậy cho lượng mã do AI tạo nếu không có quy trình đo nguồn gốc từng dòng; vì vậy dự án không tự công bố một con số phần trăm. Quản trị viên chịu trách nhiệm xem xét, thử nghiệm và quyết định phát hành thay đổi.

## Thêm bài

Bài mới được quản trị viên nhập qua công cụ quản lý hoặc thêm vào một file JSON phần mới. Khi dùng offline, cập nhật manifest và đưa JSON cùng các tài nguyên cần thiết vào bản phát hành. Khi dùng online, bài cần được xuất bản vào Supabase. Xem cấu trúc hiện hành trong `data/part1.json` đến `data/part5.json` trước khi tạo dữ liệu mới.
