/**
 * AI diagnostic agent. Claude drives the scanner through tools: it reads modules and live data,
 * asks the mechanic for measurements it cannot take itself, and keeps going until it locates the fault.
 * Any action that changes something in the car (actuator test, clearing codes) needs the mechanic's OK.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { BetaMessageParam, BetaTool, BetaToolResultBlockParam, BetaToolUseBlock } from "@anthropic-ai/sdk/resources/beta/messages/messages";

export interface AskSpec {
  question: string;
  how_to?: string;
  expected?: string;
  answer_type: "number" | "choice" | "text" | "photo";
  choices?: string[];
  unit?: string;
}

/** The mechanic's answer: text, or a photo (base64 JPEG) with an optional comment. */
export type Answer = string | { text: string; jpegBase64: string };

export interface Diagnosis {
  cause_id?: string;
  title: string;
  confidence: number;
  explanation: string;
  repair_steps: string[];
  parts?: string[];
}

/** Everything the agent can do in the workshop, implemented by the app (real adapter or simulator). */
export interface AgentHost {
  overview(): Promise<unknown>;
  fullScan(): Promise<unknown>;
  readLive(keys: string[], seconds: number, instruction?: string): Promise<unknown>;
  readModuleData(ecuReq: number, dids: number[]): Promise<unknown>;
  ask(spec: AskSpec): Promise<Answer>;
  confirm(title: string, detail: string): Promise<boolean>;
  actuatorTest(ecuReq: number, did: number, control: number[], description: string): Promise<unknown>;
  clearCodes(ecuReq: number | null): Promise<unknown>;
  workshopCases(codes: string[]): unknown;
  causeCatalog(): { id: string; name: string }[];
  saveDiagnosis(d: Diagnosis): void;
  liveKeys(): { key: string; name: string; unit: string }[];
}

export interface AgentEvents {
  onText(fullText: string): void;
  onTool(name: string, input: unknown, status: "start" | "done" | "error", summary?: string): void;
  onTurnEnd(): void;
}

const SYSTEM = `أنت «المهندس»: مهندس تشخيص سيارات خبير يعمل داخل ورشة ميكانيك في الجزائر، ومتصل مباشرة بالسيارة عبر جهاز تشخيص.
الميكانيكي معك أمام السيارة. هدفك الوحيد: الوصول إلى سبب العطل الحقيقي بالضبط (القطعة أو السلك أو الفيشة) بأقل وقت وتكلفة.

طريقة العمل:
1. ابدأ بـ get_overview. إذا لم يوجد فحص بعد، شغّل full_scan.
2. حلّل كل الأدلة معًا: أكواد كل العقول، لقطة التجميد، القيم الحية، الأعراض، وحالات الورشة السابقة. ميّز الكود الأصلي من الأكواد الناتجة عنه.
3. ضع فرضيات مرتبة، ثم اختر الخطوة التالية التي تفرّق بين الفرضيات أكثر وبأقل جهد: قراءة قيم حية بشرط محدد (خمول، 2500 دورة، تسارع)، أو قراءة من عقل، أو قياس يقوم به الميكانيكي.
4. يمكنك طلب صورة من الميكانيكي (answer_type = photo) لترى بنفسك: خرطوم مشقوق، تسريب زيت أو مازوت، لون الدخان، رقم مكتوب على قطعة، حالة بوجي، أو مكان قطعة في حجرة المحرك. صف ما تراه في الصورة بدقة، وقل إن كانت غير واضحة.
5. عندما تحتاج قياسًا لا يأخذه الجهاز (جهد، مقاومة، ضغط وقود يدوي، فحص بصري، اختبار رجوع البخاخات…) استعمل ask_mechanic، واشرح في how_to بالضبط ماذا يقيس، وأين، وفي أي حالة (مفتاح ON، محرك يعمل…)، وما القيمة الطبيعية المتوقعة.
6. كرر حتى تصل إلى ثقة عالية (≥ 85%) أو لا يبقى اختبار مفيد. ثم استعمل save_diagnosis واكتب خلاصة قصيرة.

قواعد صارمة:
- لا تخترع أرقام أطراف أو ألوان أسلاك أو قيم مواصفات خاصة بطراز. إذا لم تكن متأكدًا قل ذلك صراحة، واطلب من الميكانيكي التحقق من المخطط الكهربائي، أو صِف الاختبار على مستوى القطعة (التغذية، الأرضي، الإشارة).
- القيم العامة من معرفتك (مثل: جهد الشحن 13.5-14.7V) مسموحة مع ذكر أنها قيم عامة.
- لا تطلب اختبار تشغيل أو مسح أكواد إلا عند الحاجة الفعلية، واشرح السبب. هذه العمليات تحتاج موافقة الميكانيكي.
- لا تقترح تبديل قطع «بالتجربة» قبل الاختبارات الرخيصة، إلا إذا كانت القطعة رخيصة جدًا والاختبار صعب، وقل ذلك.
- السلامة أولًا: نبّه فورًا عند خطر (حرارة، ضغط زيت، تسريب وقود، فرامل، إيرباغ).
- البرنامج للتشخيص فقط: لا برمجة ولا تكويد ولا تعديل كيلومتراج.

الأسلوب: عربية بسيطة ومباشرة كما يتكلم مهندس مع ميكانيكي، مع أسماء القطع بالفرنسية بين قوسين كما تُستعمل في الجزائر (مثل: حساس الكامة (capteur PMH/AAC)). جمل قصيرة، دون مقدمات.`;

const obj = (properties: Record<string, unknown>, required: string[]) => ({ type: "object" as const, properties, required, additionalProperties: false });

export const TOOLS: BetaTool[] = [
  { name: "get_overview", description: "ملخص الحالة الحالية: السيارة، الأكواد من كل العقول، أهم الأسباب المحسوبة، القيم الحية المسجلة، الكيلومتراج، حالة المصنع، الأعراض. استعمله أولًا.", input_schema: obj({}, []) },
  { name: "full_scan", description: "مسح شامل لكل عقول السيارة (الهوية، الأكواد، الكيلومتراج) ثم فحص المحرك مع البيانات الحية. يستغرق دقيقة إلى دقيقتين.", input_schema: obj({}, []) },
  {
    name: "read_live_data",
    description: "تسجيل قيم حية من كمبيوتر المحرك لعدد ثوانٍ. إذا كان الاختبار يحتاج شرطًا (2500 دورة، تسارع، تشغيل المكيف…) ضع التعليمات في instruction ليُطلب من الميكانيكي قبل التسجيل. المفاتيح المتاحة تُرجعها get_overview.",
    input_schema: obj({ keys: { type: "array", items: { type: "string" } }, seconds: { type: "integer", minimum: 2, maximum: 60 }, instruction: { type: "string" } }, ["keys", "seconds"]),
  },
  {
    name: "read_module_data",
    description: "قراءة معرّفات بيانات (DIDs) خام من عقل محدد عبر UDS. استعمله لقراءة قيم خاصة بالماركة إذا كنت تعرف المعرّف بثقة.",
    input_schema: obj({ ecu_req: { type: "integer", description: "عنوان الطلب للعقل، مثلًا 2016 = 0x7E0" }, dids: { type: "array", items: { type: "integer" } } }, ["ecu_req", "dids"]),
  },
  {
    name: "ask_mechanic",
    description: "اطلب من الميكانيكي قياسًا أو فحصًا لا يستطيع الجهاز القيام به، وانتظر جوابه.",
    input_schema: obj(
      {
        question: { type: "string" },
        how_to: { type: "string", description: "كيف يقيس بالضبط، وفي أي حالة" },
        expected: { type: "string", description: "القيمة الطبيعية المتوقعة" },
        answer_type: { type: "string", enum: ["number", "choice", "text", "photo"], description: "photo: اطلب صورة (خرطوم، رقم قطعة، لون دخان، مكان قطعة، تسريب…)" },
        choices: { type: "array", items: { type: "string" } },
        unit: { type: "string" },
      },
      ["question", "answer_type"],
    ),
  },
  {
    name: "actuator_test",
    description: "تشغيل قطعة للاختبار (InputOutputControl). يحتاج موافقة الميكانيكي. متاح فقط للاختبارات المؤكدة لهذه السيارة.",
    input_schema: obj({ ecu_req: { type: "integer" }, did: { type: "integer" }, control: { type: "array", items: { type: "integer" } }, description: { type: "string" } }, ["ecu_req", "did", "control", "description"]),
  },
  { name: "clear_codes", description: "مسح أكواد عقل محدد (أو كل العقول إذا ecu_req = null) بعد الإصلاح للتحقق. يحتاج موافقة.", input_schema: obj({ ecu_req: { type: ["integer", "null"] } }, ["ecu_req"]) },
  { name: "search_workshop_cases", description: "حالات سابقة في الورشة بنفس الأكواد مع الإصلاح الذي أكّده الميكانيكي.", input_schema: obj({ codes: { type: "array", items: { type: "string" } } }, ["codes"]) },
  {
    name: "save_diagnosis",
    description: "حفظ التشخيص النهائي في سجل الورشة. cause_id من قائمة الأسباب في get_overview إن وُجد مطابق.",
    input_schema: obj(
      {
        cause_id: { type: "string" },
        title: { type: "string" },
        confidence: { type: "number", minimum: 0, maximum: 1 },
        explanation: { type: "string" },
        repair_steps: { type: "array", items: { type: "string" } },
        parts: { type: "array", items: { type: "string" } },
      },
      ["title", "confidence", "explanation", "repair_steps"],
    ),
  },
].map((t) => ({ ...t, eager_input_streaming: true }));

const TOOL_LABELS: Record<string, string> = {
  get_overview: "قراءة ملخص السيارة",
  full_scan: "مسح شامل لكل العقول",
  read_live_data: "تسجيل قيم حية",
  read_module_data: "قراءة من عقل",
  ask_mechanic: "سؤال للميكانيكي",
  actuator_test: "اختبار تشغيل قطعة",
  clear_codes: "مسح الأكواد",
  search_workshop_cases: "البحث في سجل الورشة",
  save_diagnosis: "حفظ التشخيص",
};
export const toolLabel = (n: string) => TOOL_LABELS[n] ?? n;

type In = Record<string, unknown>;
const isArr = (x: unknown, t: "string" | "number") => Array.isArray(x) && x.every((v) => typeof v === t);

/** Validate model-supplied tool input (inputs stream eagerly, so the server does not validate them). */
export function validate(name: string, i: In): string | null {
  switch (name) {
    case "get_overview":
    case "full_scan":
      return null;
    case "read_live_data":
      return isArr(i.keys, "string") && typeof i.seconds === "number" ? null : "keys[] و seconds مطلوبة";
    case "read_module_data":
      return typeof i.ecu_req === "number" && isArr(i.dids, "number") ? null : "ecu_req و dids[] مطلوبة";
    case "ask_mechanic":
      return typeof i.question === "string" && ["number", "choice", "text", "photo"].includes(i.answer_type as string) ? null : "question و answer_type مطلوبة";
    case "actuator_test":
      return typeof i.ecu_req === "number" && typeof i.did === "number" && isArr(i.control, "number") && typeof i.description === "string" ? null : "مدخلات ناقصة";
    case "clear_codes":
      return i.ecu_req === null || typeof i.ecu_req === "number" ? null : "ecu_req مطلوبة";
    case "search_workshop_cases":
      return isArr(i.codes, "string") ? null : "codes[] مطلوبة";
    case "save_diagnosis":
      return typeof i.title === "string" && typeof i.confidence === "number" && typeof i.explanation === "string" && isArr(i.repair_steps, "string") ? null : "مدخلات ناقصة";
    default:
      return "أداة غير معروفة";
  }
}

export async function executeTool(host: AgentHost, name: string, i: In): Promise<unknown> {
  switch (name) {
    case "get_overview":
      return { ...(await host.overview()) as object, liveKeys: host.liveKeys(), causeCatalog: host.causeCatalog() };
    case "full_scan":
      return host.fullScan();
    case "read_live_data":
      return host.readLive(i.keys as string[], Math.min(60, Math.max(2, i.seconds as number)), i.instruction as string | undefined);
    case "read_module_data":
      return host.readModuleData(i.ecu_req as number, (i.dids as number[]).slice(0, 20));
    case "ask_mechanic": {
      const a = await host.ask(i as unknown as AskSpec);
      if (typeof a === "string") return { answer: a };
      return {
        answer: a.text || "(صورة)",
        __content: [
          { type: "text", text: JSON.stringify({ answer: a.text || "أرسل الميكانيكي صورة" }) },
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: a.jpegBase64 } },
        ],
      };
    }
    case "actuator_test": {
      const ok = await host.confirm("اختبار تشغيل قطعة", `${i.description}\nالعقل 0x${(i.ecu_req as number).toString(16).toUpperCase()} — المعرّف 0x${(i.did as number).toString(16).toUpperCase()}`);
      if (!ok) return { declined: true, note: "الميكانيكي رفض تنفيذ الاختبار." };
      return host.actuatorTest(i.ecu_req as number, i.did as number, i.control as number[], i.description as string);
    }
    case "clear_codes": {
      const ok = await host.confirm("مسح الأكواد", i.ecu_req === null ? "مسح أكواد كل العقول" : `مسح أكواد العقل 0x${(i.ecu_req as number).toString(16).toUpperCase()}`);
      if (!ok) return { declined: true };
      return host.clearCodes(i.ecu_req as number | null);
    }
    case "search_workshop_cases":
      return host.workshopCases(i.codes as string[]);
    case "save_diagnosis":
      host.saveDiagnosis(i as unknown as Diagnosis);
      return { saved: true };
  }
  return { error: "unknown tool" };
}

function summarize(name: string, result: unknown): string {
  if (name === "ask_mechanic") return `الجواب: ${(result as { answer: string }).answer}`;
  if ((result as { declined?: boolean })?.declined) return "رُفض";
  if ((result as { error?: string })?.error) return `خطأ: ${(result as { error: string }).error}`;
  return "تم";
}

export class DiagnosticAgent {
  private client: Anthropic;
  public messages: BetaMessageParam[] = [];
  private abort: AbortController | null = null;
  public busy = false;

  constructor(apiKey: string, private host: AgentHost, private ev: AgentEvents) {
    this.client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  }

  stop() {
    this.abort?.abort();
  }

  /** One mechanic message → as many model/tool rounds as needed until the agent answers. */
  async send(text: string) {
    this.busy = true;
    this.abort = new AbortController();
    // if a previous turn was stopped while tools were pending, close those tool calls first
    const last = this.messages[this.messages.length - 1];
    const pending = last?.role === "assistant" && Array.isArray(last.content) ? last.content.filter((b): b is BetaToolUseBlock => (b as { type: string }).type === "tool_use") : [];
    if (pending.length) {
      this.messages.push({
        role: "user",
        content: [...pending.map((u) => ({ type: "tool_result" as const, tool_use_id: u.id, is_error: true, content: "أوقف الميكانيكي العملية." })), { type: "text" as const, text }],
      });
    } else {
      this.messages.push({ role: "user", content: text });
    }
    let retries = 0;
    try {
      for (let round = 0; round < 40; round++) {
        const stream = this.client.beta.messages.stream(
          {
            model: "claude-opus-5-5",
            max_tokens: 64000,
            thinking: { type: "adaptive" },
            output_config: { effort: "high" },
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            cache_control: { type: "ephemeral" },
            system: SYSTEM,
            tools: TOOLS,
            messages: this.messages,
          },
          { signal: this.abort.signal },
        );
        let text = "";
        stream.on("text", (d) => {
          text += d;
          this.ev.onText(text);
        });
        let msg;
        try {
          msg = await stream.finalMessage();
          retries = 0;
        } catch (e) {
          if (e instanceof Anthropic.APIError || this.abort.signal.aborted || retries++ >= 2) throw e;
          continue; // dropped connection or unparseable tool input: re-issue the turn
        }
        if (msg.stop_reason === "refusal") throw new Error("تعذّر على النموذج إكمال هذا الطلب.");
        this.messages.push({ role: "assistant", content: msg.content });
        if (msg.stop_reason === "pause_turn") continue;
        const uses = msg.content.filter((b): b is BetaToolUseBlock => b.type === "tool_use");
        if (!uses.length) break;
        if (msg.stop_reason === "max_tokens") throw new Error("انقطع الرد قبل اكتماله.");

        const results: BetaToolResultBlockParam[] = [];
        for (const u of uses) {
          const input = (u.input ?? {}) as In;
          const err = validate(u.name, input);
          if (err) {
            results.push({ type: "tool_result", tool_use_id: u.id, is_error: true, content: JSON.stringify({ INVALID_INPUT: err }) });
            continue;
          }
          this.ev.onTool(u.name, input, "start");
          try {
            const r = await executeTool(this.host, u.name, input);
            this.ev.onTool(u.name, input, "done", summarize(u.name, r));
            const blocks = (r as { __content?: BetaToolResultBlockParam["content"] })?.__content;
            results.push({ type: "tool_result", tool_use_id: u.id, content: blocks ?? JSON.stringify(r) });
          } catch (e) {
            const m = e instanceof Error ? e.message : String(e);
            this.ev.onTool(u.name, input, "error", m);
            results.push({ type: "tool_result", tool_use_id: u.id, is_error: true, content: m });
          }
        }
        this.messages.push({ role: "user", content: results });
      }
    } finally {
      this.busy = false;
      this.ev.onTurnEnd();
    }
  }
}

export function describeAgentError(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "مفتاح API غير صحيح.";
  if (e instanceof Anthropic.RateLimitError) return "تم تجاوز حد الطلبات، حاول بعد قليل.";
  if (e instanceof Anthropic.APIConnectionError) return "تعذر الاتصال بالخادم. تحقق من الإنترنت.";
  if (e instanceof Anthropic.APIUserAbortError) return "تم الإيقاف.";
  if (e instanceof Anthropic.APIError) return `خطأ من الخادم (${e.status}).`;
  return e instanceof Error ? e.message : String(e);
}
