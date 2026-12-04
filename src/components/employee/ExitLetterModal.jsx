// ============================================================================
// ExitLetterModal — Experience Letter / Relieving Letter / Internship
// Certificate from the employee page (2026-11-29).
//
// Every value on the letter comes from the employee record and the company
// profile (API: …/exit-letter/:type/preview). HR picks only who signs (from
// the company's authorised signatories) and the performance line. If a value
// is wrong, the record is corrected — there is nothing to type here.
// ============================================================================
import { useState, useEffect, useMemo } from 'react';
import { Loader2, FileSignature, X, AlertTriangle, CheckCircle2 } from 'lucide-react';
import employeeApi from '../../utils/employeeApi';

const TITLES = { experience: 'Experience Letter', relieving: 'Relieving Letter', internship: 'Internship Certificate', increment: 'Increment Letter', dualpolicy: 'Dual Employment Policy' };
const PERF = [
  { v: 'none', label: 'No performance line', hint: 'Dates and designation only' },
  { v: 'satisfactory', label: 'Satisfactory', hint: '“…conduct and performance were satisfactory.”' },
  { v: 'appreciated', label: 'Appreciated', hint: '“…dedicated and sincere… we appreciate the contribution.”' },
];

export default function ExitLetterModal({ show, type = 'experience', onClose, orgSlug, employee, onSent }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const [performance, setPerformance] = useState('none');
  const [signatoryEmail, setSignatoryEmail] = useState('');
  const [reason, setReason] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => { if (show) { setPerformance('none'); setSignatoryEmail(''); setReason(''); setData(null); setError(''); } }, [show, type, employee?._id]);

  useEffect(() => {
    if (!show || !orgSlug || !employee?._id) return undefined;
    let cancelled = false;
    setLoading(true); setError('');
    employeeApi.getExitLetterPreview(orgSlug, employee._id, type, { performance, signatoryEmail })
      .then((r) => {
        if (cancelled) return;
        if (!r?.success) throw new Error(r?.error || 'Could not build the letter');
        setData(r);
        if (!signatoryEmail && r.signatoryEmail) setSignatoryEmail(r.signatoryEmail);
      })
      .catch((e) => { if (!cancelled) setError(e?.message || 'Failed to load'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [show, orgSlug, employee?._id, type, performance, signatoryEmail]);

  const pdfUrl = useMemo(() => {
    if (!data?.pdfBase64) return null;
    try {
      const bin = atob(data.pdfBase64); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    } catch { return null; }
  }, [data?.pdfBase64]);
  useEffect(() => () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl); }, [pdfUrl]);

  if (!show) return null;
  const title = TITLES[type] || 'Letter';
  const byEmployee = type === 'dualpolicy'; // the employee signs it; nobody signs for the company
  // 2026-12-04: the policy also goes to interns and consultants — use the right word in this window
  const who = { intern: 'intern', internal_consultant: 'consultant', external_consultant: 'contractor' }[employee?.employmentType] || 'employee';
  const Who = who[0].toUpperCase() + who.slice(1);
  const v = data?.values || {};
  const problems = data?.problems || [];
  const existing = data?.existing;
  const awaiting = existing?.state === 'sent';
  const issued = existing?.state === 'signed';
  const canSend = !loading && !sending && data && problems.length === 0 && !awaiting && (signatoryEmail || byEmployee) && (!issued || reason.trim().length >= 5);

  const handleSend = async () => {
    setError(''); setSending(true);
    try {
      const res = await employeeApi.sendExitLetter(orgSlug, employee._id, type, { performance, signatoryEmail, reason: reason.trim() });
      if (res?.success === false) throw new Error(res.error || 'Send failed');
      onSent?.(`${title} ${res.refNo || ''} sent to ${res.signatory || 'the signatory'} for signature`);
      onClose?.();
    } catch (e) { setError(e?.message || 'Failed to send'); } finally { setSending(false); }
  };

  const Row = ({ k, val }) => (<div className="flex justify-between gap-3 text-sm"><span className="text-dark-400">{k}</span><span className="text-dark-100 text-right">{val || '—'}</span></div>);
  const when = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => { if (!sending) onClose?.(); }}>
      <div className="bg-dark-900 border border-dark-700 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[94vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between p-5 border-b border-dark-800 sticky top-0 bg-dark-900/95 backdrop-blur z-10">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-blue-500/10 text-blue-300 border border-blue-500/20"><FileSignature size={18} /></div>
            <div>
              <h2 className="text-lg font-semibold text-white">{title}</h2>
              <p className="text-xs text-dark-400 mt-0.5">{byEmployee ? `Filled from the ${who === 'employee' ? 'employee' : `${who}’s`} record. The ${who} reads and signs it; the signed copy is emailed to them and kept under My Documents.` : 'Filled from the employee record. The signatory signs, then the signed copy is emailed to the employee.'}</p>
            </div>
          </div>
          <button onClick={() => { if (!sending) onClose?.(); }} className="p-1 rounded-md text-dark-400 hover:text-white hover:bg-dark-800" aria-label="Close"><X size={18} /></button>
        </div>

        <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-4">
            {error && <div className="flex items-start gap-2 text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-3"><AlertTriangle size={16} className="mt-0.5 shrink-0" /><div>{error}</div></div>}
            {!data && loading && <div className="flex items-center gap-2 text-sm text-dark-400"><Loader2 size={14} className="animate-spin" /> Building the letter…</div>}

            {data && (
              <>
                {problems.length > 0 && (
                  <div className="text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-3">
                    <div className="flex items-center gap-2 font-medium mb-1"><AlertTriangle size={16} /> Fix this on the employee record first</div>
                    <ul className="list-disc pl-5 space-y-0.5">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
                  </div>
                )}
                {awaiting && (
                  <div className="text-sm text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                    {title} <span className="font-mono">{existing.refNo}</span> was sent on {when(existing.sentAt)} and is awaiting {existing.signatoryName || 'the signatory'}’s signature. Cancel it in Sign before sending another.
                  </div>
                )}
                {issued && (
                  <div className="text-sm text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                    {title} <span className="font-mono">{existing.refNo}</span> was already issued on {when(existing.signedAt || existing.sentAt)}. Sending again issues a new letter with a new reference; the earlier one stays in the history.
                  </div>
                )}

                <div className="rounded-xl border border-dark-700 bg-dark-800/30 p-3 space-y-1.5">
                  <div className="text-xs font-medium text-dark-300 mb-1">{type === 'increment' ? 'From the employee and salary records' : 'From the employee record'}</div>
                  <Row k="Name" val={`${v.title} ${v.name}`.trim()} />
                  <Row k={byEmployee ? `${Who} ID` : 'Employee ID'} val={v.employeeId} />
                  <Row k="Designation" val={v.designation} />
                  {byEmployee ? null : type === 'increment' ? (
                    <>
                      <Row k="Current annual CTC" val={v.currentCtc} />
                      <Row k="Revised annual CTC" val={v.revisedCtc} />
                      <Row k="Effective date" val={v.effective} />
                    </>
                  ) : (
                    <>
                      <Row k={type === 'internship' ? 'Internship started' : 'Date of joining'} val={v.start} />
                      <Row k={type === 'internship' ? 'Internship ended' : 'Last working date'} val={v.end} />
                    </>
                  )}
                  <Row k="Letter date" val={v.dateOfIssue} />
                  <Row k="Reference" val="Assigned when sent" />
                  <Row k={byEmployee ? 'Sent for signature to' : 'Signed copy goes to'} val={v.sendTo} />
                  <p className="text-[11px] text-dark-500 pt-1">Something wrong? Correct it on the employee record and reopen this — the letter cannot be edited here.</p>
                </div>

                {!byEmployee && <div>
                  <label className="text-xs font-medium text-dark-300 mb-1 block" htmlFor="exit-signatory">Signs for the company</label>
                  <select id="exit-signatory" value={signatoryEmail} onChange={(e) => setSignatoryEmail(e.target.value)} className="w-full px-3 py-2 bg-dark-800 border border-dark-700 rounded-lg text-sm text-white">
                    {(data.signatories || []).map((s) => <option key={s.email} value={s.email}>{s.name} — {s.designation}</option>)}
                  </select>
                  <p className="text-[11px] text-dark-500 mt-1">
                    {data.sealWillPrint ? 'The company seal will be stamped with the signature.' : data.hasSeal ? 'No seal: the company seal is stamped only when a Director signs.' : 'No company seal is uploaded (Settings > Companies), so the letter will carry the signature only.'}
                  </p>
                </div>}

                {type !== 'increment' && !byEmployee && <div>
                  <div className="text-xs font-medium text-dark-300 mb-1">Performance line</div>
                  <div className="space-y-1.5">
                    {PERF.map((o) => (
                      <label key={o.v} className={`flex items-start gap-2 px-3 py-2 rounded-lg border cursor-pointer ${performance === o.v ? 'border-blue-500/50 bg-blue-500/10' : 'border-dark-700 bg-dark-800/30'}`}>
                        <input type="radio" name="exit-perf" className="mt-1" checked={performance === o.v} onChange={() => setPerformance(o.v)} />
                        <span><span className="block text-sm text-white">{o.label}</span><span className="block text-[11px] text-dark-400">{o.hint}</span></span>
                      </label>
                    ))}
                  </div>
                </div>}

                {issued && (
                  <div>
                    <label className="text-xs font-medium text-dark-300 mb-1 block" htmlFor="exit-reason">Reason for issuing again</label>
                    <input id="exit-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Designation corrected on the record" className="w-full px-3 py-2 bg-dark-800 border border-dark-700 rounded-lg text-sm text-white" />
                  </div>
                )}
              </>
            )}
          </div>

          <div>
            <div className="text-xs font-medium text-dark-300 mb-1 flex items-center gap-2">Preview {loading && data && <Loader2 size={12} className="animate-spin" />}</div>
            {pdfUrl ? (
              <iframe title={`${title} preview`} src={`${pdfUrl}#toolbar=0&navpanes=0&view=FitH`} className="w-full rounded-lg border border-dark-700 bg-white" style={{ height: '62vh' }} />
            ) : (
              <div className="w-full rounded-lg border border-dark-700 bg-dark-800/30 grid place-items-center text-sm text-dark-400" style={{ height: '62vh' }}>
                {data && problems.length ? 'The preview appears once the record is complete.' : 'Building the preview…'}
              </div>
            )}
            <p className="text-[11px] text-dark-500 mt-1">{byEmployee ? `The signature and date are added when the ${who} signs.` : `The signature${data?.sealWillPrint ? ' and seal are' : ' is'} added when the signatory signs.`}</p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 p-4 border-t border-dark-800 sticky bottom-0 bg-dark-900/95 backdrop-blur">
          <button onClick={onClose} disabled={sending} className="px-4 py-2 rounded-lg text-sm text-dark-300 hover:text-white hover:bg-dark-800 disabled:opacity-50">Cancel</button>
          <button onClick={handleSend} disabled={!canSend} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-blue-500 hover:bg-blue-400 text-white disabled:opacity-40 disabled:cursor-not-allowed">
            {sending ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
            {sending ? 'Sending…' : 'Send for signature'}
          </button>
        </div>
      </div>
    </div>
  );
}
