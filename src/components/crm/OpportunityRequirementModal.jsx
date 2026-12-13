// ============================================================================
// OpportunityRequirementModal.jsx — "the client sent a requirement" (2026-12-13)
// ============================================================================
// On an open opportunity the win IS the requirement: the client names a role
// and the recruiters need a job to work on. Until now that took the Won
// button, a red toast listing three missing fields, a scroll down the page to
// fill them, and Won again. This asks the same three things in one small form
// (pre-filled from the opportunity), saves them, and moves the opportunity to
// Won — the same server path the Won button always used, so the job, the
// account rule and the duplicate-job check all behave exactly as before.
//
// It deliberately does NOT call POST /crm/requirements: that creates a second
// intake record, which is right for a walk-in requirement from an existing
// client but would leave this opportunity open beside its own job.
//
// Props: open, onClose, opp, currencyCode, onSubmit({ expectedRole,
// requirementType, expectedRevenue }) → resolves when done, rejects with a
// message to show.
// ============================================================================

import { useState, useEffect } from 'react';
import { Briefcase } from 'lucide-react';
import { Modal, Button, Field, Input, Select } from '../ds';

const micro = { font: "450 12px/1.45 'Inter', system-ui, sans-serif", color: 'var(--fg-4)' };

export default function OpportunityRequirementModal({ open, onClose, opp, currencyCode = 'INR', onSubmit }) {
  const [role, setRole] = useState('');
  const [type, setType] = useState('');
  const [revenue, setRevenue] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setRole(opp?.expectedRole || '');
    setType(['Staff Augmentation', 'Full-time Hire'].includes(opp?.requirementType) ? opp.requirementType : '');
    setRevenue(opp?.expectedRevenue != null && opp.expectedRevenue !== '' && Number(opp.expectedRevenue) !== 0 ? String(opp.expectedRevenue) : '');
    setError(''); setSaving(false);
  // Pre-fill once per opening; later edits to the page must not wipe typing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = async (e) => {
    e?.preventDefault?.();
    if (!role.trim()) { setError('Enter the role to fill'); return; }
    if (!type) { setError('Pick the requirement type'); return; }
    if (revenue === '' || !(Number(revenue) >= 0)) { setError('Enter the expected revenue (0 if not known yet)'); return; }
    setSaving(true); setError('');
    try {
      await onSubmit({ expectedRole: role.trim(), requirementType: type, expectedRevenue: Number(revenue) });
    } catch (err) {
      setError(err?.message || 'Could not create the job');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? undefined : onClose}
      size="md"
      tone="brand"
      icon={<Briefcase size={16} />}
      title="Client sent a requirement"
      sub="This marks the opportunity as Won and creates the job for the recruiters."
      footer={(
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button size="sm" onClick={submit} disabled={saving}>{saving ? 'Creating…' : 'Mark Won and create job'}</Button>
        </>
      )}
    >
      <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
        <Field label="Client">
          <div style={{ font: "500 14px/1.4 'Inter', system-ui, sans-serif", color: 'var(--fg)' }}>
            {[opp?.companyName, opp?.contactName].filter(Boolean).join(', ') || opp?.name}
          </div>
        </Field>
        <Field label="Role to fill" required htmlFor="oppreq-role">
          <Input id="oppreq-role" value={role} onChange={(e) => { setRole(e.target.value); if (error) setError(''); }} placeholder="e.g. Senior Java Developer" maxLength={200} autoFocus />
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
          <Field label="Requirement type" required htmlFor="oppreq-type">
            <Select id="oppreq-type" value={type} onChange={(e) => { setType(e.target.value); if (error) setError(''); }}>
              <option value="">Select…</option>
              <option value="Staff Augmentation">Staff Augmentation</option>
              <option value="Full-time Hire">Full-time Hire</option>
            </Select>
          </Field>
          <Field label={`Expected revenue (${currencyCode})`} required htmlFor="oppreq-revenue">
            <Input id="oppreq-revenue" type="number" min="0" inputMode="decimal" value={revenue} onChange={(e) => { setRevenue(e.target.value); if (error) setError(''); }} placeholder="0 if not known yet" />
          </Field>
        </div>
        {error && <div style={{ ...micro, color: 'var(--danger)' }}>{error}</div>}
      </form>
    </Modal>
  );
}
