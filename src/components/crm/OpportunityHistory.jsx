// ============================================================================
// OpportunityHistory.jsx — one list of everything that happened on a deal
// ============================================================================
// 2026-12-13 (owner: "better UI/UX and simplicity for sales reps"). The page
// had the story in three places: an Outreach History panel, and a side panel
// with Changes / Log Note / Schedule Activity. This is one list, newest first:
// calls, emails, meetings and notes the rep logged, the outreach emails that
// were sent and the replies that came back. Field changes (stage moved,
// salesperson changed…) are a click away, not in the way.
//
// "Schedule Activity" is gone from this page: the Next Step card is the one
// place a rep says what is owed and when. Activities scheduled before this
// change still show here under "To do" and can be ticked off.
//
// Data: GET /activities?entityType=crm_opportunity (same as the old panel) +
// `opportunity.outreach` already on the page. Nothing new on the server.
// ============================================================================

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Phone, Mail, Users, MessageSquare, CornerDownLeft, AlertTriangle, MailOpen,
  MousePointerClick, Activity as ActivityIcon, Check, Trash2, Clock,
} from 'lucide-react';
import activityApi from '../../utils/activityApi';
import { Button, Chip, ConfirmDialog, Spinner, Textarea } from '../ds';

const FONT = "'Inter', system-ui, sans-serif";
const meta = { font: `450 11px/1.5 ${FONT}`, color: 'var(--fg-4, #828e9f)' };
const body = { font: `450 13px/1.5 ${FONT}`, color: 'var(--fg-2, #c3ccd6)' };
const title = { font: `550 13px/1.45 ${FONT}`, color: 'var(--fg, #eef2f6)' };
const FIRST_ROWS = 8;

const INTENT = {
  interested: { label: 'Interested', tone: 'brand' },
  referral: { label: 'Referral', tone: 'brand' },
  later: { label: 'Later', tone: 'warn' },
  not_interested: { label: 'Not interested', tone: 'danger' },
  wrong_person: { label: 'Wrong person' },
  ooo: { label: 'Out of office' },
  unclear: { label: 'Unclear' },
};
const TYPE_ICON = { call: Phone, email: Mail, meeting: Users, note: MessageSquare, task: Clock };
const TYPE_LABEL = { call: 'Call', email: 'Email', meeting: 'Meeting', note: 'Note', task: 'Task' };

const when = (d) => {
  const t = new Date(d);
  const sameYear = t.getFullYear() === new Date().getFullYear();
  return t.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
};

// Activity + outreach rows → one shape, newest first.
function buildRows(activities, outreach) {
  const rows = [];
  for (const a of activities || []) {
    if (a.planInstanceId) continue; // launch-plan tasks have their own card elsewhere
    if (a.type === 'system') {
      rows.push({ key: `a-${a._id}`, at: a.createdAt, kind: 'change', activity: a });
    } else if (!a.isDone && a.type !== 'note') {
      rows.push({ key: `a-${a._id}`, at: a.dueDate || a.createdAt, kind: 'todo', activity: a });
    } else {
      rows.push({ key: `a-${a._id}`, at: a.doneAt || a.createdAt, kind: 'logged', activity: a });
    }
  }
  (outreach?.events || []).forEach((e, i) => {
    rows.push({ key: `o-${e.at}-${i}`, at: e.at, kind: e.kind === 'replied' ? 'reply' : 'outreach', event: e });
  });
  return rows.sort((x, y) => new Date(y.at) - new Date(x.at));
}

function Row({ icon, iconColor, children, highlight, id }) {
  return (
    <li id={id} style={{
      display: 'flex', gap: 10, alignItems: 'flex-start', padding: '9px 10px', borderRadius: 'var(--r-2, 10px)',
      ...(highlight ? { background: 'var(--brand-soft, rgba(34,197,94,.14))' } : null),
    }}>
      <span style={{ marginTop: 3, flexShrink: 0, color: iconColor || 'var(--fg-4, #828e9f)', display: 'inline-flex' }}>{icon}</span>
      <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
    </li>
  );
}

export default function OpportunityHistory({ orgSlug, opportunityId, outreach, refreshKey, canEdit, contactName }) {
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [showChanges, setShowChanges] = useState(false);
  const [limit, setLimit] = useState(FIRST_ROWS);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(null); // { activity, busy }
  const [highlightId, setHighlightId] = useState(null);
  const location = useLocation();
  const scrolled = useRef(false);

  const load = useCallback(async () => {
    if (!orgSlug || !opportunityId) return;
    try {
      const res = await activityApi.list(orgSlug, 'crm_opportunity', opportunityId);
      if (res.success) { setActivities(res.activities || []); setLoadError(''); }
      else setLoadError(res.error || 'Could not load the history');
    } catch (err) {
      setLoadError(err?.message || 'Could not load the history');
    } finally {
      setLoading(false);
    }
  }, [orgSlug, opportunityId]);

  useEffect(() => { load(); }, [load, refreshKey]);

  // Ask Rivvra hands a prepared note over under a one-time key (?draft=<key>).
  // Same contract the old activity panel honoured.
  useEffect(() => {
    if (!canEdit) return;
    const key = new URLSearchParams(location.search).get('draft');
    if (!key) return;
    let draft = null;
    try {
      const raw = sessionStorage.getItem(`rivvra_assistant_draft:${key}`);
      if (raw) draft = JSON.parse(raw);
      sessionStorage.removeItem(`rivvra_assistant_draft:${key}`);
    } catch { /* ignore */ }
    if (!draft || draft.kind !== 'crm.note') return;
    const p = draft.payload || {};
    if (p.entityType !== 'crm_opportunity' || String(p.entityId) !== String(opportunityId)) return;
    setNote([p.summary, p.note].filter(Boolean).join('\n'));
  }, [location.search, opportunityId, canEdit]);

  const rows = useMemo(() => buildRows(activities, outreach), [activities, outreach]);
  const changeCount = rows.filter((r) => r.kind === 'change').length;
  const todo = rows.filter((r) => r.kind === 'todo');
  const story = rows.filter((r) => r.kind !== 'todo' && (showChanges || r.kind !== 'change'));

  // Arriving from the My Activities bell with ?activityId=: reveal and mark it.
  useEffect(() => {
    if (loading || scrolled.current) return undefined;
    const target = new URLSearchParams(location.search).get('activityId');
    if (!target || !activities.some((a) => a._id === target)) return undefined;
    scrolled.current = true;
    setShowChanges(true); setLimit(1000); setHighlightId(target);
    const a = setTimeout(() => document.getElementById(`history-${target}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120);
    const b = setTimeout(() => setHighlightId(null), 3500);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [loading, activities, location.search]);

  const addNote = async () => {
    const text = note.trim();
    if (!text) return;
    setSaving(true); setError('');
    try {
      const res = await activityApi.create(orgSlug, {
        entityType: 'crm_opportunity', entityId: opportunityId, type: 'note', summary: null, note: text, dueDate: null, assignedToName: null,
      });
      if (!res.success || !res.activity) throw new Error(res.error || 'Could not save the note');
      setActivities((prev) => [res.activity, ...prev]);
      setNote('');
    } catch (err) {
      setError(err?.message || 'Could not save the note');
    } finally {
      setSaving(false);
    }
  };

  const toggleDone = async (a) => {
    const prev = activities;
    setActivities((list) => list.map((x) => (x._id === a._id ? { ...x, isDone: true, doneAt: new Date().toISOString() } : x)));
    try { await activityApi.markDone(orgSlug, a._id, true); setError(''); } catch (err) { setActivities(prev); setError(err?.message || 'Could not update that task'); }
  };

  const remove = async () => {
    if (!confirm) return;
    setConfirm((c) => c && { ...c, busy: true });
    try {
      await activityApi.remove(orgSlug, confirm.activity._id);
      setActivities((prev) => prev.filter((x) => x._id !== confirm.activity._id));
      setError('');
    } catch (err) {
      setError(err?.message || 'Could not delete that entry');
    } finally {
      setConfirm(null);
    }
  };

  const deleteButton = (a) => (canEdit ? (
    <button
      type="button" onClick={() => setConfirm({ activity: a, busy: false })} title="Delete"
      aria-label={`Delete ${a.summary || a.type}`}
      style={{ background: 'transparent', color: 'var(--fg-4, #828e9f)', padding: 2, flexShrink: 0 }}
    >
      <Trash2 size={12} />
    </button>
  ) : null);

  const renderRow = (r) => {
    if (r.kind === 'reply') {
      const e = r.event;
      const intent = e.intent ? INTENT[e.intent] : null;
      return (
        <Row key={r.key} icon={<CornerDownLeft size={14} />} iconColor="var(--brand-ink, var(--brand))">
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
            <span style={title}>{contactName ? `${contactName} replied` : 'Replied'}</span>
            {intent && <Chip tone={intent.tone} title="Label given by the reply reader">{intent.label}</Chip>}
            <span style={meta}>{when(e.at)}</span>
          </div>
          {e.snippet && (
            <p style={{ ...body, margin: '5px 0 0', whiteSpace: 'pre-wrap', padding: '7px 10px', borderRadius: 8, background: 'var(--surface-2, rgba(255,255,255,.03))', borderLeft: '2px solid var(--brand-ink, var(--brand))' }}>
              {e.snippet}
            </p>
          )}
          {e.byName && <p style={{ ...meta, margin: '3px 0 0' }}>to {e.byName}</p>}
        </Row>
      );
    }
    if (r.kind === 'outreach') {
      const e = r.event;
      const bounced = e.kind === 'bounced';
      return (
        <Row key={r.key} icon={bounced ? <AlertTriangle size={14} /> : <Mail size={14} />} iconColor={bounced ? 'var(--danger)' : undefined}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
            <span style={{ ...title, fontWeight: 500, color: 'var(--fg-2)' }}>
              {bounced ? 'Outreach email bounced' : `Outreach email ${e.step ? `#${e.step} ` : ''}sent`}
            </span>
            {e.openedAt && <span style={{ ...meta, display: 'inline-flex', alignItems: 'center', gap: 3 }} title={`Opened ${when(e.openedAt)}`}><MailOpen size={11} /> opened</span>}
            {e.clickedAt && <span style={{ ...meta, display: 'inline-flex', alignItems: 'center', gap: 3 }} title={`Clicked ${when(e.clickedAt)}`}><MousePointerClick size={11} /> clicked</span>}
            <span style={meta}>{when(e.at)}</span>
          </div>
          {e.subject && <p style={{ ...meta, color: 'var(--fg-3)', margin: '2px 0 0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={e.subject}>{e.subject}</p>}
          {e.byName && <p style={{ ...meta, margin: '2px 0 0' }}>by {e.byName}</p>}
        </Row>
      );
    }
    const a = r.activity;
    if (r.kind === 'change') {
      return (
        <Row key={r.key} id={`history-${a._id}`} highlight={highlightId === a._id} icon={<ActivityIcon size={13} />}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 7, flexWrap: 'wrap' }}>
            <span style={{ ...body, fontSize: 12.5, color: 'var(--fg-3)' }}>{a.summary || a.note || a.action}</span>
            <span style={meta}>{a.createdByName || 'System'} · {when(a.createdAt)}</span>
          </div>
        </Row>
      );
    }
    const Icon = TYPE_ICON[a.type] || MessageSquare;
    return (
      <Row key={r.key} id={`history-${a._id}`} highlight={highlightId === a._id} icon={<Icon size={14} />} iconColor="var(--fg-3)">
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
          <span style={title}>{a.summary || TYPE_LABEL[a.type] || 'Note'}</span>
          <span style={meta}>{a.createdByName || 'Someone'} · {when(r.at)}</span>
          <span style={{ flex: 1 }} />
          {deleteButton(a)}
        </div>
        {a.note && <p style={{ ...body, margin: '3px 0 0', whiteSpace: 'pre-wrap' }}>{a.note}</p>}
      </Row>
    );
  };

  return (
    <div>
      {canEdit && (
        <div style={{ display: 'grid', gap: 8, marginBottom: 12 }}>
          <Textarea
            value={note}
            onChange={(e) => { setNote(e.target.value); if (error) setError(''); }}
            rows={2}
            maxLength={2000}
            placeholder="Add a note — what did the client say?"
            aria-label="Add a note"
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Button size="sm" variant="secondary" onClick={addNote} disabled={saving || !note.trim()}>{saving ? 'Saving…' : 'Add note'}</Button>
            {error && <span style={{ ...meta, color: 'var(--danger)' }}>{error}</span>}
            <span style={{ flex: 1 }} />
            {changeCount > 0 && (
              <button type="button" onClick={() => setShowChanges((v) => !v)} style={{ ...meta, color: 'var(--brand, #22c55e)', background: 'transparent' }}>
                {showChanges ? 'Hide record changes' : `Show record changes (${changeCount})`}
              </button>
            )}
          </div>
        </div>
      )}
      {!canEdit && changeCount > 0 && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
          <button type="button" onClick={() => setShowChanges((v) => !v)} style={{ ...meta, color: 'var(--brand, #22c55e)', background: 'transparent' }}>
            {showChanges ? 'Hide record changes' : `Show record changes (${changeCount})`}
          </button>
        </div>
      )}

      {todo.length > 0 && (
        <div style={{ marginBottom: 10, padding: '8px 10px', borderRadius: 'var(--r-2, 10px)', background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
          <div style={{ ...meta, color: 'var(--fg-3)', marginBottom: 4 }}>To do</div>
          {todo.map((r) => {
            const a = r.activity;
            return (
              <div key={r.key} id={`history-${a._id}`} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                <button
                  type="button" disabled={!canEdit} onClick={() => toggleDone(a)} title="Mark done" aria-label={`Mark done: ${a.summary || a.type}`}
                  style={{ width: 16, height: 16, borderRadius: 4, flexShrink: 0, display: 'grid', placeItems: 'center', background: 'transparent', boxShadow: 'inset 0 0 0 1px var(--line-2, rgba(255,255,255,.2))', color: 'var(--brand)' }}
                >
                  <Check size={10} style={{ opacity: 0 }} />
                </button>
                <span style={{ ...body, flex: 1, minWidth: 0 }}>{a.summary || TYPE_LABEL[a.type] || a.type}</span>
                <span style={meta}>{a.dueDate ? `due ${when(a.dueDate)}` : ''}{a.assignedToName ? ` · ${a.assignedToName}` : ''}</span>
                {deleteButton(a)}
              </div>
            );
          })}
        </div>
      )}

      {loading ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, ...meta, padding: 8 }}><Spinner size={13} /> Loading history…</div>
      ) : loadError ? (
        <p style={{ ...meta, color: 'var(--danger)' }}>{loadError}</p>
      ) : story.length === 0 ? (
        <p style={{ ...meta, padding: '4px 2px' }}>
          Nothing yet. Use the buttons above after each call, email or meeting and it will appear here.
        </p>
      ) : (
        <>
          <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {story.slice(0, limit).map(renderRow)}
          </ol>
          {story.length > limit && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
              <Button size="sm" variant="secondary" onClick={() => setLimit((n) => n + 20)}>Show older</Button>
              <span style={meta}>{limit} of {story.length} shown</span>
            </div>
          )}
          {outreach?.truncated && <p style={{ ...meta, marginTop: 8 }}>Only the most recent outreach emails are listed.</p>}
        </>
      )}

      <ConfirmDialog
        open={!!confirm}
        danger
        busy={!!confirm?.busy}
        title="Delete this entry?"
        message={confirm ? `"${confirm.activity.summary || confirm.activity.note || confirm.activity.type}" will be removed from the history. This cannot be undone.` : ''}
        confirmLabel="Delete"
        onCancel={() => setConfirm(null)}
        onConfirm={remove}
      />
    </div>
  );
}
