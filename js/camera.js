/**
 * DriveGuard AI v1.0 - Quản lý Webcam & kiểm tra tình trạng kết nối (FR-02, FR-03, FR-04, FR-19)
 */

export class CameraManager {
  /**
   * @param {HTMLVideoElement} videoEl
   * @param {{ onDisconnect?: (reason: string) => void }} callbacks
   */
  constructor(videoEl, callbacks = {}) {
    this.videoEl = videoEl;
    this.onDisconnect = callbacks.onDisconnect || (() => {});
    this.stream = null;
    this.isActive = false;
    this._healthTimer = null;
    this._lastVideoTime = -1;
    this._stalledTicks = 0;
  }

  static isSupported() {
    return Boolean(
      window.isSecureContext &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === "function"
    );
  }

  async start() {
    if (!window.isSecureContext) {
      throw new Error(
        "Trình duyệt yêu cầu chạy qua localhost hoặc HTTPS để cấp quyền Webcam (NFR-05)."
      );
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error(
        "Trình duyệt hiện tại không hỗ trợ API getUserMedia. Vui lòng dùng Google Chrome hoặc Microsoft Edge bản mới."
      );
    }

    this.stop();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: "user",
        },
        audio: false,
      });

      this.stream = stream;
      this.videoEl.srcObject = stream;

      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error("Quá thời gian chờ khung hình từ webcam."));
        }, 7000);

        this.videoEl.onloadedmetadata = async () => {
          clearTimeout(timeout);
          try {
            await this.videoEl.play();
            resolve();
          } catch (playErr) {
            reject(playErr);
          }
        };
      });

      if (!this.videoEl.videoWidth || !this.videoEl.videoHeight) {
        throw new Error("Webcam không trả về kích thước khung hình hợp lệ.");
      }

      this.isActive = true;
      this._attachTrackListeners();
      this._startHealthMonitor();
      return {
        width: this.videoEl.videoWidth,
        height: this.videoEl.videoHeight,
      };
    } catch (err) {
      this.stop();
      throw new Error(CameraManager.translateError(err));
    }
  }

  stop() {
    this._stopHealthMonitor();
    this.isActive = false;

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.onended = null;
        track.stop();
      }
      this.stream = null;
    }

    if (this.videoEl) {
      this.videoEl.pause();
      this.videoEl.srcObject = null;
    }
  }

  hasValidFrame() {
    return Boolean(
      this.isActive &&
        this.videoEl &&
        this.videoEl.readyState >= 2 &&
        this.videoEl.videoWidth > 0 &&
        this.videoEl.videoHeight > 0 &&
        !this.videoEl.paused &&
        !this.videoEl.ended
    );
  }

  /**
   * Chụp khung hình hiện tại dạng JPEG base64 (chỉ dùng khi người dùng chủ động bật Gemini Vision API)
   */
  captureFrameBase64(maxWidth = 640, quality = 0.75) {
    if (!this.hasValidFrame()) return null;
    const vw = this.videoEl.videoWidth;
    const vh = this.videoEl.videoHeight;
    const scale = Math.min(1, maxWidth / vw);
    const cw = Math.round(vw * scale);
    const ch = Math.round(vh * scale);

    const offCanvas = document.createElement("canvas");
    offCanvas.width = cw;
    offCanvas.height = ch;
    const ctx = offCanvas.getContext("2d");
    ctx.drawImage(this.videoEl, 0, 0, cw, ch);
    const dataUrl = offCanvas.toDataURL("image/jpeg", quality);
    return dataUrl.split(",")[1];
  }

  _attachTrackListeners() {
    if (!this.stream) return;
    const videoTracks = this.stream.getVideoTracks();
    for (const track of videoTracks) {
      track.onended = () => {
        if (!this.isActive) return;
        this.stop();
        this.onDisconnect("Webcam đã bị ngắt kết nối hoặc bị tắt bởi hệ điều hành.");
      };
    }
  }

  /**
   * Giám sát tình trạng mất frame hoặc treo luồng camera (FR-19, BR-06)
   */
  _startHealthMonitor() {
    this._stopHealthMonitor();
    this._lastVideoTime = this.videoEl.currentTime;
    this._stalledTicks = 0;

    this._healthTimer = setInterval(() => {
      if (!this.isActive || !this.stream) return;
      const tracks = this.stream.getVideoTracks();
      if (!tracks.length || tracks[0].readyState === "ended") {
        this.stop();
        this.onDisconnect("Luồng video từ camera đã kết thúc bất ngờ.");
        return;
      }

      const current = this.videoEl.currentTime;
      if (current === this._lastVideoTime) {
        this._stalledTicks += 1;
        if (this._stalledTicks >= 4) {
          this.stop();
          this.onDisconnect("Không nhận được khung hình mới từ webcam trong hơn 4 giây.");
        }
      } else {
        this._lastVideoTime = current;
        this._stalledTicks = 0;
      }
    }, 1000);
  }

  _stopHealthMonitor() {
    if (this._healthTimer) {
      clearInterval(this._healthTimer);
      this._healthTimer = null;
    }
  }

  static translateError(err) {
    if (!err) return "Lỗi không xác định khi mở camera.";
    const name = err.name || "";
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      return "Bạn đã từ chối quyền truy cập Webcam. Hãy bấm vào biểu tượng ổ khóa / cài đặt trang trên thanh địa chỉ trình duyệt, chọn 'Cho phép' (Allow) Camera rồi thử lại.";
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return "Không tìm thấy thiết bị Webcam nào trên máy tính. Vui lòng kiểm tra kết nối camera USB hoặc driver.";
    }
    if (name === "NotReadableError" || name === "TrackStartError") {
      return "Webcam đang bị ứng dụng khác chiếm dụng (Zoom, Teams, OBS...) hoặc gặp lỗi phần cứng. Hãy đóng ứng dụng khác và thử lại.";
    }
    if (name === "OverconstrainedError") {
      return "Webcam không đáp ứng cấu hình yêu cầu.";
    }
    return err.message || "Không thể khởi động webcam.";
  }
}
