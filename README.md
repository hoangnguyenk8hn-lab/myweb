# Diagram Draw

Ứng dụng vẽ hình học, lưu đồ và đồ thị bằng React, TypeScript và SVG. Giao diện tiếng Việt, dùng được với chuột, bút và màn hình cảm ứng. Bản vẽ được lưu trong trình duyệt trên máy đang dùng.

## Mở ứng dụng

Dùng Node.js từ 22.19, khuyến nghị 22.23.2 để trùng môi trường CI. Chạy trong thư mục chứa `package.json`.

```sh
npm ci
npm run dev
```

Mở [localhost:5173](http://localhost:5173) hoặc địa chỉ mà terminal hiển thị. Lần đầu mở, nếu chưa có dữ liệu cũ, ứng dụng tạo một bản minh họa định lý Pythagore có thể chỉnh sửa. Chọn **Tệp → Bản vẽ mới** để tạo trang trắng. Các lần sau ứng dụng mở lại bản gần nhất.

### Dùng ngoại tuyến với một tệp HTML

Nếu đã có **Diagram-Draw.html**, mở trực tiếp bằng trình duyệt trên máy tính. Tệp có sẵn trình vẽ, phông chữ và bộ soạn công thức. Bạn có thể tắt mạng và đóng máy chủ phát triển.

Để tạo hoặc cập nhật tệp từ mã nguồn, sau khi chạy `npm ci` hãy chạy `npm run build:offline`. Kết quả là `out/Diagram-Draw.html`. Chỉ cần chép tệp này sang máy khác để chạy ứng dụng.

**Bản vẽ được lưu riêng trong trình duyệt.** Trước khi đổi máy, đổi đường dẫn tệp HTML hoặc chuyển giữa bản web và bản ngoại tuyến, chọn **Tệp → Sao lưu thư viện**. Mở ứng dụng ở nơi mới rồi chọn **Tệp → Mở tệp JSON → Thêm bản sao**. Nếu trình duyệt chặn lưu khi mở tệp cục bộ, nhấn **Ctrl/⌘ S** để lưu bản vẽ hiện tại ra JSON trước khi đóng.

## Giữ bản vẽ lâu dài

**Đã lưu** nghĩa là trình duyệt đã ghi thay đổi trên thiết bị này. Mỗi trình duyệt, hồ sơ người dùng và địa chỉ web có kho riêng. Đổi cổng localhost, dùng cửa sổ riêng tư hay xóa dữ liệu trang có thể khiến bạn không thấy bản đã lưu. Ứng dụng không tự đồng bộ lên GitHub hay sang máy khác.

| Việc cần làm | Cách thực hiện |
| --- | --- |
| Đổi tên | Bấm tên ở thanh trên, nhập tên và nhấn Enter |
| Tải một bản để sửa tiếp | **Tệp → Tải bản sao JSON** hoặc **Ctrl/⌘ S**. Ảnh được nhúng trong tệp |
| Chuyển máy hoặc sao lưu định kỳ | **Tệp → Sao lưu thư viện**. Một tệp chứa bản mới nhất của từng bản vẽ, kể cả kho lưu trữ. Ảnh có cùng định dạng và nội dung chỉ được ghi một lần, kể cả sau nhiều lần nhập |
| Sao lưu theo nhóm | Trong **Tệp → Bản vẽ của tôi**, đánh dấu các bản cần tải rồi bấm **Sao lưu … bản**. Có thể tìm kiếm và chuyển qua kho lưu trữ mà vẫn giữ lựa chọn. Ô ở đầu danh sách chỉ chọn các bản đang hiện. Nếu tệp vượt 96 MB, chia thành nhiều đợt |
| Mang theo lịch sử khi đổi máy | Vào **Tệp → Bản vẽ của tôi**, bật **Kèm lịch sử phiên bản** rồi bấm **Sao lưu thư viện** hoặc **Sao lưu … bản**. Tệp giữ cả các mốc cũ cùng ảnh, kể cả ảnh đã xóa khỏi trang hiện tại |
| Mở lại | **Tệp → Mở tệp JSON** hoặc **Ctrl/⌘ O**. Tệp đơn mở thành bản mới. Với thư viện, xem số bản vẽ và ảnh rồi chọn **Thêm bản sao** |
| Quay lại một mốc | Bấm **Đã lưu** hoặc **Tệp → Lịch sử phiên bản** rồi **Mở bản sao**. Ứng dụng giữ nguyên bản hiện tại |
| Lưu mốc ngay | **Ctrl/⌘ Shift S**. Trình duyệt giữ tối đa 12 mốc mỗi bản, gồm mốc thủ công và mốc tự tạo khi chỉnh sửa cách nhau khoảng 5 phút |
| Cất hoặc khôi phục bản ít dùng | **Tệp → Bản vẽ của tôi → Kho lưu trữ**. Chuyển sang bản khác trước khi cất bản đang mở |

Mặc định bản sao lưu chỉ chứa nội dung mới nhất. Khi chia sẻ với người khác, hãy cân nhắc giữ tùy chọn lịch sử ở trạng thái tắt vì các mốc cũ có thể chứa nội dung riêng tư. Muốn giữ riêng một mốc, mở mốc thành bản sao rồi tải JSON. Khi khôi phục, kiểm tra số bản vẽ, ảnh và mốc trước khi chọn **Thêm bản sao**.

Trình duyệt có hỗ trợ sẽ hiển thị **Yêu cầu lưu trữ lâu dài** trong thư viện. Hãy giữ thêm tệp JSON ở nơi khác, nhất là trước khi xóa dữ liệu trang hoặc chuyển địa chỉ web.

Khi hai tab cùng sửa một bản vẽ, tab có dữ liệu cũ hơn sẽ lưu vào bản sao để giữ cả hai kết quả. Nếu gặp cảnh báo lưu, hãy chọn **Tải JSON hiện tại** rồi **Thử lại**. Trong khi tab còn mở, ứng dụng giữ các mốc đang chờ để ghi lại khi có thể. Đợi **Đã lưu** trước khi đóng trang. Tệp JSON hiện tại chỉ chứa bản mới nhất.

Nếu ứng dụng không đọc được bản cũ trong localStorage, có thể tải nguyên nội dung bằng **Tải bản lưu cũ**. Các khóa cũ vẫn được giữ nguyên.

## Vẽ và chỉnh sửa

- Bấm vào đường viền hoặc tên lớp để chọn hình. Kéo qua một phần của hình để chọn theo vùng. Giữ **Shift** để thêm hoặc bớt đối tượng. Bảng **Lớp** cho phép tìm kiếm, đổi tên, ẩn, khóa và xếp thứ tự.
- Chọn **Hình cơ bản → Tất cả** để mở thư viện 136 hình. Tìm theo tiếng Việt có dấu, không dấu hoặc tên kỹ thuật, chẳng hạn `dieu kien` hay `resistor`. Chọn hình rồi kéo trên trang.
- Với hình khép kín, chọn **Thêm nhãn** hoặc **ƒx** để thêm chữ hay công thức. Nháy đúp đường viền để sửa. Kéo mũi tên nhỏ bên cạnh khối hoặc nhãn tới đối tượng thứ hai để tạo đường nối đi theo hai đầu.
- Bút vẽ có con trỏ hình bút, màu, độ dày, độ đục và tùy chọn làm mượt. Bấm một lần để chấm. Dùng hai ngón tay để di chuyển và thu phóng. Trên điện thoại, mở **Công cụ** và **Thuộc tính** ở thanh trên.
- Với đa giác, bấm lần lượt các đỉnh, sửa đỉnh vừa thêm khi cần rồi nhấn **Enter** hoặc **Hoàn tất**. Khi kéo, **Shift** giữ tỉ lệ hoặc giới hạn hướng theo bội số 45°. **Alt/Option** khi kéo hình tạo bản sao, khi kéo tay nắm đổi kích thước sẽ giữ tâm.
- Bỏ chọn để chỉnh khổ trang, đổi chiều, lưới chấm hoặc ô vuông, bắt điểm và đường căn giữa. Khi chọn một hình, bảng bên phải chuyển sang màu nét, màu tô, chuyển sắc, họa tiết, vị trí và các thiết lập phù hợp với loại hình.
- Chọn **Văn bản** hoặc **Công thức** rồi bấm lên trang. Dùng **Ctrl/⌘ Enter** để xác nhận hoặc **Esc** để hủy. Công thức nhận LaTeX như `\frac{a}{b}`, `\sqrt{x}` và `C_{n+2}^{2}`. Nếu dùng `\newcommand`, khai báo ngay trong ô công thức cần dùng.
- Chèn PNG, JPEG, WebP hoặc GIF qua **Hình ảnh**. Có thể dán ảnh chụp màn hình bằng **Ctrl/⌘ V** khi vùng vẽ đang nhận thao tác.

### Dựng hình

Bật **Liên kết hình dựng** để các phép dựng mới có thể theo hình gốc. Tắt tùy chọn này nếu muốn tạo kết quả cố định. Thay đổi tùy chọn không sửa các phép dựng đã có.

| Công cụ | Thao tác |
| --- | --- |
| Tiếp tuyến | Kéo từ một điểm tới đường cong. Giữ **Shift** khi thả để lấy tất cả các nhánh đang hiện |
| Đường vuông góc | Kéo từ điểm tới đường thẳng đích |
| Đường phân giác | Kéo từ giao điểm vào góc cần chia. Chọn trước hai đường nếu có nhiều đường đi qua cùng một điểm |
| Điểm đối xứng | Kéo từ điểm gốc tới trục hoặc tâm đối xứng |

Khi đủ dữ kiện, kết quả cập nhật theo hình gốc. Nếu tạm thời không có nghiệm, lớp kết quả có cảnh báo và sẽ hiện lại khi có nghiệm. **Tách liên kết**, chỉnh trực tiếp hình học của kết quả hoặc xóa dữ kiện gốc sẽ giữ hình ở vị trí hợp lệ gần nhất. Một số trường hợp dùng giao điểm của nhiều đối tượng hoặc đường nối động chỉ tạo kết quả cố định. Mũi tên nối trực tiếp hai đối tượng sẽ bị xóa cùng đối tượng ở đầu nối.

### Đồ thị và TikZ

Trong **Đồ thị**, chọn hàm số, đường tham số, mặt 3D, phân tán, đường, miền, cột hoặc tròn. Gõ mỗi biểu thức trên một dòng. Thử `sin(x)` và `2cos(x)` hoặc nhập `3cos(t)` và `3sin(t)` trên hai dòng cho đường tham số. Góc lượng giác tính bằng radian. Với bảng số, nhập từng cặp như `1, 2.5` rồi chọn **Khớp dữ liệu**. Mặt 3D có thể đổi góc xoay và góc nâng. Nháy đúp để sửa đồ thị đã chèn.

### Nhập hình TikZ kèm tệp kiểu

1. Chọn **Nhập TikZ** rồi thả một tệp `.tikz` hoặc `.tex` cùng các tệp `.sty` vào cửa sổ. Bạn cũng có thể thêm tệp kiểu trước rồi dán mã hình. Chọn **Dùng ví dụ** để thử một cặp tệp có sẵn.
2. Nếu có nhiều hình, chọn hình theo số thứ tự và dòng bắt đầu bên cạnh **Xem trước**. Bấm vào tên tệp kiểu để đọc nội dung, chọn lại tệp cùng tên để thay thế hoặc bấm dấu × để gỡ.
3. Chọn **Thêm vào trang** để chuyển hình thành các đối tượng có thể chỉnh sửa. **Hoàn tác** gỡ toàn bộ lần chèn trong một bước.

Mã nguồn và tệp kiểu được giữ trong bộ nhớ của thẻ trình duyệt. **Làm trống** xóa các tệp khỏi cửa sổ nhập. Khi tải lại trang, bản vẽ đã lưu giữ các đối tượng độc lập, không kèm tệp gốc. Hãy giữ bản gốc nếu muốn nhập lại. Chọn tệp UTF-8, tối đa 256 KiB cho tệp hình và 2 MiB tổng cộng cho tối đa 24 tệp kiểu.

Ví dụ với một hình không cần tệp kiểu

```tex
\begin{tikzpicture}
  \coordinate (A) at (0,0);
  \coordinate (B) at (4,0);
  \coordinate (C) at (1,2.5);
  \draw[blue,thick,fill=blue!10] (A) -- (B) -- (C) -- cycle;
  \node[above] at (C) {$C$};
\end{tikzpicture}
```

Ứng dụng đọc cục bộ các khai báo màu `\definecolor`, `\colorlet`, các kiểu `\tikzset`, `\tikzstyle`, macro đơn giản có tham số, danh sách `\foreach` tường minh và một số môi trường bọc `tikzpicture`. Bộ nhập hỗ trợ đường, hình, nhãn, tọa độ đặt tên, phép nội suy và cung elip. Cung được tách thành các đường Bézier có tay nắm điều chỉnh. Tọa độ được tính tại lúc nhập. Kiểu nét đứt, đầu mũi tên và phông chữ có thể khác bản in.

Ứng dụng không chạy TeX, tải gói bên ngoài hoặc đọc đường dẫn trên máy. Với `\input` hoặc `\usepackage`, hãy chọn các tệp kiểu liên quan. Macro lập trình phức tạp, các thư viện TikZ chuyên dụng và vòng lặp lồng nhau có thể cần rút gọn trước khi nhập.

## Xuất và in

| Định dạng | Phù hợp khi |
| --- | --- |
| JSON | Cần giữ lớp, liên kết, dữ liệu đồ thị, công thức và ảnh để chỉnh sửa tiếp |
| SVG | Cần hình vector và công thức sắc nét khi phóng lớn |
| PNG, JPEG | Cần ảnh ở tỉ lệ 1–4×. PNG và SVG hỗ trợ nền trong suốt |
| In / Lưu PDF | Dùng **Ctrl/⌘ P**, chọn A4, A3 hoặc khổ theo bản vẽ, sau đó chọn đích trong hộp thoại in của thiết bị |
| TikZ, LaTeX | Sao chép mã hoặc tải tài liệu `.tex` để biên dịch bằng XeLaTeX. Ảnh chèn được bỏ qua. Màu, họa tiết, phông chữ và một số đường cong có thể hiển thị khác |

Ảnh và bản in có tùy chọn **Chỉ xuất vùng chọn** và **Kèm lưới**. Chọn SVG hoặc PDF khi hình có nhiều chi tiết. Dùng JSON để mở lại đầy đủ sau này.

**Giới hạn cho mỗi bản vẽ** gồm 1.500 đối tượng, 100.000 điểm dữ liệu và điểm đường vẽ cộng lại, tối đa 5.000 điểm mỗi đường. Một ảnh tối đa 12 MB, một tệp JSON tối đa 96 MB, tệp TikZ tối đa 256 KiB. Ảnh raster giới hạn 64 triệu điểm ảnh và 32.767 px mỗi chiều. Nếu bản vẽ quá lớn, hãy chia thành các bản nhỏ hơn hoặc giảm độ phân giải.

## Phím tắt

| Phím | Tác dụng |
| --- | --- |
| V, H, P, D | Chọn, di chuyển, bút, điểm |
| L, A, C, R, O, E | Đoạn thẳng, mũi tên, đường cong, chữ nhật, hình tròn, elip |
| T, M | Văn bản, công thức |
| Space + kéo, Ctrl/⌘ + cuộn | Dịch trang, thu phóng quanh con trỏ |
| Ctrl/⌘ 0, Ctrl/⌘ 1 | Vừa trang, 100% |
| Ctrl/⌘ Z, Ctrl/⌘ Shift Z | Hoàn tác, làm lại |
| Ctrl/⌘ A, C, X, V, D | Chọn tất cả, sao chép, cắt, dán, nhân đôi |
| Ctrl/⌘ G, Ctrl/⌘ Shift G | Nhóm, rã nhóm |
| Phím mũi tên, Shift + mũi tên | Dịch 1 px hoặc 10 px |
| Delete, Backspace | Xóa phần đang chọn |
| ? | Mở bảng hướng dẫn trong ứng dụng |

## Kiểm tra và triển khai

```sh
npm run lint
npm test
npm run typecheck
npm run build
npm run start -- --port 8787
```

Bản chạy thử sau build dùng [127.0.0.1:8787](http://127.0.0.1:8787). Cấu hình Netlify dùng `npx next build`. Xem [hướng dẫn mở rộng](HUONG_DAN_MO_RONG.md) để chạy kiểm thử trình duyệt, tìm phần mã cần sửa và kiểm tra tính tương thích của dữ liệu.
