import { useCallback, useEffect, useState } from "react";
import { hrApi, type AdminLeave } from "../../api/hr";
import { refreshNavBadges } from "../../layout/useNavBadges";
import { Badge, Button, Card, dateTime, day, errorText, LEAVE_STATUS, Notice, REPLACEMENT_STATUS } from "./ui";
import { tr, tx, txn } from "../../i18n";

type Replacements = Awaited<ReturnType<typeof hrApi.replacements>>;

/** Leave, events and replacements: decided by the administration, visible to finance and the super administration. */
export default function RhConges() {
  const [status, setStatus] = useState("PENDING");
  const [leaves, setLeaves] = useState<{ canDecide: boolean; leaves: AdminLeave[] } | null>(null);
  const [replacements, setReplacements] = useState<Replacements | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    hrApi.leaves(status || undefined).then(setLeaves).catch((reason) => setError(errorText(reason, "Congés indisponibles.")));
    hrApi.replacements(status === "PENDING" ? "PENDING_ADMIN" : undefined).then(setReplacements).catch(() => setReplacements(null));
  }, [status]);
  useEffect(() => { load(); }, [load]);

  const decideLeave = async (leave: AdminLeave, decision: "APPROVE" | "REJECT") => {
    const note = decision === "REJECT" ? window.prompt(tx("Raison du refus")) : undefined;
    if (decision === "REJECT" && !note) return;
    try {
      await hrApi.decideLeave(leave.id, { decision, note: note ?? undefined });
      setNotice(decision === "APPROVE" ? "Congé accordé." : "Congé refusé.");
    } catch (reason) {
      const message = errorText(reason, "Décision impossible.");
      if (decision === "APPROVE" && message.startsWith("Solde insuffisant") && window.confirm(tr("{0}\n\nAccorder quand même ?", message))) {
        try { await hrApi.decideLeave(leave.id, { decision, force: true }); setNotice("Congé accordé au-delà du solde."); } catch (again) { setError(errorText(again, "Décision impossible.")); }
      } else setError(message);
    }
    load();
    refreshNavBadges();
  };
  const decideReplacement = async (id: string, decision: "APPROVE" | "REJECT") => {
    const note = decision === "REJECT" ? window.prompt(tx("Raison du refus")) : undefined;
    if (decision === "REJECT" && !note) return;
    try { await hrApi.decideReplacement(id, { decision, note: note ?? undefined }); setNotice(decision === "APPROVE" ? "Remplacement validé : le poste est ajouté au planning du collègue." : "Remplacement refusé."); } catch (reason) { setError(errorText(reason, "Décision impossible.")); }
    load();
    refreshNavBadges();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-1 text-sm">
        {[["PENDING", "À décider"], ["APPROVED", "Accordés"], ["REJECTED", "Refusés"], ["", "Tous"]].map(([value, label]) => (
          <button key={value} type="button" onClick={() => setStatus(value)} className={`rounded-lg px-3 py-1.5 ${status === value ? "bg-aulia-teal/10 font-semibold text-aulia-teal" : "text-slate-600"}`}>{txn(label)}</button>
        ))}
      </div>
      {error && <Notice tone="error">{txn(error)}</Notice>}
      {notice && <Notice tone="success">{txn(notice)}</Notice>}
      <Card title={tx("Congés et événements signalés")}>
        {!leaves ? <p className="text-sm text-slate-500">{tx("Chargement…")}</p> : leaves.leaves.length === 0 ? <p className="text-sm text-slate-500">{tx("Aucune demande.")}</p> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-500"><tr><th className="py-2">{tx("Employé")}</th><th>{tx("Motif")}</th><th>{tx("Période")}</th><th>{tx("Jours")}</th><th>{tx("Solde")}</th><th>{tx("État")}</th><th /></tr></thead>
            <tbody>{leaves.leaves.map((leave) => (
              <tr key={leave.id} className="border-t border-slate-100 align-top dark:border-slate-800">
                <td className="py-2"><span className="font-medium">{txn(leave.employee.name)}</span><span className="block text-xs text-slate-500">{txn([leave.employee.position, leave.employee.department].filter(Boolean).join(" · "))}</span></td>
                <td><span className="font-medium">{txn(leave.typeLabel)}</span>{leave.reason && <span className="block text-xs text-slate-500">{txn(leave.reason)}</span>}</td>
                <td>{txn(day(leave.startDate))} → {txn(day(leave.endDate))}</td>
                <td>{txn(leave.days) ?? "—"}</td>
                <td className="text-xs">{leave.balance ? <span className={leave.days !== null && leave.days > leave.balance.remaining ? "font-semibold text-red-600" : ""}>{txn(leave.balance.remaining)} {tx("j restants")}</span> : leave.deductsBalance ? "" : tx("hors solde")}</td>
                <td><Badge tone={LEAVE_STATUS[leave.status]?.tone}>{txn(LEAVE_STATUS[leave.status]?.label)}</Badge>{leave.decidedBy && <span className="block text-xs text-slate-500">{tx("par")} {txn(leave.decidedBy)}</span>}{leave.decisionNote && <span className="block text-xs text-slate-500">{txn(leave.decisionNote)}</span>}</td>
                <td className="space-x-1 whitespace-nowrap text-right">{(leave.canDecide ?? leaves.canDecide) && leave.status === "PENDING" && <><Button small onClick={() => decideLeave(leave, "APPROVE")}>{tx("Accorder")}</Button><Button small tone="danger" onClick={() => decideLeave(leave, "REJECT")}>{tx("Refuser")}</Button></>}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </Card>
      <Card title={status === "PENDING" ? tx("Remplacements à valider") : tx("Remplacements")}>
        {!replacements ? <p className="text-sm text-slate-500">{tx("Chargement…")}</p> : replacements.replacements.length === 0 ? <p className="text-sm text-slate-500">{tx("Aucun remplacement.")}</p> : (
          <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {replacements.replacements.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><span className="font-medium">{txn(row.replacer)}</span> {tx("remplace")} <span className="font-medium">{txn(row.requester)}</span> · {txn(dateTime(row.startAt))} → {txn(dateTime(row.endAt))}{row.reason ? ` · ${row.reason}` : ""}</span>
                <span className="flex items-center gap-2">
                  <Badge tone={REPLACEMENT_STATUS[row.status]?.tone}>{txn(REPLACEMENT_STATUS[row.status]?.label) ?? txn(row.status)}</Badge>
                  {(row.canDecide ?? replacements.canDecide) && row.status === "PENDING_ADMIN" && <><Button small onClick={() => decideReplacement(row.id, "APPROVE")}>{tx("Valider")}</Button><Button small tone="danger" onClick={() => decideReplacement(row.id, "REJECT")}>{tx("Refuser")}</Button></>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
