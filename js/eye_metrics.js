/**
 * DriveGuard AI v1.5 (Full-Face 478-Landmark Scanner & Total Smile-Immunity Edition)
 * Quét đa vùng TOÀN KHUÔN MẶT (Trán - Chân mày - Mắt - Tròng đen - Gò má - Rãnh mũi má - Cánh mũi - Môi trên/dưới - Hàm):
 * - Bắt trọn mọi kiểu cười: cười mỉm, cười tươi lộ răng, cười ha hả há miệng, cười tít/híp mắt, cười lệch mép.
 * - Khi phát hiện cơ mặt đang CƯỜI (kèm đệm nhả cơ má 1.3s), khóa hoàn toàn bộ đếm nhắm mắt/sụp mí/gật đầu/ngáp -> TUYỆT ĐỐI 0 BÁO GIẢ KHI CƯỜI.
 * - Khi khuôn mặt tĩnh lặng/chùng cơ (buồn ngủ thật), giữ nguyên tốc độ báo động khẩn cấp ~1.05s trên cao tốc.
 */

import {
  RIGHT_EYE_EAR_INDICES,
  LEFT_EYE_EAR_INDICES,
  IRIS_EYELID_INDICES,
  MOUTH_MAR_INDICES,
  HEAD_POSE_INDICES,
  FULL_FACE_MESH_ZONES,
  settings,
} from "./config.js?v=1.5";

export class EyeMetricsAnalyzer {
  constructor() {
    this.resetSession();
  }

  resetSession() {
    this.smoothedEar = null;
    this.smoothedMrd1 = null;
    this.blinkCount = 0;
    this.slowBlinkCount = 0;
    this.yawnCount = 0;

    this._earOpenBuffer = [];
    this._mrd1OpenBuffer = [];
    this.baselineOpenEar = null;
    this.baselineMrd1 = null;

    // Đường cơ sở giải phẫu toàn mặt khi bình thản (chiều rộng miệng, độ nâng khóe miệng, khoảng cách mắt-gò má)
    this._mouthWidthBuffer = [];
    this._cornerLiftBuffer = [];
    this._cheekToEyeBuffer = [];
    this.baselineMouthWidthRatio = null;
    this.baselineCornerLiftRatio = null;
    this.baselineCheekToEyeRatio = null;

    this._baselineNoseRatio = null;
    this._baselineChinRatio = null;
    this._baselineEyeMidY = null;
    this._poseBaselineFrames = 0;

    /** @type {number[]} */
    this.recentSlowBlinkTimestamps = [];

    this.resetAfterTrackingLost();

    this.isCalibrating = false;
    this._calibStartMs = 0;
    this._calibDurationMs = 3000;
    this._calibSamples = [];
    this._calibMrd1Samples = [];
    this._onCalibComplete = null;
  }

  resetAfterTrackingLost() {
    this.smoothedEar = null;
    this.smoothedMrd1 = null;
    this._clearAllDrowsinessTimers();

    /** @type {Array<{ t: number, mar: number, jaw: number, artic: number }>} */
    this._mouthTimeline = [];
    this._lastSmileDetectedMs = -Infinity;
    this._lastTalkDetectedMs = -Infinity;
    this._lastSmileScorePct = 0;
  }

  _clearAllDrowsinessTimers() {
    this.isEyesClosed = false;
    this._closedCandidateSince = null;
    this._openCandidateSince = null;
    this._confirmedClosedStartMs = null;
    this.currentClosureDurationMs = 0;

    this._squintStartMs = null;
    this._heavyDroopStartMs = null;
    this._wideOpenSinceMs = null;
    this.squintDurationMs = 0;
    this.heavyDroopDurationMs = 0;

    this._asymmetryStartMs = null;
    this.asymmetryDurationMs = 0;

    this._headDropStartMs = null;
    this._headUpSinceMs = null;
    this.headDropDurationMs = 0;

    this._yawnStartMs = null;
    this._yawnCountedInCycle = false;
    this.yawnDurationMs = 0;
  }

  startCalibration(nowMs, onComplete) {
    this.isCalibrating = true;
    this._calibStartMs = nowMs;
    this._calibSamples = [];
    this._calibMrd1Samples = [];
    this._onCalibComplete = onComplete;
  }

  static distPx(pA, pB, width, height) {
    const dx = (pA.x - pB.x) * width;
    const dy = (pA.y - pB.y) * height;
    return Math.hypot(dx, dy);
  }

  static percentile(arr, p = 0.5) {
    if (!arr.length) return null;
    const sorted = [...arr].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)));
    return sorted[idx];
  }

  static computeSingleEyeEar(landmarks, indices, width, height) {
    const [i1, i2, i3, i4, i5, i6] = indices;
    const horiz = EyeMetricsAnalyzer.distPx(landmarks[i1], landmarks[i4], width, height);
    if (horiz <= 1e-5) return 0;

    const vert1 = EyeMetricsAnalyzer.distPx(landmarks[i2], landmarks[i6], width, height);
    const vert2 = EyeMetricsAnalyzer.distPx(landmarks[i3], landmarks[i5], width, height);
    return (vert1 + vert2) / (2.0 * horiz);
  }

  static computeUpperLidIrisMetrics(landmarks, width, height) {
    if (!landmarks || landmarks.length < 478) {
      return { valid: false, mrd1Avg: null, irisCoveragePct: null };
    }

    const measureOne = (cfg) => {
      const pupil = landmarks[cfg.pupilCenter];
      const upperLid = landmarks[cfg.upperLidMid];
      if (!pupil || !upperLid) return null;

      let rSum = 0;
      for (const idx of cfg.irisRing) {
        rSum += EyeMetricsAnalyzer.distPx(pupil, landmarks[idx], width, height);
      }
      const irisDiameterPx = 2.0 * (rSum / cfg.irisRing.length);
      if (irisDiameterPx < 5) return null;

      const pupilToUpperPx = (pupil.y - upperLid.y) * height;
      const mrd1Ratio = Math.min(0.6, Math.max(-0.1, pupilToUpperPx / irisDiameterPx));
      const coveragePct = Math.min(100, Math.max(0, (0.5 - mrd1Ratio) * 100));
      return { mrd1Ratio, coveragePct };
    };

    const r = measureOne(IRIS_EYELID_INDICES.right);
    const l = measureOne(IRIS_EYELID_INDICES.left);
    if (!r || !l) {
      return { valid: false, mrd1Avg: null, irisCoveragePct: null };
    }

    return {
      valid: true,
      mrd1Avg: (r.mrd1Ratio + l.mrd1Ratio) / 2.0,
      irisCoveragePct: Math.round((r.coveragePct + l.coveragePct) / 2.0),
    };
  }

  /**
   * Quét hình học TOÀN KHUÔN MẶT: Miệng, Gò má, Rãnh mũi má, Khóe mắt - Trán - Mũi
   */
  static computeFullFaceGeometry(landmarks, width, height) {
    const leftInner = landmarks[MOUTH_MAR_INDICES.leftCorner];
    const rightInner = landmarks[MOUTH_MAR_INDICES.rightCorner];
    const horizInner = EyeMetricsAnalyzer.distPx(leftInner, rightInner, width, height);
    let mar = 0;
    if (horizInner > 1e-5) {
      let vertSum = 0;
      for (const [uIdx, lIdx] of MOUTH_MAR_INDICES.vertPairs) {
        vertSum += EyeMetricsAnalyzer.distPx(landmarks[uIdx], landmarks[lIdx], width, height);
      }
      mar = vertSum / (MOUTH_MAR_INDICES.vertPairs.length * horizInner);
    }

    const outerL = landmarks[MOUTH_MAR_INDICES.outerLeftCorner];
    const outerR = landmarks[MOUTH_MAR_INDICES.outerRightCorner];
    const lCheek = landmarks[HEAD_POSE_INDICES.leftCheek];
    const rCheek = landmarks[HEAD_POSE_INDICES.rightCheek];
    const forehead = landmarks[HEAD_POSE_INDICES.forehead];
    const noseTip = landmarks[HEAD_POSE_INDICES.noseTip];
    const rEyeOuter = landmarks[RIGHT_EYE_EAR_INDICES[0]];
    const lEyeOuter = landmarks[LEFT_EYE_EAR_INDICES[3]];
    const rMidCheek = landmarks[FULL_FACE_MESH_ZONES.cheekLandmarks.rightMid];
    const lMidCheek = landmarks[FULL_FACE_MESH_ZONES.cheekLandmarks.leftMid];
    const rNaso = landmarks[FULL_FACE_MESH_ZONES.cheekLandmarks.rightNasolabial];
    const lNaso = landmarks[FULL_FACE_MESH_ZONES.cheekLandmarks.leftNasolabial];

    const faceWidthPx = EyeMetricsAnalyzer.distPx(lCheek, rCheek, width, height);
    // Chiều cao tầng mặt trên (trán -> chóp mũi): khung xương cố định, KHÔNG bị biến dạng khi há hàm cười!
    const upperFaceBonePx = Math.max(20, (noseTip.y - forehead.y) * height);

    let mouthWidthRatio = 0;
    let cornerLiftRatio = 0;
    let cheekToEyeRatio = 0;

    if (outerL && outerR && faceWidthPx > 25) {
      mouthWidthRatio = EyeMetricsAnalyzer.distPx(outerL, outerR, width, height) / faceWidthPx;
      const lipCenterY = (landmarks[13].y + landmarks[14].y) / 2.0;
      const cornerMidY = (outerL.y + outerR.y) / 2.0;
      cornerLiftRatio = ((lipCenterY - cornerMidY) * height) / faceWidthPx;

      // Khoảng cách thẳng đứng từ đường mắt xuống bầu gò má & rãnh cười chuẩn hóa theo khung xương trán-mũi
      // Khi cười (kể cả cười tít mắt hay cười há miệng), cơ gò má đẩy lên sát mắt làm chỉ số này GIẢM rõ rệt!
      const eyeMidY = (rEyeOuter.y + lEyeOuter.y) / 2.0;
      const cheekMidY = (rMidCheek.y + lMidCheek.y + rNaso.y + lNaso.y) / 4.0;
      cheekToEyeRatio = ((cheekMidY - eyeMidY) * height) / upperFaceBonePx;
    }

    return { mar, mouthWidthRatio, cornerLiftRatio, cheekToEyeRatio };
  }

  /**
   * Nhận diện đa vùng TOÀN MẶT: ĐANG CƯỜI (5 vùng cơ mặt) & ĐANG NÓI CHUYỆN
   */
  _evaluateFullFaceExpression(faceGeo, blendshapes, timestampMs) {
    const hasBlend = Boolean(blendshapes);
    const smileL = hasBlend ? blendshapes.mouthSmileLeft ?? 0 : 0;
    const smileR = hasBlend ? blendshapes.mouthSmileRight ?? 0 : 0;
    const smileMax = Math.max(smileL, smileR);
    const smileAvg = (smileL + smileR) / 2.0;

    const cheekL = hasBlend ? blendshapes.cheekSquintLeft ?? 0 : 0;
    const cheekR = hasBlend ? blendshapes.cheekSquintRight ?? 0 : 0;
    const cheekMax = Math.max(cheekL, cheekR);
    const cheekAvg = (cheekL + cheekR) / 2.0;

    const dimpleMax = hasBlend
      ? Math.max(blendshapes.mouthDimpleLeft ?? 0, blendshapes.mouthDimpleRight ?? 0)
      : 0;
    const sneerMax = hasBlend
      ? Math.max(blendshapes.noseSneerLeft ?? 0, blendshapes.noseSneerRight ?? 0)
      : 0;
    const upperLipUp = hasBlend
      ? Math.max(blendshapes.mouthUpperUpLeft ?? 0, blendshapes.mouthUpperUpRight ?? 0)
      : 0;
    const stretchMax = hasBlend
      ? Math.max(blendshapes.mouthStretchLeft ?? 0, blendshapes.mouthStretchRight ?? 0)
      : 0;
    const jawOpen = hasBlend ? blendshapes.jawOpen ?? 0 : 0;
    const funnelPucker = hasBlend
      ? (blendshapes.mouthFunnel ?? 0) + (blendshapes.mouthPucker ?? 0)
      : 0;

    const articScore = hasBlend
      ? funnelPucker * 0.55 +
        (((blendshapes.mouthLowerDownLeft ?? 0) +
          (blendshapes.mouthLowerDownRight ?? 0) +
          (blendshapes.mouthUpperUpLeft ?? 0) +
          (blendshapes.mouthUpperUpRight ?? 0)) /
          4.0) *
          0.55 +
        stretchMax * 0.35
      : 0;

    // Học đường cơ sở khuôn mặt bình thản (không cười, không há miệng, cơ má thư giãn)
    const isNeutralRelaxedFace =
      faceGeo.mouthWidthRatio > 0.2 &&
      faceGeo.mouthWidthRatio < 0.415 &&
      faceGeo.mar < 0.13 &&
      (!hasBlend || (smileMax < 0.08 && cheekMax < 0.09 && upperLipUp < 0.07 && articScore < 0.14));

    if (isNeutralRelaxedFace) {
      this._mouthWidthBuffer.push(faceGeo.mouthWidthRatio);
      this._cornerLiftBuffer.push(faceGeo.cornerLiftRatio);
      this._cheekToEyeBuffer.push(faceGeo.cheekToEyeRatio);
      if (this._mouthWidthBuffer.length > 60) {
        this._mouthWidthBuffer.shift();
        this._cornerLiftBuffer.shift();
        this._cheekToEyeBuffer.shift();
      }
      if (this._mouthWidthBuffer.length >= 5) {
        this.baselineMouthWidthRatio = EyeMetricsAnalyzer.percentile(this._mouthWidthBuffer, 0.45);
        this.baselineCornerLiftRatio = EyeMetricsAnalyzer.percentile(this._cornerLiftBuffer, 0.45);
        this.baselineCheekToEyeRatio = EyeMetricsAnalyzer.percentile(this._cheekToEyeBuffer, 0.55);
      }
    }

    // ---- KIỂM TRA 5 VÙNG CƠ CƯỜI TRÊN TOÀN KHUÔN MẶT ----
    // Vùng 1: Cơ khóe miệng cười (cười mỉm, cười tươi, cười lệch 1 bên mép)
    const zone1MouthSmile = smileMax >= 0.11 || smileAvg >= 0.085 || dimpleMax >= 0.10;

    // Vùng 2: Cười tít mắt / Cười ha hả lộ răng (khi mở hàm cười lớn, mouthSmile giảm nhưng cheekSquint + mouthUpperUp/mouthStretch/noseSneer tăng vọt!)
    const zone2LaughCheekTeeth =
      (cheekMax >= 0.10 &&
        (smileMax >= 0.035 ||
          upperLipUp >= 0.045 ||
          stretchMax >= 0.07 ||
          sneerMax >= 0.08 ||
          (jawOpen >= 0.09 && funnelPucker < 0.25))) ||
      (upperLipUp >= 0.085 && (jawOpen >= 0.08 || stretchMax >= 0.08 || cheekMax >= 0.06)) ||
      (sneerMax >= 0.12 && (cheekMax >= 0.07 || smileMax >= 0.04));

    // Vùng 3: Hình học độ giãn ngang miệng & độ nhếch khóe miệng (hoạt động ngay cả khi chưa kịp lấy baseline!)
    const hasGeoBase = this.baselineMouthWidthRatio !== null;
    const widthDeltaRatio = hasGeoBase
      ? faceGeo.mouthWidthRatio / this.baselineMouthWidthRatio
      : 1.0;
    const cornerLiftDelta = hasGeoBase
      ? faceGeo.cornerLiftRatio - this.baselineCornerLiftRatio
      : 0;
    const zone3GeoMouthSmile =
      (hasGeoBase && (widthDeltaRatio >= 1.052 || cornerLiftDelta >= 0.0085)) ||
      (faceGeo.mouthWidthRatio >= 0.425 && faceGeo.mar < 0.50) ||
      faceGeo.cornerLiftRatio >= 0.019;

    // Vùng 4: Hình học nén bầu gò má lên sát mắt (Cheek-to-Eye Compression khi cười tít mắt)
    const cheekCompressionRatio =
      this.baselineCheekToEyeRatio && this.baselineCheekToEyeRatio > 0.1
        ? faceGeo.cheekToEyeRatio / this.baselineCheekToEyeRatio
        : 1.0;
    const zone4CheekLiftGeo =
      hasGeoBase &&
      cheekCompressionRatio <= 0.948 &&
      (widthDeltaRatio >= 1.025 || cornerLiftDelta >= 0.004 || faceGeo.mar >= 0.10);

    const smileNow =
      zone1MouthSmile || zone2LaughCheekTeeth || zone3GeoMouthSmile || zone4CheekLiftGeo;

    // Tính % cường độ cười hiển thị lên HUD toàn mặt
    const rawSmileConfidence = Math.min(
      100,
      Math.round(
        Math.max(
          smileMax * 180,
          (cheekAvg + upperLipUp) * 140,
          hasGeoBase ? Math.max(0, (widthDeltaRatio - 1.0) * 650) : 0,
          hasGeoBase ? Math.max(0, (1.0 - cheekCompressionRatio) * 750) : 0
        )
      )
    );

    if (smileNow) {
      this._lastSmileDetectedMs = timestampMs;
      this._lastSmileScorePct = Math.max(35, rawSmileConfidence);
    }

    // Giữ khóa bảo vệ cười thêm 1.3 giây sau khi dứt tiếng cười để cơ má & mí mắt kịp giãn về bình thường
    const isSmiling = timestampMs - this._lastSmileDetectedMs <= 1300;
    const smileScorePct = isSmiling
      ? smileNow
        ? this._lastSmileScorePct
        : Math.max(20, Math.round(this._lastSmileScorePct * 0.7))
      : 0;

    // ---- NHẬN DIỆN ĐANG NÓI CHUYỆN (Động học môi & hàm 1.4s) ----
    this._mouthTimeline.push({
      t: timestampMs,
      mar: faceGeo.mar,
      jaw: jawOpen,
      artic: articScore,
    });
    const cutoff = timestampMs - 1400;
    while (this._mouthTimeline.length > 0 && this._mouthTimeline[0].t < cutoff) {
      this._mouthTimeline.shift();
    }

    let marTravel = 0;
    let jawTravel = 0;
    let minMar = Infinity;
    let maxMar = 0;
    let articSum = 0;
    let reversals = 0;
    let lastDir = 0;
    let anchorMar = this._mouthTimeline[0]?.mar ?? 0;

    for (let i = 0; i < this._mouthTimeline.length; i++) {
      const cur = this._mouthTimeline[i];
      minMar = Math.min(minMar, cur.mar);
      maxMar = Math.max(maxMar, cur.mar);
      articSum += cur.artic;

      if (i > 0) {
        const prev = this._mouthTimeline[i - 1];
        const dMar = cur.mar - prev.mar;
        const dJaw = cur.jaw - prev.jaw;
        if (Math.abs(dMar) < 0.28) marTravel += Math.abs(dMar);
        if (Math.abs(dJaw) < 0.35) jawTravel += Math.abs(dJaw);

        const swing = cur.mar - anchorMar;
        if (Math.abs(swing) >= 0.028) {
          const dir = swing > 0 ? 1 : -1;
          if (lastDir !== 0 && dir !== lastDir) {
            reversals += 1;
          }
          lastDir = dir;
          anchorMar = cur.mar;
        }
      }
    }

    const articAvg =
      this._mouthTimeline.length > 0 ? articSum / this._mouthTimeline.length : 0;
    const marRange = maxMar > minMar ? maxMar - minMar : 0;

    const talkNow =
      this._mouthTimeline.length >= 7 &&
      minMar < 0.36 &&
      maxMar < 0.64 &&
      ((marRange >= 0.05 && marTravel + jawTravel * 0.65 >= 0.22 && reversals >= 2) ||
        (articAvg >= 0.15 && (marTravel >= 0.14 || jawTravel >= 0.16)));

    if (talkNow) {
      this._lastTalkDetectedMs = timestampMs;
    }
    const isTalking = !isSmiling && timestampMs - this._lastTalkDetectedMs <= 1100;

    return {
      isSmiling,
      isTalking,
      smileScorePct,
    };
  }

  update(landmarks, timestampMs, frameWidth = 640, frameHeight = 480, blendshapes = null) {
    const earRight = EyeMetricsAnalyzer.computeSingleEyeEar(
      landmarks,
      RIGHT_EYE_EAR_INDICES,
      frameWidth,
      frameHeight
    );
    const earLeft = EyeMetricsAnalyzer.computeSingleEyeEar(
      landmarks,
      LEFT_EYE_EAR_INDICES,
      frameWidth,
      frameHeight
    );
    const rawEarAvg = (earLeft + earRight) / 2.0;

    const irisMetrics = EyeMetricsAnalyzer.computeUpperLidIrisMetrics(
      landmarks,
      frameWidth,
      frameHeight
    );
    const faceGeo = EyeMetricsAnalyzer.computeFullFaceGeometry(
      landmarks,
      frameWidth,
      frameHeight
    );

    const hasBlend = Boolean(blendshapes);
    const eyeBlinkLeft = hasBlend ? blendshapes.eyeBlinkLeft : 0;
    const eyeBlinkRight = hasBlend ? blendshapes.eyeBlinkRight : 0;
    const eyeBlinkAvg = (eyeBlinkLeft + eyeBlinkRight) / 2.0;
    const jawOpenScore = hasBlend ? blendshapes.jawOpen : 0;

    // 1. Quét toàn mặt phân tích CƯỜI & NÓI CHUYỆN trước tiên
    const expr = this._evaluateFullFaceExpression(faceGeo, blendshapes, timestampMs);
    const isExpressiveFace = expr.isSmiling || expr.isTalking;

    // 2. Làm mượt EAR & MRD1
    if (this.smoothedEar === null) {
      this.smoothedEar = rawEarAvg;
    } else {
      const alpha =
        rawEarAvg < this.smoothedEar
          ? settings.emaAlphaDown ?? 0.80
          : settings.emaAlphaUp ?? 0.78;
      this.smoothedEar = alpha * rawEarAvg + (1 - alpha) * this.smoothedEar;
    }

    if (irisMetrics.valid) {
      this.smoothedMrd1 =
        this.smoothedMrd1 === null
          ? irisMetrics.mrd1Avg
          : 0.72 * irisMetrics.mrd1Avg + 0.28 * this.smoothedMrd1;
    }

    // 3. Hiệu chỉnh thủ công 3s
    let calibrationProgress = null;
    if (this.isCalibrating) {
      const elapsed = timestampMs - this._calibStartMs;
      calibrationProgress = Math.min(100, Math.round((elapsed / this._calibDurationMs) * 100));
      if (
        rawEarAvg > 0.14 &&
        rawEarAvg < 0.48 &&
        !expr.isSmiling &&
        (!hasBlend || eyeBlinkAvg < 0.22)
      ) {
        this._calibSamples.push(rawEarAvg);
        if (irisMetrics.valid) this._calibMrd1Samples.push(irisMetrics.mrd1Avg);
      }
      if (elapsed >= this._calibDurationMs) {
        this.isCalibrating = false;
        this._finishCalibration();
      }
    }

    // 4. Đường cơ sở mắt mở nhìn đường (chỉ thu thập khi KHÔNG cười)
    const isAwakeOpenSample =
      !expr.isSmiling &&
      (!hasBlend || eyeBlinkAvg < 0.18) &&
      rawEarAvg > 0.16 &&
      rawEarAvg < 0.46;

    if (isAwakeOpenSample) {
      this._earOpenBuffer.push(rawEarAvg);
      if (this._earOpenBuffer.length > 90) this._earOpenBuffer.shift();
      if (this._earOpenBuffer.length >= 6) {
        this.baselineOpenEar = EyeMetricsAnalyzer.percentile(this._earOpenBuffer, 0.6);
      }

      if (irisMetrics.valid) {
        this._mrd1OpenBuffer.push(irisMetrics.mrd1Avg);
        if (this._mrd1OpenBuffer.length > 90) this._mrd1OpenBuffer.shift();
        if (this._mrd1OpenBuffer.length >= 6) {
          this.baselineMrd1 = EyeMetricsAnalyzer.percentile(this._mrd1OpenBuffer, 0.6);
        }
      }
    }

    let activeEarThresh = settings.earThreshold;
    if (!settings.userOverrodeEar && this.baselineOpenEar !== null) {
      const dropRatio = settings.earDropRatioThreshold ?? 0.27;
      const personalThresh = this.baselineOpenEar * (1 - dropRatio);
      activeEarThresh = Math.min(0.28, Math.max(0.15, personalThresh));
    }

    // =========================================================================
    // 5. KHÓA BẢO VỆ TUYỆT ĐỐI KHI ĐANG CƯỜI (SMILE / LAUGH TOTAL IMMUNITY)
    // Khi cười tít mắt / cười híp mắt, mắt cong thành hình trăng khuyết làm EAR xuống <0.12 và eyeBlink >0.90.
    // Vì người ngủ gật bị chùng cơ mặt (không bao giờ co cơ cười gò má), khi phát hiện ĐANG CƯỜI ta xóa sạch mọi bộ đếm cảnh báo!
    // =========================================================================
    if (expr.isSmiling) {
      const isSmileSquinting =
        eyeBlinkAvg >= 0.22 || this.smoothedEar < activeEarThresh + 0.025;
      this._clearAllDrowsinessTimers();

      return {
        earLeft,
        earRight,
        earAvg: this.smoothedEar,
        rawEarAvg,
        activeEarThreshold: activeEarThresh,
        eyeClosureScorePct: Math.round(eyeBlinkAvg * 100),
        irisCoveragePct: irisMetrics.irisCoveragePct,
        isSmiling: true,
        smileScorePct: expr.smileScorePct,
        isTalking: false,
        isExpressionSquint: isSmileSquinting,
        isEyesClosed: false,
        isDrowsySquint: false,
        closureDurationSec: 0,
        squintDurationSec: 0,
        heavyDroopDurationSec: 0,
        recentSlowBlinkCount: this.recentSlowBlinkTimestamps.length,
        slowBlinkCount: this.slowBlinkCount,
        hasEyelidAsymmetry: false,
        headDropDurationSec: 0,
        isHeadDropped: false,
        yawnDurationSec: 0,
        isYawning: false,
        yawnCount: this.yawnCount,
        blinkCount: this.blinkCount,
        calibrationProgress,
      };
    }

    // 6. Tư thế cúi / gục đầu (lọc bỏ nhịp gật đầu biểu cảm khi đang nói chuyện)
    const headState = this._evaluateHeadDrop(
      landmarks,
      timestampMs,
      frameWidth,
      frameHeight,
      isAwakeOpenSample,
      eyeBlinkAvg,
      isExpressiveFace
    );

    const baseBlinkThresh = settings.blendshapeBlinkThreshold ?? 0.48;
    const hyst = settings.earHysteresis ?? 0.015;

    let frameClosed = false;
    let isExpressionSquint = false;

    if (expr.isTalking) {
      // Khi đang nói chuyện: bỏ qua nheo/nhíu mắt biểu cảm, chỉ bắt nếu nhắm tịt cả hai mắt thật chặt
      const shutWhileTalking =
        (hasBlend ? eyeBlinkAvg >= 0.74 : this.smoothedEar < activeEarThresh * 0.76) &&
        this.smoothedEar < activeEarThresh * 0.82;
      frameClosed = shutWhileTalking;
      isExpressionSquint =
        !frameClosed && (eyeBlinkAvg >= 0.24 || this.smoothedEar < activeEarThresh + 0.015);
    } else {
      // Khi mặt tĩnh lặng (không cười, không nói): giữ nguyên độ nhạy cao tốc
      if (!this.isEyesClosed) {
        const closedByBlend = hasBlend && eyeBlinkAvg >= baseBlinkThresh;
        const closedByEar =
          this.smoothedEar < activeEarThresh && (!hasBlend || eyeBlinkAvg >= 0.26);
        frameClosed = closedByBlend || closedByEar;
      } else {
        const holdByBlend = hasBlend && eyeBlinkAvg >= Math.max(0.30, baseBlinkThresh - 0.12);
        const holdByEar =
          this.smoothedEar < activeEarThresh + hyst && (!hasBlend || eyeBlinkAvg >= 0.22);
        frameClosed = holdByBlend || holdByEar;
      }
    }

    // 7. Bộ đếm thời gian nhắm mắt thực
    const slowBlinkMinMs = settings.slowBlinkMinMs ?? 430;
    if (!this.isEyesClosed) {
      if (frameClosed) {
        if (this._closedCandidateSince === null) {
          this._closedCandidateSince = timestampMs;
        }
        if (timestampMs - this._closedCandidateSince >= 28) {
          this.isEyesClosed = true;
          this._confirmedClosedStartMs = this._closedCandidateSince;
          this._openCandidateSince = null;
        }
      } else {
        this._closedCandidateSince = null;
      }
    } else {
      if (!frameClosed) {
        if (this._openCandidateSince === null) {
          this._openCandidateSince = timestampMs;
        }
        if (timestampMs - this._openCandidateSince >= 45) {
          const trueClosedMs = Math.max(
            0,
            this._openCandidateSince - this._confirmedClosedStartMs
          );
          if (trueClosedMs >= settings.blinkMinMs && trueClosedMs <= 650) {
            this.blinkCount += 1;
            if (!isExpressiveFace && trueClosedMs >= slowBlinkMinMs) {
              this._recordSlowStickyBlink(timestampMs);
            }
          }
          this.isEyesClosed = false;
          this._confirmedClosedStartMs = null;
          this._closedCandidateSince = null;
          this._openCandidateSince = null;
          this.currentClosureDurationMs = 0;
        }
      } else {
        this._openCandidateSince = null;
      }
    }

    const slowCutoff = timestampMs - 20000;
    while (
      this.recentSlowBlinkTimestamps.length > 0 &&
      this.recentSlowBlinkTimestamps[0] < slowCutoff
    ) {
      this.recentSlowBlinkTimestamps.shift();
    }

    if (this.isEyesClosed && this._confirmedClosedStartMs !== null) {
      const effectiveEndMs =
        this._openCandidateSince !== null ? this._openCandidateSince : timestampMs;
      this.currentClosureDurationMs = Math.max(0, effectiveEndMs - this._confirmedClosedStartMs);
    } else {
      this.currentClosureDurationMs = 0;
    }

    // 8. Mi trên khép hờ / Sụp mí buồn ngủ (chỉ tính khi mặt tĩnh lặng)
    const hasBaseline = this.baselineOpenEar !== null && this._earOpenBuffer.length >= 10;
    const relativeIrisDroop =
      this.smoothedMrd1 !== null &&
      this.baselineMrd1 !== null &&
      this.baselineMrd1 > 0.08 &&
      this.smoothedMrd1 < this.baselineMrd1 * 0.70;

    const relativeEarDroop =
      hasBaseline && this.smoothedEar < this.baselineOpenEar * 0.78;

    const isGenuineDroopFrame =
      !isExpressiveFace &&
      !this.isEyesClosed &&
      (hasBlend ? eyeBlinkAvg >= 0.30 : true) &&
      (relativeEarDroop || relativeIrisDroop);

    const countsTowardDroop =
      !isExpressiveFace &&
      (isGenuineDroopFrame || (this.isEyesClosed && this.currentClosureDurationMs >= 380));

    if (isExpressiveFace) {
      this._squintStartMs = null;
      this._heavyDroopStartMs = null;
      this.squintDurationMs = 0;
      this.heavyDroopDurationMs = 0;
    } else if (countsTowardDroop) {
      this._wideOpenSinceMs = null;
      if (this._squintStartMs === null) this._squintStartMs = timestampMs;
      this.squintDurationMs = Math.max(0, timestampMs - this._squintStartMs);
    } else if (!this.isEyesClosed) {
      if (this._wideOpenSinceMs === null) this._wideOpenSinceMs = timestampMs;
      if (timestampMs - this._wideOpenSinceMs >= 120) {
        this._squintStartMs = null;
        this.squintDurationMs = 0;
      }
    }

    const isHeavyDroopFrame =
      !isExpressiveFace &&
      countsTowardDroop &&
      ((hasBlend && eyeBlinkAvg >= 0.36) ||
        (hasBaseline && this.smoothedEar < this.baselineOpenEar * 0.73));

    if (isHeavyDroopFrame) {
      if (this._heavyDroopStartMs === null) this._heavyDroopStartMs = timestampMs;
      this.heavyDroopDurationMs = Math.max(0, timestampMs - this._heavyDroopStartMs);
    } else if (!countsTowardDroop && !this.isEyesClosed) {
      this._heavyDroopStartMs = null;
      this.heavyDroopDurationMs = 0;
    }

    // 9. Lệch mí bất đối xứng
    const eyelidAsymmetry = isExpressiveFace
      ? ((this._asymmetryStartMs = null), (this.asymmetryDurationMs = 0), { hasAlert: false })
      : this._checkFrontalEyelidAsymmetry(
          landmarks,
          timestampMs,
          frameWidth,
          frameHeight,
          earLeft,
          earRight,
          eyeBlinkLeft,
          eyeBlinkRight
        );

    // 10. Ngáp (chỉ tính khi miệng chu tròn há lớn, không cười)
    const isYawningFrame =
      !expr.isSmiling &&
      (faceGeo.mar > 0.56 || (jawOpenScore > 0.56 && faceGeo.mar > 0.44));

    if (isYawningFrame) {
      if (this._yawnStartMs === null) {
        this._yawnStartMs = timestampMs;
        this._yawnCountedInCycle = false;
      }
      this.yawnDurationMs = Math.max(0, timestampMs - this._yawnStartMs);
      if (
        !this._yawnCountedInCycle &&
        this.yawnDurationMs >= (settings.yawnConfirmSec ?? 1.4) * 1000
      ) {
        this.yawnCount += 1;
        this._yawnCountedInCycle = true;
      }
    } else {
      this._yawnStartMs = null;
      this._yawnCountedInCycle = false;
      this.yawnDurationMs = 0;
    }

    return {
      earLeft,
      earRight,
      earAvg: this.smoothedEar,
      rawEarAvg,
      activeEarThreshold: activeEarThresh,
      eyeClosureScorePct: Math.round(eyeBlinkAvg * 100),
      irisCoveragePct: irisMetrics.irisCoveragePct,
      isSmiling: false,
      smileScorePct: 0,
      isTalking: expr.isTalking,
      isExpressionSquint,
      isEyesClosed: this.isEyesClosed,
      isDrowsySquint: isGenuineDroopFrame && this.squintDurationMs >= 450,
      closureDurationSec: this.currentClosureDurationMs / 1000,
      squintDurationSec: this.squintDurationMs / 1000,
      heavyDroopDurationSec: this.heavyDroopDurationMs / 1000,
      recentSlowBlinkCount: this.recentSlowBlinkTimestamps.length,
      slowBlinkCount: this.slowBlinkCount,
      hasEyelidAsymmetry: eyelidAsymmetry.hasAlert,
      headDropDurationSec: headState.headDropDurationSec,
      isHeadDropped: headState.isHeadDropped,
      yawnDurationSec: this.yawnDurationMs / 1000,
      isYawning: this.yawnDurationMs >= 550,
      yawnCount: this.yawnCount,
      blinkCount: this.blinkCount,
      calibrationProgress,
    };
  }

  _recordSlowStickyBlink(timestampMs) {
    const last = this.recentSlowBlinkTimestamps[this.recentSlowBlinkTimestamps.length - 1];
    if (last && timestampMs - last < 400) return;
    this.slowBlinkCount += 1;
    this.recentSlowBlinkTimestamps.push(timestampMs);
  }

  _checkFrontalEyelidAsymmetry(
    landmarks,
    timestampMs,
    frameWidth,
    frameHeight,
    earLeft,
    earRight,
    blinkLeft,
    blinkRight
  ) {
    if (this.isEyesClosed) {
      return { hasAlert: this.asymmetryDurationMs >= 4500 };
    }

    const rWidth = EyeMetricsAnalyzer.distPx(
      landmarks[RIGHT_EYE_EAR_INDICES[0]],
      landmarks[RIGHT_EYE_EAR_INDICES[3]],
      frameWidth,
      frameHeight
    );
    const lWidth = EyeMetricsAnalyzer.distPx(
      landmarks[LEFT_EYE_EAR_INDICES[0]],
      landmarks[LEFT_EYE_EAR_INDICES[3]],
      frameWidth,
      frameHeight
    );
    const frontalSymmetry = Math.min(rWidth, lWidth) / Math.max(rWidth, lWidth, 1);

    if (frontalSymmetry < 0.90) {
      this._asymmetryStartMs = null;
      this.asymmetryDurationMs = 0;
      return { hasAlert: false };
    }

    const earAsymRatio = Math.abs(earLeft - earRight) / Math.max(earLeft, earRight, 0.15);
    const blendAsymDiff = Math.abs(blinkLeft - blinkRight);

    if (earAsymRatio >= 0.35 && blendAsymDiff >= 0.36) {
      if (this._asymmetryStartMs === null) this._asymmetryStartMs = timestampMs;
      this.asymmetryDurationMs = timestampMs - this._asymmetryStartMs;
    } else {
      this._asymmetryStartMs = null;
      this.asymmetryDurationMs = 0;
    }

    return { hasAlert: this.asymmetryDurationMs >= 4500 };
  }

  _evaluateHeadDrop(
    landmarks,
    timestampMs,
    frameWidth,
    frameHeight,
    isAwakeOpenSample,
    eyeBlinkAvg,
    isExpressiveFace
  ) {
    const nose = landmarks[HEAD_POSE_INDICES.noseTip];
    const chin = landmarks[HEAD_POSE_INDICES.chin];
    const lCheek = landmarks[HEAD_POSE_INDICES.leftCheek];
    const rCheek = landmarks[HEAD_POSE_INDICES.rightCheek];
    const rEye = landmarks[RIGHT_EYE_EAR_INDICES[0]];
    const lEye = landmarks[LEFT_EYE_EAR_INDICES[3]];

    const faceWidthPx = EyeMetricsAnalyzer.distPx(lCheek, rCheek, frameWidth, frameHeight);
    if (faceWidthPx < 25) {
      return { isHeadDropped: false, headDropDurationSec: 0 };
    }

    const eyeMidY = (rEye.y + lEye.y) / 2.0;
    const noseToEyeRatio = ((nose.y - eyeMidY) * frameHeight) / faceWidthPx;
    const chinToNoseRatio = ((chin.y - nose.y) * frameHeight) / faceWidthPx;

    if (isAwakeOpenSample) {
      if (this._poseBaselineFrames < 20) {
        const n = this._poseBaselineFrames;
        this._baselineNoseRatio =
          n === 0 ? noseToEyeRatio : (this._baselineNoseRatio * n + noseToEyeRatio) / (n + 1);
        this._baselineChinRatio =
          n === 0 ? chinToNoseRatio : (this._baselineChinRatio * n + chinToNoseRatio) / (n + 1);
        this._baselineEyeMidY =
          n === 0 ? eyeMidY : (this._baselineEyeMidY * n + eyeMidY) / (n + 1);
        this._poseBaselineFrames += 1;
      } else {
        this._baselineNoseRatio = 0.99 * this._baselineNoseRatio + 0.01 * noseToEyeRatio;
        this._baselineChinRatio = 0.99 * this._baselineChinRatio + 0.01 * chinToNoseRatio;
        this._baselineEyeMidY = 0.99 * this._baselineEyeMidY + 0.01 * eyeMidY;
      }
    }

    let isDropped = false;
    if (this._poseBaselineFrames >= 12) {
      const pitchNoseDelta = noseToEyeRatio - this._baselineNoseRatio;
      const pitchChinShrink = this._baselineChinRatio - chinToNoseRatio;
      const verticalSlump = eyeMidY - this._baselineEyeMidY;

      if (isExpressiveFace) {
        isDropped = this.isEyesClosed && pitchChinShrink > 0.17 && verticalSlump > 0.14;
      } else {
        const steepHeadPitch = pitchChinShrink > 0.155 && pitchNoseDelta > 0.09;
        const drowsySlump =
          (verticalSlump > 0.125 || pitchChinShrink > 0.125) &&
          (this.isEyesClosed || eyeBlinkAvg >= 0.25);
        isDropped = steepHeadPitch || drowsySlump;
      }
    }

    if (isDropped) {
      this._headUpSinceMs = null;
      if (this._headDropStartMs === null) {
        this._headDropStartMs = timestampMs;
      }
      this.headDropDurationMs = Math.max(0, timestampMs - this._headDropStartMs);
    } else {
      if (this._headUpSinceMs === null) {
        this._headUpSinceMs = timestampMs;
      }
      if (timestampMs - this._headUpSinceMs >= 140) {
        this._headDropStartMs = null;
        this.headDropDurationMs = 0;
      }
    }

    return {
      isHeadDropped: isDropped,
      headDropDurationSec: this.headDropDurationMs / 1000,
    };
  }

  _finishCalibration() {
    if (!this._onCalibComplete) return;
    if (this._calibSamples.length < 10) {
      this._onCalibComplete({
        success: false,
        message: "Không đủ mẫu mắt mở hợp lệ để hiệu chỉnh. Hãy mở mắt bình thản (không cười) nhìn thẳng camera.",
      });
      return;
    }

    const sorted = [...this._calibSamples].sort((a, b) => a - b);
    const medianOpenEar = sorted[Math.floor(sorted.length / 2)];
    this._earOpenBuffer = [...this._calibSamples];
    this.baselineOpenEar = medianOpenEar;

    if (this._calibMrd1Samples.length >= 5) {
      const sortedMrd1 = [...this._calibMrd1Samples].sort((a, b) => a - b);
      this._mrd1OpenBuffer = [...this._calibMrd1Samples];
      this.baselineMrd1 = sortedMrd1[Math.floor(sortedMrd1.length / 2)];
    }
    this._poseBaselineFrames = 0;

    const recommended = Number(
      Math.min(0.29, Math.max(0.15, medianOpenEar * 0.73)).toFixed(2)
    );

    this._onCalibComplete({
      success: true,
      medianOpenEar,
      recommendedThreshold: recommended,
    });
  }
}
