/**
 * DriveGuard AI v1.1 (High-Safety Edition) - Bộ điều phối trung tâm 30 FPS & Chế độ An toàn Cao tốc
 */

import {
  SYSTEM_STATES,
  DRIVER_STATES,
  settings,
  applySafetyProfile,
  updateSettings,
  resetSettings,
} from "./config.js?v=1.5";
import { CameraManager } from "./camera.js?v=1.5";
import { FaceDetector } from "./face_detection.js?v=1.5";
import { EyeMetricsAnalyzer } from "./eye_metrics.js?v=1.5";
import { DrowsinessEvaluator } from "./drowsiness.js?v=1.5";
import { AlarmManager } from "./alarm.js?v=1.5";
import { GeminiVisionAssistant } from "./gemini_ai.js?v=1.5";
import { DashboardUI } from "./dashboard.js?v=1.5";

class DriveGuardApp {
  constructor() {
    this.ui = new DashboardUI();
    this.alarm = new AlarmManager();
    this.faceDetector = new FaceDetector();
    this.eyeMetrics = new EyeMetricsAnalyzer();
    this.drowsiness = new DrowsinessEvaluator();
    this.gemini = new GeminiVisionAssistant();

    this.camera = new CameraManager(this.ui.el.webcamVideo, {
      onDisconnect: (reason) => this._handleCameraDisconnected(reason),
    });

    this.systemState = SYSTEM_STATES.DISCONNECTED;
    this._rafId = null;
    this._lastAnalysisMs = 0;
    this._wasTrackingValid = false;

    this._fpsFrameCounter = 0;
    this._fpsWindowStartMs = performance.now();
    this._currentFps = 0;

    this._latestTelemetry = {
      earAvg: null,
      closureSec: 0,
      perclosPct: null,
    };
  }

  async init() {
    if (!CameraManager.isSupported()) {
      this.ui.showBrowserWarning(
        "Trình duyệt không hỗ trợ Webcam hoặc trang chưa mở qua localhost / HTTPS. Hãy mở ứng dụng qua http://localhost trên Chrome hoặc Edge."
      );
    }

    const prefs = this.ui.loadUiPrefs();
    if (prefs) {
      if (prefs.safetyProfile) {
        applySafetyProfile(prefs.safetyProfile);
      }
      if (typeof prefs.volume === "number") this.alarm.setVolume(prefs.volume);
      if (typeof prefs.voiceTts === "boolean") this.alarm.setVoiceTts(prefs.voiceTts);
    }
    this.ui.syncSettingsInputs(settings);

    const existingKey = this.ui.el.inputGeminiKey.value.trim();
    if (existingKey) {
      this.gemini.setConfig({
        apiKey: existingKey,
        model: this.ui.el.selectGeminiModel.value,
      });
      this.ui.setGeminiPillState("Đã nhập Key", "dot-warn");
    }

    this._bindEvents();
    this._syncControlButtons();

    await this._loadMediaPipeModel();
  }

  async _loadMediaPipeModel() {
    this.ui.setAiModelState("Đang tải model...", "dot-warn");
    try {
      const delegate = await this.faceDetector.init();
      this.ui.setAiModelState(`Sẵn sàng (${delegate})`, "dot-ok");
      this._syncControlButtons();
    } catch (err) {
      this.ui.setAiModelState("Lỗi tải AI", "dot-err");
      this.ui.showErrorOverlay("Lỗi tải mô hình AI", err.message, {
        showReloadModel: true,
      });
    }
  }

  _bindEvents() {
    const { el } = this.ui;

    // Chuyển đổi Chế độ An toàn (Cao tốc / Đô thị / Thử nghiệm SRS)
    el.selectSafetyProfile.addEventListener("change", (e) => {
      const updated = applySafetyProfile(e.target.value);
      this.ui.syncSettingsInputs(updated);
      this.ui.saveUiPrefs();
      this.ui.addAlertLog(
        "ATTENTION",
        `Đã chuyển sang chế độ [${e.target.options[e.target.selectedIndex].text}] -> Báo động sớm ${updated.warnClosureSec}s | Khẩn cấp ${updated.dangerClosureSec}s.`
      );
    });

    // Camera controls
    el.btnStartCamera.addEventListener("click", () => this.startCamera());
    el.btnRetryCamera.addEventListener("click", () => this.startCamera());
    el.btnStopCamera.addEventListener("click", () => this.stopCamera());
    el.btnReloadModel.addEventListener("click", async () => {
      el.cameraErrorOverlay.classList.add("hidden");
      await this._loadMediaPipeModel();
    });

    // Monitoring controls
    el.btnStartMonitor.addEventListener("click", () => this.startMonitoring());
    el.btnPauseMonitor.addEventListener("click", () => this.togglePauseMonitoring());
    el.btnCalibrate.addEventListener("click", () => this.runPersonalCalibration());

    // Audio & Speaker controls
    el.btnToggleAudio.addEventListener("click", () => {
      this.alarm.unlockAudio();
      const next = !this.alarm.isEnabled;
      this.alarm.setEnabled(next);
      this.ui.updateAudioButton(next);
    });

    el.sliderVolume.addEventListener("input", (e) => {
      const val = Number(e.target.value);
      el.lblVolumeVal.textContent = `${val}%`;
      this.alarm.unlockAudio();
      this.alarm.setVolume(val);
      this.ui.saveUiPrefs();
    });

    el.chkVoiceTts.addEventListener("change", (e) => {
      this.alarm.setVoiceTts(e.target.checked);
      this.ui.saveUiPrefs();
    });

    el.btnTestWarningSound.addEventListener("click", () => {
      this.alarm.unlockAudio();
      if (!this.alarm.isEnabled) {
        this.alarm.setEnabled(true);
        this.ui.updateAudioButton(true);
      }
      this.alarm.playWarningChime();
      this.alarm.speakVietnamese("Kiểm tra cảnh báo sớm.", false, performance.now() + 99999);
    });

    el.btnTestDangerSound.addEventListener("click", () => {
      this.alarm.unlockAudio();
      if (!this.alarm.isEnabled) {
        this.alarm.setEnabled(true);
        this.ui.updateAudioButton(true);
      }
      this.alarm.playDangerBurst();
      this.alarm.speakVietnamese(
        "Nguy hiểm! Mở mắt ngay! Còi báo động cao tốc sẵn sàng!",
        true,
        performance.now() + 99999
      );
    });

    // Google Gemini API controls
    el.btnSaveTestKey.addEventListener("click", () => this.connectAndTestGeminiKey());
    el.selectGeminiModel.addEventListener("change", () => {
      this.gemini.setConfig({ model: el.selectGeminiModel.value });
      this.ui.saveUiPrefs();
    });
    el.chkGeminiAuto.addEventListener("change", (e) => {
      this.gemini.setConfig({
        apiKey: el.inputGeminiKey.value,
        model: el.selectGeminiModel.value,
        autoEnabled: e.target.checked,
      });
      if (e.target.checked && !this.gemini.hasKey()) {
        e.target.checked = false;
        this.gemini.setConfig({ autoEnabled: false });
        this.ui.updateGeminiFeedback({
          status: "Vui lòng nhập Google Gemini API Key trước khi bật tự động phân tích.",
          isError: true,
        });
      } else {
        this.ui.setGeminiPillState(
          e.target.checked ? "Auto Vision BẬT" : this.gemini.hasKey() ? "Sẵn sàng" : "Chưa bật",
          e.target.checked ? "dot-ok" : "dot-idle"
        );
      }
    });
    el.btnAnalyzeGeminiNow.addEventListener("click", () => this.triggerGeminiAnalysis(false));

    // Experimental threshold settings (FR-18)
    el.btnApplySettings.addEventListener("click", () => {
      const updated = updateSettings(this.ui.readSettingsInputs());
      this.ui.syncSettingsInputs(updated);
      this.ui.addAlertLog(
        "ATTENTION",
        `Đã áp dụng ngưỡng tùy chỉnh: EAR=${updated.earThreshold}, Khép mí AI=${updated.blendshapeBlinkThreshold}, Cảnh báo=${updated.warnClosureSec}s, Khẩn cấp=${updated.dangerClosureSec}s.`
      );
    });

    el.btnResetSettings.addEventListener("click", () => {
      const defaults = resetSettings();
      this.ui.syncSettingsInputs(defaults);
      this.ui.saveUiPrefs();
    });

    el.btnClearLog.addEventListener("click", () => this.ui.clearLogs());
  }

  async startCamera() {
    this.alarm.unlockAudio();
    this.ui.el.btnStartCamera.disabled = true;
    this.ui.setCameraState("Đang xin quyền...", "dot-warn");

    try {
      const res = await this.camera.start();
      this.ui.showVideoStream();
      this.ui.setCameraState(`Hoạt động (${res.width}×${res.height})`, "dot-ok");
      this._setSystemState(SYSTEM_STATES.CAMERA_READY);
      this.ui.updateDriverStatus(
        DRIVER_STATES.IDLE,
        "Camera đã sẵn sàng. Nhấn 'Bắt đầu Giám sát' (hệ thống sẽ tự động căn chỉnh mắt mở ngay trong 0.5 giây đầu)."
      );
    } catch (err) {
      this.ui.setCameraState("Lỗi Camera", "dot-err");
      this._setSystemState(SYSTEM_STATES.DISCONNECTED);
      this.ui.showErrorOverlay("Không thể mở Webcam", err.message);
    } finally {
      this._syncControlButtons();
    }
  }

  stopCamera() {
    this._stopAnalysisLoop();
    this.alarm.stopAll();
    this.camera.stop();
    this.eyeMetrics.resetSession();
    this.drowsiness.reset();

    const canvas = this.ui.el.overlayCanvas;
    canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);

    this.ui.setCalibrationProgress(null);
    this.ui.showVideoPlaceholder();
    this.ui.resetMetricsDisplay();
    this.ui.setCameraState("Đã tắt", "dot-idle");
    this._setSystemState(SYSTEM_STATES.DISCONNECTED);
    this.ui.updateDriverStatus(
      DRIVER_STATES.IDLE,
      "Đã dừng camera. Mọi luồng MediaStreamTrack đã được giải phóng."
    );
    this._syncControlButtons();
  }

  _handleCameraDisconnected(reason) {
    this._stopAnalysisLoop();
    this.alarm.stopAll();
    this.eyeMetrics.resetAfterTrackingLost();
    this.drowsiness.reset();

    this.ui.setCalibrationProgress(null);
    this.ui.resetMetricsDisplay();
    this.ui.setCameraState("Mất kết nối", "dot-err");
    this._setSystemState(SYSTEM_STATES.DISCONNECTED);
    this.ui.updateDriverStatus(DRIVER_STATES.UNAVAILABLE, reason);
    this.ui.showErrorOverlay("Mất kết nối Webcam", reason);
    this.ui.addAlertLog("ATTENTION", `Lỗi thiết bị: ${reason}`);
    this._syncControlButtons();
  }

  async startMonitoring() {
    if (!this.camera.isActive) return;
    this.alarm.unlockAudio();

    if (!this.faceDetector.isReady) {
      await this._loadMediaPipeModel();
      if (!this.faceDetector.isReady) return;
    }

    this.eyeMetrics.resetSession();
    this.drowsiness.reset();
    this._wasTrackingValid = false;
    this._fpsFrameCounter = 0;
    this._fpsWindowStartMs = performance.now();

    this._setSystemState(SYSTEM_STATES.MONITORING);
    this._syncControlButtons();
    this._startAnalysisLoop();
  }

  togglePauseMonitoring() {
    if (this.systemState === SYSTEM_STATES.MONITORING) {
      this._stopAnalysisLoop();
      this.alarm.stopAll();
      this.eyeMetrics.resetAfterTrackingLost();
      this.drowsiness.lastTimestampMs = null;

      this._setSystemState(SYSTEM_STATES.PAUSED);
      this.ui.updateDriverStatus(
        DRIVER_STATES.IDLE,
        "Đã tạm dừng phân tích. Nhấn 'Tiếp tục' để giám sát lại."
      );
      this._syncControlButtons();
    } else if (this.systemState === SYSTEM_STATES.PAUSED) {
      this.alarm.unlockAudio();
      this._fpsFrameCounter = 0;
      this._fpsWindowStartMs = performance.now();
      this._setSystemState(SYSTEM_STATES.MONITORING);
      this._syncControlButtons();
      this._startAnalysisLoop();
    }
  }

  runPersonalCalibration() {
    if (!this.camera.isActive) return;
    if (this.systemState !== SYSTEM_STATES.MONITORING) {
      this.startMonitoring();
    }

    this.eyeMetrics.startCalibration(performance.now(), (result) => {
      this.ui.setCalibrationProgress(null);
      if (!result.success) {
        this.ui.addAlertLog("ATTENTION", result.message);
        return;
      }
      const updated = updateSettings({
        earThreshold: result.recommendedThreshold,
        userOverrodeEar: true,
      });
      this.ui.syncSettingsInputs(updated);
      this.ui.addAlertLog(
        "ATTENTION",
        `Hiệu chỉnh cá nhân hoàn tất! EAR mở mắt = ${result.medianOpenEar.toFixed(
          2
        )} → Ngưỡng nhắm mắt nhạy (78%) = ${updated.earThreshold.toFixed(2)}.`
      );
    });
  }

  _startAnalysisLoop() {
    this._stopAnalysisLoop();

    const step = (nowMs) => {
      if (this.systemState !== SYSTEM_STATES.MONITORING) return;

      const minIntervalMs = 1000 / (settings.targetAnalysisFps || 30);
      if (nowMs - this._lastAnalysisMs >= minIntervalMs) {
        this._lastAnalysisMs = nowMs;
        this._processVideoFrame(nowMs);
      }

      this._rafId = requestAnimationFrame(step);
    };

    this._rafId = requestAnimationFrame(step);
  }

  _stopAnalysisLoop() {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  _processVideoFrame(nowMs) {
    if (!this.camera.hasValidFrame()) return;

    this._fpsFrameCounter += 1;
    const fpsElapsed = nowMs - this._fpsWindowStartMs;
    if (fpsElapsed >= 1000) {
      this._currentFps = Math.round((this._fpsFrameCounter * 1000) / fpsElapsed);
      this._fpsFrameCounter = 0;
      this._fpsWindowStartMs = nowMs;
    }

    const videoEl = this.ui.el.webcamVideo;
    const det = this.faceDetector.detect(videoEl, nowMs);

    if (!det.valid) {
      if (this._wasTrackingValid) {
        this.eyeMetrics.resetAfterTrackingLost();
      }
      this._wasTrackingValid = false;

      this.faceDetector.drawEyeOverlay(this.ui.el.overlayCanvas, videoEl, det.landmarks, {
        showLandmarks: this.ui.el.chkShowLandmarks.checked,
        isMirrored: this.ui.el.chkMirrorVideo.checked,
        trackingValid: false,
        isEyesClosed: false,
      });

      const evalRes = this.drowsiness.evaluate({
        timestampMs: nowMs,
        trackingValid: false,
        invalidReason: det.reason,
      });

      const triggeredLostAlert = this.alarm.handleDriverState(DRIVER_STATES.UNAVAILABLE, nowMs, {
        lostFaceAlert: evalRes.lostFaceAlert,
      });
      if (triggeredLostAlert) {
        this.ui.addAlertLog("UNAVAILABLE", evalRes.reason);
      }

      this.ui.updateDriverStatus(evalRes.state, evalRes.reason);
      this.ui.updateMetrics({
        trackingValid: false,
        perclosPct: evalRes.perclosPct,
        blinkCount: this.eyeMetrics.blinkCount,
        slowBlinkCount: this.eyeMetrics.slowBlinkCount,
        yawnCount: this.eyeMetrics.yawnCount,
        fps: this._currentFps,
      });
      return;
    }

    this._wasTrackingValid = true;
    const metrics = this.eyeMetrics.update(
      det.landmarks,
      nowMs,
      videoEl.videoWidth,
      videoEl.videoHeight,
      det.blendshapes
    );

    if (metrics.calibrationProgress !== null) {
      this.ui.setCalibrationProgress(metrics.calibrationProgress);
    }

    this.faceDetector.drawEyeOverlay(this.ui.el.overlayCanvas, videoEl, det.landmarks, {
      showLandmarks: this.ui.el.chkShowLandmarks.checked,
      isMirrored: this.ui.el.chkMirrorVideo.checked,
      trackingValid: true,
      isEyesClosed: metrics.isEyesClosed,
      isDrowsySquint: metrics.isDrowsySquint,
      isYawning: metrics.isYawning,
      isSmiling: metrics.isSmiling,
      smileScorePct: metrics.smileScorePct,
      isTalking: metrics.isTalking,
    });

    const evalRes = this.drowsiness.evaluate({
      timestampMs: nowMs,
      trackingValid: true,
      isSmiling: metrics.isSmiling,
      isTalking: metrics.isTalking,
      isExpressionSquint: metrics.isExpressionSquint,
      isEyesClosed: metrics.isEyesClosed,
      isDrowsySquint: metrics.isDrowsySquint,
      closureDurationSec: metrics.closureDurationSec,
      squintDurationSec: metrics.squintDurationSec,
      heavyDroopDurationSec: metrics.heavyDroopDurationSec,
      recentSlowBlinkCount: metrics.recentSlowBlinkCount,
      hasEyelidAsymmetry: metrics.hasEyelidAsymmetry,
      headDropDurationSec: metrics.headDropDurationSec,
      yawnDurationSec: metrics.yawnDurationSec,
    });

    this._latestTelemetry = {
      earAvg: metrics.earAvg,
      irisCoveragePct: metrics.irisCoveragePct,
      slowBlinkCount: metrics.slowBlinkCount,
      closureSec: metrics.closureDurationSec,
      perclosPct: evalRes.perclosPct,
      isSmiling: metrics.isSmiling,
      isTalking: metrics.isTalking,
    };

    this.ui.updateDriverStatus(evalRes.state, evalRes.reason);
    this.ui.updateMetrics({
      trackingValid: true,
      earLeft: metrics.earLeft,
      earRight: metrics.earRight,
      earAvg: metrics.earAvg,
      activeEarThreshold: metrics.activeEarThreshold,
      eyeClosureScorePct: metrics.eyeClosureScorePct,
      irisCoveragePct: metrics.irisCoveragePct,
      hasEyelidAsymmetry: metrics.hasEyelidAsymmetry,
      isSmiling: metrics.isSmiling,
      isTalking: metrics.isTalking,
      isExpressionSquint: metrics.isExpressionSquint,
      isEyesClosed: metrics.isEyesClosed,
      isDrowsySquint: metrics.isDrowsySquint,
      isHeadDropped: metrics.isHeadDropped,
      isYawning: metrics.isYawning,
      yawnCount: metrics.yawnCount,
      closureDurationSec: metrics.closureDurationSec,
      perclosPct: evalRes.perclosPct,
      blinkCount: metrics.blinkCount,
      slowBlinkCount: metrics.slowBlinkCount,
      fps: this._currentFps,
    });

    const triggeredNewAlert = this.alarm.handleDriverState(evalRes.state, nowMs, {
      silenceImmediately: metrics.isSmiling || metrics.isTalking,
    });
    if (triggeredNewAlert) {
      this.ui.addAlertLog(evalRes.state, evalRes.reason);
    }

    if (this.gemini.shouldAutoTrigger(nowMs, evalRes.state)) {
      this.triggerGeminiAnalysis(true);
    }
  }

  async connectAndTestGeminiKey() {
    const key = this.ui.el.inputGeminiKey.value.trim();
    const model = this.ui.el.selectGeminiModel.value;
    this.gemini.setConfig({ apiKey: key, model });

    if (!this.gemini.hasKey()) {
      this.ui.saveSessionGeminiKey("");
      this.ui.setGeminiPillState("Chưa bật", "dot-idle");
      this.ui.updateGeminiFeedback({
        status: "Vui lòng dán Google Gemini API Key hợp lệ.",
        isError: true,
      });
      this._syncControlButtons();
      return;
    }

    this.ui.el.btnSaveTestKey.disabled = true;
    this.ui.setGeminiPillState("Đang kiểm tra...", "dot-warn");
    this.ui.updateGeminiFeedback({ status: "Đang kiểm tra kết nối tới Google Gemini API..." });

    try {
      const verifyInfo = await this.gemini.verifyKey();
      this.ui.populateGeminiModels(verifyInfo.availableModels, verifyInfo.model);
      this.ui.saveSessionGeminiKey(key);
      this.ui.saveUiPrefs();
      this.ui.setGeminiPillState("Đã kết nối", "dot-ok");
      this.ui.updateGeminiFeedback({
        status: `✅ Kết nối Google Gemini (${verifyInfo.model}) thành công!`,
        advice: "Bạn có thể bấm 'Phân tích ngay bằng Gemini' hoặc tích chọn 'Tự động phân tích chuyên sâu'.",
      });
    } catch (err) {
      this.ui.setGeminiPillState("Lỗi API Key", "dot-err");
      this.ui.updateGeminiFeedback({
        status: err.message,
        isError: true,
      });
    } finally {
      this.ui.el.btnSaveTestKey.disabled = false;
      this._syncControlButtons();
    }
  }

  async triggerGeminiAnalysis(isAuto = false) {
    const key = this.ui.el.inputGeminiKey.value.trim();
    this.gemini.setConfig({
      apiKey: key,
      model: this.ui.el.selectGeminiModel.value,
    });

    if (!this.gemini.hasKey() || !this.camera.hasValidFrame() || this.gemini.isBusy) {
      return;
    }

    this.ui.el.btnAnalyzeGeminiNow.disabled = true;
    this.ui.updateGeminiFeedback({
      status: isAuto
        ? "✨ Gemini AI đang tự động phân tích khung hình..."
        : "✨ Đang gửi khung hình tới Google Gemini Vision AI...",
    });

    try {
      const base64Jpeg = this.camera.captureFrameBase64(640, 0.74);
      const res = await this.gemini.analyzeFrame(base64Jpeg, this._latestTelemetry);
      if (!res) return;

      if (res.modelUsed) {
        this.ui.populateGeminiModels(null, res.modelUsed);
      }

      const signsStr = res.detectedSigns.length
        ? `Dấu hiệu: ${res.detectedSigns.join(", ")}`
        : "Không có dấu hiệu bất thường";

      this.ui.setGeminiPillState(
        this.gemini.autoEnabled ? "Auto Vision BẬT" : "Đã kết nối",
        "dot-ok"
      );
      this.ui.updateGeminiFeedback({
        status: `[${res.riskLevel}] ${signsStr}`,
        advice: res.summary,
        latencyMs: res.latencyMs,
      });

      if (res.riskLevel === "HIGH_RISK" || res.riskLevel === "ATTENTION") {
        this.ui.addAlertLog("GEMINI", `${res.summary} (${signsStr})`);
        if (res.riskLevel === "HIGH_RISK") {
          this.alarm.playDangerBurst();
        } else {
          this.alarm.playWarningChime();
        }
        if (res.voiceAlert) {
          this.alarm.speakVietnamese(res.voiceAlert, res.riskLevel === "HIGH_RISK", performance.now());
        }
      } else if (!isAuto) {
        this.ui.addAlertLog("GEMINI", res.summary);
      }
    } catch (err) {
      this.ui.updateGeminiFeedback({
        status: `Lỗi gọi Gemini API: ${err.message}`,
        isError: true,
      });
    } finally {
      this._syncControlButtons();
    }
  }

  _setSystemState(newState) {
    this.systemState = newState;
    const dotMap = {
      [SYSTEM_STATES.DISCONNECTED]: "dot-idle",
      [SYSTEM_STATES.CAMERA_READY]: "dot-warn",
      [SYSTEM_STATES.MONITORING]: "dot-ok",
      [SYSTEM_STATES.PAUSED]: "dot-warn",
    };
    this.ui.setSystemState(newState, dotMap[newState] || "dot-idle");
  }

  _syncControlButtons() {
    const { el } = this.ui;
    const camOn = this.camera.isActive;
    const isMonitoring = this.systemState === SYSTEM_STATES.MONITORING;
    const isPaused = this.systemState === SYSTEM_STATES.PAUSED;

    el.btnStartCamera.disabled = camOn;
    el.btnStopCamera.disabled = !camOn;
    el.btnStartMonitor.disabled = !camOn || isMonitoring || isPaused;
    el.btnPauseMonitor.disabled = !camOn || (!isMonitoring && !isPaused);
    el.btnPauseMonitor.innerHTML = isPaused
      ? "<span>▶</span> Tiếp tục"
      : "<span>⏸</span> Tạm dừng";
    el.btnCalibrate.disabled = !camOn;
    el.btnAnalyzeGeminiNow.disabled = !camOn || !this.gemini.hasKey() || this.gemini.isBusy;
  }
}

window.addEventListener("DOMContentLoaded", () => {
  const app = new DriveGuardApp();
  app.init();
});
