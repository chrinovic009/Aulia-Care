import { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import Button from '../../components/ui/button/Button';
import { mutation, referralTargets, type ReferralTargets } from '../../api/governance';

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
      <h2>{fromStay ? 'Demander un avis pour ce séjour' : 'Demander un avis ou orienter le patient'}</h2>
      {!fromStay && (
        <label>Type de demande
          <select value={kind} onChange={(event) => { setKind(event.target.value as 'AVIS' | 'ORIENTATION'); touch(); }}>
            <option value="AVIS">Avis spécialisé — le patient reste avec moi</option>
            <option value="ORIENTATION">Orientation — le spécialiste prend le patient en charge (consultation facturée)</option>
          </select>
        </label>
      )}
      <label>Adresser à
        <select value={mode} onChange={(event) => { setMode(event.target.value as 'specialty' | 'person'); touch(); }}>
          <option value="specialty">Une spécialité (premier spécialiste disponible)</option>
          <option value="person">Un clinicien précis</option>
        </select>
      </label>
      {mode === 'specialty' ? (
        <label>Spécialité
          <select value={specialty} onChange={(event) => { setSpecialty(event.target.value); touch(); }}>
            <option value="">Choisir une spécialité</option>
            {targets?.specialties.map((item) => <option key={item.specialty} value={item.specialty}>{item.specialty} — {item.available}/{item.count} disponible(s)</option>)}
          </select>
        </label>
      ) : (
        <label>Clinicien destinataire
          <select value={recipient} onChange={(event) => { setRecipient(event.target.value); touch(); }}>
            <option value="">Choisir un clinicien</option>
            {targets?.clinicians.map((item) => <option key={item.id} value={item.id}>{item.displayName} — {item.profession}, {item.specialty}{item.availabilityLabel ? ` (${item.availabilityLabel})` : ''}</option>)}
          </select>
        </label>
      )}
      {chosen?.availabilityLabel && <p className="governance-notice">{chosen.displayName} est {chosen.availabilityLabel} : une demande urgente lui sera refusée, adressez-la plutôt à la spécialité.</p>}
      <label>Question clinique<textarea rows={3} value={question} onChange={(event) => { setQuestion(event.target.value); touch(); }} /></label>
      <label>Urgence
        <select value={urgency} onChange={(event) => { setUrgency(event.target.value); touch(); }}>
          <option value="ROUTINE">Habituelle</option>
          <option value="URGENT">Urgente{targets ? ` — médecin de garde alerté si non prise en ${targets.escalationMinutes} min` : ''}</option>
        </select>
      </label>
      <Button disabled={busy || !ready} onClick={() => void send()} startIcon={<Send size={16} />}>Transmettre la demande</Button>
      {message && <p role="status" className="governance-notice" style={message.error ? { color: '#b91c1c' } : undefined}>{message.text}</p>}
    </section>
  );
}
