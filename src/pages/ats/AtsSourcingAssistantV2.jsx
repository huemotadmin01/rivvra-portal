// ============================================================================
// AtsSourcingAssistantV2.jsx — per-job Sourcing assistant (2026-12-02)
// ============================================================================
//
// Route: /org/:slug/ats/jobs/:jobId/sourcing
//
// One screen for people found OUTSIDE Rivvra (LinkedIn, Naukri, referrals):
//   1. Conditions  — what a candidate must meet, in the recruiter's words
//   2. Find people — ready-made search links built from the job's strings
//   3. People      — who was found, who was contacted, who replied
//      per person: a drafted message to copy, and a fit check with
//      screening questions (from pasted profile text or an uploaded CV)
//
// ⚠️ Rivvra does not act on LinkedIn. The links only OPEN a search in the
// recruiter's own browser tab; messages are copied and sent by the recruiter.
// Do not add anything here that clicks, reads or sends on a third-party site.
//
// All hooks sit before the early returns (same rule as the other ATS pages).
// ============================================================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ChevronLeft, Loader2, Search, ExternalLink, Copy, Check, UserPlus, MessageSquareText,
  ClipboardCheck, ShieldCheck, Sparkles, RefreshCw, FileUp, Trash2, ListChecks, HelpCircle, AlertTriangle, Plus,
} from 'lucide-react';
import { useOrg } from '../../context/OrgContext';
import { usePlatform } from '../../context/PlatformContext';
import { useToast } from '../../context/ToastContext';
import { usePageTitle } from '../../hooks/usePageTitle';
import atsApi from '../../utils/atsApi';
import {
  Panel, Button, Field, Input, Textarea, Select, Switch, Chip, Callout, EmptyState, Modal, Drawer, PageSpinner, ConfirmDialog,
} from '../../components/ds';

const FONT = "'Inter', system-ui, sans-serif";
const micro = { font: `450 12.5px/1.5 ${FONT}`, color: 'var(--fg-3)' };
const small = { font: `450 13px/1.55 ${FONT}`, color: 'var(--fg-2)' };
const strong = { font: `600 13.5px/1.4 ${FONT}`, color: 'var(--fg)' };
const sectionLabel = { font: `650 11px/1.2 ${FONT}`, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--fg-4)', margin: '0 0 8px' };
const boxStyle = { background: 'var(--surface-2)', boxShadow: '0 0 0 1px var(--line)', borderRadius: 'var(--r-2, 12px)', padding: 12 };

const STATUS_TONE = { to_contact: 'neutral', contacted: 'info', replied: 'purple', cv_received: 'brand', added: 'brand', not_interested: 'warn', not_a_fit: 'danger' };
const VERDICT = {
  strong: { label: 'Strong fit', tone: 'brand' },
  possible: { label: 'Possible fit', tone: 'warn' },
  weak: { label: 'Weak fit', tone: 'danger' },
};
const CHECK = {
  meets: { label: 'Meets', tone: 'brand' },
  unclear: { label: 'Not clear', tone: 'warn' },
  does_not_meet: { label: 'Does not meet', tone: 'danger' },
};
const CV_MAX_BYTES = 10 * 1024 * 1024;

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');

function CopyButton({ text, label = 'Copy', size = 'sm', variant = 'secondary' }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text || ''); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* clipboard blocked */ }
  };
  return (
    <Button type="button" size={size} variant={variant} disabled={!text} onClick={copy} iconLeft={done ? <Check size={14} /> : <Copy size={14} />}>
      {done ? 'Copied' : label}
    </Button>
  );
}

function TextBlock({ children }) {
  return <div style={{ ...boxStyle, ...small, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{children}</div>;
}

function BulletList({ items, icon }) {
  if (!items?.length) return <p style={{ ...micro, margin: 0 }}>None noted.</p>;
  return (
    <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 6 }}>
      {items.map((t, i) => (
        <li key={i} style={{ ...small, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <span style={{ flexShrink: 0, marginTop: 3, color: 'var(--fg-4)' }}>{icon}</span><span>{t}</span>
        </li>
      ))}
    </ul>
  );
}

// ── Add / edit a person ─────────────────────────────────────────────────────
const EMPTY_PERSON = { name: '', profileUrl: '', headline: '', location: '', profileText: '', notes: '' };

function PersonModal({ open, onClose, initial, onSave }) {
  const [form, setForm] = useState(EMPTY_PERSON);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (open) { setForm({ ...EMPTY_PERSON, ...(initial || {}) }); setError(''); setBusy(false); }
  }, [open, initial]);
  const set = (k) => (e) => { setForm((p) => ({ ...p, [k]: e.target.value })); if (error) setError(''); };
  const submit = async () => {
    if (busy) return;
    if (!form.name.trim()) { setError('Please enter the person\'s name.'); return; }
    setBusy(true); setError('');
    try { await onSave(form); } catch (err) { setError(err?.message || 'Could not save. Please try again.'); } finally { setBusy(false); }
  };
  const editing = !!initial?._id;
  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      size="md"
      tone="brand"
      icon={<UserPlus size={16} />}
      title={editing ? 'Edit person' : 'Add a person you found'}
      sub="Type or paste what you see on their profile. Rivvra does not read LinkedIn for you."
      footer={(
        <>
          <span style={{ flex: 1 }} />
          <Button variant="ghost" size="sm" type="button" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button size="sm" type="button" disabled={busy} onClick={submit} iconLeft={busy ? <Loader2 size={14} className="animate-spin" /> : null}>
            {busy ? 'Saving…' : editing ? 'Save' : 'Add to list'}
          </Button>
        </>
      )}
    >
      <div style={{ display: 'grid', gap: 12 }}>
        {error && <Callout tone="danger" icon={<AlertTriangle size={15} />}>{error}</Callout>}
        <Field label="Name" required><Input autoFocus value={form.name} maxLength={120} onChange={set('name')} placeholder="Full name" /></Field>
        <Field label="Profile link" hint="LinkedIn or any other profile. Used to stop the same person being added twice.">
          <Input value={form.profileUrl} maxLength={500} onChange={set('profileUrl')} placeholder="https://www.linkedin.com/in/…" />
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
          <Field label="Headline / current role"><Input value={form.headline} maxLength={300} onChange={set('headline')} placeholder="Senior Business Analyst at …" /></Field>
          <Field label="Location"><Input value={form.location} maxLength={120} onChange={set('location')} placeholder="Hyderabad" /></Field>
        </div>
        <Field label="Profile text" hint="Paste their About and Experience sections. The message and the fit check use only this — more text gives a better result.">
          <Textarea rows={5} value={form.profileText} maxLength={8000} onChange={set('profileText')} placeholder="Paste from the profile…" />
        </Field>
        <Field label="Your notes" hint="For example: open to work, says immediate joiner, referred by…">
          <Textarea rows={2} value={form.notes} maxLength={2000} onChange={set('notes')} />
        </Field>
      </div>
    </Modal>
  );
}

// ── One person: message, fit check, next steps ─────────────────────────────
function PersonDrawer({ person, statuses, busy, onClose, onStatus, onDraft, onAssess, onEdit, onRemove, onAddToRivvra }) {
  const [cvError, setCvError] = useState('');
  const fileRef = useRef(null);
  if (!person) return null;
  const m = person.messageDraft;
  const a = person.assessment;
  const v = a ? VERDICT[a.verdict] || VERDICT.possible : null;
  const pickCv = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > CV_MAX_BYTES) { setCvError(`This file is ${(file.size / 1048576).toFixed(1)} MB. The maximum is 10 MB.`); return; }
    setCvError('');
    onAssess(person, file);
  };
  const questions = (a?.screeningQuestions || []).map((q, i) => `${i + 1}. ${q}`).join('\n');
  return (
    <Drawer
      open
      onClose={onClose}
      width={600}
      title={person.name}
      sub={[person.headline, person.location].filter(Boolean).join(' · ') || 'No headline added'}
      footer={(
        <>
          <Button variant="ghost" size="sm" type="button" onClick={() => onRemove(person)} iconLeft={<Trash2 size={14} />}>Remove</Button>
          <Button variant="ghost" size="sm" type="button" onClick={() => onEdit(person)}>Edit details</Button>
          <span style={{ flex: 1 }} />
          <Button variant="secondary" size="sm" type="button" onClick={() => onAddToRivvra(person)} iconLeft={<Plus size={14} />}
            title="Opens the New Application form for this job. Attach the CV there.">
            Add as application
          </Button>
        </>
      )}
    >
      <div style={{ padding: 16, display: 'grid', gap: 20 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ width: 190 }}>
            <Select value={person.status} onChange={(e) => onStatus(person, e.target.value)} aria-label="Status">
              {statuses.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </Select>
          </div>
          {person.profileUrl && (
            <Button as="a" href={person.profileUrl} target="_blank" rel="noopener noreferrer" variant="secondary" size="sm" iconLeft={<ExternalLink size={14} />}>Open profile</Button>
          )}
          <span style={micro}>
            Added by {person.ownerName || 'someone'} on {fmtDate(person.createdAt)}
            {person.contactedAt ? ` · contacted ${fmtDate(person.contactedAt)}` : ''}
            {person.repliedAt ? ` · replied ${fmtDate(person.repliedAt)}` : ''}
          </span>
        </div>

        {person.notes && <div><p style={sectionLabel}>Your notes</p><TextBlock>{person.notes}</TextBlock></div>}

        {/* Message */}
        <section>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <p style={{ ...sectionLabel, margin: 0, flex: 1 }}>Message to send</p>
            <Button type="button" size="sm" variant={m ? 'ghost' : 'primary'} disabled={!!busy} onClick={() => onDraft(person)}
              iconLeft={busy === 'draft' ? <Loader2 size={14} className="animate-spin" /> : m ? <RefreshCw size={14} /> : <Sparkles size={14} />}>
              {busy === 'draft' ? 'Writing…' : m ? 'Write again' : 'Draft message'}
            </Button>
          </div>
          {!m ? (
            <p style={{ ...micro, margin: 0 }}>Rivvra writes a message from the job, your conditions and what you added about this person. You read it, change what you like, and send it yourself.</p>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ ...small, flex: 1 }}><span style={{ color: 'var(--fg-4)' }}>Subject: </span>{m.subject}</span>
                <CopyButton text={m.subject} label="Copy subject" variant="ghost" />
              </div>
              <TextBlock>{m.message}</TextBlock>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <CopyButton text={m.message} label="Copy message" variant="primary" />
                {person.status === 'to_contact' && (
                  <Button type="button" size="sm" variant="secondary" onClick={() => onStatus(person, 'contacted')} iconLeft={<Check size={14} />}>I sent it — mark as contacted</Button>
                )}
                <span style={micro}>{m.message.length} characters</span>
              </div>
              {m.shortNote && (
                <div>
                  <p style={{ ...micro, margin: '4px 0 6px' }}>Short version for a connection request ({m.shortNote.length} of 300 characters)</p>
                  <TextBlock>{m.shortNote}</TextBlock>
                  <div style={{ marginTop: 8 }}><CopyButton text={m.shortNote} label="Copy short note" variant="ghost" /></div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Fit check */}
        <section>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
            <p style={{ ...sectionLabel, margin: 0, flex: 1 }}>Fit check and screening questions</p>
            <input ref={fileRef} type="file" accept=".pdf,.doc,.docx,application/pdf" onChange={pickCv} style={{ display: 'none' }} />
            <Button type="button" size="sm" variant="secondary" disabled={!!busy} onClick={() => fileRef.current?.click()}
              iconLeft={busy === 'assess-cv' ? <Loader2 size={14} className="animate-spin" /> : <FileUp size={14} />}>
              {busy === 'assess-cv' ? 'Reading CV…' : person.hasCv ? 'Check a newer CV' : 'Check their CV'}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={!!busy} onClick={() => onAssess(person, null)}
              iconLeft={busy === 'assess' ? <Loader2 size={14} className="animate-spin" /> : <ClipboardCheck size={14} />}>
              {busy === 'assess' ? 'Checking…' : a ? 'Check again' : person.hasCv ? 'Check fit' : 'Check from profile'}
            </Button>
          </div>
          {cvError && <Callout tone="danger" icon={<AlertTriangle size={15} />} style={{ marginBottom: 10 }}>{cvError}</Callout>}
          {!a ? (
            <p style={{ ...micro, margin: 0 }}>Before they reply, check from the profile text. When they send a CV, check the CV — it is read for this check only. To keep the CV, attach it when you add them as an application.</p>
          ) : (
            <div style={{ display: 'grid', gap: 14 }}>
              <div style={{ ...boxStyle, display: 'grid', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Chip tone={v.tone} dot>{v.label}</Chip>
                  <span style={micro}>From the {a.basis === 'cv' ? `CV${person.cvFileName ? ` (${person.cvFileName})` : ''}` : 'profile text'} · {fmtDate(a.generatedAt)}</span>
                </div>
                <div style={small}>{a.summary}</div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
                <div><p style={sectionLabel}>Strengths</p><BulletList items={a.strengths} icon={<Check size={13} />} /></div>
                <div><p style={sectionLabel}>Gaps</p><BulletList items={a.gaps} icon={<AlertTriangle size={13} />} /></div>
              </div>
              {a.conditionChecks?.length > 0 && (
                <div>
                  <p style={sectionLabel}>Your conditions</p>
                  <div style={{ display: 'grid', gap: 8 }}>
                    {a.conditionChecks.map((c, i) => {
                      const ck = CHECK[c.status] || CHECK.unclear;
                      return (
                        <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                          <span style={{ flexShrink: 0, width: 112 }}><Chip tone={ck.tone}>{ck.label}</Chip></span>
                          <span style={small}><span style={{ color: 'var(--fg)' }}>{c.condition}</span>{c.why ? ` — ${c.why}` : ''}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {a.toVerify?.length > 0 && (
                <div><p style={sectionLabel}>Check before forwarding</p><BulletList items={a.toVerify} icon={<ShieldCheck size={13} />} /></div>
              )}
              {a.screeningQuestions?.length > 0 && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                    <p style={{ ...sectionLabel, margin: 0, flex: 1 }}>Questions to ask</p>
                    <CopyButton text={questions} label="Copy questions" variant="ghost" />
                  </div>
                  <TextBlock>{questions}</TextBlock>
                </div>
              )}
              <p style={{ ...micro, margin: 0 }}>This is a first read by AI from the text you gave it. It can be wrong — the screening call decides.</p>
            </div>
          )}
        </section>
      </div>
    </Drawer>
  );
}

// ── Main page ───────────────────────────────────────────────────────────────
export default function AtsSourcingAssistantV2() {
  const { jobId } = useParams();
  const { currentOrg } = useOrg();
  const { orgPath } = usePlatform();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const orgSlug = currentOrg?.slug;
  usePageTitle('Sourcing assistant');

  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [cond, setCond] = useState({ mustMeet: '', offerNote: '', doNotMention: '', mentionOffer: false });
  const [savedCond, setSavedCond] = useState(null);
  const [savingCond, setSavingCond] = useState(false);
  const [makingStrings, setMakingStrings] = useState(false);
  const [filter, setFilter] = useState({ mine: false, status: '' });
  const [personModal, setPersonModal] = useState({ open: false, initial: null });
  const [openId, setOpenId] = useState(null);
  const [busy, setBusy] = useState(''); // '' | 'draft' | 'assess' | 'assess-cv'
  const [removeTarget, setRemoveTarget] = useState(null);

  const load = useCallback(async () => {
    if (!orgSlug || !jobId) return;
    try {
      const res = await atsApi.getSourcing(orgSlug, jobId);
      setData(res);
      setCond(res.conditions);
      setSavedCond(res.conditions);
      setLoadError('');
    } catch (err) {
      setLoadError(err?.message || 'Could not load the sourcing assistant');
    }
  }, [orgSlug, jobId]);
  useEffect(() => { load(); }, [load]);

  const prospects = useMemo(() => data?.prospects || [], [data]);
  const myId = data?.me?.userId;
  const shown = useMemo(() => prospects.filter((p) => (!filter.mine || p.ownerUserId === myId) && (!filter.status || p.status === filter.status)), [prospects, filter, myId]);
  const counts = useMemo(() => {
    const c = { total: prospects.length, contacted: 0, replied: 0, mine: 0 };
    for (const p of prospects) {
      if (p.contactedAt) c.contacted += 1;
      if (p.repliedAt) c.replied += 1;
      if (p.ownerUserId === myId) c.mine += 1;
    }
    return c;
  }, [prospects, myId]);
  const openPerson = useMemo(() => prospects.find((p) => p._id === openId) || null, [prospects, openId]);
  const condDirty = !!savedCond && JSON.stringify(cond) !== JSON.stringify(savedCond);
  const statusLabel = useMemo(() => Object.fromEntries((data?.statuses || []).map((s) => [s.key, s.label])), [data]);

  const putProspect = (p) => setData((d) => (d ? { ...d, prospects: d.prospects.map((x) => (x._id === p._id ? p : x)) } : d));

  if (loadError && !data) {
    return (
      <div style={{ padding: 'clamp(12px, 2vw, 24px)', maxWidth: 640, margin: '0 auto' }}>
        <Panel>
          <EmptyState tone="danger" icon={<AlertTriangle size={18} />} title="Could not open the sourcing assistant"
            actions={<Button variant="secondary" size="sm" onClick={() => navigate(orgPath(`/ats/jobs/${jobId}`))} iconLeft={<ChevronLeft size={14} />}>Back to the job</Button>}>
            {loadError}
          </EmptyState>
        </Panel>
      </div>
    );
  }
  if (!data) return <PageSpinner />;

  const saveConditions = async () => {
    setSavingCond(true);
    try {
      const res = await atsApi.saveSourcingConditions(orgSlug, jobId, cond);
      setCond(res.conditions); setSavedCond(res.conditions);
      showToast('Conditions saved');
    } catch (err) { showToast(err?.message || 'Could not save the conditions', 'error'); } finally { setSavingCond(false); }
  };

  const makeStrings = async () => {
    setMakingStrings(true);
    try { await atsApi.generateSourcingStrings(orgSlug, jobId); await load(); } catch (err) { showToast(err?.message || 'Could not create the search strings', 'error'); } finally { setMakingStrings(false); }
  };

  const savePerson = async (form) => {
    const body = { name: form.name, profileUrl: form.profileUrl, headline: form.headline, location: form.location, profileText: form.profileText, notes: form.notes };
    if (form._id) {
      const res = await atsApi.updateSourcingProspect(orgSlug, form._id, body);
      putProspect(res.prospect);
      showToast('Saved');
    } else {
      const res = await atsApi.addSourcingProspect(orgSlug, jobId, body);
      setData((d) => ({ ...d, prospects: [res.prospect, ...d.prospects] }));
      setOpenId(res.prospect._id);
      showToast(`${res.prospect.name} added`);
    }
    setPersonModal({ open: false, initial: null });
  };

  const changeStatus = async (p, status) => {
    if (status === p.status) return;
    try { const res = await atsApi.updateSourcingProspect(orgSlug, p._id, { status }); putProspect(res.prospect); } catch (err) { showToast(err?.message || 'Could not change the status', 'error'); }
  };

  const draft = async (p) => {
    setBusy('draft');
    try {
      const res = await atsApi.draftSourcingMessage(orgSlug, p._id);
      putProspect({ ...p, messageDraft: res.messageDraft });
    } catch (err) { showToast(err?.message || 'Could not draft the message', 'error'); } finally { setBusy(''); }
  };

  const assess = async (p, file) => {
    setBusy(file ? 'assess-cv' : 'assess');
    try {
      const res = await atsApi.assessSourcingProspect(orgSlug, p._id, file);
      if (res?.success === false) throw new Error(res.error || 'Could not run the fit check');
      putProspect(res.prospect);
    } catch (err) { showToast(err?.message || 'Could not run the fit check', 'error'); } finally { setBusy(''); }
  };

  const remove = async () => {
    const p = removeTarget;
    setRemoveTarget(null);
    if (!p) return;
    try {
      await atsApi.updateSourcingProspect(orgSlug, p._id, { archived: true });
      setData((d) => ({ ...d, prospects: d.prospects.filter((x) => x._id !== p._id) }));
      if (openId === p._id) setOpenId(null);
      showToast(`${p.name} removed from the list`);
    } catch (err) { showToast(err?.message || 'Could not remove', 'error'); }
  };

  const th = { ...sectionLabel, margin: 0, padding: '10px 14px', textAlign: 'left', whiteSpace: 'nowrap', borderBottom: '1px solid var(--line)' };
  const td = { padding: '11px 14px', borderBottom: '1px solid var(--line)', verticalAlign: 'middle' };

  return (
    <div style={{ padding: 'clamp(12px, 2vw, 24px)', maxWidth: 1180, margin: '0 auto', display: 'grid', gap: 16 }}>
      <div>
        <button type="button" onClick={() => navigate(orgPath(`/ats/jobs/${jobId}`))}
          style={{ ...micro, display: 'inline-flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', padding: 0, cursor: 'pointer', marginBottom: 8 }}>
          <ChevronLeft size={14} /> {data.job.name}
        </button>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 240 }}>
            <h1 style={{ font: `680 22px/1.25 ${FONT}`, letterSpacing: '-0.02em', color: 'var(--fg)', margin: 0 }}>Sourcing assistant</h1>
            <p style={{ ...micro, margin: '4px 0 0' }}>
              {[data.job.name, data.job.location, data.job.requiredExperience].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 18 }}>
            {[['Found', counts.total], ['Contacted', counts.contacted], ['Replied', counts.replied]].map(([l, n]) => (
              <div key={l} style={{ textAlign: 'right' }}>
                <div style={{ font: `680 20px/1.1 ${FONT}`, color: 'var(--fg)', fontVariantNumeric: 'tabular-nums' }}>{n}</div>
                <div style={micro}>{l}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <Callout tone="info" icon={<ShieldCheck size={15} />} title="You stay in control.">
        {' '}Rivvra prepares the search, the message and the fit check. You run the search and press Send yourself — Rivvra never acts on your LinkedIn account.
      </Callout>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, alignItems: 'start' }}>
        <Panel icon={<ListChecks size={15} />} title="1. Conditions for this job"
          actions={<Button type="button" size="sm" disabled={!condDirty || savingCond} onClick={saveConditions} iconLeft={savingCond ? <Loader2 size={14} className="animate-spin" /> : null}>{savingCond ? 'Saving…' : condDirty ? 'Save' : 'Saved'}</Button>}>
          <div style={{ display: 'grid', gap: 12 }}>
            <Field label="A candidate must…" hint="One condition per line. Messages and the fit check use these.">
              <Textarea rows={5} maxLength={3000} value={cond.mustMeet} onChange={(e) => setCond((c) => ({ ...c, mustMeet: e.target.value }))}
                placeholder={'Be able to join immediately\nWork as an individual contractor\nWork fully remote'} />
            </Field>
            <Field label="What we can offer" hint="For example a rate range. Kept out of messages unless you switch it on below.">
              <Input maxLength={500} value={cond.offerNote} onChange={(e) => setCond((c) => ({ ...c, offerNote: e.target.value }))} placeholder="Up to … per hour" />
            </Field>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Switch checked={cond.mentionOffer} onChange={(next) => setCond((c) => ({ ...c, mentionOffer: next }))} label="State the offer in messages" />
              <span style={small}>State the offer in messages</span>
            </div>
            <Field label="Never mention" hint="The client's name is always left out. Add anything else to keep out of messages.">
              <Input maxLength={500} value={cond.doNotMention} onChange={(e) => setCond((c) => ({ ...c, doNotMention: e.target.value }))} placeholder="Project name, end customer…" />
            </Field>
            {data.conditionsUpdatedAt && <p style={{ ...micro, margin: 0 }}>Last saved by {data.conditionsUpdatedByName || 'someone'} on {fmtDate(data.conditionsUpdatedAt)}. Everyone on this job sees the same conditions.</p>}
          </div>
        </Panel>

        <Panel icon={<Search size={15} />} title="2. Find people">
          {!data.hasSourcingStrings ? (
            <EmptyState compact icon={<Search size={18} />} title="No search strings yet"
              actions={<Button type="button" size="sm" disabled={makingStrings} onClick={makeStrings} iconLeft={makingStrings ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}>{makingStrings ? 'Creating…' : 'Create search strings'}</Button>}>
              Rivvra builds them from the job title, skills and description.
            </EmptyState>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {data.searchLinks.map((l) => (
                <div key={l.key} style={{ ...boxStyle, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 180 }}>
                    <div style={strong}>{l.label}</div>
                    <div style={micro}>{l.url ? l.hint : l.key === 'naukri' ? l.hint : 'Too long for a link — copy and paste it into the search box'}</div>
                  </div>
                  <CopyButton text={l.text} label="Copy" variant="ghost" />
                  {l.url && <Button as="a" href={l.url} target="_blank" rel="noopener noreferrer" size="sm" variant="secondary" iconRight={<ExternalLink size={13} />}>Open</Button>}
                </div>
              ))}
              <p style={{ ...micro, margin: 0 }}>Each link opens the search in a new tab, in your own account. When you find someone worth contacting, add them below.</p>
            </div>
          )}
        </Panel>
      </div>

      <Panel flush icon={<MessageSquareText size={15} />} title="3. People for this job"
        actions={(
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Switch checked={filter.mine} onChange={(next) => setFilter((f) => ({ ...f, mine: next }))} label="Only people I added" />
              <span style={micro}>Mine ({counts.mine})</span>
            </div>
            <div style={{ width: 160 }}>
              <Select value={filter.status} onChange={(e) => setFilter((f) => ({ ...f, status: e.target.value }))} aria-label="Filter by status">
                <option value="">All statuses</option>
                {data.statuses.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </Select>
            </div>
            <Button type="button" size="sm" onClick={() => setPersonModal({ open: true, initial: null })} iconLeft={<UserPlus size={14} />}>Add person</Button>
          </div>
        )}>
        {prospects.length === 0 ? (
          <EmptyState icon={<UserPlus size={18} />} title="Nobody on the list yet"
            actions={<Button type="button" size="sm" onClick={() => setPersonModal({ open: true, initial: null })} iconLeft={<UserPlus size={14} />}>Add the first person</Button>}>
            Add each person you find, so the team can see who was already contacted and nobody is messaged twice.
          </EmptyState>
        ) : shown.length === 0 ? (
          <EmptyState compact icon={<HelpCircle size={18} />} title="Nobody matches this filter"
            actions={<Button type="button" size="sm" variant="secondary" onClick={() => setFilter({ mine: false, status: '' })}>Show everyone</Button>} />
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 760 }}>
              <thead>
                <tr>
                  <th style={th}>Person</th><th style={th}>Status</th><th style={th}>Fit</th><th style={th}>Message</th><th style={th}>Added by</th><th style={{ ...th, textAlign: 'right' }} />
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => {
                  const v = p.assessment ? VERDICT[p.assessment.verdict] || VERDICT.possible : null;
                  return (
                    <tr key={p._id} onClick={() => setOpenId(p._id)} style={{ cursor: 'pointer' }}>
                      <td style={{ ...td, maxWidth: 360 }}>
                        <div style={strong}>{p.name}</div>
                        <div style={{ ...micro, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[p.headline, p.location].filter(Boolean).join(' · ') || '—'}</div>
                      </td>
                      <td style={td}>
                        <Chip tone={STATUS_TONE[p.status] || 'neutral'} dot>{statusLabel[p.status] || p.status}</Chip>
                        {p.contactedAt && <div style={{ ...micro, marginTop: 3 }}>{p.repliedAt ? `Replied ${fmtDate(p.repliedAt)}` : `Sent ${fmtDate(p.contactedAt)}`}</div>}
                      </td>
                      <td style={td}>{v ? <Chip tone={v.tone}>{v.label}</Chip> : <span style={micro}>Not checked</span>}</td>
                      <td style={td}><span style={micro}>{p.messageDraft ? 'Drafted' : 'Not drafted'}</span></td>
                      <td style={td}><span style={micro}>{p.ownerUserId === myId ? 'You' : p.ownerName || '—'} · {fmtDate(p.createdAt)}</span></td>
                      <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
                        {p.profileUrl && <Button as="a" href={p.profileUrl} target="_blank" rel="noopener noreferrer" size="sm" variant="ghost" iconLeft={<ExternalLink size={14} />}>Profile</Button>}
                        <Button type="button" size="sm" variant="secondary" onClick={() => setOpenId(p._id)}>Open</Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <PersonModal open={personModal.open} initial={personModal.initial} onClose={() => setPersonModal({ open: false, initial: null })} onSave={savePerson} />
      <PersonDrawer
        key={openPerson?._id || 'none'}
        person={personModal.open ? null : openPerson}
        statuses={data.statuses}
        busy={busy}
        onClose={() => { if (!busy) setOpenId(null); }}
        onStatus={changeStatus}
        onDraft={draft}
        onAssess={assess}
        onEdit={(p) => setPersonModal({ open: true, initial: p })}
        onRemove={(p) => setRemoveTarget(p)}
        onAddToRivvra={() => navigate(orgPath(`/ats/jobs/${jobId}/applications/new`))}
      />
      <ConfirmDialog
        open={!!removeTarget}
        title={`Remove ${removeTarget?.name || 'this person'} from the list?`}
        message="They will no longer show on this job's sourcing list. Nothing is sent to them."
        confirmLabel="Remove"
        onConfirm={remove}
        onCancel={() => setRemoveTarget(null)}
      />
    </div>
  );
}
