// ============================================================================
// AppointmentLetterModal — send the Full-Time appointment letter from the
// employee page (2026-10-12). Prefill comes from the employee record and its
// current salary (GET …/appointment-letter/prefill); the letter itself is
// rendered per send by the API (template.dynamicAppointment) with one
// Annexure A row per salary component. Director signs first, then the
// employee. The reference number is allocated by the API at send time.
// ============================================================================
import { useState, useEffect } from 'react';
import { Loader2, FileSignature, X, AlertTriangle, CheckCircle2 } from 'lucide-react';
import employeeApi from '../../utils/employeeApi';
import signApi from '../../utils/signApi';


// kind: 'appointment' (Full-Time appointment letter, rendered per send) or
// 'nda' (Employee Confidentiality, IP & Client Protection Agreement, static).
const KINDS = {
  appointment: { title: 'Send appointment letter', sub: 'Rendered from this employee’s record and current salary. Director signs first, then the employee.', templateRe: /appointment\s*letter/i, excludeRe: /intern/i, flag: 'dynamicAppointment', subtype: 'appointment_letter', reference: (n) => `Appointment Letter — ${n}`, subject: (n) => `Appointment Letter — ${n} · Huemot Technology Private Limited`, message: (f) => `Hi ${f},<br><br>Please review and sign your appointment letter. It sets out the terms of your employment with Huemot Technology Private Limited, including Annexure A (compensation breakup). Reach out to HR if anything needs correcting before you sign.`, noTemplate: 'No Sign template named “Appointment Letter” is active.' },
  nda: { title: 'Send confidentiality agreement (NDA)', sub: 'Employee Confidentiality, IP & Client Protection Agreement, prefilled from this employee’s record. Issued in the Director’s name; only the employee signs.', templateRe: /confidentiality|non-disclosure|\bNDA\b/i, excludeRe: /vendor|client|msa/i, flag: 'letterType', subtype: 'nda', reference: (n) => `NDA — ${n}`, subject: (n) => `Confidentiality Agreement — ${n} · Huemot Technology Private Limited`, message: (f) => `Hi ${f},<br><br>Please review and sign the Employee Confidentiality, Intellectual Property & Client Protection Agreement. It records the confidentiality and client-protection obligations that apply during and after your time with Huemot Technology Private Limited. Reach out to HR with any question before you sign.`, noTemplate: 'No Sign template for the Employee NDA is active.' },
  // 2026-12-02: Employment Bond — static Sign template, prefilled; Director signs first, then the employee.
  bond: { title: 'Send employment bond', sub: 'Service commitment letter. You set the period and the amount; the rest is filled from this employee’s record. Director signs first, then the employee.', templateRe: /employment\s*bond/i, excludeRe: /intern/i, subtype: 'employment_bond', reference: (n) => `Employment Bond — ${n}`, subject: (n) => `Employment Bond — ${n} · Huemot Technology Private Limited`, message: (f) => `Hi ${f},<br><br>Please review and sign the Employment Bond letter. It sets out your service commitment with Huemot Technology Private Limited and what applies if you leave before it ends. Reach out to HR with any question before you sign.`, noTemplate: 'No active Sign template named “Employment Bond” was found.', sentMsg: 'Employment bond sent for signature', noun: 'An employment bond' },
};

export default function AppointmentLetterModal({ show, onClose, orgSlug, employee, onSent, kind = 'appointment' }) {
  // 2026-12-02: a client-placed consultant signs the consultant version of the NDA
  // (Sign template letterType CNDA, one per company), not the employee one.
  const isConsultant = kind === 'nda' && employee?.employmentType === 'external_consultant';
  const K = isConsultant ? {
    ...KINDS.nda,
    title: 'Send consultant confidentiality agreement (NDA)',
    sub: 'Consultant Confidentiality, IP & Client Protection Agreement, prefilled from this record. It adds to the Contractor Agreement. Issued in the company’s name; only the consultant signs.',
    subject: (n, co) => `Confidentiality Agreement — ${n} · ${co}`,
    message: (f, co) => `Hi ${f},<br><br>Please review and sign the Consultant Confidentiality, Intellectual Property & Client Protection Agreement. It records the confidentiality and client-protection obligations that apply during and after your engagement with ${co}, and it adds to your Contractor Agreement. Reach out to us with any question before you sign.`,
    noTemplate: 'No active Sign template for the Consultant NDA was found for this company.',
    noun: 'A consultant NDA',
  } : (KINDS[kind] || KINDS.appointment);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [templates, setTemplates] = useState([]);
  const [templateId, setTemplateId] = useState('');
  const [prefillRes, setPrefillRes] = useState(null);
  const [signatoryName, setSignatoryName] = useState('');
  const [signatoryDesignation, setSignatoryDesignation] = useState('');
  const [signatoryEmail, setSignatoryEmail] = useState('');
  const [employeeEmail, setEmployeeEmail] = useState('');
  const [sending, setSending] = useState(false);
  // 2026-12-04: bond period and amount are typed by HR for each employee
  const [bondMonths, setBondMonths] = useState('12');
  const [bondAmount, setBondAmount] = useState('100000');
  const [bondBusy, setBondBusy] = useState(false);
  // 2026-12-19: the commitment can start later than joining (an existing employee signing today). Blank = joining date.
  const [bondStart, setBondStart] = useState('');

  useEffect(() => {
    if (!show || !orgSlug || !employee?._id) return;
    let cancelled = false;
    setLoading(true); setError(''); setPrefillRes(null);
    Promise.all([
      signApi.listTemplates(orgSlug),
      employeeApi.getLetterPrefill(orgSlug, employee._id, kind),
    ]).then(([tplRes, pr]) => {
      if (cancelled) return;
      const lt = (t) => String(t?.letterType || '').toUpperCase();
      const byName = (t) => K.templateRe.test(t?.name || '') && !K.excludeRe.test(t?.name || '');
      const tpls = (tplRes?.templates || []).filter((t) => {
        if (isConsultant) return lt(t) === 'CNDA';
        if (lt(t) === 'CNDA') return false; // the consultant NDA never shows for staff letters
        if (kind === 'bond') return byName(t);
        if (kind === 'nda') return lt(t) === 'NDA' || byName(t);
        return t.dynamicAppointment === true || byName(t);
      });
      setTemplates(tpls);
      setTemplateId(tpls[0] ? String(tpls[0]._id) : '');
      if (!pr?.success) throw new Error(pr?.error || 'Could not build the letter');
      setPrefillRes(pr);
      setSignatoryName(pr.signatory?.name || '');
      setSignatoryDesignation(pr.signatory?.designation || 'Director');
      setSignatoryEmail(pr.signatory?.email || '');
      setEmployeeEmail(pr.employee?.email || pr.employee?.privateEmail || '');
    }).catch((e) => { if (!cancelled) setError(e?.message || 'Failed to load'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [show, orgSlug, employee?._id, kind]);

  // Bond: when HR changes the period or amount, rebuild what the letter will say (end date, words).
  const bondOk = Number.isInteger(Number(bondMonths)) && Number(bondMonths) >= 1 && Number(bondMonths) <= 60 && Number.isInteger(Number(bondAmount)) && Number(bondAmount) > 0;
  useEffect(() => {
    if (!show || kind !== 'bond' || !orgSlug || !employee?._id || !bondOk) return undefined;
    let cancelled = false;
    const t = setTimeout(() => {
      setBondBusy(true);
      employeeApi.getLetterPrefill(orgSlug, employee._id, 'bond', { commitmentMonths: bondMonths, bondAmount, ...(bondStart ? { commitmentStartDate: bondStart } : {}) })
        .then((pr) => { if (!cancelled && pr?.success) setPrefillRes((prev) => (prev ? { ...prev, prefill: pr.prefill, bondTerms: pr.bondTerms } : pr)); })
        .catch(() => {})
        .finally(() => { if (!cancelled) setBondBusy(false); });
    }, 350);
    return () => { cancelled = true; clearTimeout(t); };
  }, [show, kind, orgSlug, employee?._id, bondMonths, bondAmount, bondStart, bondOk]);
  useEffect(() => { if (show && kind === 'bond') { setBondMonths('12'); setBondAmount('100000'); setBondStart(''); } }, [show, kind, employee?._id]);

  if (!show) return null;
  const p = prefillRes?.prefill || {};
  const terms = prefillRes?.terms || {};
  const existing = prefillRes?.existing || (kind === 'bond' ? prefillRes?.employmentBond : kind === 'nda' ? prefillRes?.ndaAgreement : prefillRes?.appointmentLetter);
  const alreadySent = existing && !['cancelled', 'refused', 'expired'].includes(existing.state);
  // a consultant NDA never goes out with a blank address or start date (28 of 55 consultants had no address, 2026-12-02)
  const consultantGaps = isConsultant ? [(!p.employee_address || prefillRes?.addressComplete === false) && 'full residential address (street, city)', !p.joining_date && 'date of joining', !p.designation && 'designation'].filter(Boolean) : [];
  const canSend = !loading && !sending && templateId && prefillRes?.hasSalary && consultantGaps.length === 0 && (kind !== 'bond' || (bondOk && !bondBusy)) && signatoryName.trim() && (kind === 'nda' || signatoryEmail.trim()) && employeeEmail.trim();

  const handleSend = async () => {
    setError('');
    setSending(true);
    try {
      // Re-fetch with the signatory typed here so the printed name/designation match the signer
      const pr = await employeeApi.getLetterPrefill(orgSlug, employee._id, kind, { signatoryName: signatoryName.trim(), signatoryDesignation: signatoryDesignation.trim(), ...(kind === 'bond' ? { commitmentMonths: bondMonths, bondAmount, ...(bondStart ? { commitmentStartDate: bondStart } : {}) } : {}) });
      if (!pr?.success) throw new Error(pr?.error || 'Could not build the letter');
      const name = pr.employee?.name || employee.fullName || employee.name || 'Employee';
      const res = await signApi.createRequest(orgSlug, {
        templateId,
        reference: K.reference(name),
        subject: K.subject(name, pr.companyName || 'Huemot'),
        message: K.message(name.split(' ')[0], pr.companyName || 'Huemot'),
        // 2026-10-13: the NDA is signed by the employee only — the company
        // side is a printed issuance line, so the Director is not a signer.
        signers: kind === 'nda'
          ? [{ name, email: employeeEmail.trim().toLowerCase(), roleName: 'Employee' }]
          : [
            { name: signatoryName.trim(), email: signatoryEmail.trim().toLowerCase(), roleName: 'Director' },
            { name, email: employeeEmail.trim().toLowerCase(), roleName: 'Employee' },
          ],
        linkedModel: 'employee',
        linkedId: employee._id,
        linkedSubtype: K.subtype,
        prefill: pr.prefill,
      });
      if (res?.success === false) throw new Error(res.error || 'Send failed');
      onSent?.(K.sentMsg || (kind === 'nda' ? 'NDA sent for signature' : 'Appointment letter sent for signature'));
      onClose?.();
    } catch (e) {
      setError(e?.message || 'Failed to send');
    } finally { setSending(false); }
  };

  const Row = ({ k, v }) => (<div className="flex justify-between gap-3 text-sm"><span className="text-dark-400">{k}</span><span className="text-dark-100 text-right">{v || '—'}</span></div>);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => { if (!sending) onClose?.(); }}>
      <div className="bg-dark-900 border border-dark-700 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between p-5 border-b border-dark-800 sticky top-0 bg-dark-900/95 backdrop-blur z-10">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-blue-500/10 text-blue-300 border border-blue-500/20"><FileSignature size={18} /></div>
            <div>
              <h2 className="text-lg font-semibold text-white">{K.title}</h2>
              <p className="text-xs text-dark-400 mt-0.5">{K.sub}</p>
            </div>
          </div>
          <button onClick={() => { if (!sending) onClose?.(); }} className="p-1 rounded-md text-dark-400 hover:text-white hover:bg-dark-800"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-4">
          {loading && <div className="flex items-center gap-2 text-sm text-dark-400"><Loader2 size={14} className="animate-spin" /> Building the letter…</div>}
          {error && <div className="flex items-start gap-2 text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-3"><AlertTriangle size={16} className="mt-0.5 shrink-0" /><div>{error}</div></div>}

          {!loading && prefillRes && (
            <>
              {alreadySent && (
                <div className="flex items-start gap-2 text-sm text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                  <div>{K.noun || (kind === 'nda' ? 'An NDA' : 'An appointment letter')} {existing.refNo ? <span className="font-mono">{existing.refNo}</span> : null} was already sent on {new Date(existing.sentAt).toLocaleDateString('en-GB')} ({existing.state}). Sending again issues a new document with a new reference number.</div>
                </div>
              )}
              {consultantGaps.length > 0 && (
                <div className="flex items-start gap-2 text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-3">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                  <div>This record has no {consultantGaps.join(' or ')}. Add it on this page first — the agreement prints it, and it cannot be sent with a blank.</div>
                </div>
              )}
              {kind === 'bond' && !prefillRes.hasSalary && (
                <div className="flex items-start gap-2 text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-3">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                  <div>This employee has no date of joining on the record. Add it first — the commitment period is counted from it.</div>
                </div>
              )}
              {kind === 'appointment' && !prefillRes.hasSalary && (
                <div className="flex items-start gap-2 text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-3">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                  <div>This employee has no salary breakup in Payroll yet. Set the CTC on the employee record first — Annexure A is built from it.</div>
                </div>
              )}
              {templates.length === 0 && (
                <div className="text-sm text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">{K.noTemplate}</div>
              )}
              {templates.length > 1 && (
                <div>
                  <label className="text-xs font-medium text-dark-300 mb-1 block">Sign template</label>
                  <select value={templateId} onChange={(e) => setTemplateId(e.target.value)} className="w-full px-3 py-2 bg-dark-800 border border-dark-700 rounded-lg text-sm text-white">
                    {templates.map((t) => <option key={t._id} value={String(t._id)}>{t.name}</option>)}
                  </select>
                </div>
              )}

              {kind === 'bond' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-dark-300 mb-1 block">Commitment period (months) <span className="text-red-400">*</span></label>
                    <input type="number" min="1" max="60" step="1" value={bondMonths} onChange={(e) => setBondMonths(e.target.value)} className="w-full px-3 py-2 bg-dark-800 border border-dark-700 rounded-lg text-sm text-white" />
                    <div className="text-[11px] text-dark-400 mt-1">1 to 60 months, counted from the start date below.</div>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-dark-300 mb-1 block">Amount if they leave early (INR) <span className="text-red-400">*</span></label>
                    <input type="number" min="1" step="1" value={bondAmount} onChange={(e) => setBondAmount(e.target.value)} className="w-full px-3 py-2 bg-dark-800 border border-dark-700 rounded-lg text-sm text-white" />
                    <div className="text-[11px] text-dark-400 mt-1">Whole rupees. Printed in figures and in words.</div>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-xs font-medium text-dark-300 mb-1 block">Commitment starts on <span className="text-red-400">*</span></label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input type="date" min={prefillRes?.bondTerms?.joiningDate || undefined} value={bondStart || prefillRes?.bondTerms?.commitmentStartDate || ''} onChange={(e) => setBondStart(e.target.value)} className="px-3 py-2 bg-dark-800 border border-dark-700 rounded-lg text-sm text-white" />
                      <button type="button" onClick={() => setBondStart(new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10))} className="px-2.5 py-1.5 text-xs rounded-lg border border-dark-700 text-dark-200 hover:bg-dark-800">Today</button>
                      <button type="button" onClick={() => setBondStart('')} className="px-2.5 py-1.5 text-xs rounded-lg border border-dark-700 text-dark-200 hover:bg-dark-800">Date of joining</button>
                    </div>
                    <div className="text-[11px] text-dark-400 mt-1">Starts at the date of joining. For someone already working with us, pick the date the commitment should count from. It cannot be before the date of joining.</div>
                  </div>
                  {!bondOk && <div className="sm:col-span-2 text-[12px] text-red-300">Enter a whole number of months (1 to 60) and an amount above zero.</div>}
                </div>
              )}
              <div className="rounded-xl border border-dark-700 bg-dark-800/30 p-3 space-y-1.5">
                <div className="text-xs font-medium text-dark-300 mb-1">What the letter will say</div>
                <Row k={isConsultant ? 'Consultant' : 'Employee'} v={p.employee_full_name} />
                <Row k={isConsultant ? 'Engaged as' : 'Designation'} v={p.designation} />
                {kind !== 'bond' && !isConsultant && <Row k="Department" v={p.department} />}
                <Row k={isConsultant ? 'Engagement began' : 'Date of joining'} v={p.joining_date} />
                {kind === 'appointment' && <Row k="Work location" v={p.work_location} />}
                {kind === 'bond' ? (
                  <>
                    <Row k="Commitment period" v={p.commitment_period} />
                    <Row k="Commitment starts" v={p.commitment_start_date} />
                    <Row k="Commitment ends" v={p.commitment_end_date} />
                    <Row k="Amount" v={p.bond_amount ? `INR ${p.bond_amount} (Rupees ${p.bond_amount_words} only)` : ''} />
                    <Row k="Date of issue" v={p.date_of_issue} />
                    <p className="text-[11px] text-dark-500 pt-1">The period is counted from the commitment start date you choose (at first the date of joining; for someone moved to full-time, the full-time start date) and ends the day before the same date that many months later. The rest of the wording is the fixed text of the Sign template.</p>
                  </>
                ) : kind === 'nda' ? (
                  <>
                    <Row k={isConsultant ? 'Consultant ID' : 'Employee ID'} v={p.employee_id} />
                    <Row k="Residential address" v={p.employee_address} />
                    {isConsultant ? <Row k="Company" v={prefillRes.companyName} /> : <Row k="Registered office" v={p.registered_office} />}
                    <Row k="Effective date" v={p.effective_date} />
                    <p className="text-[11px] text-dark-500 pt-1">Address comes from the employee record (permanent address first, else current). Fix it on the Address panel before sending if it is blank or stale.</p>
                  </>
                ) : (
                  <>
                    <Row k="Annual CTC" v={p.ctc_amount ? `INR ${p.ctc_amount}` : ''} />
                    <Row k="Salary structure" v={prefillRes.salaryStructure} />
                    <Row k="Probation" v={`${terms.probationMonths} months`} />
                    <Row k="Notice" v={`${terms.noticeDuringProbationDays} days during probation · ${terms.noticePeriodDays} days after confirmation`} />
                    <Row k="Non-solicitation" v={`${terms.nonSolicitMonths} months after exit`} />
                    <p className="text-[11px] text-dark-500 pt-1">Probation is the company policy (Letter Defaults). Notice comes from the employee record, company default if blank. For someone moved to full-time, the date of joining is the full-time start date.</p>
                  </>
                )}
              </div>

              <div className={`grid grid-cols-1 ${kind === 'nda' ? 'sm:grid-cols-2' : 'sm:grid-cols-3'} gap-2`}>
                <div>
                  <label className="text-xs font-medium text-dark-300 mb-1 block">{kind === 'nda' ? 'Issued by (printed, no signature)' : 'Signs for the company'}</label>
                  <input value={signatoryName} onChange={(e) => setSignatoryName(e.target.value)} placeholder="Name" className="w-full px-3 py-2 bg-dark-800 border border-dark-700 rounded-lg text-sm text-white" />
                </div>
                <div>
                  <label className="text-xs font-medium text-dark-300 mb-1 block">Designation</label>
                  <input value={signatoryDesignation} onChange={(e) => setSignatoryDesignation(e.target.value)} placeholder="Director" className="w-full px-3 py-2 bg-dark-800 border border-dark-700 rounded-lg text-sm text-white" />
                </div>
                {kind !== 'nda' && (
                  <div>
                    <label className="text-xs font-medium text-dark-300 mb-1 block">Signer email</label>
                    <input type="email" value={signatoryEmail} onChange={(e) => setSignatoryEmail(e.target.value)} className="w-full px-3 py-2 bg-dark-800 border border-dark-700 rounded-lg text-sm text-white" />
                  </div>
                )}
              </div>
              <div>
                <label className="text-xs font-medium text-dark-300 mb-1 block">{isConsultant ? 'Consultant signs at' : 'Employee signs at'}</label>
                <input type="email" value={employeeEmail} onChange={(e) => setEmployeeEmail(e.target.value)} className="w-full px-3 py-2 bg-dark-800 border border-dark-700 rounded-lg text-sm text-white" />
                {prefillRes.employee?.privateEmail && prefillRes.employee.privateEmail !== employeeEmail && (
                  <button type="button" onClick={() => setEmployeeEmail(prefillRes.employee.privateEmail)} className="text-[11px] text-blue-300 hover:text-blue-200 mt-1">Use personal email {prefillRes.employee.privateEmail}</button>
                )}
              </div>
            </>
          )}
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
