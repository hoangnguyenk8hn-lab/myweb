# Bảo trì Diagram Draw

Đọc [README](README.md) để chạy ứng dụng và thử các thao tác chính. Mã trình soạn thảo nằm trong `app/diagram`. `app/page.tsx` chỉ gắn `CurrentDiagramEditor`.

## Tìm phần mã cần sửa

| Phạm vi | Điểm vào |
| --- | --- |
| Điều phối tài liệu, chọn đối tượng, lệnh và hộp thoại | `CurrentDiagramEditor.tsx`, `editorCommands.ts`, `useEditorShortcuts.ts` |
| Thanh công cụ, thư viện hình và tên hiển thị | `CurrentToolPalette.tsx`, `catalog.tsx`, `shapes.ts` |
| Thanh trên, trạng thái, lớp và thuộc tính | `WorkspaceBars.tsx`, `LayersPanel.tsx`, `EditorToolbar.tsx`, `PageProperties.tsx` |
| Hộp thoại, màu sắc và điều khiển dùng chung | `Dialog.tsx`, `WorkspaceDialogs.tsx`, `EditorControls.tsx`, `ColorPicker.tsx` |
| Bố cục và giao diện thích ứng | `app/current.css`, `app/controls.css`, `app/canvas.css`, `app/dialogs.css` |
| Sự kiện vẽ, thu phóng, cảm ứng và bút | `CurrentCanvasCore.tsx`, `gestureLifecycle.ts`, `useViewport.ts`, `useTouchNavigation.ts`, `inkStroke.ts` |
| Tọa độ, đường biên và sửa hình | `geometryKernel.ts`, `pathBounds.ts`, `sceneGeometryBase.ts`, `sceneGeometry.ts` |
| Bắt điểm, giao điểm và dựng hình | `snapping.ts`, `intersections.ts`, `intersectionPairs.ts`, `constructionGesture.ts`, `dynamicGeometry.ts` |
| Hiển thị SVG, nhãn, ảnh và ký hiệu | `SceneElement.tsx`, `PaintDefinition.tsx`, `lineMarkers.ts`, `IntersectionLayer.tsx` |
| Chữ và công thức | `InlineTextEditor.tsx`, `MathInput.tsx`, `MathFormula.tsx`, `mathSvg.ts` |
| Biểu thức, lấy mẫu và đồ thị | `plotting.ts`, `plotSampling.ts`, `PlotDialog.tsx`, `PlotGraphic.tsx` |
| Tài liệu, lịch sử, kiểm tra và chuyển phiên bản | `types.ts`, `currentDocument.ts`, `currentHistory.ts`, `documentGraph.ts`, `documentIO.ts`, `documentMigration.ts` |
| Tự lưu, tài nguyên và bản sao | `useLibrary.ts`, `drawingWriter.ts`, `drawingStore.ts`, `imageAssets.ts`, `libraryBackup.ts` |
| Xuất ảnh, in, JSON, LaTeX và nhập TikZ | `ExportDialog.tsx`, `currentExporters.ts`, `tikzGeometry.ts`, `TikzImportDialog.tsx`, `tikzImport.ts`, `tikzStyle.ts` |
| Mẫu khởi đầu và mẫu tạo bản mới | `templates.ts` |

## Một thay đổi đi qua ứng dụng như thế nào

1. Thanh công cụ và phím tắt gửi lệnh về trình soạn thảo. Sửa đổi rời rạc dùng `history.commit`. Thao tác liên tục mở giao dịch bằng `beginGesture`, cập nhật bản xem trước bằng `replace` và kết thúc bằng `endGesture` hoặc `cancelGesture`.
2. Bộ quản lý lịch sử cập nhật phép dựng theo thứ tự phụ thuộc. Chỉ bản hoàn tất mới phải qua kiểm tra toàn bộ. Một đường đang thêm đỉnh có thể tạm thời chỉ có một điểm. Nếu thao tác cuối vượt giới hạn, khôi phục bản trước và giữ nhánh làm lại.
3. Mỗi lần sửa tạo đối tượng mới cho phần thay đổi. Các phần còn lại giữ nguyên tham chiếu. Chỉ mục phần tử, đường nối, điểm bắt và chi phí lịch sử đều tận dụng tính bất biến này.
4. `SceneElement` nhận hình đã giải tọa độ. Canvas, lớp, vùng chọn và bộ xuất dùng chung các phép biến đổi. Trạng thái thu phóng, con trỏ, đường dóng và tay nắm thuộc giao diện.
5. `useLibrary` chỉ chuyển bản đã chốt sang `DrawingWriter`. Bộ ghi tuần tự giữ bản chờ mới nhất. IndexedDB so sánh số phiên bản và ghi trong cùng giao dịch. Nếu đã có ghi từ tab khác, tạo bản sao riêng.

## Thêm hình và công cụ

### Một hình SVG mới

Thêm một mục `define` vào nhóm thích hợp trong `shapes.ts`. Mã định danh là khóa ổn định trong JSON. Dùng tên tiếng Việt cho nhãn và đường SVG trên ô 100 × 100. Ví dụ về một hình khép kín đơn giản

```ts
define("banner", "Cờ đuôi én", "M8 15H92L72 50L92 85H8Z")
```

Đặt tham số thứ tư thành `true` cho đường hở. Nhóm thư viện, tìm kiếm, lớp, SVG và nhận dạng công cụ lấy thông tin từ cùng danh mục. Chỉ thêm vào `BASIC_SHAPES` nếu cần lối tắt trực tiếp trên thanh bên. Với hình tham số, tạo đường trong `shapePath`, đặt giá trị mặc định qua `makeElement` và thêm điều khiển trong `EditorToolbar`. Giữ khả năng đọc tệp thiếu tham số mới.

### Một thao tác hoặc phép dựng mới

- Lệnh độc lập dùng `Command`, `keyboardCommands` và hàm xử lý chung. Chặn phím khi đang nhập chữ, bộ gõ đang ghép ký tự hoặc hộp thoại đang mở.
- `CurrentCanvas.tsx` là điểm vào công khai. `CurrentCanvasCore` quản lý bắt con trỏ và trạng thái xem trước. Quy tắc bắt đầu, phím bổ trợ, lần di chuyển cuối và hủy giao dịch thuộc `gestureLifecycle.ts`.
- Viết phép tính thuần trong mô-đun hình học. Dùng `geometryKernel` cho phép chiếu, khoảng cách và giao hai đường. `sceneGeometryBase` quản lý điểm, đường đi, phép biến đổi và đường biên. `sceneGeometry` quản lý kéo, thay đổi kích thước, đầu mút và nối đối tượng.
- Đổi tọa độ chuột về tọa độ trang qua ma trận SVG. Giữ ngưỡng bắt điểm ổn định theo màn hình bằng cách tính đến mức zoom. Khóa tập đích trong lúc kéo để tránh hình tự bắt vào chính nó. Khi tối ưu chỉ mục, đối chiếu với phép tìm đầy đủ cả ở ranh giới ô.
- Với phép dựng động, đăng ký kiểu liên kết trong `types.ts`, điều kiện hợp lệ trong `documentIO.ts`, quy tắc lấy và ánh xạ mã đối tượng trong `documentGraph.ts`, rồi tính nghiệm trong `dynamicGeometry.ts`. Giữ nguyên nhánh đã chọn khi thứ tự lớp thay đổi. Thử cả tình huống mất nghiệm và có nghiệm trở lại.
- Phân biệt quan hệ bắt buộc của đường nối và quan hệ có thể tách của hình dựng. Sao chép cả nhóm phải ánh xạ đầu nối và liên kết sang các mã mới. Xóa hình gốc không được để lại liên kết treo.

## Dữ liệu và tương thích

Định dạng tài liệu hiện tại là phiên bản 2. Bản sao thư viện dùng `diagram-draw-library` với phiên bản riêng. Mặc định ứng dụng ghi phiên bản 1 gồm nội dung mới nhất. Chỉ khi người dùng chọn **Kèm lịch sử phiên bản**, ứng dụng mới ghi phiên bản 2 kèm `history.revision` và `history.versions` của từng bản vẽ. Trình đọc hỗ trợ cả hai định dạng.

Khi xuất theo nhóm, `readLibraryEntries` chỉ đọc các mã đã chọn trong một giao dịch. Nếu thiếu bất kỳ bản vẽ hoặc mốc nào được yêu cầu, thao tác báo lỗi. Từng mốc mang số phiên bản, thời điểm lưu và tài liệu. Kiểm tra thứ tự giảm dần, số mốc, dữ liệu và tham chiếu ảnh trước khi ghi. Khi khôi phục, gắn toàn bộ mốc với mã bản sao mới trong cùng giao dịch với bản vẽ. Giữ số phiên bản gốc để lần lưu kế tiếp tiếp tục đúng trình tự.

- Mở tài liệu qua `loadDocument`. Kiểm tra cấu trúc trước khi duyệt tham chiếu, chuyển phiên bản, xử lý tham chiếu cũ, xác nhận dữ liệu và tách ảnh nhúng. Chỉ ghi sau khi đã kiểm tra. Giữ nguyên tệp không đọc được hoặc có phiên bản cao hơn.
- Với thay đổi phá vỡ tương thích, tăng `CURRENT_DOCUMENT_VERSION` và thêm bước chuyển đổi trong `documentMigration.ts`. Kiểm thử bằng dữ liệu phiên bản trước, gồm trang trắng, ảnh, dấu giao điểm, ký hiệu góc vuông và đường nối.
- Cơ sở `diagram-draw-library` chứa `catalog`, `drawings`, `versions` và `preferences`. Ảnh lưu riêng trong `diagram-draw-assets`. Bản ghi mới chứa kiểu MIME và ArrayBuffer, bộ đọc vẫn nhận Blob cũ.
- `DrawingWriter` chỉ gộp các lần tự lưu liên tiếp. Mốc thủ công giữ nguyên tài liệu tại thời điểm người dùng yêu cầu. Khi trình duyệt tạm thời từ chối ghi, các mốc đang chờ được giữ trong bộ nhớ của tab để thử lại. Hàng đợi tối đa `MAX_VERSIONS` mốc và một bản tự lưu mới nhất. Đợi giao dịch hoàn tất trước khi đổi bản vẽ hoặc tải thư viện.
- Giao dịch IndexedDB chỉ chờ yêu cầu của chính IndexedDB. Giải mã ảnh trước khi bắt đầu ghi. Không xóa ảnh dựa riêng trên bản đang mở vì bản lưu trữ, lịch sử và bản sao khác có thể cùng dùng.
- JSON đơn nhúng ảnh. Khi sao lưu thư viện, chỉ ghi một lần cho các ảnh có cùng kiểu MIME và cùng nội dung nhị phân, kể cả ảnh từ các lần nhập khác nhau. Dùng chung quy tắc duyệt ảnh của tài liệu và các mốc khi xuất, xác thực và ánh xạ lại khóa. Nếu khôi phục tài liệu thất bại, chỉ thu hồi ảnh của lần nhập đó. Kiểm tra các giới hạn tập trung trong `documentIO.ts`.
- Mỗi ô công thức có phạm vi LaTeX riêng. Khai báo lệnh tự định nghĩa trong chính ô sử dụng lệnh đó. Bộ hiển thị dùng chung bảng phông chữ SVG và giới hạn bộ nhớ đệm theo cả số công thức lẫn độ dài kết quả.
- Dùng `data-ui` và `data-hit-area` cho phần tử phục vụ thao tác. Khi xuất, loại chúng, chờ công thức, nhúng ảnh, lọc vùng chọn và dùng chung khung nhìn cho SVG, ảnh raster, xem trước và trang in.
- Bộ nhập TikZ và bộ phân tích đồ thị chỉ đọc cú pháp được hỗ trợ. Dùng dữ liệu có cấu trúc và báo lỗi ngay tại vị trí nhập. Không chạy mã nguồn do người dùng cung cấp.

## Chạy kiểm thử

Dùng Node.js 22.23.2 và `npm ci`. Các bài kiểm tra thuần nạp TypeScript qua `tests/register-ts.cjs`. Các bài Playwright thao tác trên giao diện thật trong ngữ cảnh trình duyệt riêng cho từng bài.

```sh
npm run lint
npm test
npm run typecheck
npm run build
npx playwright install chromium firefox webkit
npm run test:browser
npm run test:browser -- --browser=firefox
npm run test:browser -- --browser=webkit
```

Khi chạy cục bộ, Playwright khởi động hoặc dùng lại máy chủ phát triển ở cổng 5173. Để thử đúng bản đã build, mở hai terminal. Ở terminal thứ nhất chạy

```sh
npm run start -- --port 8787
```

Ở terminal thứ hai chạy

```sh
DIAGRAM_TEST_URL=http://127.0.0.1:8787 npm run test:browser
```

GitHub Actions trên nhánh `dev` chạy lint, kiểm thử thuần, kiểm tra kiểu, build rồi thử cả bản web production và tệp ngoại tuyến bằng Chromium. Trong CI, Playwright tự quản lý máy chủ cổng 8787 cho bản web. Dùng một máy chủ cho nhiều trình duyệt để tránh hai tiến trình Wrangler cùng mở dữ liệu cục bộ.

`npm run build` dùng Vite, Vinext và Cloudflare. Netlify dùng `npx next build`. Cả hai công cụ đều sinh kiểu tuyến đường trong `.next/types`, nên chạy `npm run typecheck` để tạo lại kiểu đồng bộ trước khi gọi TypeScript. Khi đổi cấu hình build hoặc nâng phiên bản phụ thuộc, kiểm tra cả hai đường build, chạy lại `npm audit` và xem thay đổi trong lockfile.

Trước khi phát hành, thử tạo và sửa hình, hoàn tác, làm lại, đóng mở trang, lưu và nhập lại JSON, khôi phục một bản sao và xuất SVG. Với thay đổi hình học, thử thêm xoay, nghiêng, zoom và thao tác cảm ứng. Với thay đổi lưu trữ, thử hai tab, tệp hỏng và tình huống trình duyệt từ chối quyền lưu.

## Bản ngoại tuyến

Sửa trình vẽ trong `app` một lần cho cả hai bản. `scripts/build-offline.mjs` dùng Vite để gói trang `app/page.tsx`, CSS từ `app/layout.tsx`, MathLive, phông chữ và các giấy phép vào `out/Diagram-Draw.html`. Tệp này được tạo lại sau mỗi lần build ngoại tuyến. Nếu thêm tài nguyên mới, hãy nhúng vào gói và kiểm tra khi không có mạng.

```sh
npm run build:offline
DIAGRAM_TEST_URL="file://$PWD/out/Diagram-Draw.html" npm run test:browser
```

Với địa chỉ `file:`, bộ kiểm thử chặn các yêu cầu HTTP và báo lỗi nếu có yêu cầu nào phát sinh. Chromium và Firefox còn chạy ở chế độ ngoại tuyến. Trên WebKit chỉ chặn yêu cầu mạng vì chế độ ngoại tuyến của Playwright chặn cả việc mở tệp trên đĩa. Kiểm thử dùng kho trình duyệt tạm, độc lập với dữ liệu đang làm việc.
