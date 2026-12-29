/**
 * DriveGuard AI v1.5 (Full-Face 478-Landmark Scanner & Smile-Immunity Edition)
 * Quét và hiển thị trực quan TOÀN BỘ KHUÔN MẶT (Trán, Chân mày, Mắt, Tròng đen, Mũi, Cơ gò má, Môi trong/ngoài, Quai hàm)
 * kết hợp 52 chỉ số cơ mặt Neural Blendshapes.
 */

import {
  MEDIAPIPE_CDN,
  MEDIAPIPE_WASM_ROOT,
  FACE_LANDMARKER_MODEL_URL,
  RIGHT_EYE_EAR_INDICES,
  LEFT_EYE_EAR_INDICES,
  RIGHT_EYE_CONTOUR,
  LEFT_EYE_CONTOUR,
  IRIS_EYELID_INDICES,
  MOUTH_MAR_INDICES,
  FULL_FACE_MESH_ZONES,
  settings,
} from "./config.js?v=1.5";

export class FaceDetector {
  constructor() {
    this.faceLandmarker = null;
    this.isReady = false;
    this.isLoading = false;
    this.delegateUsed = "GPU";
    this._lastTimestampMs = -1;
  }

  async init() {
    if (this.isLoading) return;
    this.isLoading = true;
    this.isReady = false;

    try {
      if (this.faceLandmarker) {
        this.faceLandmarker.close();
        this.faceLandmarker = null;
      }

      const visionModule = await import(MEDIAPIPE_CDN);
      const { FilesetResolver, FaceLandmarker } = visionModule;

      const filesetResolver = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_ROOT);

      try {
        this.faceLandmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
          baseOptions: {
            modelAssetPath: FACE_LANDMARKER_MODEL_URL,
            delegate: "GPU",
          },
          outputFaceBlendshapes: true,
          runningMode: "VIDEO",
          numFaces: 1,
        });
        this.delegateUsed = "GPU";
      } catch (_gpuErr) {
        this.faceLandmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
          baseOptions: {
            modelAssetPath: FACE_LANDMARKER_MODEL_URL,
            delegate: "CPU",
          },
          outputFaceBlendshapes: true,
          runningMode: "VIDEO",
          numFaces: 1,
        });
        this.delegateUsed = "CPU";
      }

      this._lastTimestampMs = -1;
      this.isReady = true;
      this.isLoading = false;
      return this.delegateUsed;
    } catch (err) {
      this.isReady = false;
      this.isLoading = false;
      throw new Error(
        `Không thể tải Google MediaPipe Face Landmarker: ${err.message || "Kiểm tra kết nối Internet."}`
      );
    }
  }

  detect(videoEl, timestampMs) {
    if (!this.isReady || !this.faceLandmarker) {
      return { valid: false, reason: "Model AI chưa sẵn sàng", landmarks: null, blendshapes: null };
    }

    let safeTs = Math.floor(timestampMs);
    if (safeTs <= this._lastTimestampMs) {
      safeTs = this._lastTimestampMs + 1;
    }
    this._lastTimestampMs = safeTs;

    const result = this.faceLandmarker.detectForVideo(videoEl, safeTs);
    if (!result || !result.faceLandmarks || result.faceLandmarks.length === 0) {
      return {
        valid: false,
        reason: "Không phát hiện khuôn mặt tài xế trong vùng quan sát!",
        landmarks: null,
        blendshapes: null,
      };
    }

    const landmarks = result.faceLandmarks[0];
    const blendshapes = this._extractBlendshapeScores(result.faceBlendshapes);

    const quality = this._validateLandmarksQuality(
      landmarks,
      videoEl.videoWidth,
      videoEl.videoHeight
    );

    if (!quality.valid) {
      return {
        valid: false,
        reason: quality.reason,
        landmarks,
        blendshapes,
      };
    }

    return {
      valid: true,
      reason: "Đang quét toàn mặt 478 điểm",
      landmarks,
      blendshapes,
    };
  }

  _extractBlendshapeScores(faceBlendshapes) {
    if (!faceBlendshapes || !faceBlendshapes.length || !faceBlendshapes[0].categories) {
      return null;
    }
    const map = {};
    for (const cat of faceBlendshapes[0].categories) {
      map[cat.categoryName] = cat.score;
    }
    return {
      eyeBlinkLeft: map.eyeBlinkLeft ?? 0,
      eyeBlinkRight: map.eyeBlinkRight ?? 0,
      eyeSquintLeft: map.eyeSquintLeft ?? 0,
      eyeSquintRight: map.eyeSquintRight ?? 0,
      jawOpen: map.jawOpen ?? 0,
      // Toàn bộ nhóm cơ cười, gò má, cánh mũi, môi trên/dưới & cằm
      mouthSmileLeft: map.mouthSmileLeft ?? 0,
      mouthSmileRight: map.mouthSmileRight ?? 0,
      cheekSquintLeft: map.cheekSquintLeft ?? 0,
      cheekSquintRight: map.cheekSquintRight ?? 0,
      mouthDimpleLeft: map.mouthDimpleLeft ?? 0,
      mouthDimpleRight: map.mouthDimpleRight ?? 0,
      noseSneerLeft: map.noseSneerLeft ?? 0,
      noseSneerRight: map.noseSneerRight ?? 0,
      mouthFunnel: map.mouthFunnel ?? 0,
      mouthPucker: map.mouthPucker ?? 0,
      mouthStretchLeft: map.mouthStretchLeft ?? 0,
      mouthStretchRight: map.mouthStretchRight ?? 0,
      mouthLowerDownLeft: map.mouthLowerDownLeft ?? 0,
      mouthLowerDownRight: map.mouthLowerDownRight ?? 0,
      mouthUpperUpLeft: map.mouthUpperUpLeft ?? 0,
      mouthUpperUpRight: map.mouthUpperUpRight ?? 0,
      browInnerUp: map.browInnerUp ?? 0,
      browOuterUpLeft: map.browOuterUpLeft ?? 0,
      browOuterUpRight: map.browOuterUpRight ?? 0,
    };
  }

  _validateLandmarksQuality(landmarks, frameWidth, frameHeight) {
    if (!landmarks || landmarks.length < 468) {
      return { valid: false, reason: "Dữ liệu điểm mốc khuôn mặt không đầy đủ." };
    }

    const checkIndices = [...RIGHT_EYE_EAR_INDICES, ...LEFT_EYE_EAR_INDICES];
    for (const idx of checkIndices) {
      const pt = landmarks[idx];
      if (
        !pt ||
        Number.isNaN(pt.x) ||
        Number.isNaN(pt.y) ||
        pt.x < 0.01 ||
        pt.x > 0.99 ||
        pt.y < 0.01 ||
        pt.y > 0.99
      ) {
        return {
          valid: false,
          reason: "Khuôn mặt tài xế lệch ra sát rìa ngoài vùng quan sát camera.",
        };
      }
    }

    const rP1 = landmarks[RIGHT_EYE_EAR_INDICES[0]];
    const rP4 = landmarks[RIGHT_EYE_EAR_INDICES[3]];
    const lP1 = landmarks[LEFT_EYE_EAR_INDICES[0]];
    const lP4 = landmarks[LEFT_EYE_EAR_INDICES[3]];

    const rightWidthPx = Math.hypot(
      (rP1.x - rP4.x) * frameWidth,
      (rP1.y - rP4.y) * frameHeight
    );
    const leftWidthPx = Math.hypot(
      (lP1.x - lP4.x) * frameWidth,
      (lP1.y - lP4.y) * frameHeight
    );

    const minPx = settings.minEyePixelWidth;
    if (rightWidthPx < minPx || leftWidthPx < minPx) {
      return {
        valid: false,
        reason: "Vùng mặt quá nhỏ hoặc bị che khuất (ngồi quá xa hoặc quay mặt đi hướng khác).",
      };
    }

    const ratio = Math.min(rightWidthPx, leftWidthPx) / Math.max(rightWidthPx, leftWidthPx);
    if (ratio < 0.34) {
      return {
        valid: false,
        reason: "Đầu quay ngang quá lớn khỏi hướng nhìn thẳng!",
      };
    }

    return { valid: true, reason: "OK" };
  }

  /**
   * Vẽ lưới quét AI TOÀN BỘ KHUÔN MẶT (478 điểm mốc: Khung mặt, Chân mày, Mắt, Đồng tử, Mũi, Cơ gò má, Môi, Hàm)
   * kèm nhãn HUD trạng thái biểu cảm ngay trên khuôn mặt
   */
  drawEyeOverlay(canvasEl, videoEl, landmarks, options = {}) {
    const ctx = canvasEl.getContext("2d");
    const vw = videoEl.videoWidth || 640;
    const vh = videoEl.videoHeight || 480;

    if (canvasEl.width !== vw || canvasEl.height !== vh) {
      canvasEl.width = vw;
      canvasEl.height = vh;
    }

    ctx.clearRect(0, 0, vw, vh);

    if (!options.showLandmarks || !landmarks) return;

    const drawPath = (indices, color, lineWidth = 1.5, closed = false) => {
      ctx.beginPath();
      indices.forEach((idx, i) => {
        const pt = landmarks[idx];
        if (!pt) return;
        const x = pt.x * vw;
        const y = pt.y * vh;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      if (closed) ctx.closePath();
      ctx.lineWidth = lineWidth;
      ctx.strokeStyle = color;
      ctx.stroke();
    };

    const drawNodes = (indices, color, radius = 2.2) => {
      ctx.fillStyle = color;
      for (const idx of indices) {
        const pt = landmarks[idx];
        if (!pt) continue;
        ctx.beginPath();
        ctx.arc(pt.x * vw, pt.y * vh, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    // Màu chủ đạo của lưới quét toàn mặt theo ngữ cảnh
    const isSmileOrTalk = Boolean(options.isSmiling || options.isTalking);
    let meshBaseColor = "rgba(56, 189, 248, 0.36)";
    let cheekVectorColor = "rgba(56, 189, 248, 0.45)";
    let mouthColor = "rgba(52, 211, 153, 0.78)";
    let eyeColor = "#10b981";
    let eyeDotColor = "#38bdf8";

    if (!options.trackingValid) {
      meshBaseColor = "rgba(148, 163, 184, 0.28)";
      eyeColor = "rgba(148, 163, 184, 0.75)";
      mouthColor = "rgba(148, 163, 184, 0.5)";
    } else if (options.isSmiling) {
      // Đang cười: nổi bật cơ gò má & môi màu xanh ngọc sáng (báo hiệu khóa cảnh báo nheo mắt)
      meshBaseColor = "rgba(34, 211, 238, 0.52)";
      cheekVectorColor = "#22d3ee";
      mouthColor = "#22d3ee";
      eyeColor = "#22d3ee";
      eyeDotColor = "#a5f3fc";
    } else if (options.isTalking) {
      meshBaseColor = "rgba(99, 102, 241, 0.48)";
      cheekVectorColor = "rgba(129, 140, 248, 0.85)";
      mouthColor = "#818cf8";
      eyeColor = "#34d399";
    } else if (options.isEyesClosed) {
      meshBaseColor = "rgba(239, 68, 68, 0.5)";
      cheekVectorColor = "rgba(239, 68, 68, 0.65)";
      eyeColor = "#ef4444";
      eyeDotColor = "#fca5a5";
      mouthColor = "rgba(248, 113, 113, 0.75)";
    } else if (options.isDrowsySquint || options.isYawning) {
      meshBaseColor = "rgba(245, 158, 11, 0.46)";
      cheekVectorColor = "rgba(251, 191, 36, 0.7)";
      eyeColor = "#f59e0b";
      eyeDotColor = "#fde68a";
      mouthColor = "#f59e0b";
    }

    // 1. Vẽ toàn bộ lưới giải phẫu khuôn mặt (Face Oval, Chân mày, Trán, Sống mũi, Cánh mũi, Cằm-Hàm)
    drawPath(FULL_FACE_MESH_ZONES.faceOval, meshBaseColor, 1.5, true);
    drawPath(FULL_FACE_MESH_ZONES.rightEyebrow, meshBaseColor, 1.6, true);
    drawPath(FULL_FACE_MESH_ZONES.leftEyebrow, meshBaseColor, 1.6, true);
    drawPath(FULL_FACE_MESH_ZONES.noseBridge, meshBaseColor, 1.5, false);
    drawPath(FULL_FACE_MESH_ZONES.noseWings, meshBaseColor, 1.4, false);
    drawPath(FULL_FACE_MESH_ZONES.foreheadCross, "rgba(56, 189, 248, 0.24)", 1.1, false);
    drawPath(FULL_FACE_MESH_ZONES.midFaceCheekLine, "rgba(56, 189, 248, 0.26)", 1.1, false);
    drawPath(FULL_FACE_MESH_ZONES.chinJawTriad, meshBaseColor, 1.2, false);

    // 2. Vẽ vector cơ gò má – rãnh cười (nối mắt -> bầu má -> rãnh cười -> khóe miệng)
    const cheekWidth = options.isSmiling ? 2.5 : 1.4;
    drawPath(FULL_FACE_MESH_ZONES.rightCheekSmileVector, cheekVectorColor, cheekWidth, false);
    drawPath(FULL_FACE_MESH_ZONES.leftCheekSmileVector, cheekVectorColor, cheekWidth, false);
    drawNodes(
      [50, 280, 205, 425, 61, 291, 1, 152, 10],
      options.isSmiling ? "#22d3ee" : "rgba(148, 163, 184, 0.65)",
      options.isSmiling ? 3.0 : 1.9
    );

    // 3. Vẽ đầy đủ viền môi ngoài & lòng môi trong
    drawPath(MOUTH_MAR_INDICES.outerContour, mouthColor, isSmileOrTalk ? 2.2 : 1.5, true);
    drawPath(MOUTH_MAR_INDICES.contour, mouthColor, isSmileOrTalk || options.isYawning ? 2.2 : 1.4, true);

    // 4. Vẽ viền hai mắt & 6 điểm đo EAR
    drawPath(RIGHT_EYE_CONTOUR, eyeColor, 2.2, true);
    drawPath(LEFT_EYE_CONTOUR, eyeColor, 2.2, true);
    drawNodes(RIGHT_EYE_EAR_INDICES, eyeDotColor, 2.5);
    drawNodes(LEFT_EYE_EAR_INDICES, eyeDotColor, 2.5);

    // 5. Vẽ vòng tròng đen & tâm đồng tử (Iris 468-477)
    if (landmarks.length >= 478 && options.trackingValid && !options.isEyesClosed) {
      const drawIris = (irisCfg) => {
        const center = landmarks[irisCfg.pupilCenter];
        if (!center) return;
        let rSum = 0;
        for (const rIdx of irisCfg.irisRing) {
          const rPt = landmarks[rIdx];
          rSum += Math.hypot((rPt.x - center.x) * vw, (rPt.y - center.y) * vh);
        }
        const radius = rSum / irisCfg.irisRing.length;
        ctx.beginPath();
        ctx.arc(center.x * vw, center.y * vh, Math.max(2, radius), 0, Math.PI * 2);
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = options.isDrowsySquint
          ? "rgba(251, 191, 36, 0.85)"
          : "rgba(56, 189, 248, 0.75)";
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(center.x * vw, center.y * vh, 2, 0, Math.PI * 2);
        ctx.fillStyle = "#fde047";
        ctx.fill();
      };
      drawIris(IRIS_EYELID_INDICES.right);
      drawIris(IRIS_EYELID_INDICES.left);
    }

    // 6. Vẽ khung ngắm góc (Face Scanner HUD Brackets) & Nhãn trạng thái trực tiếp trên trán
    if (options.trackingValid) {
      let minX = 1, maxX = 0, minY = 1, maxY = 0;
      for (const idx of FULL_FACE_MESH_ZONES.faceOval) {
        const pt = landmarks[idx];
        if (!pt) continue;
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
      }

      const pad = 14;
      const bx = Math.max(6, minX * vw - pad);
      const by = Math.max(32, minY * vh - pad);
      const bw = Math.min(vw - bx - 6, (maxX - minX) * vw + pad * 2);
      const bh = Math.min(vh - by - 6, (maxY - minY) * vh + pad * 2);
      const cornerLen = Math.min(22, bw * 0.16);

      ctx.strokeStyle = eyeColor;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      // 4 góc khung quét mặt
      ctx.moveTo(bx, by + cornerLen); ctx.lineTo(bx, by); ctx.lineTo(bx + cornerLen, by);
      ctx.moveTo(bx + bw - cornerLen, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + cornerLen);
      ctx.moveTo(bx, by + bh - cornerLen); ctx.lineTo(bx, by + bh); ctx.lineTo(bx + cornerLen, by + bh);
      ctx.moveTo(bx + bw - cornerLen, by + bh); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw, by + bh - cornerLen);
      ctx.stroke();

      // Nhãn chữ HUD (đảo chiều ngang lại nếu canvas đang bật CSS mirror để chữ luôn đọc xuôi!)
      let hudText = "QUÉT TOÀN MẶT: TỈNH TÁO";
      let hudBg = "rgba(16, 185, 129, 0.88)";
      if (options.isSmiling) {
        hudText = `ĐANG CƯỜI (${options.smileScorePct ?? ""}%) • KHÓA BÁO GIẢ`;
        hudBg = "rgba(8, 145, 178, 0.92)";
      } else if (options.isTalking) {
        hudText = "ĐANG NÓI CHUYỆN • KHÓA BÁO GIẢ";
        hudBg = "rgba(79, 70, 229, 0.90)";
      } else if (options.isEyesClosed) {
        hudText = "CẢNH BÁO: MẮT ĐANG NHẮM!";
        hudBg = "rgba(220, 38, 38, 0.92)";
      } else if (options.isYawning) {
        hudText = "PHÁT HIỆN ĐANG NGÁP";
        hudBg = "rgba(217, 119, 6, 0.92)";
      } else if (options.isDrowsySquint) {
        hudText = "MÍ TRÊN SỤP HỜ / MỎI MẮT";
        hudBg = "rgba(217, 119, 6, 0.92)";
      }

      ctx.save();
      ctx.font = "bold 12px Segoe UI, sans-serif";
      const textW = ctx.measureText(hudText).width + 16;
      const centerX = bx + bw / 2;
      const badgeY = Math.max(22, by - 8);

      if (options.isMirrored) {
        ctx.translate(centerX, badgeY);
        ctx.scale(-1, 1);
        ctx.fillStyle = hudBg;
        ctx.fillRect(-textW / 2, -16, textW, 21);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(hudText, -textW / 2 + 8, -1);
      } else {
        ctx.fillStyle = hudBg;
        ctx.fillRect(centerX - textW / 2, badgeY - 16, textW, 21);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(hudText, centerX - textW / 2 + 8, badgeY - 1);
      }
      ctx.restore();
    }
  }
}
