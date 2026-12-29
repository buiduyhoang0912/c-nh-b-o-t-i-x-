/**
 * DriveGuard AI v1.3 - Tích hợp Google Gemini Vision API (hỗ trợ gemini-3.8-flash & tự động dò model khả dụng)
 * - Hỗ trợ cả chuẩn API Key AIza... và AQ....
 * - Tự động truy vấn danh sách model khả dụng từ Google API và tự chuyển sang model mới (vd: gemini-3.8-flash)
 *   nếu model cũ (như gemini-2.0-flash) đã ngừng hoạt động.
 * - Tương thích hoàn toàn với dòng model có Thinking (lọc bỏ part thought và cấp đủ token budget).
 */

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export class GeminiVisionAssistant {
  constructor() {
    this.apiKey = "";
    this.model = "gemini-3.8-flash";
    this.availableModels = [];
    this.autoEnabled = false;
    this.isVerified = false;
    this.isBusy = false;
    this._lastAutoCallMs = -Infinity;
    this.autoIntervalMs = 12000;
  }

  setConfig({ apiKey, model, autoEnabled }) {
    if (apiKey !== undefined) {
      const trimmed = apiKey.trim();
      if (trimmed !== this.apiKey) {
        this.apiKey = trimmed;
        this.isVerified = false;
      }
    }
    if (model) {
      this.model = model.replace(/^models\//, "");
    }
    if (autoEnabled !== undefined) this.autoEnabled = Boolean(autoEnabled);
  }

  hasKey() {
    return this.apiKey.length >= 16;
  }

  /**
   * Truy vấn danh sách model Gemini hiện đang mở cho API Key này (nếu endpoint list được phép)
   */
  async fetchAvailableModels() {
    try {
      const resp = await fetch(
        `${GEMINI_API_BASE}?key=${encodeURIComponent(this.apiKey)}`
      );
      if (!resp.ok) return [];
      const data = await resp.json();
      if (!Array.isArray(data?.models)) return [];

      const supported = data.models
        .filter(
          (m) =>
            m?.name?.startsWith("models/gemini-") &&
            Array.isArray(m.supportedGenerationMethods) &&
            m.supportedGenerationMethods.includes("generateContent") &&
            !m.name.includes("embedding") &&
            !m.name.includes("tts") &&
            !m.name.includes("imagen")
        )
        .map((m) => m.name.replace(/^models\//, ""));

      // Ưu tiên sắp xếp các bản flash mới nhất lên đầu
      supported.sort((a, b) => {
        const aFlash = a.includes("flash") ? 1 : 0;
        const bFlash = b.includes("flash") ? 1 : 0;
        if (aFlash !== bFlash) return bFlash - aFlash;
        return b.localeCompare(a, undefined, { numeric: true });
      });

      this.availableModels = supported;
      return supported;
    } catch (_e) {
      return [];
    }
  }

  /**
   * Kiểm tra API Key và tự động nâng cấp sang model khả dụng (vd: gemini-3.8-flash) nếu model cũ bị ngừng hỗ trợ
   */
  async verifyKey() {
    if (!this.hasKey()) {
      throw new Error("Vui lòng nhập Google Gemini API Key hợp lệ.");
    }

    const discovered = await this.fetchAvailableModels();
    if (discovered.length > 0 && !discovered.includes(this.model)) {
      const preferred =
        discovered.find((m) => m === "gemini-3.8-flash") ||
        discovered.find((m) => m.includes("3.8") && m.includes("flash")) ||
        discovered[0];
      if (preferred) this.model = preferred;
    }

    const tryPing = async (modelName) => {
      const cleanModel = modelName.replace(/^models\//, "");
      const url = `${GEMINI_API_BASE}/${encodeURIComponent(
        cleanModel
      )}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

      return fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: "Reply with one word: OK" }] }],
          generationConfig: { maxOutputTokens: 256, temperature: 0 },
        }),
      });
    };

    let resp = await tryPing(this.model);

    if (!resp.ok) {
      const errData = await resp.json().catch(() => ({}));
      const msg = errData?.error?.message || `HTTP ${resp.status}`;

      // Nếu Google báo model cũ ngừng hỗ trợ và gợi ý model mới (vd: "use models/gemini-3.8-flash") -> tự chuyển và thử lại ngay!
      const matchSuggested = msg.match(/use models\/([a-zA-Z0-9._-]+)/i);
      const fallbackModel = matchSuggested ? matchSuggested[1] : "gemini-3.8-flash";

      if (fallbackModel && fallbackModel !== this.model) {
        const retryResp = await tryPing(fallbackModel);
        if (retryResp.ok) {
          this.model = fallbackModel;
          this.isVerified = true;
          return { model: this.model, availableModels: this.availableModels };
        }
      }

      this.isVerified = false;
      throw new Error(`Không thể kết nối Gemini API: ${msg}`);
    }

    this.isVerified = true;
    return { model: this.model, availableModels: this.availableModels };
  }

  shouldAutoTrigger(nowMs, driverState) {
    if (!this.autoEnabled || !this.hasKey() || this.isBusy) return false;
    const minWait = driverState === "NORMAL" ? 18000 : this.autoIntervalMs;
    return nowMs - this._lastAutoCallMs >= minWait;
  }

  async analyzeFrame(base64Jpeg, telemetry = {}) {
    if (!this.hasKey()) {
      throw new Error("Chưa nhập Google Gemini API Key.");
    }
    if (!base64Jpeg) {
      throw new Error("Chưa có khung hình hợp lệ từ Webcam.");
    }
    if (this.isBusy) return null;

    this.isBusy = true;
    const startMs = performance.now();
    this._lastAutoCallMs = startMs;

    const prompt = `Bạn là chuyên gia AI giám sát an toàn tài xế DriveGuard AI (không chẩn đoán y khoa nhưng áp dụng chuẩn quan sát đặc trưng sinh lý mí mắt để bảo vệ an toàn giao thông).
Hãy quan sát kỹ ảnh webcam tài xế kết hợp thông số đo cục bộ hiện tại:
- EAR trung bình: ${telemetry.earAvg != null ? telemetry.earAvg.toFixed(3) : "N/A"}
- Độ phủ mi trên lên tròng đen (MRD1 Iris): ${telemetry.irisCoveragePct != null ? telemetry.irisCoveragePct + "%" : "N/A"}
- Thời gian nhắm mắt: ${telemetry.closureSec != null ? telemetry.closureSec.toFixed(2) : 0}s
- Số nhịp chớp chậm / ríu mí gần đây: ${telemetry.slowBlinkCount ?? 0}
- PERCLOS P80: ${telemetry.perclosPct != null ? telemetry.perclosPct.toFixed(1) + "%" : "Đang thu thập"}
- Biểu cảm miệng/mặt cục bộ: ${telemetry.isSmiling ? "Đang cười" : telemetry.isTalking ? "Đang nói chuyện" : "Bình thản"}

Hãy kiểm tra đặc biệt cả MẮT, MIỆNG, GÒ MÁ và KHUÔN MẶT:
1. PHÂN BIỆT BIỂU CẢM TỰ NHIÊN: Nếu mắt nheo lại là do tài xế ĐANG CƯỜI (khoé miệng kéo lên, gò má nâng cao) hoặc ĐANG NÓI CHUYỆN tỉnh táo -> bắt buộc trả về riskLevel là "NORMAL" để không báo động giả gây phiền! Cũng không nhầm cười lớn há miệng với ngáp.
2. DẤU HIỆU BUỒN NGỦ THỰC SỰ: Khuôn mặt/miệng chùng xuống tĩnh lặng, mi trên khép hờ nặng trĩu che sâu tròng đen, ánh nhìn lờ đờ vô hồn, ngáp thực sự, cúi gục đầu hoặc nhắm mắt ngủ gật.
3. Lệch một bên mí rõ rệt khi mặt bình thản nhìn thẳng hoặc bất đối xứng mặt bất thường.

Trả về đúng định dạng JSON (không dùng markdown) với các trường sau:
{
  "riskLevel": "NORMAL" | "ATTENTION" | "HIGH_RISK" | "UNAVAILABLE",
  "detectedSigns": ["danh sách ngắn các dấu hiệu quan sát được bằng tiếng Việt"],
  "summary": "Nhận xét 1-2 câu tiếng Việt rõ ràng về trạng thái mí mắt/sự tỉnh táo và lời khuyên an toàn",
  "voiceAlert": "Câu nhắc nhở ngắn dưới 16 từ bằng tiếng Việt để phát loa nếu riskLevel là ATTENTION hoặc HIGH_RISK, ngược lại để chuỗi rỗng"
}`;

    const callGenerate = async (modelName) => {
      const url = `${GEMINI_API_BASE}/${encodeURIComponent(
        modelName
      )}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

      return fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inline_data: {
                    mime_type: "image/jpeg",
                    data: base64Jpeg,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.2,
            maxOutputTokens: 1024,
          },
        }),
      });
    };

    try {
      let resp = await callGenerate(this.model);

      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        const msg = errData?.error?.message || `Lỗi Gemini API (${resp.status})`;
        const matchSuggested = msg.match(/use models\/([a-zA-Z0-9._-]+)/i);
        if (matchSuggested && matchSuggested[1] !== this.model) {
          this.model = matchSuggested[1];
          resp = await callGenerate(this.model);
        }
        if (!resp.ok) {
          const retryErr = await resp.json().catch(() => ({}));
          throw new Error(retryErr?.error?.message || msg);
        }
      }

      const data = await resp.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      // Bỏ qua part suy luận nội bộ (thought: true) trên các model Gemini 3.x
      const answerPart =
        [...parts].reverse().find((p) => !p.thought && typeof p.text === "string") ||
        parts[parts.length - 1];
      const rawText = answerPart?.text || "{}";
      const cleaned = rawText.replace(/```json|```/gi, "").trim();
      const parsed = JSON.parse(cleaned);

      this.isVerified = true;
      const latencyMs = Math.round(performance.now() - startMs);

      return {
        modelUsed: this.model,
        riskLevel: parsed.riskLevel || "NORMAL",
        detectedSigns: Array.isArray(parsed.detectedSigns) ? parsed.detectedSigns : [],
        summary: parsed.summary || "Đã hoàn tất phân tích khung hình.",
        voiceAlert: parsed.voiceAlert || "",
        latencyMs,
      };
    } finally {
      this.isBusy = false;
    }
  }
}
