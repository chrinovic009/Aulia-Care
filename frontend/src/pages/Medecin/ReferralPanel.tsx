import { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import Button from '../../components/ui/button/Button';
import { mutation, referralTargets, type ReferralTargets } from '../../api/governance';
import { tr, tx, txn } from "../../i18n";

type Props = {
  /** From a consultation: opens (or returns) the current consultation before sending. */
  ensureConsultation?: () => Promise<string | null | undefined>;
  /** From a hospital stay: an opinion only (an inpatient is not oriented). */
  hospitalizationId?: string;
};

/**
 * Ask a colleague: an opinion, or an orientation of the patient to the
 * specialist. Addressed to a named clinician, or to a specialty so that the
 * first available specialist takes it. An urgent request nobody takes is
 * escalated to the on-call clinicians.
 */
export default function ReferralPanel({ ensureConsultation, hospitalizationId }: Props) {
  const fromStay = Boolean(hospitalizationId);
  const [targets, setTargets] = useState<ReferralTargets | null>(null);
  const [mode, setMode] = useState<'specialty' | 'person'>('specialty');
  const [kind, setKind] = useState<'AVIS' | 'ORIENTATION'>('AVIS');
  const [recipient, setRecipient] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [question, setQuestion] = useState('');
  const [urgency, setUrgency] = useState('ROUTINE');
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [operation, setOperation] = useState<string | null>(null);
  useEffect(() => { referralTargets().then(setTargets).catch((error) => setMessage({ text: error.message, error: true })); }, []);
  const touch = () => setOperation(null);

  const chosen = targets?.clinicians.find((item) => item.id === recipient);
  const ready = question.trim().length >= 2 && (mode === 'person' ? Boolean(recipient) : Boolean(specialty));

  const send = async () => {
    setBusy(true); setMessage(null);
    const operationId = operation || crypto.randomUUID();
    setOperation(operationId);
    try {
      const source = fromStay ? { hospitalizationId } : { consultationId: await ensureConsultation?.() };
      if (!fromStay && !source.consultationId) throw new Error('Ouvrez la consultation.');
      await mutation('referrals', { ...source, ...(mode === 'person' ? { recipientId: recipient } : { targetSpecialty: specialty }), kind: fromStay ? 'AVIS' : kind, question, urgency, operationId });
      setMessage({ text: mode === 'person' ? 'Demande transmise : le clinicien choisi est prévenu.' : `Demande transmise à la spécialité « ${specialty} » : tous ses praticiens sont prévenus, le premier disponible la prend.` });
      setQuestion(''); setOperation(null);
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : 'Envoi impossible.', error: true });
    } finally { setBusy(false); }
  };

  return (
    <section className="governance-section">
      <h2>{fromStay ? tx('Demander un avis pour ce séjour') : tx('Demander un avis ou orienter le patient')}</h2>
      {!fromStay && (
        <label>{tx("Type de demande")}
          <select value={kind} onChange={(event) => { setKind(event.target.value as 'AVIS' | 'ORIENTATION'); touch(); }}>
            <option value="AVIS">{tx("Avis spécialisé — le patient reste avec moi")}</option>
            <option value="ORIENTATION">{tx("Orientation — le spécialiste prend le patient en charge (consultation facturée)")}</option>
          </select>
        </label>
      )}
      <label>{tx("Adresser à")}
        <select value={mode} onChange={(event) => { setMode(event.target.value as 'specialty' | 'person'); touch(); }}>
          <option value="specialty">{tx("Une spécialité (premier spécialiste disponible)")}</option>
          <option value="person">{tx("Un clinicien précis")}</option>
        </select>
      </label>
      {mode === 'specialty' ? (
        <label>{tx("Spécialité")}
          <select value={specialty} onChange={(event) => { setSpecialty(event.target.value); touch(); }}>
            <option value="">{tx("Choisir une spécialité")}</option>
            {targets?.specialties.map((item) => <option key={item.specialty} value={item.specialty}>{txn(item.specialty)} — {txn(item.available)}/{txn(item.count)} {tx("disponible(s)")}</option>)}
          </select>
        </label>
      ) : (
        <label>{tx("Clinicien destinataire")}
          <select value={recipient} onChange={(event) => { setRecipient(event.target.value); touch(); }}>
            <option value="">{tx("Choisir un clinicien")}</option>
            {targets?.clinicians.map((item) => <option key={item.id} value={item.id}>{txn(item.displayName)} — {txn(item.profession)}, {txn(item.specialty)}{item.availabilityLabel ? ` (${item.availabilityLabel})` : ''}</option>)}
          </select>
        </label>
      )}
      {chosen?.availabilityLabel && <p className="governance-notice">{txn(chosen.displayName)} {tx("est")} {txn(chosen.availabilityLabel)} {tx(": une demande urgente lui sera refusée, adressez-la plutôt à la spécialité.")}</p>}
      <label>{tx("Question clinique")}<textarea rows={3} value={question} onChange={(event) => { setQuestion(event.target.value); touch(); }} /></label>
      <label>{tx("Urgence")}
        <select value={urgency} onChange={(event) => { setUrgency(event.target.value); touch(); }}>
          <option value="ROUTINE">{tx("Habituelle")}</option>
          <option value="URGENT">{tx("Urgente")}{targets ? tr(" — médecin de garde alerté si non prise en {0} min", targets.escalationMinutes) : ''}</option>
        </select>
      </label>
      <Button disabled={busy || !ready} onClick={() => void send()} startIcon={<Send size={16} />}>{tx("Transmettre la demande")}</Button>
      {message && <p role="status" className="governance-notice" style={message.error ? { color: '#b91c1c' } : undefined}>{txn(message.text)}</p>}
    </section>
  );
}
