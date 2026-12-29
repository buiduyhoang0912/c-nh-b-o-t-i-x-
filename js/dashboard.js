/**
 * DriveGuard AI v1.1 (High-Safety Edition) - Quản lý Giao diện Dashboard, Biểu đồ EAR & Nhật ký Phiên
 */

import { DRIVER_STATES, settings } from "./config.js?v=1.5";

const STORAGE_PREFS_KEY = "driveguard_ui_prefs_v2";
const SESSION_GEMINI_KEY = "driveguard_gemini_api_key";

export class DashboardUI {
  constructor() {
    this.el = {
      // Header pills
      pillSystemState: document.getElementById("pillSystemState"),
      txtSystemState: document.getElementById("txtSystemState"),
      pillCameraState: document.getElementById("pillCameraState"),
      txtCameraState: document.getElementById("txtCameraState"),
      pillAiState: document.getElementById("pillAiState"),
      txtAiState: document.getElementById("txtAiState"),
      pillGeminiState: document.getElementById("pillGeminiState"),
      txtGeminiState: document.getElementById("txtGeminiState"),

      // Safety Mode Selector
      selectSafetyProfile: document.getElementById("selectSafetyProfile"),
      badgeProfileHint: document.getElementById("badgeProfileHint"),

      // Warnings & Guide
      browserWarning: document.getElementById("browserWarning"),
      guidePanel: document.getElementById("guidePanel"),
      btnToggleGuide: document.getElementById("btnToggleGuide"),
      btnCloseGuide: document.getElementById("btnCloseGuide"),

      // Video & Overlay
      webcamVideo: document.getElementById("webcamVideo"),
      overlayCanvas: document.getElementById("overlayCanvas"),
      videoPlaceholder: document.getElementById("videoPlaceholder"),
      cameraErrorOverlay: document.getElementById("cameraErrorOverlay"),
      errOverlayTitle: document.getElementById("errOverlayTitle"),
      errOverlayMsg: document.getElementById("errOverlayMsg"),
      btnRetryCamera: document.getElementById("btnRetryCamera"),
      btnReloadModel: document.getElementById("btnReloadModel"),
      videoAlertFrame: document.getElementById("videoAlertFrame"),
      calibrationBanner: document.getElementById("calibrationBanner"),
      calibrationProgress: document.getElementById("calibrationProgress"),

      // Checkboxes & Badges
      chkShowLandmarks: document.getElementById("chkShowLandmarks"),
      chkMirrorVideo: document.getElementById("chkMirrorVideo"),
      badgeFps: document.getElementById("badgeFps"),

      // Main Buttons
      btnStartCamera: document.getElementById("btnStartCamera"),
      btnStopCamera: document.getElementById("btnStopCamera"),
      btnStartMonitor: document.getElementById("btnStartMonitor"),
      btnPauseMonitor: document.getElementById("btnPauseMonitor"),
      btnCalibrate: document.getElementById("btnCalibrate"),

      // Chart
      earChartCanvas: document.getElementById("earChartCanvas"),
      lblChartThresh: document.getElementById("lblChartThresh"),

      // Status Card
      driverStatusCard: document.getElementById("driverStatusCard"),
      driverStatusIcon: document.getElementById("driverStatusIcon"),
      driverStatusLabel: document.getElementById("driverStatusLabel"),
      driverStatusReason: document.getElementById("driverStatusReason"),

      // Metrics
      badgeTracking: document.getElementById("badgeTracking"),
      valEarAvg: document.getElementById("valEarAvg"),
      valClosurePctTag: document.getElementById("valClosurePctTag"),
      valEarLeft: document.getElementById("valEarLeft"),
      valEarRight: document.getElementById("valEarRight"),
      valIrisCover: document.getElementById("valIrisCover"),
      valActiveThresh: document.getElementById("valActiveThresh"),
      valClosureSec: document.getElementById("valClosureSec"),
      valEyeStateText: document.getElementById("valEyeStateText"),
      valPerclos: document.getElementById("valPerclos"),
      lblPerclosWin: document.getElementById("lblPerclosWin"),
      valYawnCount: document.getElementById("valYawnCount"),
      valBlinkCount: document.getElementById("valBlinkCount"),
      valSlowBlinkCount: document.getElementById("valSlowBlinkCount"),
      valHeadPoseTag: document.getElementById("valHeadPoseTag"),
      valFpsMetric: document.getElementById("valFpsMetric"),

      // Audio controls
      btnToggleAudio: document.getElementById("btnToggleAudio"),
      sliderVolume: document.getElementById("sliderVolume"),
      lblVolumeVal: document.getElementById("lblVolumeVal"),
      chkVoiceTts: document.getElementById("chkVoiceTts"),
      btnTestWarningSound: document.getElementById("btnTestWarningSound"),
      btnTestDangerSound: document.getElementById("btnTestDangerSound"),

      // Gemini controls
      inputGeminiKey: document.getElementById("inputGeminiKey"),
      btnToggleKeyVis: document.getElementById("btnToggleKeyVis"),
      btnSaveTestKey: document.getElementById("btnSaveTestKey"),
      selectGeminiModel: document.getElementById("selectGeminiModel"),
      chkGeminiAuto: document.getElementById("chkGeminiAuto"),
      btnAnalyzeGeminiNow: document.getElementById("btnAnalyzeGeminiNow"),
      geminiStatusText: document.getElementById("geminiStatusText"),
      geminiLatencyText: document.getElementById("geminiLatencyText"),
      geminiAdviceText: document.getElementById("geminiAdviceText"),

      // Settings inputs
      numEarThreshold: document.getElementById("numEarThreshold"),
      numBlinkBlend: document.getElementById("numBlinkBlend"),
      numWarnSec: document.getElementById("numWarnSec"),
      numDangerSec: document.getElementById("numDangerSec"),
      numPerclosWarn: document.getElementById("numPerclosWarn"),
      numPerclosDanger: document.getElementById("numPerclosDanger"),
      numCooldownSec: document.getElementById("numCooldownSec"),
      btnApplySettings: document.getElementById("btnApplySettings"),
      btnResetSettings: document.getElementById("btnResetSettings"),

      // Logs
      lblLogCount: document.getElementById("lblLogCount"),
      btnClearLog: document.getElementById("btnClearLog"),
      alertLogList: document.getElementById("alertLogList"),
    };

    this.earHistory = [];
    this.maxChartPoints = 180;
    this.activeDrawThreshold = settings.earThreshold;
    this.logs = [];
    this.sessionStartMs = performance.now();

    this._initStaticInteractions();
    this.applyMirrorVideo(this.el.chkMirrorVideo.checked);
    this.drawEarChart();
  }

  _initStaticInteractions() {
    this.el.btnToggleGuide.addEventListener("click", () => {
      this.el.guidePanel.classList.toggle("hidden");
    });
    this.el.btnCloseGuide.addEventListener("click", () => {
      this.el.guidePanel.classList.add("hidden");
    });
    this.el.chkMirrorVideo.addEventListener("change", (e) => {
      this.applyMirrorVideo(e.target.checked);
      this.saveUiPrefs();
    });
    this.el.chkShowLandmarks.addEventListener("change", () => {
      this.saveUiPrefs();
    });
    this.el.btnToggleKeyVis.addEventListener("click", () => {
      const inp = this.el.inputGeminiKey;
      inp.type = inp.type === "password" ? "text" : "password";
    });
  }

  applyMirrorVideo(mirrored) {
    this.el.webcamVideo.classList.toggle("mirrored", mirrored);
    this.el.overlayCanvas.classList.toggle("mirrored", mirrored);
  }

  showBrowserWarning(msg) {
    this.el.browserWarning.textContent = msg;
    this.el.browserWarning.classList.remove("hidden");
  }

  setPill(pillEl, txtEl, label, dotClass) {
    txtEl.textContent = label;
    const dot = pillEl.querySelector(".dot");
    if (dot) {
      dot.className = `dot ${dotClass}`;
    }
  }

  setSystemState(stateText, dotClass = "dot-idle") {
    this.setPill(this.el.pillSystemState, this.el.txtSystemState, stateText, dotClass);
  }

  setCameraState(stateText, dotClass = "dot-idle") {
    this.setPill(this.el.pillCameraState, this.el.txtCameraState, stateText, dotClass);
  }

  setAiModelState(stateText, dotClass = "dot-idle") {
    this.setPill(this.el.pillAiState, this.el.txtAiState, stateText, dotClass);
  }

  setGeminiPillState(stateText, dotClass = "dot-idle") {
    this.setPill(this.el.pillGeminiState, this.el.txtGeminiState, stateText, dotClass);
  }

  showVideoStream() {
    this.el.videoPlaceholder.classList.add("hidden");
    this.el.cameraErrorOverlay.classList.add("hidden");
  }

  showVideoPlaceholder() {
    this.el.videoPlaceholder.classList.remove("hidden");
    this.el.cameraErrorOverlay.classList.add("hidden");
    this.setAlertFrame(DRIVER_STATES.IDLE);
  }

  showErrorOverlay(title, message, { showReloadModel = false } = {}) {
    this.el.errOverlayTitle.textContent = title;
    this.el.errOverlayMsg.textContent = message;
    this.el.btnReloadModel.classList.toggle("hidden", !showReloadModel);
    this.el.cameraErrorOverlay.classList.remove("hidden");
    this.setAlertFrame(DRIVER_STATES.IDLE);
  }

  setCalibrationProgress(pct) {
    if (pct === null || pct === undefined) {
      this.el.calibrationBanner.classList.add("hidden");
      return;
    }
    this.el.calibrationBanner.classList.remove("hidden");
    this.el.calibrationProgress.style.width = `${pct}%`;
  }

  updateDriverStatus(state, reasonText) {
    const card = this.el.driverStatusCard;
    card.classList.remove(
      "status-idle",
      "status-normal",
      "status-attention",
      "status-danger",
      "status-unknown"
    );

    const map = {
      [DRIVER_STATES.IDLE]: {
        cls: "status-idle",
        icon: "💤",
        label: "CHƯA GIÁM SÁT",
      },
      [DRIVER_STATES.NORMAL]: {
        cls: "status-normal",
        icon: "✅",
        label: "BÌNH THƯỜNG",
      },
      [DRIVER_STATES.ATTENTION]: {
        cls: "status-attention",
        icon: "⚠️",
        label: "CẦN CHÚ Ý – PHẢN ỨNG SỚM",
      },
      [DRIVER_STATES.HIGH_RISK]: {
        cls: "status-danger",
        icon: "🚨",
        label: "NGUY CƠ CAO – MỞ MẮT NGAY!",
      },
      [DRIVER_STATES.UNAVAILABLE]: {
        cls: "status-unknown",
        icon: "🔍",
        label: "KHÔNG THỂ ĐÁNH GIÁ",
      },
    };

    const cfg = map[state] || map[DRIVER_STATES.IDLE];
    card.classList.add(cfg.cls);
    this.el.driverStatusIcon.textContent = cfg.icon;
    this.el.driverStatusLabel.textContent = cfg.label;
    this.el.driverStatusReason.textContent = reasonText || "";
    this.setAlertFrame(state);
  }

  setAlertFrame(state) {
    const frame = this.el.videoAlertFrame;
    frame.classList.remove("frame-warn", "frame-danger");
    document.body.classList.toggle("emergency-flash", state === DRIVER_STATES.HIGH_RISK);
    if (state === DRIVER_STATES.ATTENTION) frame.classList.add("frame-warn");
    if (state === DRIVER_STATES.HIGH_RISK) frame.classList.add("frame-danger");
  }

  updateMetrics({
    trackingValid,
    earLeft,
    earRight,
    earAvg,
    activeEarThreshold,
    eyeClosureScorePct,
    irisCoveragePct,
    hasEyelidAsymmetry,
    isSmiling,
    isTalking,
    isExpressionSquint,
    isEyesClosed,
    isDrowsySquint,
    isHeadDropped,
    isYawning,
    yawnCount,
    closureDurationSec,
    perclosPct,
    blinkCount,
    slowBlinkCount,
    fps,
  }) {
    this.el.badgeFps.textContent = `${fps} FPS`;
    this.el.valFpsMetric.textContent = String(fps);

    if (!trackingValid) {
      this.el.badgeTracking.textContent = "Tracking: Mất dấu mặt!";
      this.el.badgeTracking.style.color = "#fca5a5";
      this.el.valEarAvg.textContent = "--";
      this.el.valClosurePctTag.textContent = "";
      this.el.valEarLeft.textContent = "--";
      this.el.valEarRight.textContent = "--";
      this.el.valIrisCover.textContent = "--";
      this.el.valClosureSec.textContent = "0.00";
      this.el.valEyeStateText.textContent = "Trạng thái mắt: Không quan sát được";
      this.el.valHeadPoseTag.textContent = "";
    } else {
      this.el.badgeTracking.textContent = "Tracking: Hợp lệ";
      this.el.badgeTracking.style.color = "#6ee7b7";
      this.el.valEarAvg.textContent = earAvg.toFixed(2);
      this.el.valClosurePctTag.textContent =
        eyeClosureScorePct !== undefined ? `(Khép: ${eyeClosureScorePct}%)` : "";
      this.el.valEarLeft.textContent = earLeft.toFixed(2);
      this.el.valEarRight.textContent = earRight.toFixed(2);
      this.el.valIrisCover.textContent =
        irisCoveragePct !== null && irisCoveragePct !== undefined ? `${irisCoveragePct}%` : "--";

      const effThresh = activeEarThreshold ?? settings.earThreshold;
      this.activeDrawThreshold = effThresh;
      this.el.valActiveThresh.textContent = effThresh.toFixed(2);
      this.el.lblChartThresh.textContent = effThresh.toFixed(2);

      this.el.valClosureSec.textContent = closureDurationSec.toFixed(2);

      if (isEyesClosed) {
        this.el.valEyeStateText.textContent = "🔴 Mí mắt: ĐANG KHÉP KÍN!";
        this.el.valEyeStateText.style.color = "#f87171";
      } else if (isExpressionSquint) {
        this.el.valEyeStateText.textContent = isSmiling
          ? "🔵 Mí mắt: Nheo tự nhiên (đang cười)"
          : "🔵 Mí mắt: Nheo biểu cảm (đang nói)";
        this.el.valEyeStateText.style.color = "#38bdf8";
      } else if (hasEyelidAsymmetry) {
        this.el.valEyeStateText.textContent = "🟣 Mí mắt: LỆCH MÍ 2 BÊN RÕ RỆT";
        this.el.valEyeStateText.style.color = "#c084fc";
      } else if (isDrowsySquint) {
        this.el.valEyeStateText.textContent = "🟠 Mí trên: KHÉP HỜ / NẶNG TRĨU";
        this.el.valEyeStateText.style.color = "#fbbf24";
      } else {
        this.el.valEyeStateText.textContent = "🟢 Mí trên: Mở tốt, ánh nhìn thẳng";
        this.el.valEyeStateText.style.color = "#6ee7b7";
      }

      if (isHeadDropped) {
        this.el.valHeadPoseTag.textContent = "• ⚠️ Gật/Cúi đầu!";
        this.el.valHeadPoseTag.style.color = "#f87171";
      } else if (isYawning) {
        this.el.valHeadPoseTag.textContent = "• 😮 Đang ngáp";
        this.el.valHeadPoseTag.style.color = "#fbbf24";
      } else if (isSmiling) {
        this.el.valHeadPoseTag.textContent = "• 😊 Đang cười";
        this.el.valHeadPoseTag.style.color = "#38bdf8";
      } else if (isTalking) {
        this.el.valHeadPoseTag.textContent = "• 💬 Đang nói chuyện";
        this.el.valHeadPoseTag.style.color = "#38bdf8";
      } else {
        this.el.valHeadPoseTag.textContent = "• Đầu thẳng";
        this.el.valHeadPoseTag.style.color = "#94a3b8";
      }

      this.earHistory.push(earAvg);
      if (this.earHistory.length > this.maxChartPoints) {
        this.earHistory.shift();
      }
    }

    this.el.valPerclos.textContent =
      perclosPct !== null && perclosPct !== undefined ? perclosPct.toFixed(1) : "--";
    this.el.valBlinkCount.textContent = String(blinkCount ?? 0);
    this.el.valSlowBlinkCount.textContent = String(slowBlinkCount ?? 0);
    this.el.valYawnCount.textContent = String(yawnCount ?? 0);

    this.drawEarChart();
  }

  resetMetricsDisplay() {
    this.el.badgeFps.textContent = "0 FPS";
    this.el.valFpsMetric.textContent = "0";
    this.el.badgeTracking.textContent = "Tracking: Đã dừng";
    this.el.badgeTracking.style.color = "#94a3b8";
    this.el.valEarAvg.textContent = "--";
    this.el.valClosurePctTag.textContent = "";
    this.el.valEarLeft.textContent = "--";
    this.el.valEarRight.textContent = "--";
    this.el.valIrisCover.textContent = "--";
    this.el.valClosureSec.textContent = "0.00";
    this.el.valEyeStateText.textContent = "Trạng thái mắt: --";
    this.el.valEyeStateText.style.color = "#64748b";
    this.el.valPerclos.textContent = "--";
    this.el.valHeadPoseTag.textContent = "";
    this.drawEarChart();
  }

  drawEarChart() {
    const canvas = this.el.earChartCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;

    ctx.clearRect(0, 0, w, h);

    const minY = 0.05;
    const maxY = 0.45;
    const mapY = (val) => {
      const clamped = Math.min(maxY, Math.max(minY, val));
      return h - 14 - ((clamped - minY) / (maxY - minY)) * (h - 28);
    };

    ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
    ctx.lineWidth = 1;
    ctx.fillStyle = "#64748b";
    ctx.font = "11px Segoe UI, sans-serif";
    for (const tick of [0.1, 0.2, 0.3, 0.4]) {
      const y = mapY(tick);
      ctx.beginPath();
      ctx.moveTo(32, y);
      ctx.lineTo(w - 8, y);
      ctx.stroke();
      ctx.fillText(tick.toFixed(1), 4, y + 4);
    }

    const drawThresh = this.activeDrawThreshold || settings.earThreshold;
    const threshY = mapY(drawThresh);
    ctx.save();
    ctx.strokeStyle = "#ef4444";
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(32, threshY);
    ctx.lineTo(w - 8, threshY);
    ctx.stroke();
    ctx.restore();

    if (this.earHistory.length < 2) return;

    const plotW = w - 42;
    ctx.beginPath();
    this.earHistory.forEach((val, idx) => {
      const x = 34 + (idx / (this.maxChartPoints - 1)) * plotW;
      const y = mapY(val);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  updateAudioButton(enabled) {
    const btn = this.el.btnToggleAudio;
    btn.setAttribute("aria-pressed", String(enabled));
    if (enabled) {
      btn.textContent = "🔊 Âm thanh: ĐANG BẬT";
      btn.classList.add("btn-audio-on");
      btn.classList.remove("btn-audio-off");
    } else {
      btn.textContent = "🔇 Âm thanh: ĐÃ TẮT";
      btn.classList.add("btn-audio-off");
      btn.classList.remove("btn-audio-on");
    }
  }

  addAlertLog(level, message) {
    const now = new Date();
    const clockStr = now.toLocaleTimeString("vi-VN", { hour12: false });
    const relSec = Math.floor((performance.now() - this.sessionStartMs) / 1000);
    const mm = String(Math.floor(relSec / 60)).padStart(2, "0");
    const ss = String(relSec % 60).padStart(2, "0");

    this.logs.unshift({
      time: `${clockStr} (+${mm}:${ss})`,
      level,
      message,
    });

    if (this.logs.length > 100) {
      this.logs.pop();
    }
    this.renderLogs();
  }

  clearLogs() {
    this.logs = [];
    this.renderLogs();
  }

  renderLogs() {
    this.el.lblLogCount.textContent = String(this.logs.length);
    const ul = this.el.alertLogList;
    ul.innerHTML = "";

    if (this.logs.length === 0) {
      const li = document.createElement("li");
      li.className = "log-empty";
      li.textContent = "Chưa có sự kiện cảnh báo nào trong phiên này.";
      ul.appendChild(li);
      return;
    }

    for (const item of this.logs) {
      const li = document.createElement("li");
      const typeMap = {
        HIGH_RISK: { cls: "log-danger", badgeCls: "badge-danger", label: "KHẨN CẤP" },
        ATTENTION: { cls: "log-warn", badgeCls: "badge-warn", label: "CẦN CHÚ Ý" },
        UNAVAILABLE: { cls: "log-warn", badgeCls: "badge-warn", label: "MẤT DẤU MẶT" },
        GEMINI: { cls: "log-gemini", badgeCls: "badge-gemini", label: "GEMINI AI" },
      };
      const meta = typeMap[item.level] || typeMap.ATTENTION;
      li.className = `log-item ${meta.cls}`;

      const spanTime = document.createElement("span");
      spanTime.className = "log-time";
      spanTime.textContent = item.time;

      const spanBadge = document.createElement("span");
      spanBadge.className = `log-badge ${meta.badgeCls}`;
      spanBadge.textContent = meta.label;

      const spanMsg = document.createElement("span");
      spanMsg.textContent = item.message;

      li.append(spanTime, spanBadge, spanMsg);
      ul.appendChild(li);
    }
  }

  syncSettingsInputs(cfg) {
    this.el.numEarThreshold.value = cfg.earThreshold;
    this.el.numBlinkBlend.value = cfg.blendshapeBlinkThreshold;
    this.el.numWarnSec.value = cfg.warnClosureSec;
    this.el.numDangerSec.value = cfg.dangerClosureSec;
    this.el.numPerclosWarn.value = cfg.perclosWarnPct;
    this.el.numPerclosDanger.value = cfg.perclosDangerPct;
    this.el.numCooldownSec.value = cfg.alarmCooldownSec;

    this.activeDrawThreshold = cfg.earThreshold;
    this.el.valActiveThresh.textContent = cfg.earThreshold.toFixed(2);
    this.el.lblChartThresh.textContent = cfg.earThreshold.toFixed(2);
    this.el.lblPerclosWin.textContent = String(cfg.perclosWindowSec);

    if (cfg.profileId && this.el.selectSafetyProfile) {
      this.el.selectSafetyProfile.value = cfg.profileId;
      const hintMap = {
        HIGHWAY: `Khẩn cấp ${cfg.dangerClosureSec}s (${cfg.targetAnalysisFps} FPS)`,
        URBAN: `Khẩn cấp ${cfg.dangerClosureSec}s (${cfg.targetAnalysisFps} FPS)`,
        DEMO_SRS: `Khẩn cấp ${cfg.dangerClosureSec}s (${cfg.targetAnalysisFps} FPS)`,
      };
      this.el.badgeProfileHint.textContent =
        hintMap[cfg.profileId] || `Khẩn cấp ${cfg.dangerClosureSec}s`;
    }

    this.drawEarChart();
  }

  readSettingsInputs() {
    return {
      earThreshold: parseFloat(this.el.numEarThreshold.value),
      blendshapeBlinkThreshold: parseFloat(this.el.numBlinkBlend.value),
      warnClosureSec: parseFloat(this.el.numWarnSec.value),
      dangerClosureSec: parseFloat(this.el.numDangerSec.value),
      perclosWarnPct: parseFloat(this.el.numPerclosWarn.value),
      perclosDangerPct: parseFloat(this.el.numPerclosDanger.value),
      alarmCooldownSec: parseFloat(this.el.numCooldownSec.value),
      userOverrodeEar: true,
    };
  }

  populateGeminiModels(modelsList, activeModel) {
    const sel = this.el.selectGeminiModel;
    if (!sel) return;
    if (Array.isArray(modelsList) && modelsList.length > 0) {
      sel.innerHTML = "";
      for (const m of modelsList) {
        const opt = document.createElement("option");
        opt.value = m;
        opt.textContent = m === "gemini-3.8-flash" ? `${m} (Khuyên dùng)` : m;
        sel.appendChild(opt);
      }
    } else if (activeModel && !Array.from(sel.options).some((o) => o.value === activeModel)) {
      const opt = document.createElement("option");
      opt.value = activeModel;
      opt.textContent = `${activeModel} (Khuyên dùng)`;
      sel.prepend(opt);
    }
    if (activeModel) {
      sel.value = activeModel;
    }
  }

  updateGeminiFeedback({ status, advice = "", latencyMs = null, isError = false }) {
    this.el.geminiStatusText.textContent = status;
    this.el.geminiStatusText.style.color = isError ? "#f87171" : "#a5b4fc";
    this.el.geminiAdviceText.textContent = advice;
    this.el.geminiLatencyText.textContent = latencyMs ? `${latencyMs} ms` : "";
  }

  saveUiPrefs() {
    try {
      const prefs = {
        volume: Number(this.el.sliderVolume.value),
        voiceTts: this.el.chkVoiceTts.checked,
        showLandmarks: this.el.chkShowLandmarks.checked,
        mirrorVideo: this.el.chkMirrorVideo.checked,
        geminiModel: this.el.selectGeminiModel.value,
        safetyProfile: this.el.selectSafetyProfile.value,
      };
      localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(prefs));
    } catch (_e) {}
  }

  loadUiPrefs() {
    try {
      const savedKey = sessionStorage.getItem(SESSION_GEMINI_KEY);
      if (savedKey) {
        this.el.inputGeminiKey.value = savedKey;
      }
      const raw = localStorage.getItem(STORAGE_PREFS_KEY);
      if (!raw) return null;
      const prefs = JSON.parse(raw);
      if (typeof prefs.volume === "number") {
        this.el.sliderVolume.value = prefs.volume;
        this.el.lblVolumeVal.textContent = `${prefs.volume}%`;
      }
      if (typeof prefs.voiceTts === "boolean") {
        this.el.chkVoiceTts.checked = prefs.voiceTts;
      }
      if (typeof prefs.showLandmarks === "boolean") {
        this.el.chkShowLandmarks.checked = prefs.showLandmarks;
      }
      if (typeof prefs.mirrorVideo === "boolean") {
        this.el.chkMirrorVideo.checked = prefs.mirrorVideo;
        this.applyMirrorVideo(prefs.mirrorVideo);
      }
      if (
        prefs.geminiModel &&
        prefs.geminiModel !== "gemini-2.0-flash" &&
        Array.from(this.el.selectGeminiModel.options).some((o) => o.value === prefs.geminiModel)
      ) {
        this.el.selectGeminiModel.value = prefs.geminiModel;
      }
      if (prefs.safetyProfile && this.el.selectSafetyProfile) {
        this.el.selectSafetyProfile.value = prefs.safetyProfile;
      }
      return prefs;
    } catch (_e) {
      return null;
    }
  }

  saveSessionGeminiKey(key) {
    try {
      if (key) sessionStorage.setItem(SESSION_GEMINI_KEY, key);
      else sessionStorage.removeItem(SESSION_GEMINI_KEY);
    } catch (_e) {}
  }
}
