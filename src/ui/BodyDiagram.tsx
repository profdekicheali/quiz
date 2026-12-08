import { useState } from "react";
import { PANELS, STATES, parseBodyText, summarizeBody, type BodyMap, type PanelState } from "../analysis/body";
import { Bi, Btn, Card, Ico } from "./kit";

/** Top view of a car (front at the top, driver side on the left of the drawing). */
const SHAPES: Record<string, string> = {
  bumper_f: "M58 22 Q110 4 162 22 L168 44 L52 44 Z",
  hood: "M54 46 L166 46 L162 132 L58 132 Z",
  fender_fl: "M34 52 Q40 44 52 46 L56 132 L34 140 Z",
  fender_fr: "M186 52 Q180 44 168 46 L164 132 L186 140 Z",
  door_fl: "M32 144 L56 136 L56 228 L32 228 Z",
  door_fr: "M188 144 L164 136 L164 228 L188 228 Z",
  door_rl: "M32 232 L56 232 L56 310 L32 316 Z",
  door_rr: "M188 232 L164 232 L164 310 L188 316 Z",
  sill_l: "M22 150 L29 148 L29 312 L22 310 Z",
  sill_r: "M198 150 L191 148 L191 312 L198 310 Z",
  roof: "M64 176 L156 176 L156 290 L64 290 Z",
  quarter_rl: "M32 320 L58 312 L58 404 Q42 404 34 392 Z",
  quarter_rr: "M188 320 L162 312 L162 404 Q178 404 186 392 Z",
  trunk: "M62 330 L158 330 L160 406 L60 406 Z",
  bumper_r: "M52 410 L168 410 L164 432 Q110 446 56 432 Z",
};
const GLASS = ["M60 136 L160 136 L154 172 L66 172 Z", "M66 294 L154 294 L158 326 L62 326 Z"];
const LABEL_POS: Record<string, [number, number]> = {
  bumper_f: [110, 32], hood: [110, 92], fender_fl: [44, 96], fender_fr: [176, 96], door_fl: [44, 184], door_fr: [176, 184],
  door_rl: [44, 272], door_rr: [176, 272], roof: [110, 236], quarter_rl: [45, 360], quarter_rr: [175, 360], trunk: [110, 370], bumper_r: [110, 424],
};

const color = (s: PanelState | undefined) => STATES.find((x) => x.id === s)?.color || "";
const short: Record<PanelState, string> = { original: "", repainted: "P", putty: "M", replaced: "R", dent: "B", scratch: "X" };

export function CarBodySvg({ map, onTap }: { map: BodyMap; onTap?: (id: string) => void }) {
  return (
    <svg viewBox="0 0 220 452" className="body-svg" role="img" aria-label="هيكل السيارة">
      {/* wheels */}
      {[[26, 92], [194, 92], [26, 360], [194, 360]].map(([x, y], i) => (
        <rect key={i} x={x - 9} y={y - 24} width="18" height="48" rx="6" className="body-wheel" />
      ))}
      {/* mirrors */}
      <ellipse cx="22" cy="148" rx="8" ry="5" className="body-mirror" />
      <ellipse cx="198" cy="148" rx="8" ry="5" className="body-mirror" />
      {PANELS.map((p) => {
        const s = map[p.id];
        const c = color(s);
        return (
          <path
            key={p.id}
            d={SHAPES[p.id]}
            className={"body-panel" + (s && s !== "original" ? " marked" : "") + (onTap ? " tappable" : "")}
            style={c ? { fill: c } : undefined}
            onClick={onTap ? () => onTap(p.id) : undefined}
          >
            <title>{`${p.ar} · ${p.fr}`}</title>
          </path>
        );
      })}
      {GLASS.map((d, i) => (
        <path key={i} d={d} className="body-glass" />
      ))}
      {Object.entries(LABEL_POS).map(([id, [x, y]]) => {
        const s = map[id];
        return s && s !== "original" ? (
          <text key={id} x={x} y={y + 4} textAnchor="middle" className="body-label">
            {short[s]}
          </text>
        ) : null;
      })}
      <text x="110" y="12" textAnchor="middle" className="body-dir">▲ أمام · Avant</text>
      <text x="8" y="240" textAnchor="middle" className="body-dir" transform="rotate(-90 8 240)">يسار · G</text>
      <text x="212" y="240" textAnchor="middle" className="body-dir" transform="rotate(90 212 240)">يمين · D</text>
    </svg>
  );
}

export function BodyCheck({ map, onChange, apiKey }: { map: BodyMap; onChange: (m: BodyMap) => void; apiKey: string }) {
  const [text, setText] = useState("");
  const [brush, setBrush] = useState<PanelState>("repainted");
  const [unknown, setUnknown] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const sum = summarizeBody(map);

  return (
    <Card icon="car" title="حالة الهيكل والبنتورة" fr="Carrosserie et peinture">
      <div className="body-grid">
        <div>
          <div className="noprint">
          <label className="field">
            <Bi ar="اكتب حالة السيارة من الخارج" fr="Décrivez l'état extérieur" />
            <textarea
              rows={4}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={"مثال: الباب الأمامي الأيسر مبنتر، الكبوت مبدّل، الرفراف الخلفي الأيمن فيه معجون\nEx : aile avant droite repeinte, capot mastic"}
            />
          </label>
          <div className="row wrap" style={{ marginTop: 8 }}>
            <Btn
              kind="primary"
              icon="car"
              ar="ارسم على الهيكل"
              fr="Dessiner sur la carrosserie"
              disabled={!text.trim()}
              onClick={() => {
                const r = parseBodyText(text, map);
                setUnknown(r.unknown);
                onChange(r.map);
              }}
            />
            {apiKey && unknown.length > 0 && (
              <Btn
                icon="ai"
                ar={busy ? "جارٍ الفهم…" : "افهمها بالذكاء الاصطناعي"}
                fr="Analyser avec l'IA"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setErr("");
                  try {
                    const { parseBodyAI } = await import("../agent/vision");
                    onChange({ ...map, ...(await parseBodyAI(apiKey, text)) });
                    setUnknown([]);
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : String(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            )}
            <Btn icon="stop" ar="مسح الرسم" fr="Effacer" onClick={() => (onChange({}), setUnknown([]))} />
          </div>
          {unknown.length > 0 && (
            <div className="alert info" style={{ marginTop: 10 }}>
              <Ico name="alert" />
              <Bi ar={`لم أفهم: «${unknown.join("» ، «")}». اكتبها بشكل أوضح أو اضغط على القطعة في الرسم.`} fr="Partie non comprise : précisez ou touchez la pièce sur le dessin." />
            </div>
          )}
          {err && <div className="alert bad">{err}</div>}

          <p className="muted" style={{ marginBottom: 6 }}>
            <Bi ar="أو اختر لونًا ثم اضغط على القطعة في الرسم:" fr="Ou choisissez un état puis touchez la pièce :" />
          </p>
          </div>
          <div className="chips legend">
            {STATES.map((s) => (
              <button key={s.id} className={"chip " + (brush === s.id ? "sel" : "")} onClick={() => setBrush(s.id)}>
                <span className="swatch" style={{ background: s.color || "var(--card)" }}>{short[s.id]}</span>
                <Bi ar={s.ar} fr={s.fr} />
              </button>
            ))}
          </div>
        </div>
        <div className="body-wrap">
          <CarBodySvg map={map} onTap={(id) => onChange({ ...map, [id]: map[id] === brush ? "original" : brush })} />
        </div>
      </div>

      {sum.lines.length > 0 && (
        <>
          {sum.accident && (
            <div className="alert bad" style={{ marginTop: 12 }}>
              <Ico name="alert" />
              <Bi
                ar="علامات حادث قوي: قطع هيكلية (سقف، عتبات، رفارف خلفية) فيها معجون أو مبدّلة، أو عدد كبير من القطع. افحص الشاصي وأطوال الهيكل قبل الشراء."
                fr="Signes d'accident important : pièces de structure mastiquées ou remplacées. Contrôlez le châssis avant achat."
              />
            </div>
          )}
          <ul className="plain" style={{ marginTop: 10 }}>
            {sum.lines.map((l, i) => (
              <li key={i}>
                <Bi ar={l.ar} fr={l.fr} />
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
