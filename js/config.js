/**
 * DriveGuard AI v1.3 (Balanced Precision & Highway Safety Edition)
 * Chống báo động giả tuyệt đối khi nhìn đường & chớp mắt tự nhiên (100-350ms),
 * nhưng vẫn bắt chính xác nhắm mắt nguy hiểm trên cao tốc ngay ở mốc ~0.65s - 1.05s.
 */

export const MEDIAPIPE_CDN =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
export const MEDIAPIPE_WASM_ROOT =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
export const FACE_LANDMARKER_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

export const RIGHT_EYE_EAR_INDICES = [33, 160, 158, 133, 153, 144];
export const LEFT_EYE_EAR_INDICES = [362, 385, 387, 263, 373, 380];

export const RIGHT_EYE_CONTOUR = [
  33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246,
];
export const LEFT_EYE_CONTOUR = [
  362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398,
];

export const IRIS_EYELID_INDICES = {
  right: {
    pupilCenter: 468,
    irisRing: [469, 470, 471, 472],
    upperLidMid: 159,
    lowerLidMid: 145,
    outerCorner: 33,
    innerCorner: 133,
  },
  left: {
    pupilCenter: 473,
    irisRing: [474, 475, 476, 477],
    upperLidMid: 386,
    lowerLidMid: 374,
    innerCorner: 362,
    outerCorner: 263,
  },
};

export const MOUTH_MAR_INDICES = {
  leftCorner: 78,
  rightCorner: 308,
  outerLeftCorner: 61,
  outerRightCorner: 291,
  vertPairs: [
    [81, 178],
    [13, 14],
    [311, 402],
  ],
  contour: [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95],
  outerContour: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185],
};

// Lưới quét toàn bộ khuôn mặt 478 điểm (Trán, Chân mày, Sống mũi, Gò má, Quai hàm, Cằm)
export const FULL_FACE_MESH_ZONES = {
  faceOval: [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378,
    400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21,
    54, 103, 67, 109,
  ],
  rightEyebrow: [70, 63, 105, 66, 107, 55, 65, 52, 53, 46],
  leftEyebrow: [300, 293, 334, 296, 336, 285, 295, 282, 283, 276],
  noseBridge: [168, 6, 197, 195, 5, 4, 1],
  noseWings: [98, 97, 2, 326, 327],
  foreheadCross: [103, 151, 332],
  midFaceCheekLine: [234, 50, 4, 280, 454],
  rightCheekSmileVector: [33, 117, 50, 205, 61],
  leftCheekSmileVector: [263, 346, 280, 425, 291],
  chinJawTriad: [58, 61, 152, 291, 288],
  cheekLandmarks: {
    rightMid: 50,
    leftMid: 280,
    rightNasolabial: 205,
    leftNasolabial: 425,
  },
};

export const HEAD_POSE_INDICES = {
  noseTip: 1,
  forehead: 10,
  chin: 152,
  leftCheek: 234,
  rightCheek: 454,
};

export const SYSTEM_STATES = {
  DISCONNECTED: "CHƯA_KẾT_NỐI",
  CAMERA_READY: "CAMERA_SẴN_SÀNG",
  MONITORING: "ĐANG_GIÁM_SÁT",
  PAUSED: "TẠM_DỪNG",
};

export const DRIVER_STATES = {
  IDLE: "IDLE",
  NORMAL: "NORMAL",
  ATTENTION: "ATTENTION",
  HIGH_RISK: "HIGH_RISK",
  UNAVAILABLE: "UNAVAILABLE",
};

/**
 * Hồ sơ cân bằng chuẩn thực tế:
 * - Chớp mắt bình thường của người tỉnh táo: 100ms - 350ms -> Đếm chớp mắt êm, TUYỆT ĐỐI KHÔNG BÁO ĐỘNG GIẢ.
 * - Nhắm mắt >= 0.65s (650ms thực): Bíp nhắc nhở sớm.
 * - Nhắm mắt >= 1.05s (~1 giây thực trên cao tốc): Báo động khẩn cấp ngay lập tức!
 */
export const SAFETY_PROFILES = {
  HIGHWAY: {
    profileId: "HIGHWAY",
    earThreshold: 0.21,
    blendshapeBlinkThreshold: 0.48,  // Tránh bắt nhầm khi mắt nhìn xuống đường; chỉ bắt khi mí thực sự khép
    earDropRatioThreshold: 0.27,     // EAR phải sụt >= 27% so với trung vị mắt nhìn đường mới tính là nhắm
    earHysteresis: 0.015,
    emaAlphaDown: 0.80,              // Bắt nhắm mắt nhanh
    emaAlphaUp: 0.78,                // Nhả trạng thái mở mắt nhanh ngay sau khi chớp xong (không cộng dồn đuôi trễ!)
    warnClosureSec: 0.65,            // 0.65s nhắm thực -> Bíp cảnh báo sớm (tách biệt hoàn toàn khỏi chớp mắt 0.1-0.35s)
    dangerClosureSec: 1.05,          // 1.05s nhắm thực -> Còi báo động khẩn cấp Cao tốc!
    drowsySquintSec: 2.20,           // Mí trên khép hờ lờ đờ thực sự liên tục >= 2.2s mới nhắc nhở
    heavyPtosisDangerSec: 3.60,      // Mí sụp nặng không mở lên được >= 3.6s -> Khẩn cấp
    slowBlinkMinMs: 430,             // Chớp mắt kéo dài / ríu mí thực sự (>= 430ms)
    headDropWarnSec: 0.90,           // Cúi gục đầu rõ rệt >= 0.90s
    headDropDangerSec: 1.40,         // Gục đầu sâu >= 1.40s -> Khẩn cấp
    yawnConfirmSec: 1.40,            // Ngáp há lớn >= 1.40s
    lostFaceAlertSec: 1.80,          // Mất dấu mặt đột ngột > 1.8s khi đang chạy
    perclosWindowSec: 25,
    perclosWarnPct: 18,
    perclosDangerPct: 28,
    alarmCooldownSec: 7.0,           // Chống báo nhắc nhở dồn dập gây phiền (riêng còi Khẩn cấp vẫn nổ tức thì 0ms!)
    blinkMinMs: 55,
    blinkMaxMs: 420,
    minEyePixelWidth: 14,
    targetAnalysisFps: 30,
    userOverrodeEar: false,
  },
  URBAN: {
    profileId: "URBAN",
    earThreshold: 0.20,
    blendshapeBlinkThreshold: 0.52,
    earDropRatioThreshold: 0.29,
    earHysteresis: 0.018,
    emaAlphaDown: 0.78,
    emaAlphaUp: 0.78,
    warnClosureSec: 0.85,
    dangerClosureSec: 1.35,
    drowsySquintSec: 2.80,
    heavyPtosisDangerSec: 4.20,
    slowBlinkMinMs: 450,
    headDropWarnSec: 1.10,
    headDropDangerSec: 1.75,
    yawnConfirmSec: 1.55,
    lostFaceAlertSec: 2.50,
    perclosWindowSec: 30,
    perclosWarnPct: 20,
    perclosDangerPct: 32,
    alarmCooldownSec: 8.0,
    blinkMinMs: 60,
    blinkMaxMs: 440,
    minEyePixelWidth: 15,
    targetAnalysisFps: 30,
    userOverrodeEar: false,
  },
  DEMO_SRS: {
    profileId: "DEMO_SRS",
    earThreshold: 0.195,
    blendshapeBlinkThreshold: 0.55,
    earDropRatioThreshold: 0.31,
    earHysteresis: 0.02,
    emaAlphaDown: 0.75,
    emaAlphaUp: 0.75,
    warnClosureSec: 1.05,
    dangerClosureSec: 1.80,
    drowsySquintSec: 3.40,
    heavyPtosisDangerSec: 5.00,
    slowBlinkMinMs: 480,
    headDropWarnSec: 1.35,
    headDropDangerSec: 2.20,
    yawnConfirmSec: 1.80,
    lostFaceAlertSec: 0,
    perclosWindowSec: 30,
    perclosWarnPct: 22,
    perclosDangerPct: 35,
    alarmCooldownSec: 8.0,
    blinkMinMs: 65,
    blinkMaxMs: 480,
    minEyePixelWidth: 16,
    targetAnalysisFps: 24,
    userOverrodeEar: false,
  },
};

export const DEFAULT_SETTINGS = { ...SAFETY_PROFILES.HIGHWAY };

export const settings = { ...DEFAULT_SETTINGS };

export function applySafetyProfile(profileKey) {
  const preset = SAFETY_PROFILES[profileKey] || SAFETY_PROFILES.HIGHWAY;
  Object.assign(settings, preset, { userOverrodeEar: false });
  return { ...settings };
}

export function updateSettings(partial) {
  const clamp = (val, min, max, fallback) => {
    const n = Number(val);
    if (Number.isNaN(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };

  if (partial.earThreshold !== undefined) {
    settings.earThreshold = clamp(partial.earThreshold, 0.14, 0.34, settings.earThreshold);
    if (partial.userOverrodeEar !== undefined) {
      settings.userOverrodeEar = Boolean(partial.userOverrodeEar);
    } else {
      settings.userOverrodeEar = true;
    }
  }
  if (partial.blendshapeBlinkThreshold !== undefined) {
    settings.blendshapeBlinkThreshold = clamp(
      partial.blendshapeBlinkThreshold,
      0.25,
      0.75,
      settings.blendshapeBlinkThreshold
    );
  }
  if (partial.warnClosureSec !== undefined) {
    settings.warnClosureSec = clamp(partial.warnClosureSec, 0.4, 2.5, settings.warnClosureSec);
  }
  if (partial.dangerClosureSec !== undefined) {
    settings.dangerClosureSec = clamp(
      partial.dangerClosureSec,
      Math.max(0.7, Number((settings.warnClosureSec + 0.25).toFixed(2))),
      4.5,
      settings.dangerClosureSec
    );
  }
  if (partial.perclosWarnPct !== undefined) {
    settings.perclosWarnPct = clamp(partial.perclosWarnPct, 8, 45, settings.perclosWarnPct);
  }
  if (partial.perclosDangerPct !== undefined) {
    settings.perclosDangerPct = clamp(
      partial.perclosDangerPct,
      Math.max(15, settings.perclosWarnPct + 5),
      70,
      settings.perclosDangerPct
    );
  }
  if (partial.alarmCooldownSec !== undefined) {
    settings.alarmCooldownSec = clamp(partial.alarmCooldownSec, 2.0, 20.0, settings.alarmCooldownSec);
  }

  return { ...settings };
}

export function resetSettings() {
  Object.assign(settings, SAFETY_PROFILES.HIGHWAY);
  return { ...settings };
}
