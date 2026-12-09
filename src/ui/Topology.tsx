import { useState } from "react";
import type { FullScan, EcuReport } from "../analysis/fullScan";
import { ECU_TABLES } from "../kb/brands";
import { dtcFr } from "../i18n/fr";
import { Bi, Card, Ico } from "./kit";

type Group = "powertrain" | "chassis" | "body" | "safety" | "other";
const GROUPS: Record<Group, [string, string]> = {
  powertrain: ["المحرك وناقل الحركة", "Groupe motopropulseur"],
  chassis: ["الشاصي (فرامل، توجيه)", "Châssis (freins, direction)"],
  body: ["الهيكل والراحة (BCM، العدادات، المكيف)", "Habitacle / confort"],
  safety: ["السلامة (الإيرباغ)", "Sécurité (airbags)"],
  other: ["عقول أخرى", "Autres calculateurs"],
};
const groupOf = (short: string): Group =>
  /^(ECM|TCM)$/.test(short) ? "powertrain" : /^(ABS|EPS|ESP)$/.test(short) ? "chassis" : /^(BCM|UCH|BSI|IC|HVAC|TDB|KOMBI)$/.test(short) ? "body" : /^SRS$/.test(short) ? "safety" : "other";

/** Which module a "lost communication" U-code points at. */
const U_TARGET: Record<string, string[]> = {
  U0100: ["ECM"], U0101: ["TCM"], U0121: ["ABS"], U0122: ["ABS"], U0131: ["EPS"], U0140: ["BCM", "UCH", "BSI"],
  U0151: ["SRS"], U0155: ["IC"], U0164: ["HVAC"], U0146: ["GW"],
};

type Status = "ok" | "fault" | "pending" | "nocomm" | "absent";
const STATUS: Record<Status, [string, string]> = {
  ok: ["سليم", "OK"],
  fault: ["فيه عطل", "Défaut"],
  pending: ["عطل متقطع", "Intermittent"],
  nocomm: ["فقدان اتصال", "Perte de communication"],
  absent: ["لا يرد", "Ne répond pas"],
};

interface Node {
  key: string;
  short: string;
  name: string;
  status: Status;
  ecu?: EcuReport;
  reportedBy: string[];
}

export function TopologySection({ full }: { full: FullScan }) {
  const [sel, setSel] = useState<string | null>(null);
  const lost = new Map<string, string[]>();
  for (const e of full.ecus)
    for (const d of e.dtcs)
      for (const t of U_TARGET[d.code.slice(0, 5)] ?? []) lost.set(t, [...(lost.get(t) ?? []), `${e.name}: ${d.code}`]);

  const nodes: Node[] = full.ecus.map((e) => {
    const confirmed = e.dtcs.some((d) => d.confirmed);
    const reportedBy = lost.get(e.short) ?? [];
    const status: Status = reportedBy.length ? "nocomm" : confirmed ? "fault" : e.dtcs.length ? "pending" : "ok";
    return { key: String(e.addr.req), short: e.short, name: e.name, status, ecu: e, reportedBy };
  });
  // modules expected for this brand (or reported lost) that did not answer
  for (const t of ECU_TABLES[full.brand]) {
    if (full.ecus.some((e) => e.addr.req === t.req || e.short === t.short)) continue;
    const reportedBy = lost.get(t.short) ?? [];
    nodes.push({ key: "x" + t.req, short: t.short, name: t.name, status: reportedBy.length ? "nocomm" : "absent", reportedBy });
  }
  const gw = nodes.find((n) => n.short === "GW");
  const groups = (Object.keys(GROUPS) as Group[]).map((g) => ({ g, items: nodes.filter((n) => n !== gw && groupOf(n.short) === g) })).filter((x) => x.items.length);
  const selected = nodes.find((n) => n.key === sel);
  const counts = nodes.reduce((a, n) => ((a[n.status] = (a[n.status] ?? 0) + 1), a), {} as Record<Status, number>);

  return (
    <Card icon="link" title="خريطة شبكة العقول" fr="Topologie du réseau">
      <div className="topo-legend">
        {(Object.keys(STATUS) as Status[]).map((s) => (
          <span key={s} className={"tl " + s}>
            <i /> {STATUS[s][0]} · {STATUS[s][1]} {counts[s] ? <b>({counts[s]})</b> : null}
          </span>
        ))}
      </div>
      <div className="topo">
        <div className="topo-root">
          <span className="topo-port">
            <Ico name="plug" size={16} /> OBD
          </span>
          {gw && (
            <>
              <span className="topo-link" />
              <NodeBox n={gw} sel={sel} setSel={setSel} />
            </>
          )}
        </div>
        <div className="topo-trunk">
          {groups.map(({ g, items }) => (
            <div key={g} className="topo-bus">
              <div className="topo-bus-label">
                <Bi ar={GROUPS[g][0]} fr={GROUPS[g][1]} />
              </div>
              <div className="topo-nodes">
                {items.map((n) => (
                  <NodeBox key={n.key} n={n} sel={sel} setSel={setSel} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      {selected && (
        <div className="topo-detail">
          <b>{selected.name}</b> — {STATUS[selected.status][0]} · {STATUS[selected.status][1]}
          {selected.ecu && (
            <div className="muted mono" dir="ltr">
              {selected.ecu.partNumber ?? ""} {selected.ecu.swVersion ?? ""}
            </div>
          )}
          {selected.reportedBy.length > 0 && (
            <p>
              <Bi ar={`عقول أخرى تقول إنها فقدت الاتصال به: ${selected.reportedBy.join("، ")}. افحص تغذيته وأرضيه وأسلاك CAN إليه.`} fr="D'autres calculateurs signalent une perte de communication : vérifiez alimentation, masse et CAN." />
            </p>
          )}
          {selected.status === "absent" && (
            <p className="muted">
              <Bi ar="لم يرد على الجهاز. قد لا يكون موجودًا في هذه السيارة، أو عنوانه مختلف، أو لا يعمل." fr="Ne répond pas : absent sur ce véhicule, adresse différente, ou hors service." />
            </p>
          )}
          {selected.ecu?.dtcs.map((d) => (
            <div key={d.code + d.ftb}>
              <span className="mono">
                <b>{d.code}</b>
              </span>{" "}
              <Bi ar={d.desc} fr={dtcFr(d.code)} />
            </div>
          ))}
        </div>
      )}
      <p className="muted" style={{ marginBottom: 0 }}>
        <Bi ar="اضغط على أي عقل لرؤية تفاصيله. التقسيم حسب نوع العقل، وليس حسب أسلاك الشبكة الفعلية." fr="Touchez un calculateur pour le détail. Regroupement par fonction, pas par câblage réel." />
      </p>
    </Card>
  );
}

function NodeBox({ n, sel, setSel }: { n: Node; sel: string | null; setSel: (k: string | null) => void }) {
  const count = n.ecu?.dtcs.length ?? 0;
  return (
    <button className={"topo-node " + n.status + (sel === n.key ? " on" : "")} onClick={() => setSel(sel === n.key ? null : n.key)}>
      <span className="tn-short">{n.short}</span>
      <span className="tn-name">{n.name.replace(/\s*\(0x[0-9A-F]+\)$/, "")}</span>
      {count > 0 && <span className="tn-count">{count}</span>}
    </button>
  );
}
