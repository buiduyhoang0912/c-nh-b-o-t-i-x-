/**
 * DriveGuard AI v1.1 (High-Safety Edition) - Mô-đun Còi Báo động Khẩn cấp qua Loa Máy tính
 * - Độ trễ kích hoạt < 10ms bằng Web Audio API + DynamicsCompressor tăng độ xuyên âm trong dải 1100-2500Hz
 * - Tự động mở khóa AudioContext ngay khi người dùng tương tác bất kỳ trên trang
 * - Hỗ trợ 3 cấp âm báo: Bíp sớm (0.5s), Còi khẩn cấp Cao tốc (0.95s) & Bíp mất dấu khuôn mặt đột ngột
 */

import { DRIVER_STATES, settings } from "./config.js?v=1.5";

export class AlarmManager {
  constructor() {
    this.audioCtx = null;
    this.compressor = null;
    this.masterGain = null;
    this.isEnabled = true;
    this.useVoiceTts = true;
    this.volume = 0.9; // Mặc định 90% cho chế độ an toàn cao

    this._activeSirenTimer = null;
    this._activeOscillators = [];
    this._lastWarningMs = -Infinity;
    this._lastDangerMs = -Infinity;
    this._lastLostFaceMs = -Infinity;
    this._lastVoiceMs = -Infinity;
    this._isDangerLooping = false;

    // Mở khóa sẵn AudioContext ngay ở thao tác chuột/phím đầu tiên trên trang
    const autoUnlock = () => {
      this.unlockAudio();
      window.removeEventListener("pointerdown", autoUnlock);
      window.removeEventListener("keydown", autoUnlock);
    };
    window.addEventListener("pointerdown", autoUnlock, { passive: true });
    window.addEventListener("keydown", autoUnlock, { passive: true });
  }

  unlockAudio() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.audioCtx) {
      this.audioCtx = new AudioCtx();
      // Bộ nén động giúp âm báo to, rõ và chắc tiếng trên loa laptop nhỏ
      this.compressor = this.audioCtx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-18, this.audioCtx.currentTime);
      this.compressor.knee.setValueAtTime(12, this.audioCtx.currentTime);
      this.compressor.ratio.setValueAtTime(6, this.audioCtx.currentTime);
      this.compressor.attack.setValueAtTime(0.002, this.audioCtx.currentTime);
      this.compressor.release.setValueAtTime(0.12, this.audioCtx.currentTime);

      this.masterGain = this.audioCtx.createGain();
      this.masterGain.gain.value = this.isEnabled ? this.volume : 0;

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.audioCtx.destination);
    }

    if (this.audioCtx.state === "suspended") {
      this.audioCtx.resume().catch(() => {});
    }
    return true;
  }

  setEnabled(enabled) {
    this.isEnabled = Boolean(enabled);
    if (!this.isEnabled) {
      this.stopAll();
    }
    if (this.masterGain && this.audioCtx) {
      this.masterGain.gain.setTargetAtTime(
        this.isEnabled ? this.volume : 0,
        this.audioCtx.currentTime,
        0.015
      );
    }
  }

  setVolume(percent) {
    const clamped = Math.min(100, Math.max(0, Number(percent) || 0));
    this.volume = clamped / 100;
    if (this.masterGain && this.audioCtx) {
      this.masterGain.gain.setTargetAtTime(
        this.isEnabled ? this.volume : 0,
        this.audioCtx.currentTime,
        0.015
      );
    }
  }

  setVoiceTts(enabled) {
    this.useVoiceTts = Boolean(enabled);
    if (!this.useVoiceTts && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }

  /**
   * Xử lý phát cảnh báo tức thì theo trạng thái tài xế
   */
  handleDriverState(driverState, nowMs, options = {}) {
    const { customVoiceMessage = null, lostFaceAlert = false } = options;

    if (driverState === DRIVER_STATES.HIGH_RISK) {
      const cooldownMs = settings.alarmCooldownSec * 1000;
      const shouldLogNew =
        !this._isDangerLooping && nowMs - this._lastDangerMs >= cooldownMs * 0.5;

      if (!this._isDangerLooping) {
        this._isDangerLooping = true;
        this._lastDangerMs = nowMs;
        if (this.isEnabled && this.volume > 0) {
          this._startDangerSirenLoop();
          this.speakVietnamese(
            customVoiceMessage || "Nguy hiểm! Mở mắt ngay! Dừng xe nghỉ ngơi!",
            true,
            nowMs
          );
        }
        return true;
      }
      return shouldLogNew;
    }

    // Thoát khỏi NGUY_CƠ_CAO -> dừng ngay vòng lặp còi khẩn cấp
    if (this._isDangerLooping) {
      this._stopDangerSirenLoop();
    }

    // Nếu tài xế đang cười hoặc nói chuyện tỉnh táo -> ngắt ngay âm báo/giọng đọc cũ nếu còn đang phát
    if (driverState === DRIVER_STATES.NORMAL && options.silenceImmediately) {
      this._clearOneShotOscillators();
      if ("speechSynthesis" in window && window.speechSynthesis.speaking) {
        window.speechSynthesis.cancel();
      }
      return false;
    }

    if (driverState === DRIVER_STATES.ATTENTION) {
      const cooldownMs = Math.max(4000, settings.alarmCooldownSec * 1000);
      if (nowMs - this._lastWarningMs >= cooldownMs) {
        this._lastWarningMs = nowMs;
        if (this.isEnabled && this.volume > 0) {
          this.playWarningChime();
          this.speakVietnamese(
            customVoiceMessage || "Lưu ý giữ mắt tỉnh táo.",
            false,
            nowMs
          );
        }
        return true;
      }
      return false;
    }

    // Cảnh báo an toàn khi mất dấu mặt tài xế đột ngột trên cao tốc (ví dụ cúi gục hẳn khỏi khung hình)
    if (driverState === DRIVER_STATES.UNAVAILABLE && lostFaceAlert) {
      if (nowMs - this._lastLostFaceMs >= 3500) {
        this._lastLostFaceMs = nowMs;
        if (this.isEnabled && this.volume > 0) {
          this.playLostTrackingTone();
          this.speakVietnamese("Cảnh báo! Không thấy khuôn mặt tài xế!", false, nowMs);
        }
        return true;
      }
    }

    return false;
  }

  /**
   * Âm chuông nhắc nhẹ êm tai (mức Cần chú ý - không gây chói/phiền)
   */
  playWarningChime() {
    if (!this.isEnabled || this.volume <= 0) return;
    if (!this.unlockAudio()) return;

    this._clearOneShotOscillators();
    const now = this.audioCtx.currentTime;
    this._scheduleDualTone(784, 1568, now, 0.12, "sine", "sine", 0.48);
    this._scheduleDualTone(1046, 2092, now + 0.15, 0.16, "sine", "sine", 0.52);
  }

  /**
   * Còi khẩn cấp Cao tốc kép đa hài âm (1250Hz + 2500Hz, xung dồn dập đánh thức não bộ tức thì)
   */
  playDangerBurst() {
    if (!this.isEnabled || this.volume <= 0) return;
    if (!this.unlockAudio()) return;

    this._clearOneShotOscillators();
    const now = this.audioCtx.currentTime;
    this._scheduleDualTone(1220, 2440, now, 0.14, "sawtooth", "square", 1.0);
    this._scheduleDualTone(1620, 2440, now + 0.16, 0.14, "sawtooth", "square", 1.0);
    this._scheduleDualTone(1220, 2440, now + 0.32, 0.14, "sawtooth", "square", 1.0);
    this._scheduleDualTone(1680, 2520, now + 0.48, 0.18, "sawtooth", "square", 1.0);
  }

  /**
   * Âm báo 3 nốt trầm-trung khi tài xế lệch/gục khỏi vùng quan sát camera > 1.5s
   */
  playLostTrackingTone() {
    if (!this.isEnabled || this.volume <= 0) return;
    if (!this.unlockAudio()) return;

    this._clearOneShotOscillators();
    const now = this.audioCtx.currentTime;
    this._scheduleDualTone(780, 1560, now, 0.11, "triangle", "sine", 0.75);
    this._scheduleDualTone(620, 1240, now + 0.13, 0.11, "triangle", "sine", 0.75);
    this._scheduleDualTone(480, 960, now + 0.26, 0.16, "triangle", "sine", 0.8);
  }

  _startDangerSirenLoop() {
    this._stopDangerSirenLoop();
    this._isDangerLooping = true;
    this.playDangerBurst();
    this._activeSirenTimer = setInterval(() => {
      if (!this.isEnabled || this.volume <= 0 || !this._isDangerLooping) return;
      this.playDangerBurst();
    }, 700);
  }

  _stopDangerSirenLoop() {
    this._isDangerLooping = false;
    if (this._activeSirenTimer) {
      clearInterval(this._activeSirenTimer);
      this._activeSirenTimer = null;
    }
    this._clearOneShotOscillators();
  }

  stopAll() {
    this._stopDangerSirenLoop();
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }

  speakVietnamese(text, urgent = false, nowMs = performance.now()) {
    if (!this.isEnabled || !this.useVoiceTts || this.volume <= 0) return;
    if (!("speechSynthesis" in window)) return;

    // Giọng nhắc mức nhẹ cách nhau tối thiểu 15s để không làm phiền; riêng mức KHẨN CẤP phát ngay
    const minGap = urgent ? 3200 : 15000;
    if (nowMs - this._lastVoiceMs < minGap) return;
    this._lastVoiceMs = nowMs;

    try {
      if (urgent) {
        window.speechSynthesis.cancel();
      }
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "vi-VN";
      utter.volume = Math.min(1, Math.max(0.15, this.volume));
      utter.rate = urgent ? 1.18 : 1.08;

      const voices = window.speechSynthesis.getVoices();
      const viVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("vi"));
      if (viVoice) utter.voice = viVoice;

      window.speechSynthesis.speak(utter);
    } catch (_e) {}
  }

  _scheduleDualTone(freq1, freq2, startTime, durationSec, type1, type2, relGain) {
    if (!this.audioCtx || !this.compressor) return;

    const osc1 = this.audioCtx.createOscillator();
    const osc2 = this.audioCtx.createOscillator();
    const env = this.audioCtx.createGain();

    osc1.type = type1;
    osc1.frequency.setValueAtTime(freq1, startTime);

    osc2.type = type2;
    osc2.frequency.setValueAtTime(freq2, startTime);

    // Attack cực nhanh 5ms để không trễ tiếng bíp đầu tiên
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.exponentialRampToValueAtTime(relGain, startTime + 0.006);
    env.gain.setValueAtTime(relGain, startTime + Math.max(0.015, durationSec - 0.02));
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    const subGain2 = this.audioCtx.createGain();
    subGain2.gain.value = 0.35;

    osc1.connect(env);
    osc2.connect(subGain2);
    subGain2.connect(env);
    env.connect(this.compressor);

    osc1.start(startTime);
    osc2.start(startTime);
    osc1.stop(startTime + durationSec + 0.015);
    osc2.stop(startTime + durationSec + 0.015);

    this._activeOscillators.push(osc1, osc2);
    const cleanup = (osc) => {
      this._activeOscillators = this._activeOscillators.filter((o) => o !== osc);
    };
    osc1.onended = () => cleanup(osc1);
    osc2.onended = () => cleanup(osc2);
  }

  _clearOneShotOscillators() {
    for (const osc of this._activeOscillators) {
      try {
        osc.stop();
        osc.disconnect();
      } catch (_e) {}
    }
    this._activeOscillators = [];
  }
}
