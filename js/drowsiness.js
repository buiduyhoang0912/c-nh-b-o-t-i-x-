/**
 * DriveGuard AI v1.4 (Expression-Aware Anti-Nag & Highway Safety Edition)
 * Đánh giá nguy cơ buồn ngủ có nhận thức ngữ cảnh khuôn mặt (Đang cười / Đang nói chuyện):
 * - Nếu tài xế đang cười hoặc nói chuyện làm nheo mắt -> Giữ BÌNH THƯỜNG, tuyệt đối không báo cảnh báo phiền.
 * - Chỉ cảnh báo khẩn cấp nếu ngay cả khi cười/nói mà nhắm tịt cả hai mắt quá lâu (>= 1.5s) hoặc khi mặt tĩnh lặng gục ngủ (>= 1.05s).
 */

import { DRIVER_STATES, settings } from "./config.js?v=1.5";

export class DrowsinessEvaluator {
  constructor() {
    this.reset();
  }

  reset() {
    /** @type {Array<{ endMs: number, dtMs: number, valid: boolean, closureWeight: number }>} */
    this.windowIntervals = [];
    this.lastTimestampMs = null;
    this.currentState = DRIVER_STATES.IDLE;

    this._hadValidFaceInSession = false;
    this._lostTrackingStartMs = null;

    this._recentDrowsyClosureTimestamps = [];
    this._wasAboveWarnClosure = false;
  }

  evaluate(sample) {
    const {
      timestampMs,
      trackingValid,
      invalidReason = "",
      isSmiling = false,
      isTalking = false,
      isExpressionSquint = false,
      isEyesClosed = false,
      isDrowsySquint = false,
      closureDurationSec = 0,
      squintDurationSec = 0,
      heavyDroopDurationSec = 0,
      recentSlowBlinkCount = 0,
      hasEyelidAsymmetry = false,
      headDropDurationSec = 0,
      yawnDurationSec = 0,
    } = sample;

    const isExpressiveFace = isSmiling || isTalking;

    if (this.lastTimestampMs !== null && timestampMs > this.lastTimestampMs) {
      const rawDt = timestampMs - this.lastTimestampMs;
      if (rawDt <= 500) {
        // Không cộng điểm khép mắt vào PERCLOS khi tài xế chỉ đang nheo mắt cười hoặc nói chuyện!
        const closureWeight =
          !trackingValid || isExpressiveFace
            ? 0
            : isEyesClosed
            ? 1.0
            : isDrowsySquint && squintDurationSec >= 0.6
            ? 0.5
            : 0;

        this.windowIntervals.push({
          endMs: timestampMs,
          dtMs: rawDt,
          valid: Boolean(trackingValid),
          closureWeight,
        });
      }
    }
    this.lastTimestampMs = timestampMs;

    const cutoffMs = timestampMs - settings.perclosWindowSec * 1000;
    while (this.windowIntervals.length > 0 && this.windowIntervals[0].endMs < cutoffMs) {
      this.windowIntervals.shift();
    }

    let validMs = 0;
    let closedWeightedMs = 0;
    for (const seg of this.windowIntervals) {
      if (seg.valid) {
        validMs += seg.dtMs;
        closedWeightedMs += seg.dtMs * seg.closureWeight;
      }
    }
    const perclosPct = validMs >= 3000 ? (closedWeightedMs / validMs) * 100 : null;

    if (!trackingValid) {
      this._wasAboveWarnClosure = false;
      if (this._lostTrackingStartMs === null) {
        this._lostTrackingStartMs = timestampMs;
      }
      const lostSec = (timestampMs - this._lostTrackingStartMs) / 1000;
      const shouldAlertLostFace =
        this._hadValidFaceInSession &&
        settings.lostFaceAlertSec > 0 &&
        lostSec >= settings.lostFaceAlertSec;

      this.currentState = DRIVER_STATES.UNAVAILABLE;
      return {
        state: DRIVER_STATES.UNAVAILABLE,
        perclosPct,
        lostFaceAlert: shouldAlertLostFace,
        lostSec,
        reason: shouldAlertLostFace
          ? `⚠️ Mất dấu khuôn mặt tài xế ${lostSec.toFixed(1)}s! Kiểm tra ngay tư thế ngồi / góc nhìn!`
          : invalidReason || "Không nhận diện được khuôn mặt hoặc vùng mắt không rõ.",
      };
    }

    this._hadValidFaceInSession = true;
    this._lostTrackingStartMs = null;

    // Không ghi nhận cụm chớp buồn ngủ nếu đang cười/nói chuyện
    if (
      !isExpressiveFace &&
      closureDurationSec >= settings.warnClosureSec &&
      !this._wasAboveWarnClosure
    ) {
      this._wasAboveWarnClosure = true;
      this._recentDrowsyClosureTimestamps.push(timestampMs);
    } else if (!isEyesClosed) {
      this._wasAboveWarnClosure = false;
    }
    const clusterCutoff = timestampMs - 15000;
    while (
      this._recentDrowsyClosureTimestamps.length > 0 &&
      this._recentDrowsyClosureTimestamps[0] < clusterCutoff
    ) {
      this._recentDrowsyClosureTimestamps.shift();
    }

    // Ngưỡng khẩn cấp: nếu đang cười/nói chuyện thì phải nhắm chặt hoàn toàn >= 1.50s mới báo khẩn cấp,
    // còn khi mặt tĩnh lặng thì giữ nguyên tốc độ cao tốc 1.05s!
    const effectiveDangerSec = isExpressiveFace
      ? Math.max(1.5, settings.dangerClosureSec + 0.45)
      : settings.dangerClosureSec;

    // ================= MỨC 1: NGUY CƠ CAO (KHẨN CẤP THỰC SỰ) =================
    if (closureDurationSec >= effectiveDangerSec) {
      this.currentState = DRIVER_STATES.HIGH_RISK;
      return {
        state: DRIVER_STATES.HIGH_RISK,
        perclosPct,
        reason: `🚨 KHẨN CẤP: Nhắm kín mắt liên tục ${closureDurationSec.toFixed(2)}s – Mở mắt quan sát đường ngay!`,
      };
    }

    if (!isExpressiveFace) {
      if (
        closureDurationSec >= settings.warnClosureSec &&
        headDropDurationSec >= (settings.headDropWarnSec ?? 0.9)
      ) {
        this.currentState = DRIVER_STATES.HIGH_RISK;
        return {
          state: DRIVER_STATES.HIGH_RISK,
          perclosPct,
          reason: `🚨 KHẨN CẤP: Phát hiện đồng thời nhắm mắt (${closureDurationSec.toFixed(2)}s) và gật đầu!`,
        };
      }

      if (headDropDurationSec >= (settings.headDropDangerSec ?? 1.4)) {
        this.currentState = DRIVER_STATES.HIGH_RISK;
        return {
          state: DRIVER_STATES.HIGH_RISK,
          perclosPct,
          reason: `🚨 KHẨN CẤP: Đầu tài xế cúi gục liên tục ${headDropDurationSec.toFixed(2)}s!`,
        };
      }

      if (heavyDroopDurationSec >= (settings.heavyPtosisDangerSec ?? 3.6)) {
        this.currentState = DRIVER_STATES.HIGH_RISK;
        return {
          state: DRIVER_STATES.HIGH_RISK,
          perclosPct,
          reason: `🚨 KHẨN CẤP: Mi trên sụp trĩu nặng (${heavyDroopDurationSec.toFixed(1)}s), không mở lên được – Dừng xe nghỉ ngay!`,
        };
      }

      if (
        this._recentDrowsyClosureTimestamps.length >= 2 &&
        closureDurationSec >= settings.warnClosureSec * 0.85
      ) {
        this.currentState = DRIVER_STATES.HIGH_RISK;
        return {
          state: DRIVER_STATES.HIGH_RISK,
          perclosPct,
          reason: `🚨 KHẨN CẤP: Nhắm mắt lờ đờ lặp lại liên tiếp (${this._recentDrowsyClosureTimestamps.length} lần / 15s) – Sắp ngủ gật!`,
        };
      }

      if (
        perclosPct !== null &&
        perclosPct >= settings.perclosDangerPct &&
        (closureDurationSec >= 0.35 || squintDurationSec >= 1.0)
      ) {
        this.currentState = DRIVER_STATES.HIGH_RISK;
        return {
          state: DRIVER_STATES.HIGH_RISK,
          perclosPct,
          reason: `🚨 KHẨN CẤP: Chỉ số buồn ngủ PERCLOS rất cao (${perclosPct.toFixed(1)}%)!`,
        };
      }
    }

    // ================= KHI ĐANG CƯỜI / ĐANG NÓI CHUYỆN -> LỌC BỎ HOÀN TOÀN CẢNH BÁO NHẮC NHỞ PHIỀN =================
    if (isSmiling) {
      this.currentState = DRIVER_STATES.NORMAL;
      return {
        state: DRIVER_STATES.NORMAL,
        perclosPct,
        reason: isExpressionSquint
          ? "😊 Tài xế đang cười (hệ thống tự động lọc hiện tượng nheo mắt do cơ gò má nâng)."
          : "😊 Tài xế tỉnh táo, biểu cảm tươi tỉnh.",
      };
    }

    if (isTalking) {
      this.currentState = DRIVER_STATES.NORMAL;
      return {
        state: DRIVER_STATES.NORMAL,
        perclosPct,
        reason: isExpressionSquint
          ? "💬 Tài xế đang trò chuyện (tự động bỏ qua nheo mắt biểu cảm khi nói)."
          : "💬 Tài xế đang trò chuyện tỉnh táo.",
      };
    }

    // ================= MỨC 2: CẦN CHÚ Ý (CHỈ KHI KHUÔN MẶT TĨNH LẶNG & CÓ DẤU HIỆU BUỒN NGỦ THỰC) =================
    if (closureDurationSec >= settings.warnClosureSec) {
      this.currentState = DRIVER_STATES.ATTENTION;
      return {
        state: DRIVER_STATES.ATTENTION,
        perclosPct,
        reason: `⚠️ Cảnh báo sớm: Mắt nhắm lâu ${closureDurationSec.toFixed(2)}s (ngưỡng ${settings.warnClosureSec.toFixed(2)}s)!`,
      };
    }

    if (headDropDurationSec >= (settings.headDropWarnSec ?? 0.9)) {
      this.currentState = DRIVER_STATES.ATTENTION;
      return {
        state: DRIVER_STATES.ATTENTION,
        perclosPct,
        reason: `⚠️ Đầu cúi thấp / gật gù (${headDropDurationSec.toFixed(2)}s) – Giữ thẳng tầm nhìn!`,
      };
    }

    if (squintDurationSec >= (settings.drowsySquintSec ?? 2.2)) {
      this.currentState = DRIVER_STATES.ATTENTION;
      return {
        state: DRIVER_STATES.ATTENTION,
        perclosPct,
        reason: `⚠️ Mi trên khép hờ / nặng mí kéo dài ${squintDurationSec.toFixed(1)}s – Không cố lái khi mí bắt đầu sụp!`,
      };
    }

    if (recentSlowBlinkCount >= 3) {
      this.currentState = DRIVER_STATES.ATTENTION;
      return {
        state: DRIVER_STATES.ATTENTION,
        perclosPct,
        reason: `⚠️ Phát hiện nhịp chớp mắt ríu & kéo dài (${recentSlowBlinkCount} lần / 20s) – Dấu hiệu buồn ngủ sớm!`,
      };
    }

    if (yawnDurationSec >= (settings.yawnConfirmSec ?? 1.4)) {
      this.currentState = DRIVER_STATES.ATTENTION;
      return {
        state: DRIVER_STATES.ATTENTION,
        perclosPct,
        reason: `⚠️ Phát hiện ngáp kéo dài (${yawnDurationSec.toFixed(1)}s) – Cơ thể đang thiếu tỉnh táo!`,
      };
    }

    if (hasEyelidAsymmetry) {
      this.currentState = DRIVER_STATES.ATTENTION;
      return {
        state: DRIVER_STATES.ATTENTION,
        perclosPct,
        reason: `⚠️ Lưu ý: Hai bên mí mắt mở lệch nhau rõ rệt khi nhìn thẳng – Cần nghỉ ngơi & kiểm tra sức khỏe nếu kéo dài!`,
      };
    }

    if (perclosPct !== null && perclosPct >= settings.perclosWarnPct) {
      this.currentState = DRIVER_STATES.ATTENTION;
      return {
        state: DRIVER_STATES.ATTENTION,
        perclosPct,
        reason: `⚠️ Tỷ lệ khép mí PERCLOS tăng cao (${perclosPct.toFixed(1)}%) – Nên dừng nghỉ mắt!`,
      };
    }

    // ================= MỨC 3: BÌNH THƯỜNG =================
    this.currentState = DRIVER_STATES.NORMAL;
    return {
      state: DRIVER_STATES.NORMAL,
      perclosPct,
      reason: "Tài xế mở mắt tỉnh táo, chớp mắt tự nhiên, tầm nhìn ổn định.",
    };
  }
}
