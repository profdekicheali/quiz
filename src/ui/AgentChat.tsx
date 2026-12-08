import { useEffect, useMemo, useRef, useState } from "react";
import { DiagnosticAgent, describeAgentError, toolLabel, type AgentHost } from "../agent/agent";
import { Bi, Btn, Card, Ico } from "./kit";

type Item = { role: "me" | "ai" | "tool" | "error"; text: string; status?: "start" | "done" | "error" };

const STARTERS: [string, string][] = [
  ["شخّص هذه السيارة وحدد العطل بالضبط", "Diagnostique ce véhicule et trouve la panne exacte"],
  ["افحص الكيلومتراج الحقيقي", "Vérifie le kilométrage réel"],
  ["هل كل العقول أصلية من المصنع؟", "Les calculateurs sont-ils d'origine ?"],
  ["المحرك يرتجف عند التسارع، ابحث عن السبب", "Le moteur broute à l'accélération, cherche la cause"],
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
      <Card icon="ai" title="المهندس الذكي">
        <Bi ar="أضف مفتاح Claude API من «الإعدادات» لتفعيل المهندس الذكي الذي يقود التشخيص بنفسه." fr="Ajoutez la clé API Claude dans Réglages pour activer l'ingénieur IA." />
      </Card>
    );

  return (
    <div className="chat">
      {items.length === 0 && (
        <Card icon="ai" title="المهندس الذكي" fr="L'ingénieur IA pilote le diagnostic">
          <p style={{ marginTop: 0 }}>
            <Bi
              ar="يقرأ كل عقول السيارة، يحلل، ويقرر الاختبار التالي بنفسه. عندما يحتاج قياسًا أو صورة سيطلبها منك ويشرح الطريقة."
              fr="Il lit tous les calculateurs, analyse et choisit le test suivant. S'il a besoin d'une mesure ou d'une photo, il vous la demande."
            />
          </p>
          {!connected && (
            <div className="alert info">
              <Ico name="plug" /> <Bi ar="اتصل بالسيارة أولًا من تبويب «الفحص»." fr="Connectez d'abord le véhicule (onglet Diagnostic)." />
            </div>
          )}
          <div className="chips">
            {STARTERS.map(([ar, fr]) => (
              <button key={ar} className="chip" onClick={() => send(ar)} disabled={!connected}>
                <Bi ar={ar} fr={fr} />
              </button>
            ))}
          </div>
        </Card>
      )}
      <div className="msgs">
        {items.map((it, i) => (
          <div key={i} className={"msg " + it.role + (it.status ? " " + it.status : "")}>
            {it.role === "tool" && <span className="spin">{it.status === "start" ? "⏳" : it.status === "error" ? "✕" : "✓"}</span>}
            {it.text}
          </div>
        ))}
        {busy && cur.current === null && <div className="msg ai thinking">يفكّر… · Réflexion…</div>}
        <div ref={end} />
      </div>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="اكتب للمهندس… — Écrivez à l\u2019ingénieur…" disabled={busy} />
        {busy ? <Btn type="button" icon="stop" ar="إيقاف" fr="Arrêter" onClick={() => agent?.stop()} /> : <Btn kind="primary" type="submit" icon="send" ar="إرسال" fr="Envoyer" disabled={!input.trim()} />}
      </form>
    </div>
  );
}
