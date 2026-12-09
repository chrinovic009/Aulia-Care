import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '../../components/ui/button/Button';
import PageMeta from '../../components/common/PageMeta';
import { apiFetch } from '../../config/api';
import { referrals, mutation, type Referral } from '../../api/governance';
import { useAuth } from '../../context/AuthContext';
import { appLocale, tr, tx, txn } from "../../i18n";

const status: Record<string, string> = { REQUESTED: 'Demandé', ACCEPTED: 'Pris en charge', REJECTED: 'Refusé', CANCELLED: 'Annulé', COMPLETED: 'Réponse transmise' };
const sourceLabel: Record<string, string> = { CONSULTATION: 'consultation', SEJOUR: 'hospitalisation', EPISODE: 'épisode de soins' };
type Source = { kind?: string; chiefComplaint?: string | null; diagnosis?: string | null; clinicalSummary?: string | null; status: string };
const when = (value?: string | null) => (value ? new Date(value).toLocaleString(appLocale(), { dateStyle: 'short', timeStyle: 'short' }) : '');

/**
 * Requests received and sent. A request addressed to my specialty is shown
 * until someone takes it. Physicians answer through their own signed
 * consultation; surgeons, anaesthesiologists and midwives sign their opinion
 * on the request itself.
 */
export default function Referrals() {
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const [rows, setRows] = useState<Referral[]>([]);
  const [message, setMessage] = useState('');
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sources, setSources] = useState<Record<string, Source>>({});
  const me = currentUser?.id;

  const load = async () => { try { setRows(await referrals()); } catch (error) { setMessage(error instanceof Error ? error.message : 'Chargement impossible.'); } };
  useEffect(() => { void load(); }, []);
  const source = async (r: Referral) => {
    try { setSources({ ...sources, [r.id]: await apiFetch<Source>(`/medical-governance/referrals/${r.id}/source`) }); } catch (error) { setMessage(error instanceof Error ? error.message : 'Lecture impossible.'); }
  };
  const decide = async (r: Referral, action: string) => {
    setBusy(true);
    try { await mutation(`referrals/${r.id}/decision`, { action, version: r.version, response: responses[r.id] }); setMessage(action === 'ACCEPT' ? (r.kind === 'ORIENTATION' ? 'Patient orienté vers vous : il est dans votre liste.' : 'Demande prise en charge.') : 'Demande mise à jour.'); await load(); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Modification impossible.'); }
    finally { setBusy(false); }
  };
  const open = async (r: Referral) => {
    setBusy(true);
    try { const c = await mutation<{ id: string }>(`referrals/${r.id}/open`, {}); navigate(`/doctor/consultations?patient=${r.patientId}&draft=${c.id}`); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Ouverture impossible.'); }
    finally { setBusy(false); }
  };

  const toTake = rows.filter((r) => r.canTake);
  const others = rows.filter((r) => !r.canTake);

  const card = (r: Referral) => {
    const mine = r.recipientId === me;
    const sent = r.senderId === me;
    return (
      <article className="governance-referral" key={r.id}>
        <header className="governance-header">
          <h2>{txn(r.patient.firstName)} {txn(r.patient.lastName)}</h2>
          <span>{txn(r.kindLabel)} · {txn(status[r.status]) ?? txn(r.status)} · {r.urgency === 'URGENT' ? tx('Urgent') : tx('Habituel')}{r.escalatedAt ? tx(' · garde alertée') : ''}</span>
        </header>
        <p>{txn(r.sender.displayName)} → {r.recipient ? `${r.recipient.displayName}${r.recipient.specialty ? ` · ${r.recipient.specialty}` : ''}` : tr("spécialité « {0} » (premier disponible)", r.targetSpecialty)} {tx("· depuis une")} {txn(sourceLabel[r.sourceKind]) ?? tx('consultation')} · {txn(when(r.createdAt))}</p>
        <p className="governance-question">{txn(r.question)}</p>
        <Button variant="outline" onClick={() => void source(r)}>{tx("Lire le dossier source")}</Button>
        {sources[r.id] && <div className="governance-source"><h3>{tx("Dossier source · lecture seule")}</h3><p>{txn(sources[r.id].chiefComplaint)}</p><p>{txn(sources[r.id].diagnosis)}</p><pre>{sources[r.id].clinicalSummary}</pre></div>}
        {r.response && <p>{r.status === 'COMPLETED' ? tx('Réponse') : tx('Motif')} : {txn(r.response)}{r.responseSignedAt ? tr(" — avis signé le {0}", when(r.responseSignedAt)) : ''}</p>}
        {r.billingNote && <p className="governance-notice">{txn(r.billingNote)}</p>}
        {r.invoiceId && r.status === 'ACCEPTED' && <p className="governance-notice">{tx("Consultation spécialisée facturée : le patient passe à la caisse.")}</p>}
        {(r.canTake || ['REQUESTED', 'ACCEPTED'].includes(r.status) && (mine || sent)) && (
          <>
            <label>{mine && r.status === 'ACCEPTED' && r.signsOnRequest ? tx('Votre avis (signé tel quel)') : tx('Réponse ou motif')}<textarea value={responses[r.id] || ''} onChange={(event) => setResponses({ ...responses, [r.id]: event.target.value })} rows={r.signsOnRequest && mine ? 5 : 2} /></label>
            <div className="governance-actions">
              {r.canTake && <Button disabled={busy} onClick={() => void decide(r, 'ACCEPT')}>{r.kind === 'ORIENTATION' ? tx('Prendre le patient') : tx('Prendre la demande')}</Button>}
              {mine && r.status === 'REQUESTED' && <Button variant="outline" disabled={busy || !responses[r.id]?.trim()} onClick={() => void decide(r, 'REJECT')}>{tx("Refuser")}</Button>}
              {sent && ['REQUESTED', 'ACCEPTED'].includes(r.status) && <Button variant="outline" disabled={busy || !responses[r.id]?.trim()} onClick={() => void decide(r, 'CANCEL')}>{tx("Annuler la demande")}</Button>}
              {mine && r.status === 'ACCEPTED' && !r.signsOnRequest && <Button disabled={busy} onClick={() => void open(r)}>{tx("Ouvrir ma consultation")}</Button>}
              {mine && r.status === 'ACCEPTED' && <Button variant="outline" disabled={busy || !responses[r.id]?.trim()} onClick={() => void decide(r, 'COMPLETE')}>{r.signsOnRequest ? tx('Signer et transmettre l’avis') : tx('Transmettre la réponse signée')}</Button>}
            </div>
          </>
        )}
      </article>
    );
  };

  return (
    <>
      <PageMeta title={tx("Avis spécialisés | Aulia Care")} description={tx("Demandes d’avis et orientations entre cliniciens de l’établissement.")} />
      <main className="governance-space">
        <header className="governance-header"><h1>{tx("Avis spécialisés")}</h1><Button variant="outline" onClick={() => void load()}>{tx("Actualiser")}</Button></header>
        {message && <p role="status" className="governance-notice">{txn(message)}</p>}
        {toTake.length > 0 && <section className="governance-section"><h2>{tx("À prendre (")}{txn(toTake.length)})</h2>{toTake.map(card)}</section>}
        <section className="governance-section">{!others.length && !toTake.length ? <p>{tx("Aucune demande d’avis.")}</p> : others.map(card)}</section>
      </main>
    </>
  );
}
