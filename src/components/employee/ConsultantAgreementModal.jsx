// ============================================================================
// ConsultantAgreementModal — re-issue a consultant's agreement from the
// employee page with new terms (2026-12-03):
//   internal consultant → Consultancy Engagement Letter (annual fee)
//   external consultant → Independent Contractor Services Agreement (rate)
// The first one is signed on the hiring application; this is how a fee / rate
// revision is put in writing later. Director signs first, then the consultant.
// Sending changes NOTHING about pay — HR applies the new fee in Payroll (or the
// new rate on the assignment) once the letter is signed.
// ============================================================================
import { useState, useEffect } from 'react';
import { Loader2, FileSignature, X, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import employeeApi from '../../utils/employeeApi';
import signApi from '../../utils/signApi';

const inr = (n) => (n == null || n === '' || !Number.isFinite(Number(n)) ? '' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 }));
const ymd = (d) => { const x = new Date(d); return Number.isNaN(x.getTime()) ? '' : x.toISOString().slice(0, 10); };
const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };

export default function ConsultantAgreementModal({ show, onClose, orgSlug, employee, onSent }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [setup, setSetup] = useState(null);
  const [f, setF] = useState({});
  const [sending, setSending] = useState(false);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));

  useEffect(() => {
    if (!show || !orgSlug || !employee?._id) return undefined;
    let cancelled = false;
    setLoading(true); setError(''); setSetup(null);
    employeeApi.getConsultantAgreementSetup(orgSlug, employee._id).then((s) => {
      if (cancelled) return;
      if (!s?.success) throw new Error(s?.error || 'Could not load the form');
      setSetup(s);
      const c = s.current || {}; const d = s.defaults || {};
      setF({
        // Start from today's terms: HR changes only what is being revised.
        feeAnnual: c.feeAnnual ? String(c.feeAnnual) : '',
        rateAmount: c.rateAmount ? String(c.rateAmount) : '',
        rateUnit: c.rateUnit || 'per_day',
        rateCurrency: 'INR',
        clientName: c.clientName || '',
        projectName: c.projectName || '',
        minPeriodMonths: String(d.minPeriodMonths ?? 6),
        workingHours: '',
        effectiveDate: '',
        designation: s.employee.designation || '',
        workLocation: s.employee.workLocation || '',
        reportingManager: s.kind === 'engagement' ? (s.employee.manager || '') : '',
        noticeDays: String(d.noticeDays ?? ''),
        acceptanceDeadline: plusDays(7),
        templateId: s.templates[0]?._id || '',
        signatoryName: s.signatory?.name || '',
        signatoryDesignation: s.signatory?.designation || 'Director',
        signatoryEmail: s.signatory?.email || '',
        employeeEmail: s.employee.email || s.employee.privateEmail || '',
      });
    }).catch((e) => { if (!cancelled) setError(e?.message || 'Failed to load'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [show, orgSlug, employee?._id]);

  if (!show) return null;
  const eng = setup?.kind === 'engagement';
  const body = (save) => ({
    feeAnnual: f.feeAnnual, rateAmount: f.rateAmount, rateUnit: f.rateUnit, rateCurrency: f.rateCurrency,
    clientName: f.clientName, projectName: f.projectName, minPeriodMonths: f.minPeriodMonths, workingHours: f.workingHours,
    effectiveDate: f.effectiveDate, designation: f.designation, workLocation: f.workLocation, reportingManager: f.reportingManager,
    noticeDays: f.noticeDays, acceptanceDeadline: f.acceptanceDeadline,
    signatoryName: f.signatoryName, signatoryDesignation: f.signatoryDesignation, save,
  });
  const todayYmd = ymd(new Date());
  const missing = setup ? [
    eng ? (!(Number(f.feeAnnual) > 0) && 'annual fee') : (!(Number(f.rateAmount) > 0) && 'rate'),
    !eng && !f.clientName?.trim() && 'client name',
    !f.effectiveDate && 'effective date',
    !f.designation?.trim() && (eng ? 'designation' : 'role'),
    !f.workLocation?.trim() && 'work location',
    f.noticeDays === '' && 'notice period',
    eng && !f.acceptanceDeadline && 'accept-by date',
    !f.signatoryName?.trim() && 'signer name',
    !f.signatoryEmail?.trim() && 'signer email',
    !f.employeeEmail?.trim() && 'consultant email',
  ].filter(Boolean) : [];
  const deadlineBad = eng && !!f.acceptanceDeadline && f.acceptanceDeadline < todayYmd;
  const canSend = !loading && !sending && setup && f.templateId && !missing.length && !deadlineBad;

  const curFee = setup?.current?.feeAnnual;
  const curRate = setup?.current?.rateAmount;
  const changed = eng
    ? (curFee && Number(f.feeAnnual) > 0 && Number(f.feeAnnual) !== Number(curFee))
    : (curRate && Number(f.rateAmount) > 0 && (Number(f.rateAmount) !== Number(curRate) || f.rateUnit !== setup?.current?.rateUnit));

  const send = async () => {
    setError(''); setSending(true);
    try {
      const r = await employeeApi.getConsultantAgreementPrefill(orgSlug, employee._id, body(true));
      if (!r?.success) throw new Error(r?.error || 'Could not build the letter');
      const name = setup.employee.name || employee.fullName || 'Consultant';
      const first = name.split(' ')[0];
      const co = setup.companyName || 'Huemot';
      const when = r.prefill.joining_date || r.prefill.start_date || '';
      const res = await signApi.createRequest(orgSlug, {
        templateId: f.templateId,
        reference: `${setup.label} — ${name} · ${f.designation.trim()}`,
        subject: `${eng ? 'Consultancy Engagement Letter' : 'Contractor Agreement'} — ${name} · ${co}`,
        message: eng
          ? `Hi ${first},<br><br>Please review and sign your updated Consultancy Engagement Letter with ${co}. It sets out the terms of your engagement, including the professional fee, with effect from ${when}. Reach out to us if anything needs correcting before you sign.`
          : `Hi ${first},<br><br>Please review and sign your updated Independent Contractor Services Agreement with ${co}. It sets out the terms of your engagement, including the fee and the deployment details in Schedule A, with effect from ${when}. Reach out to us if anything needs correcting before you sign.`,
        signers: [
          { name: f.signatoryName.trim(), email: f.signatoryEmail.trim().toLowerCase(), roleName: 'Director' },
          { name, email: f.employeeEmail.trim().toLowerCase(), roleName: 'Candidate' },
        ],
        linkedModel: 'employee',
        linkedId: employee._id,
        linkedSubtype: setup.subtype,
        prefill: r.prefill,
      });
      if (res?.success === false) throw new Error(res.error || 'Send failed');
      onSent?.(`${setup.label} sent for signature`);
      onClose?.();
    } catch (e) { setError(e?.message || 'Failed to send'); }
    finally { setSending(false); }
  };

  const existing = setup?.existing;
  const outstanding = existing && !['cancelled', 'refused', 'expired'].includes(existing.state);
  const L = ({ children, req }) => <label className="text-xs font-medium text-dark-300 mb-1 block">{children}{req && <span className="text-red-400"> *</span>}</label>;
  const inputCls = 'w-full px-3 py-2 bg-dark-800 border border-dark-700 rounded-lg text-sm text-white';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => { if (!sending) onClose?.(); }}>
      <div className="bg-dark-900 border border-dark-700 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between p-5 border-b border-dark-800 sticky top-0 bg-dark-900/95 backdrop-blur z-10">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-blue-500/10 text-blue-300 border border-blue-500/20"><FileSignature size={18} /></div>
            <div>
              <h2 className="text-lg font-semibold text-white">{eng ? 'Send engagement letter' : setup ? 'Send contractor agreement' : 'Send agreement'}</h2>
              <p className="text-xs text-dark-400 mt-0.5">
                {eng
                  ? 'Re-issue the Consultancy Engagement Letter with new terms, for example a fee revision. Director signs first, then the consultant.'
                  : 'Re-issue the Independent Contractor Services Agreement with new terms, for example a rate revision. Director signs first, then the consultant.'}
              </p>
            </div>
          </div>
          <button onClick={() => { if (!sending) onClose?.(); }} className="p-1 rounded-md text-dark-400 hover:text-white hover:bg-dark-800" aria-label="Close"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-4">
          {loading && <div className="flex items-center gap-2 text-sm text-dark-400"><Loader2 size={14} className="animate-spin" /> Loading…</div>}
          {error && <div className="flex items-start gap-2 text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-3"><AlertTriangle size={16} className="mt-0.5 shrink-0" /><div>{error}</div></div>}

          {!loading && setup && (
            <>
              <div className="flex items-start gap-2 text-sm text-blue-200 bg-blue-500/10 border border-blue-500/30 rounded-lg p-3">
                <Info size={16} className="mt-0.5 shrink-0" />
                <div>
                  This only sends the letter for signature. It does not change pay.
                  {eng ? ' After it is signed, update the fee in Payroll from the effective date.' : ' After it is signed, revise the rate on the consultant’s project assignment from the effective date.'}
                </div>
              </div>
              {outstanding && (
                <div className="flex items-start gap-2 text-sm text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                  <div>{setup.label} {existing.refNo ? <span className="font-mono">{existing.refNo} </span> : null}was already sent from this page on {new Date(existing.sentAt).toLocaleDateString('en-GB')} ({existing.state}). Sending again issues a new document.</div>
                </div>
              )}
              {setup.templates.length === 0 && (
                <div className="text-sm text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                  {eng ? 'No active Sign template named “Consultancy Engagement Letter” was found for this company.' : 'No active Sign template for the Independent Contractor Services Agreement was found for this company.'}
                </div>
              )}
              {setup.templates.length > 1 && (
                <div>
                  <L>Sign template</L>
                  <select value={f.templateId} onChange={set('templateId')} className={inputCls}>
                    {setup.templates.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
                  </select>
                </div>
              )}
              {!eng && !setup.current.hasActiveAssignment && (
                <div className="flex items-start gap-2 text-sm text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                  <div>This consultant has no active project assignment, so the client and rate could not be filled in. Type them below.</div>
                </div>
              )}

              {eng ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <L req>New annual fee (INR)</L>
                    <input type="number" min="0" value={f.feeAnnual} onChange={set('feeAnnual')} className={inputCls} />
                    <div className="text-[11px] text-dark-400 mt-1">
                      {Number(f.feeAnnual) > 0 ? `INR ${inr(Math.round(Number(f.feeAnnual) / 12))} a month` : ' '}
                      {curFee ? ` · today INR ${inr(curFee)} a year` : ''}
                    </div>
                  </div>
                  <div>
                    <L req>Effective from</L>
                    <input type="date" value={f.effectiveDate} onChange={set('effectiveDate')} className={inputCls} />
                    <div className="text-[11px] text-dark-400 mt-1">Printed as the start date; the {setup.defaults.termMonths}-month term runs from it.</div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <L req>New rate</L>
                      <input type="number" min="0" value={f.rateAmount} onChange={set('rateAmount')} className={inputCls} />
                      <div className="text-[11px] text-dark-400 mt-1">{curRate ? `today ${inr(curRate)} ${setup.current.rateUnit === 'per_hour' ? 'an hour' : 'a day'}` : setup.current.monthlyRate ? `today ${inr(setup.current.monthlyRate)} a month; the agreement needs a day or hour rate` : ' '}</div>
                    </div>
                    <div>
                      <L req>Per</L>
                      <select value={f.rateUnit} onChange={set('rateUnit')} className={inputCls}>
                        <option value="per_day">Day</option>
                        <option value="per_hour">Hour</option>
                      </select>
                    </div>
                    <div>
                      <L req>Currency</L>
                      <input value={f.rateCurrency} onChange={(e) => setF((p) => ({ ...p, rateCurrency: e.target.value.toUpperCase().slice(0, 3) }))} className={inputCls} />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div><L req>Client</L><input value={f.clientName} onChange={set('clientName')} className={inputCls} /></div>
                    <div><L>Project</L><input value={f.projectName} onChange={set('projectName')} className={inputCls} /></div>
                    <div>
                      <L req>Effective from</L>
                      <input type="date" value={f.effectiveDate} onChange={set('effectiveDate')} className={inputCls} />
                      <div className="text-[11px] text-dark-400 mt-1">Printed as the agreement and deployment start date.</div>
                    </div>
                    <div>
                      <L req>Minimum period (months)</L>
                      <input type="number" min="0" max="24" value={f.minPeriodMonths} onChange={set('minPeriodMonths')} className={inputCls} />
                      <div className="text-[11px] text-dark-400 mt-1">Counted again from the new start date. Use 0 if no new minimum applies.</div>
                    </div>
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><L req>{eng ? 'Designation' : 'Role'}</L><input value={f.designation} onChange={set('designation')} className={inputCls} /></div>
                <div><L req>Work location</L><input value={f.workLocation} onChange={set('workLocation')} placeholder={eng ? 'e.g. Bhopal' : 'e.g. Remote / client site'} className={inputCls} /></div>
                <div><L>{eng ? 'Reporting manager' : 'Client manager'}</L><input value={f.reportingManager} onChange={set('reportingManager')} className={inputCls} /></div>
                <div><L req>Notice period (days)</L><input type="number" min="0" max="365" value={f.noticeDays} onChange={set('noticeDays')} className={inputCls} /></div>
                {eng && (
                  <div>
                    <L req>Accept by</L>
                    <input type="date" value={f.acceptanceDeadline} onChange={set('acceptanceDeadline')} className={inputCls} />
                    {deadlineBad && <div className="text-[11px] text-red-300 mt-1">Must be today or later.</div>}
                  </div>
                )}
                {!eng && <div><L>Working hours</L><input value={f.workingHours} onChange={set('workingHours')} placeholder="As per the client’s working hours" className={inputCls} /></div>}
              </div>

              <div className="rounded-xl border border-dark-700 bg-dark-800/30 p-3 text-[12px] text-dark-300 space-y-1">
                <div className="text-xs font-medium text-dark-300">Printed from company settings (Letter Defaults)</div>
                {eng
                  ? <div>TDS {setup.defaults.tdsRate}% · term {setup.defaults.termMonths} months · {setup.defaults.sickDays} paid sick days a year · non-solicitation {setup.defaults.nonSolicitMonths} months</div>
                  : <div>TDS {setup.defaults.tdsRate}% · timesheet due {setup.defaults.timesheetDay} · fee paid by {setup.defaults.paymentDay} · leaving early: {setup.defaults.liquidatedDamages} · non-solicitation {setup.defaults.nonSolicitMonths} months. The consultant types their own address and PAN when signing.</div>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div><L req>Signs for the company</L><input value={f.signatoryName} onChange={set('signatoryName')} className={inputCls} /></div>
                <div><L>Designation</L><input value={f.signatoryDesignation} onChange={set('signatoryDesignation')} className={inputCls} /></div>
                <div><L req>Signer email</L><input type="email" value={f.signatoryEmail} onChange={set('signatoryEmail')} className={inputCls} /></div>
              </div>
              <div>
                <L req>Consultant signs at</L>
                <input type="email" value={f.employeeEmail} onChange={set('employeeEmail')} className={inputCls} />
                {setup.employee.privateEmail && setup.employee.privateEmail !== f.employeeEmail && (
                  <button type="button" onClick={() => setF((p) => ({ ...p, employeeEmail: setup.employee.privateEmail }))} className="text-[11px] text-blue-300 hover:text-blue-200 mt-1">Use personal email {setup.employee.privateEmail}</button>
                )}
              </div>
              {missing.length > 0 && <div className="text-[12px] text-dark-400">Still needed: {missing.join(', ')}.</div>}
              {!missing.length && !changed && (eng ? curFee : curRate) ? (
                <div className="text-[12px] text-amber-300">The {eng ? 'fee' : 'rate'} is the same as today. Send only if you mean to re-issue the letter on the same terms.</div>
              ) : null}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 p-4 border-t border-dark-800 sticky bottom-0 bg-dark-900/95 backdrop-blur">
          <button onClick={onClose} disabled={sending} className="px-4 py-2 rounded-lg text-sm text-dark-300 hover:text-white hover:bg-dark-800 disabled:opacity-50">Cancel</button>
          <button onClick={send} disabled={!canSend} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-blue-500 hover:bg-blue-400 text-white disabled:opacity-40 disabled:cursor-not-allowed">
            {sending ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
            {sending ? 'Sending…' : 'Send for signature'}
          </button>
        </div>
      </div>
    </div>
  );
}
