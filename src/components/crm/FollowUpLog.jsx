// ============================================================================
// FollowUpLog.jsx — "what happened, and what is next" in one place
// ============================================================================
// 2026-12-13 (owner): the Follow-ups queue had Called / Emailed / Met /
// No answer buttons; the opportunity page asked for the same thing through
// two hand-edited fields. One habit on both screens now.
//
// Shared pieces:
//   OUTCOMES, DUE_CHOICES, ymdInDays live in followUpOptions.js (also used
//   by CrmFollowUpsV2).
//   <LogFollowUp slug oppId onSaved /> — the buttons plus the small form,
//   used on the opportunity page. Saves through the same endpoint as the
//   queue (POST /crm/opportunities/:id/follow-up).
// ============================================================================

import { useState } from 'react';
import crmApi from '../../utils/crmApi';
import { Button, Input, Select } from '../ds';
import { OUTCOMES, DUE_CHOICES, ymdInDays, isRepeatFollowUp, defaultDueFor } from './followUpOptions';

const micro = { font: "450 12px/1.45 'Inter', system-ui, sans-serif", color: 'var(--fg-4)' };

export function LogFollowUp({ slug, oppId, onSaved, style, last }) {
  const [outcome, setOutcome] = useState(null);
  const [nextStep, setNextStep] = useState('');
  const [dueIn, setDueIn] = useState('3');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [repeat, setRepeat] = useState(false); // asked "save again?"

  const start = (value) => {
    setError(''); setRepeat(false);
    if (outcome) {
      // Picked the wrong button: switch it, keep what was typed. The due
      // choice follows the new button only if the rep had not changed it.
      if (dueIn === defaultDueFor(outcome)) setDueIn(defaultDueFor(value));
      setOutcome(value);
      return;
    }
    setOutcome(value);
    setNextStep(''); setNote('');
    setDueIn(defaultDueFor(value));
  };

  const save = async () => {
    if (!nextStep.trim()) { setError('Enter the next step first'); return; }
    if (!repeat && isRepeatFollowUp({ outcome, nextStep }, last)) { setRepeat(true); return; }
    setSaving(true); setError('');
    try {
      await crmApi.logFollowUp(slug, oppId, {
        outcome, note: note.trim(), nextStep: nextStep.trim(), nextStepDueAt: ymdInDays(Number(dueIn)),
      });
      const saved = nextStep.trim();
      setOutcome(null); setRepeat(false);
      onSaved?.(saved);
    } catch (err) {
      setError(err?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: 10, ...style }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ ...micro, color: 'var(--fg-3)' }}>What happened?</span>
        {OUTCOMES.map((o) => {
          const OutcomeIcon = o.Icon;
          return (
            <Button
              key={o.value}
              size="sm"
              variant={outcome === o.value ? 'primary' : 'secondary'}
              iconLeft={<OutcomeIcon size={13} />}
              onClick={() => start(o.value)}
            >
              {o.label}
            </Button>
          );
        })}
      </div>
      {outcome && (
        <div style={{ display: 'grid', gap: 8, background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 'var(--r-2, 10px)', padding: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <Input
              value={nextStep}
              onChange={(e) => { setNextStep(e.target.value); if (error) setError(''); if (repeat) setRepeat(false); }}
              onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
              placeholder="What is the next step? e.g. Send two Java profiles"
              aria-label="Next step"
              maxLength={200}
              autoFocus
              style={{ flex: '1 1 260px', minWidth: 0 }}
            />
            <Select value={dueIn} onChange={(e) => setDueIn(e.target.value)} aria-label="Next step due" style={{ width: 140 }}>
              {DUE_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </Select>
            <Button size="sm" onClick={save} disabled={saving}>{saving ? 'Saving…' : repeat ? 'Save again' : 'Save'}</Button>
            <Button size="sm" variant="ghost" onClick={() => { setOutcome(null); setRepeat(false); }} disabled={saving}>Cancel</Button>
          </div>
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Anything worth remembering? (optional)"
            aria-label="Note"
            maxLength={2000}
          />
          {repeat && <div style={{ ...micro, color: 'var(--warn, #f59e0b)' }}>You logged this same follow-up a moment ago. Press Save again to add it a second time, or Cancel.</div>}
          {error && <div style={{ ...micro, color: 'var(--danger)' }}>{error}</div>}
        </div>
      )}
    </div>
  );
}
