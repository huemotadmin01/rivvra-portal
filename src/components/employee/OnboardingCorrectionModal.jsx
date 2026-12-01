/**
 * OnboardingCorrectionModal — "Send back for correction" (2026-12-01).
 *
 * The person already submitted the onboarding form and something on it is
 * wrong (Parth Patel). HR writes what to fix; the form opens for them again
 * at the next sign-in with their earlier answers filled in, and the comments
 * are shown on top of the form and in the e-mail.
 *
 * The older choice — just e-mail the link again, nobody is asked to refill —
 * stays available as the quiet second option.
 */
import { useEffect, useState } from 'react';
import { Undo2, Loader2 } from 'lucide-react';
import { Modal, Button, Field, Textarea } from '../ds';

const MAX = 2000;

export default function OnboardingCorrectionModal({ open, onClose, employeeName, employeeEmail, completedAt, onSendBack, onResendOnly }) {
  const [comments, setComments] = useState('');
  const [busy, setBusy] = useState(''); // '' | 'back' | 'resend'
  const [error, setError] = useState('');

  useEffect(() => { if (open) { setComments(''); setError(''); setBusy(''); } }, [open]);

  const name = employeeName || 'This employee';
  const when = completedAt
    ? ' on ' + new Date(completedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
  const text = comments.trim();

  const run = async (kind, fn) => {
    if (busy) return;
    if (kind === 'back' && text.length < 5) { setError('Please write what needs to be corrected.'); return; }
    setBusy(kind); setError('');
    try { await fn(); } catch (err) { setError(err?.message || 'Could not send. Please try again.'); } finally { setBusy(''); }
  };

  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      tone="warn"
      icon={<Undo2 size={16} />}
      title="Send the onboarding form back for correction"
      sub={`${name} submitted the onboarding form${when}.`}
      footer={(
        <>
          {onResendOnly && (
            <Button variant="ghost" size="sm" type="button" disabled={!!busy} onClick={() => run('resend', onResendOnly)}
              title="E-mails the form link only. They are not asked to fill the form again."
              iconLeft={busy === 'resend' ? <Loader2 size={14} className="animate-spin" /> : null}>
              Only resend the link
            </Button>
          )}
          <span style={{ flex: 1 }} />
          <Button variant="ghost" size="sm" type="button" disabled={!!busy} onClick={onClose}>Cancel</Button>
          <Button size="sm" type="button" disabled={!!busy} onClick={() => run('back', () => onSendBack(text))}
            iconLeft={busy === 'back' ? <Loader2 size={14} className="animate-spin" /> : <Undo2 size={14} />}>
            {busy === 'back' ? 'Sending…' : 'Send back for correction'}
          </Button>
        </>
      )}
    >
      <Field
        label="What needs to be corrected?"
        required
        hint={`${name} will see this at the top of the form and in the e-mail.`}
        error={error || undefined}
      >
        <Textarea
          autoFocus
          rows={5}
          maxLength={MAX}
          value={comments}
          invalid={!!error && text.length < 5}
          onChange={(e) => { setComments(e.target.value); if (error) setError(''); }}
          placeholder="Example: The PAN number does not match your PAN card. The bank account is in another person's name — please enter your own account."
        />
      </Field>
      <ul style={{ margin: '12px 0 0', paddingLeft: 18, listStyle: 'disc', font: "450 12.5px/1.6 'Inter', system-ui, sans-serif", color: 'var(--fg-3)' }}>
        <li>An e-mail with your comments goes to {employeeEmail || 'their e-mail'}.</li>
        <li>The form opens for them each time they sign in, until they submit it again.</li>
        <li>Their earlier answers stay filled in. Nothing is deleted.</li>
      </ul>
    </Modal>
  );
}
