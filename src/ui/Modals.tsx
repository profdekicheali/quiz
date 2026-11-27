import { useState } from "react";
import type { AskSpec } from "../agent/agent";

export type Dialog =
  | { kind: "ask"; spec: AskSpec; resolve: (a: string) => void }
  | { kind: "confirm"; title: string; detail: string; resolve: (ok: boolean) => void }
  | { kind: "instruct"; text: string; resolve: () => void };

export function DialogView({ d, close }: { d: Dialog; close: () => void }) {
  const [val, setVal] = useState("");
  if (d.kind === "ask") {
    const s = d.spec;
    const submit = (a: string) => {
      if (!a.trim()) return;
      d.resolve(a.trim());
      close();
    };
    return (
      <div className="modal">
        <div className="card ask">
          <div className="ai-badge">المهندس يطلب منك</div>
          <h2>{s.question}</h2>
          {s.how_to && (
            <div className="howto">
              <b>طريقة القياس:</b> {s.how_to}
            </div>
          )}
          {s.expected && <p className="muted">القيمة الطبيعية: {s.expected}</p>}
          {s.answer_type === "choice" && s.choices?.length ? (
            <div className="row wrap">
              {s.choices.map((c) => (
                <button key={c} className="primary" onClick={() => submit(c)}>
                  {c}
                </button>
              ))}
            </div>
          ) : (
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                submit(val + (s.unit && s.answer_type === "number" ? " " + s.unit : ""));
              }}
            >
              {s.answer_type === "text" ? (
                <textarea autoFocus value={val} onChange={(e) => setVal(e.target.value)} rows={3} placeholder="اكتب ما لاحظته…" />
              ) : (
                <input autoFocus type="number" step="any" inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} placeholder={s.unit ?? ""} />
              )}
              <button className="primary" type="submit">
                إرسال
              </button>
            </form>
          )}
          <button className="link muted" onClick={() => submit("لم أستطع القيام بهذا القياس")}>
            لا أستطيع القياس الآن
          </button>
        </div>
      </div>
    );
  }
  if (d.kind === "confirm") {
    return (
      <div className="modal">
        <div className="card">
          <h2>⚠ {d.title}</h2>
          <p style={{ whiteSpace: "pre-line" }}>{d.detail}</p>
          <p className="muted">تأكد أن المحرك والسيارة في وضع آمن قبل الموافقة.</p>
          <div className="row">
            <button
              className="primary"
              onClick={() => {
                d.resolve(true);
                close();
              }}
            >
              موافق، نفّذ
            </button>
            <button
              onClick={() => {
                d.resolve(false);
                close();
              }}
            >
              لا
            </button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="modal">
      <div className="card">
        <h2>جهّز السيارة</h2>
        <p style={{ whiteSpace: "pre-line" }}>{d.text}</p>
        <button
          className="primary big"
          onClick={() => {
            d.resolve();
            close();
          }}
        >
          جاهز، ابدأ التسجيل
        </button>
      </div>
    </div>
  );
}
