import { useState } from "react";
import { BrainCircuit, RefreshCw, Send } from "lucide-react";
import { tr, tx } from "../../../i18n";
import { Badge, buttonClass, ghostClass, inputClass, moment, Panel, Stat, State, Table, useAction, useConsole } from "./shared";

type Finding = { kind: string; severity: string; clinicName: string | null; title: string; detail: string; recommendation: string };
type Report = { generatedAt: string; dataBoundary: string; summary: { establishments: number; installations: number; bySeverity: Record<string, number> }; findings: Finding[]; priorities: Array<{ clinicId: string; clinicName: string; score: number; findings: number }>; renewalRisks: Finding[]; usage: Array<{ clinicId: string; clinicName: string; current: number; previous: number }>; recommendations: string[] };
type Answer = { refused: boolean; answer: string; findings: Finding[] };
const SUGGESTIONS = ["Quels établissements ont des problèmes techniques ?", "Quels renouvellements sont à risque ?", "Comment évolue l’utilisation ?", "Où intervenir en priorité ?"];

/**
 * Onglet 13 — ANIMA, espace stratégique. Elle analyse les métadonnées et les
 * agrégats de la plateforme ; elle refuse toute question sur un contenu médical.
 */
export default function Anima() {
  const { data, error, loading, reload } = useConsole<Report>("/platform/console/anima/report");
  const { busy, message, run } = useAction();
  const [question, setQuestion] = useState("");
  const [answers, setAnswers] = useState<Array<{ question: string } & Answer>>([]);
  const ask = async (text: string) => {
    const result = await run<Answer>("/platform/console/anima/ask", "POST", { question: text });
    if (result) { setAnswers((list) => [{ question: text, ...result }, ...list].slice(0, 10)); setQuestion(""); }
  };
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-4 dark:border-brand-500/30 dark:bg-brand-500/10">
        <div className="flex items-center gap-3"><BrainCircuit className="h-8 w-8 text-brand-600" /><div><p className="font-semibold text-gray-800 dark:text-white/90">ANIMA</p><p className="text-xs text-gray-600 dark:text-gray-400">{data?.dataBoundary ?? tx("Métadonnées techniques, statistiques agrégées et événements autorisés uniquement.")}</p></div></div>
        <button type="button" className={ghostClass} disabled={loading} onClick={() => void reload()}><RefreshCw className="h-3 w-3" />{tx("Nouvelle analyse")}</button>
      </div>
      <Panel title="Interroger ANIMA">
        <div className="flex gap-2">
          <input className={inputClass} placeholder={tx("Ex. : quels établissements risquent de ne pas renouveler ?")} value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && question.trim()) void ask(question); }} />
          <button type="button" className={buttonClass} disabled={busy || !question.trim()} onClick={() => void ask(question)}><Send className="h-4 w-4" /></button>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">{SUGGESTIONS.map((text) => <button key={text} type="button" className={ghostClass} disabled={busy} onClick={() => void ask(tx(text))}>{tx(text)}</button>)}</div>
        {message?.kind === "error" ? <p className="mt-2 text-sm text-red-600">{message.text}</p> : null}
        <div className="mt-4 space-y-3">{answers.map((item, index) => (
          <div key={index} className="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800">
            <p className="text-xs text-gray-500">{item.question}</p>
            <p className={`mt-1 ${item.refused ? "text-amber-700" : "text-gray-800 dark:text-white/90"}`}>{item.answer}</p>
            {item.findings.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-gray-600 dark:text-gray-400">{item.findings.slice(0, 6).map((finding, key) => <li key={key}>{finding.clinicName ? `${finding.clinicName} — ` : ""}{finding.title} : {finding.detail}</li>)}</ul> : null}
          </div>
        ))}</div>
      </Panel>
      {!data ? <State loading={loading} error={error} onRetry={reload} /> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Constats critiques" value={data.summary.bySeverity.CRITICAL ?? 0} tone={data.summary.bySeverity.CRITICAL ? "bad" : "good"} />
            <Stat label="Constats élevés" value={data.summary.bySeverity.HIGH ?? 0} tone={data.summary.bySeverity.HIGH ? "warn" : "default"} />
            <Stat label="Établissements analysés" value={data.summary.establishments} />
            <Stat label="Analyse du" value={moment(data.generatedAt)} />
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title="Priorités d’intervention">
              <Table head={["Établissement", "Score", "Constats"]} empty="Aucune intervention nécessaire." rows={data.priorities.map((row) => [row.clinicName, row.score, row.findings])} />
            </Panel>
            <Panel title="Recommandations de gestion">
              {data.recommendations.length ? <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-700 dark:text-gray-300">{data.recommendations.map((text, index) => <li key={index}>{text}</li>)}</ol> : <p className="text-sm text-gray-500">{tx("Rien à recommander pour l’instant.")}</p>}
            </Panel>
            <Panel title="Risques de renouvellement">
              <Table head={["Établissement", "Constat"]} empty="Aucun risque détecté." rows={data.renewalRisks.map((finding) => [finding.clinicName ?? "—", `${finding.title} — ${finding.detail}`])} />
            </Panel>
            <Panel title="Tendances d’utilisation (connexions, 7 jours)">
              <Table head={["Établissement", "Cette semaine", "Semaine précédente"]} empty="Pas encore de données d’usage." rows={data.usage.map((row) => [row.clinicName, row.current, row.previous])} />
            </Panel>
          </div>
          <Panel title="Rapport consolidé">
            <Table head={["Gravité", "Établissement", "Constat", "Recommandation"]} empty="Aucun dysfonctionnement détecté." rows={data.findings.map((finding) => [<Badge key="s" status={finding.severity} />, finding.clinicName ?? tx("Plateforme"), <span key="t">{finding.title}<br /><span className="text-xs text-gray-500">{finding.detail}</span></span>, finding.recommendation])} />
            <p className="mt-3 text-xs text-gray-500">{tr("{0} constat(s). ANIMA respecte les autorisations : elle ne lit aucun dossier médical.", data.findings.length)}</p>
          </Panel>
        </>
      )}
    </div>
  );
}
