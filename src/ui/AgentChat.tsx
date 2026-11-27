import { useEffect, useMemo, useRef, useState } from "react";
import { DiagnosticAgent, describeAgentError, toolLabel, type AgentHost } from "../agent/agent";

type Item = { role: "me" | "ai" | "tool" | "error"; text: string; status?: "start" | "done" | "error" };

const STARTERS = [
  "شخّص هذه السيارة وحدد العطل بالضبط",
  "افحص الكيلومتراج الحقيقي",
  "هل كل العقول أصلية من المصنع؟",
  "المحرك يرتجف عند التسارع، ابحث عن السبب",
];

export function AgentChat({ apiKey, host, connected }: { apiKey: string; host: AgentHost; connected: boolean }) {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const cur = useRef<number | null>(null);
  const end = useRef<HTMLDivElement>(null);

  const agent = useMemo(
    () =>
      apiKey
        ? new DiagnosticAgent(apiKey, host, {
            onText: (t) =>
              setItems((xs) => {
                const n = [...xs];
                if (cur.current === null || !n[cur.current]) {
                  n.push({ role: "ai", text: t });
                  cur.current = n.length - 1;
                } else n[cur.current] = { role: "ai", text: t };
                return n;
              }),
            onTool: (name, _input, status, summary) => {
              cur.current = null;
              setItems((xs) => {
                if (status === "start") return [...xs, { role: "tool", text: toolLabel(name), status }];
                const n = [...xs];
                for (let i = n.length - 1; i >= 0; i--)
                  if (n[i].role === "tool" && n[i].status === "start") {
                    n[i] = { role: "tool", text: `${toolLabel(name)} — ${summary ?? ""}`, status };
                    break;
                  }
                return n;
              });
            },
            onTurnEnd: () => {
              cur.current = null;
              setBusy(false);
            },
          })
        : null,
    // host is stable for the app's lifetime; recreate only when the key changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [apiKey],
  );

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [items]);

  async function send(text: string) {
    if (!agent || !text.trim() || busy) return;
    setInput("");
    setBusy(true);
    cur.current = null;
    setItems((xs) => [...xs, { role: "me", text }]);
    try {
      await agent.send(text);
    } catch (e) {
      setItems((xs) => [...xs, { role: "error", text: describeAgentError(e) }]);
      setBusy(false);
    }
  }

  if (!apiKey)
    return (
      <main className="card">
        <h2>المساعد الذكي</h2>
        <p>أضف مفتاح Claude API من «الإعدادات» لتفعيل المهندس الذكي الذي يقود التشخيص بنفسه.</p>
      </main>
    );

  return (
    <main className="chat">
      {items.length === 0 && (
        <section className="card intro">
          <h2>المهندس الذكي</h2>
          <p>
            يقرأ كل عقول السيارة، يحلل، ويقرر الاختبار التالي بنفسه. عندما يحتاج قياسًا بالمولتيمتر أو فحصًا بصريًا سيطلبه منك ويشرح الطريقة.
            {!connected && " — اتصل بالسيارة أولًا من تبويب «الفحص»."}
          </p>
          <div className="chips">
            {STARTERS.map((s) => (
              <button key={s} className="chip" onClick={() => send(s)} disabled={!connected}>
                {s}
              </button>
            ))}
          </div>
        </section>
      )}
      <div className="msgs">
        {items.map((it, i) => (
          <div key={i} className={"msg " + it.role + (it.status ? " " + it.status : "")}>
            {it.role === "tool" && <span className="spin">{it.status === "start" ? "⏳" : it.status === "error" ? "✕" : "✓"}</span>}
            {it.text}
          </div>
        ))}
        {busy && cur.current === null && <div className="msg ai thinking">يفكّر…</div>}
        <div ref={end} />
      </div>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="اكتب للمهندس: عَرَض، ملاحظة، أو سؤال…" disabled={busy} />
        {busy ? (
          <button type="button" onClick={() => agent?.stop()}>
            إيقاف
          </button>
        ) : (
          <button className="primary" type="submit" disabled={!input.trim()}>
            إرسال
          </button>
        )}
      </form>
    </main>
  );
}
