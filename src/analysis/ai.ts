/**
 * Optional expert second opinion from Claude, using the user's own API key (kept in this browser only).
 * The local engine works fully offline; this adds free-form reasoning, model-specific known issues (TSBs)
 * and a plain-language explanation.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { AnalysisResult, ScanData } from "./types";

const SYSTEM = `أنت مهندس تشخيص سيارات خبير بخبرة 25 سنة في أنظمة OBD-II وإدارة المحركات.
ستستلم نتيجة فحص من تطبيق سكانر: الأكواد، لقطة التجميد، ملخص البيانات الحية، الأعراض، وترتيب الأسباب الذي حسبه محرك التحليل المحلي.
مهمتك:
1. راجع ترتيب الأسباب بعين نقدية: أيّدْه أو صحّحه مع ذكر الدليل من البيانات.
2. اذكر أي مشاكل معروفة أو نشرات خدمة (TSB) شائعة لهذا الطراز إن أمكن استنتاجه من رقم الهيكل VIN، مع التنبيه إن لم تكن متأكدًا.
3. اقترح خطة إصلاح مرتبة من الأرخص والأسرع إلى الأغلى، وما الذي يجب إعادة فحصه بعد كل خطوة.
4. نبّه بوضوح إلى أي خطر على السلامة.
اكتب بالعربية الفصحى المبسطة، بعناوين قصيرة ونقاط، وبدون إطالة.`;

export function aiPayload(scan: ScanData, result: AnalysisResult) {
  return {
    vehicle: scan.vehicle,
    dtcs: result.dtcs.map((d) => ({ code: d.code, type: d.kind, desc: d.desc })),
    freezeFrame: scan.freeze,
    liveSummary: result.stats,
    findings: result.findings.map((f) => `${f.status}: ${f.title} — ${f.detail}`),
    symptoms: scan.symptoms,
    engineRanking: result.causes.map((c) => ({ cause: c.name, probability: Math.round(c.probability * 100) + "%", evidence: c.evidence.slice(0, 4).map((e) => e.text) })),
    causalChains: result.chains,
  };
}

export async function askClaude(apiKey: string, scan: ScanData, result: AnalysisResult, onText: (t: string) => void, signal?: AbortSignal): Promise<string> {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const stream = client.beta.messages.stream(
    {
      model: "claude-opus-5-5",
      max_tokens: 16000,
      thinking: { type: "adaptive" },
      output_config: { effort: "high" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      messages: [{ role: "user", content: "بيانات الفحص:\n```json\n" + JSON.stringify(aiPayload(scan, result), null, 1) + "\n```" }],
    },
    { signal },
  );
  let text = "";
  stream.on("text", (delta) => {
    text += delta;
    onText(text);
  });
  const final = await stream.finalMessage();
  if (final.stop_reason === "refusal") throw new Error("تعذّر على النموذج إكمال هذا الطلب.");
  return text;
}

export function describeAiError(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "مفتاح API غير صحيح.";
  if (e instanceof Anthropic.RateLimitError) return "تم تجاوز حد الطلبات، حاول بعد قليل.";
  if (e instanceof Anthropic.APIConnectionError) return "تعذر الاتصال بالخادم. تحقق من الإنترنت.";
  if (e instanceof Anthropic.APIError) return `خطأ من الخادم (${e.status}).`;
  return e instanceof Error ? e.message : String(e);
}
