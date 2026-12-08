import { useState } from "react";
import type { Answer, AskSpec } from "../agent/agent";
import { photoToJpeg } from "../agent/vision";
import { Bi, Btn, Ico } from "./kit";

export type Dialog =
  | { kind: "ask"; spec: AskSpec; resolve: (a: Answer) => void }
  | { kind: "confirm"; title: string; detail: string; resolve: (ok: boolean) => void }
  | { kind: "instruct"; text: string; fr?: string; resolve: () => void };

export function DialogView({ d, close }: { d: Dialog; close: () => void }) {
  const [val, setVal] = useState("");
  const [photo, setPhoto] = useState<{ data: string; url: string } | null>(null);

  if (d.kind === "ask") {
    const s = d.spec;
    const submit = (a: Answer) => {
      if (typeof a === "string" && !a.trim()) return;
      d.resolve(typeof a === "string" ? a.trim() : a);
      close();
    };
    return (
      <div className="modal">
        <div className="card">
          <div className="card-b">
            <span className="ai-badge">
              <Ico name="ai" size={14} /> <Bi ar="المهندس يطلب منك" fr="L'ingénieur vous demande" />
            </span>
            <h2 style={{ margin: "10px 0 4px" }}>{s.question}</h2>
            {s.how_to && (
              <div className="howto">
                <b>
                  <Bi ar="طريقة القياس" fr="Méthode" />
                </b>
                <div>{s.how_to}</div>
              </div>
            )}
            {s.expected && (
              <p className="muted">
                <Bi ar="القيمة الطبيعية" fr="Valeur normale" />: {s.expected}
              </p>
            )}

            {s.answer_type === "photo" ? (
              <>
                <label className="btn primary big" style={{ width: "100%", justifyContent: "center" }}>
                  <Ico name="camera" size={22} />
                  <Bi ar={photo ? "إعادة التصوير" : "التقط صورة"} fr={photo ? "Reprendre la photo" : "Prendre une photo"} />
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    hidden
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) setPhoto(await photoToJpeg(f));
                    }}
                  />
                </label>
                {photo && <img className="photo-preview" src={photo.url} alt="" />}
                <input value={val} onChange={(e) => setVal(e.target.value)} placeholder="تعليق (اختياري) — Commentaire" style={{ marginTop: 8 }} />
                <div className="row" style={{ marginTop: 10 }}>
                  <Btn kind="primary" icon="send" ar="إرسال الصورة" fr="Envoyer" disabled={!photo} onClick={() => photo && submit({ text: val, jpegBase64: photo.data })} />
                </div>
              </>
            ) : s.answer_type === "choice" && s.choices?.length ? (
              <div className="row wrap" style={{ marginTop: 10 }}>
                {s.choices.map((c) => (
                  <button key={c} className="btn primary" onClick={() => submit(c)}>
                    {c}
                  </button>
                ))}
              </div>
            ) : (
              <form
                className="row"
                style={{ marginTop: 10 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  submit(val + (s.unit && s.answer_type === "number" ? " " + s.unit : ""));
                }}
              >
                {s.answer_type === "text" ? (
                  <textarea autoFocus value={val} onChange={(e) => setVal(e.target.value)} rows={3} placeholder="اكتب ما لاحظته… — Vos observations" />
                ) : (
                  <input autoFocus type="number" step="any" inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} placeholder={s.unit ?? ""} />
                )}
                <Btn kind="primary" icon="send" ar="إرسال" fr="Envoyer" type="submit" />
              </form>
            )}
            <button className="link muted" style={{ marginTop: 12 }} onClick={() => submit("لم أستطع القيام بهذا الآن")}>
              <Bi ar="لا أستطيع الآن" fr="Impossible pour le moment" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (d.kind === "confirm") {
    return (
      <div className="modal">
        <div className="card">
          <div className="card-b">
            <h2 style={{ marginTop: 0, color: "var(--warn)" }}>
              <Ico name="alert" /> {d.title}
            </h2>
            <p style={{ whiteSpace: "pre-line" }}>{d.detail}</p>
            <p className="muted">
              <Bi ar="تأكد أن السيارة في وضع آمن قبل الموافقة." fr="Vérifiez que le véhicule est en sécurité avant d'accepter." />
            </p>
            <div className="row">
              <Btn
                kind="primary"
                icon="check"
                ar="موافق، نفّذ"
                fr="OK, exécuter"
                onClick={() => {
                  d.resolve(true);
                  close();
                }}
              />
              <Btn
                ar="لا"
                fr="Non"
                onClick={() => {
                  d.resolve(false);
                  close();
                }}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal">
      <div className="card">
        <div className="card-b">
          <h2 style={{ marginTop: 0 }}>
            <Bi ar="جهّز السيارة" fr="Préparez le véhicule" />
          </h2>
          <p style={{ whiteSpace: "pre-line" }}>
            <Bi ar={d.text} fr={d.fr ?? ""} />
          </p>
          <Btn
            kind="primary"
            big
            icon="check"
            ar="جاهز، ابدأ التسجيل"
            fr="Prêt, démarrer"
            onClick={() => {
              d.resolve();
              close();
            }}
          />
        </div>
      </div>
    </div>
  );
}
