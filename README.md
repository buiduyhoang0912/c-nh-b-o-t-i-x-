# DriveGuard AI – Web Demo v1.0 (`DG-SRS-001`)

Ứng dụng Web Demo giám sát và cảnh báo dấu hiệu buồn ngủ của tài xế bằng Webcam, phát âm thanh cảnh báo trực tiếp qua **loa máy tính** và hỗ trợ kết hợp **Google MediaPipe Face Landmarker** (xử lý thời gian thực 15–30 FPS cục bộ) cùng **Google Gemini Vision API** (sử dụng Google API Key).

---

## 1. Cấu trúc mã nguồn

```text
canh_bao_tai_xe/
├── index.html             # Giao diện Dashboard một trang
├── css/
│   └── style.css          # Giao diện tối ưu cho màn hình máy tính để bàn
├── js/
│   ├── app.js             # Điều phối máy trạng thái ứng dụng
│   ├── camera.js          # Xin quyền, hiển thị, dừng & kiểm tra mất kết nối webcam
│   ├── face_detection.js  # Google MediaPipe Face Landmarker (GPU/CPU fallback)
│   ├── eye_metrics.js     # Tính EAR, làm mượt EMA/hysteresis, đếm blink, hiệu chỉnh 3s
│   ├── drowsiness.js      # Cửa sổ trượt PERCLOS ước tính & phân loại 4 trạng thái
│   ├── alarm.js           # Cảnh báo qua loa máy tính (Web Audio API + Giọng nói tiếng Việt TTS)
│   ├── gemini_ai.js       # Tích hợp Google Gemini API Key (nhận diện ngáp, gật gù, xao nhãng)
│   ├── dashboard.js       # Cập nhật chỉ số, biểu đồ EAR thời gian thực & nhật ký phiên
│   └── config.js          # Tham số thử nghiệm & giới hạn an toàn
└── README.md
```

---

## 2. Yêu cầu môi trường & Cách chạy trên `localhost`

Do chuẩn bảo mật trình duyệt (`getUserMedia` và ES Modules), ứng dụng cần được mở qua **`http://localhost`** (không mở trực tiếp bằng đường dẫn `file://`).

### Yêu cầu
- **Trình duyệt**: Google Chrome hoặc Microsoft Edge phiên bản mới trên Windows 10/11, macOS hoặc Linux.
- **Thiết bị**: Webcam tích hợp hoặc Webcam USB (khuyến nghị 720p), loa máy tính / tai nghe.
- **Kết nối mạng**: Cần Internet để tải thư viện/model MediaPipe từ CDN và gọi Google Gemini API (nếu bật).

### Khởi chạy nhanh bằng Python (có sẵn trên máy)

Mở Terminal / PowerShell tại thư mục dự án `c:\Users\ACER\Downloads\canh_bao_tai_xe` và chạy:

```powershell
python -m http.server 8080
```

Sau đó mở trình duyệt truy cập:
👉 **http://localhost:8080**

*(Hoặc nếu dùng Node.js: `npx serve -l 8080`)*

---

## 3. Hướng dẫn sử dụng & Cấu hình Google Gemini API Key

1. **Mở khóa & Kiểm tra loa máy tính**:
   - Bấm **🔔 Thử âm Nhắc nhở** hoặc **🚨 Thử còi Nguy cơ cao** ở khung *Cảnh báo Âm thanh* để kiểm tra loa máy tính và âm lượng (0–100%). Có thể bật/tắt thêm **Giọng đọc cảnh báo tiếng Việt**.
2. **Bật Camera & Hiệu chỉnh EAR cá nhân**:
   - Bấm **📷 Bật Camera** và chọn **Allow / Cho phép** trên trình duyệt.
   - Ngồi thẳng nhìn tự nhiên vào webcam (khoảng cách 45–75 cm, đủ ánh sáng) và nhấn **🎯 Hiệu chỉnh EAR (3s)** để hệ thống tự động tính ngưỡng nhắm mắt phù hợp riêng với khuôn mặt và góc camera của bạn.
3. **Bắt đầu Giám sát**:
   - Bấm **▶ Bắt đầu Giám sát** (nếu chưa bấm hiệu chỉnh).
   - Thử chớp mắt bình thường (hệ thống đếm số lần chớp mắt nhưng **không** báo động giả) và thử nhắm mắt liên tục trên `1.8 giây` để kiểm tra còi báo động qua loa máy tính.
4. **Sử dụng Google Gemini API Key (Tùy chọn mở rộng)**:
   - Lấy API Key tại [Google AI Studio](https://aistudio.google.com/app/apikey).
   - Dán mã `AIza...` vào ô **Google Gemini API Key** → bấm **Kết nối Key**.
   - Bạn có thể bấm **📸 Phân tích ngay bằng Gemini** hoặc tích chọn **Tự động phân tích chuyên sâu** để Gemini Vision nhận diện thêm hành vi **ngáp, cúi gật đầu, nhìn điện thoại / xao nhãng** và phát giọng nhắc nhở tiếng Việt qua loa.

---

## 4. Xử lý lỗi thường gặp

- **Từ chối quyền Camera (`NotAllowedError`)**: Nhấn vào biểu tượng ổ khóa / cài đặt trang bên trái thanh địa chỉ `localhost:8080` → chuyển quyền **Camera** sang **Cho phép (Allow)** → bấm **Thử kết nối lại Camera**.
- **Camera đang bận (`NotReadableError`)**: Đóng các phần mềm đang dùng webcam như Zoom, Microsoft Teams, OBS, Camera App của Windows rồi thử lại.
- **Không phát âm thanh**: Kiểm tra nút `🔊 Âm thanh: ĐANG BẬT`, kéo thanh âm lượng lên trên 50%, kiểm tra loa Windows không bị Mute và bấm nút **Thử còi Nguy cơ cao**.

---

## 5. Tham số thử nghiệm & Tuyên bố giới hạn (DG-SRS-001)

- Các tham số mặc định (`Ngưỡng EAR = 0.21`, `Cần chú ý = 1.0s`, `Nguy cơ cao = 1.8s`, `PERCLOS cửa sổ 30s`) là **tham số kỹ thuật phục vụ nguyên mẫu thử nghiệm**, không phải ngưỡng chẩn đoán y khoa.
- **Quyền riêng tư**: Luồng video webcam chỉ được xử lý tạm thời trong bộ nhớ trình duyệt. Ứng dụng không ghi hình và không gửi dữ liệu lên bất kỳ máy chủ nào (ngoại trừ trường hợp người dùng tự nhập Google API Key và chủ động bật tính năng phân tích khung hình qua Google Gemini API).
- **An toàn**: Đây là bản Demo phục vụ học tập, nghiên cứu và trình diễn kỹ thuật; tuyệt đối không dùng thay thế hệ thống an toàn trên xe đang lưu thông hoặc thay thế việc dừng xe nghỉ ngơi khi mệt mỏi.
