/**
 * Employee App API utility
 * Uses the main ApiClient for org-scoped employee endpoints.
 */
import api, { authHeaders, getActiveCompanyId, orgSlugForRequest } from './api';
import { API_BASE_URL } from './config';

const employeeApi = {
  // 2026-11-17: separated employee starts again — keeps the old stint in history.
  rejoin(orgSlug, employeeId, body) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/rejoin`, { method: 'POST', body: JSON.stringify(body || {}) });
  },
  // 2026-10-12: Full-Time appointment letter — key→value map for the Sign
  // template, built from the employee record + current salary.
  getAppointmentLetterPrefill(orgSlug, employeeId, params = {}) {
    return employeeApi.getLetterPrefill(orgSlug, employeeId, 'appointment', params);
  },
  // 2026-10-13: batch NDA send. { dryRun:true } returns the plan, { dryRun:false, employeeIds } sends.
  bulkNda(orgSlug, body) {
    return api.request(`/api/org/${orgSlug}/employee/employees/letters/nda/bulk`, { method: 'POST', body: JSON.stringify(body || { dryRun: true }) });
  },
  // 2026-11-29: batch send + tracker for the Dual Employment Policy (full-time staff; the employee signs)
  bulkDualPolicy(orgSlug, body) {
    return api.request(`/api/org/${orgSlug}/employee/employees/letters/dual-policy/bulk`, { method: 'POST', body: JSON.stringify(body || { dryRun: true }) });
  },
  // 2026-11-13: full-time offer for an existing employee (intern/consultant → full-time)
  // 2026-12-03: re-issue a consultant's agreement (engagement letter / contractor agreement) with new terms
  getConsultantAgreementSetup(orgSlug, employeeId) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/consultant-agreement/setup`);
  },
  getConsultantAgreementPrefill(orgSlug, employeeId, body) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/consultant-agreement/prefill`, { method: 'POST', body: JSON.stringify(body || {}) });
  },
  getConversionOfferSetup(orgSlug, employeeId) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/conversion-offer/setup`);
  },
  getConversionOfferPrefill(orgSlug, employeeId, body) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/conversion-offer/prefill`, { method: 'POST', body: JSON.stringify(body || {}) });
  },
  // kind: 'appointment' | 'nda'
  // 2026-11-29: experience / relieving / internship letters, built from the record
  getExitLetterPreview(orgSlug, employeeId, type, params = {}) {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/exit-letter/${type}/preview${qs ? `?${qs}` : ''}`);
  },
  sendExitLetter(orgSlug, employeeId, type, body) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/exit-letter/${type}/send`, { method: 'POST', body: JSON.stringify(body || {}) });
  },
  getLetterPrefill(orgSlug, employeeId, kind, params = {}) {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/letters/${kind}/prefill${qs ? `?${qs}` : ''}`);
  },

  // ── Employees ─────────────────────────────────────────────────────────
  list(orgSlug, params = {}) {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null))
    ).toString();
    return api.request(`/api/org/${orgSlug}/employee/employees${qs ? '?' + qs : ''}`);
  },

  get(orgSlug, id) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${id}`);
  },

  // 2026-11-17: same email in another company of this org (e.g. Inc ATS hire)
  otherCompanyMatch(orgSlug, email) {
    return api.request(`/api/org/${orgSlug}/employee/other-company-match?email=${encodeURIComponent(email)}`);
  },

  create(orgSlug, data) {
    return api.request(`/api/org/${orgSlug}/employee/employees`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Bulk import: rows of { fullName, email, phone?, employeeId?, employmentType?,
  // designation?, joiningDate?, status?, lastWorkingDate?, dateOfBirth? }
  bulkImport(orgSlug, rows) {
    return api.request(`/api/org/${orgSlug}/employee/employees/bulk-import`, {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
  },

  update(orgSlug, id, data) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  remove(orgSlug, id) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${id}`, {
      method: 'DELETE',
    });
  },

  getByEmail(orgSlug, email) {
    return api.request(`/api/org/${orgSlug}/employee/employees/by-email/${encodeURIComponent(email)}`);
  },

  stats(orgSlug) {
    return api.request(`/api/org/${orgSlug}/employee/stats`);
  },

  getDashboard(orgSlug, params = {}) {
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    return api.request(`/api/org/${orgSlug}/employee/dashboard?${qs.toString()}`);
  },

  // ── Departments ───────────────────────────────────────────────────────
  listDepartments(orgSlug) {
    return api.request(`/api/org/${orgSlug}/employee/departments`);
  },

  createDepartment(orgSlug, data) {
    return api.request(`/api/org/${orgSlug}/employee/departments`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateDepartment(orgSlug, id, data) {
    return api.request(`/api/org/${orgSlug}/employee/departments/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  deleteDepartment(orgSlug, id) {
    return api.request(`/api/org/${orgSlug}/employee/departments/${id}`, {
      method: 'DELETE',
    });
  },

  // ── Admin ───────────────────────────────────────────────────────────
  importOdooRates(orgSlug) {
    return api.request(`/api/org/${orgSlug}/employee/admin/import-odoo-rates`, {
      method: 'POST',
    });
  },

  syncAllToTimesheet(orgSlug) {
    return api.request(`/api/org/${orgSlug}/employee/admin/sync-all-to-timesheet`, {
      method: 'POST',
    });
  },

  importOdooManagers(orgSlug) {
    return api.request(`/api/org/${orgSlug}/employee/admin/import-odoo-managers`, {
      method: 'POST',
    });
  },

  cleanupTestData(orgSlug, { clientNames = [], projectNames = [] } = {}) {
    return api.request(`/api/org/${orgSlug}/employee/admin/cleanup-test-data`, {
      method: 'POST',
      body: JSON.stringify({ clientNames, projectNames }),
    });
  },

  // ── Timesheet Options (projects & clients for assignment dropdowns) ──
  getTimesheetOptions(orgSlug) {
    return api.request(`/api/org/${orgSlug}/employee/timesheet-options`);
  },

  // ── Org Chart (lightweight: all active employees with manager refs) ──
  getOrgChart(orgSlug) {
    return api.request(`/api/org/${orgSlug}/employee/org-chart`);
  },

  // ── Manager Options (active employees with portal license) ──
  // Active employees still reporting to this employee (admin).
  getDirectReports(orgSlug, id) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${id}/direct-reports`);
  },

  // Move this employee's active direct reports to a new manager (admin).
  reassignReports(orgSlug, id, newManagerId) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${id}/reassign-reports`, {
      method: 'POST',
      body: JSON.stringify({ newManagerId }),
    });
  },

  getManagerOptions(orgSlug) {
    return api.request(`/api/org/${orgSlug}/employee/manager-options`);
  },

  // ── Letter defaults (2026-10-14): figures the HR letters print by default, per company ──
  getLetterDefaults(orgSlug) {
    return api.request(`/api/org/${orgSlug}/employee/letter-defaults`);
  },
  updateLetterDefaults(orgSlug, data) {
    return api.request(`/api/org/${orgSlug}/employee/letter-defaults`, { method: 'PUT', body: JSON.stringify(data) });
  },

  // ── App Settings ─────────────────────────────────────────────────────
  getAppSettings(orgSlug) {
    return api.request(`/api/org/${orgSlug}/employee/app-settings`);
  },

  updateAppSettings(orgSlug, data) {
    return api.request(`/api/org/${orgSlug}/employee/app-settings`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  // ── Assignment Management ──────────────────────────────────────────────
  deleteAssignment(orgSlug, employeeId, assignmentIdx, force = false) {
    const qs = force ? '?force=true' : '';
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/assignments/${assignmentIdx}${qs}`, {
      method: 'DELETE',
    });
  },

  // ── Assignment Documents ────────────────────────────────────────────────
  async uploadAssignmentDoc(orgSlug, employeeId, assignmentIdx, file) {
    const formData = new FormData();
    formData.append('file', file);
    const url = `${API_BASE_URL}/api/org/${orgSlug}/employee/employees/${employeeId}/assignments/${assignmentIdx}/documents`;
    const token = localStorage.getItem('rivvra_token');
    const res = await fetch(url, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    if (!res.ok) {
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const data = await res.json();
        throw new Error(data.error || 'Upload failed');
      }
      throw new Error(`Upload failed with status ${res.status}`);
    }
    return res.json();
  },

  listAssignmentDocs(orgSlug, employeeId, assignmentIdx) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/assignments/${assignmentIdx}/documents`);
  },

  deleteAssignmentDoc(orgSlug, employeeId, docId) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/documents/${docId}`, {
      method: 'DELETE',
    });
  },

  getAssignmentDocUrl(orgSlug, employeeId, docId) {
    return `${API_BASE_URL}/api/org/${orgSlug}/employee/employees/${employeeId}/documents/${docId}`;
  },

  // ── Employee Documents (bank proof, education certificates, etc.) ──────────
  async uploadEmployeeDoc(orgSlug, employeeId, file, category, subcategory = null, educationIndex = null, employmentIndex = null) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('category', category);
    if (subcategory) formData.append('subcategory', subcategory);
    if (educationIndex !== null && educationIndex !== undefined) formData.append('educationIndex', educationIndex);
    if (employmentIndex !== null && employmentIndex !== undefined) formData.append('employmentIndex', employmentIndex);
    const url = `${API_BASE_URL}/api/org/${orgSlug}/employee/employees/${employeeId}/documents`;
    const token = localStorage.getItem('rivvra_token');
    const companyId = getActiveCompanyId();
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (companyId) headers['X-Company-Id'] = companyId;
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: formData,
    });
    if (!res.ok) {
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) { const data = await res.json(); throw new Error(data.error || 'Upload failed'); }
      throw new Error(`Upload failed with status ${res.status}`);
    }
    return res.json();
  },

  async uploadMyDoc(orgSlug, file, category, subcategory = null, educationIndex = null, employmentIndex = null) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('category', category);
    if (subcategory) formData.append('subcategory', subcategory);
    if (educationIndex !== null && educationIndex !== undefined) formData.append('educationIndex', educationIndex);
    if (employmentIndex !== null && employmentIndex !== undefined) formData.append('employmentIndex', employmentIndex);
    const url = `${API_BASE_URL}/api/org/${orgSlug}/employee/my-documents`;
    const res = await fetch(url, {
      method: 'POST',
      headers: authHeaders(),
      body: formData,
    });
    if (!res.ok) {
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) { const data = await res.json(); throw new Error(data.error || 'Upload failed'); }
      throw new Error(`Upload failed with status ${res.status}`);
    }
    return res.json();
  },

  listEmployeeDocs(orgSlug, employeeId, category = null, educationIndex = null, opts = {}) {
    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (educationIndex !== null && educationIndex !== undefined) params.set('educationIndex', educationIndex);
    if (opts.employmentIndex !== null && opts.employmentIndex !== undefined) params.set('employmentIndex', opts.employmentIndex);
    if (opts.subcategory) params.set('subcategory', opts.subcategory);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/documents${qs}`);
  },

  listMyDocs(orgSlug, category = null, educationIndex = null, opts = {}) {
    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (educationIndex !== null && educationIndex !== undefined) params.set('educationIndex', educationIndex);
    if (opts.employmentIndex !== null && opts.employmentIndex !== undefined) params.set('employmentIndex', opts.employmentIndex);
    if (opts.subcategory) params.set('subcategory', opts.subcategory);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return api.request(`/api/org/${orgSlug}/employee/my-documents${qs}`);
  },

  // 2026-10-15: carry a hire's ATS documents (checklist attachments, signed offer, rate confirmation) onto the record
  importDocsFromAts(orgSlug, employeeId, dryRun = false) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/documents/from-ats${dryRun ? '?dryRun=1' : ''}`, { method: 'POST' });
  },
  atsDocsBackfill(orgSlug, dryRun = false) {
    return api.request(`/api/org/${orgSlug}/employee/documents/ats-backfill${dryRun ? '?dryRun=1' : ''}`, { method: 'POST' });
  },

  getEmployeeDocUrl(orgSlug, employeeId, docId) {
    return `${API_BASE_URL}/api/org/${orgSlug}/employee/employees/${employeeId}/emp-documents/${docId}`;
  },

  deleteEmployeeDoc(orgSlug, employeeId, docId) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/emp-documents/${docId}`, { method: 'DELETE' });
  },

  deleteMyDoc(orgSlug, docId) {
    return api.request(`/api/org/${orgSlug}/employee/my-documents/${docId}`, { method: 'DELETE' });
  },

  getMyDocUrl(orgSlug, docId) {
    return `${API_BASE_URL}/api/org/${orgSlug}/employee/my-documents/${docId}`;
  },

  // ── Release Documents (Form-16, offer/experience/appraisal letters, …) ──────
  listReleaseDocTypes(orgSlug) {
    return api.request(`/api/org/${orgSlug}/employee/release-document-types`);
  },

  async uploadReleaseDoc(orgSlug, employeeId, file, { docType, label, period, notify } = {}) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('docType', docType);
    if (label) formData.append('label', label);
    if (period) formData.append('period', period);
    if (notify === false) formData.append('notify', 'false');
    const url = `${API_BASE_URL}/api/org/${orgSlug}/employee/employees/${employeeId}/release-documents`;
    const token = localStorage.getItem('rivvra_token');
    const companyId = getActiveCompanyId();
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (companyId) headers['X-Company-Id'] = companyId;
    const res = await fetch(url, { method: 'POST', headers, body: formData });
    if (!res.ok) {
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) { const data = await res.json(); throw new Error(data.error || 'Upload failed'); }
      throw new Error(`Upload failed with status ${res.status}`);
    }
    return res.json();
  },

  listEmployeeReleaseDocs(orgSlug, employeeId) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/release-documents`);
  },

  editReleaseDoc(orgSlug, docId, data) {
    return api.request(`/api/org/${orgSlug}/employee/release-documents/${docId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  archiveReleaseDoc(orgSlug, docId) {
    return api.request(`/api/org/${orgSlug}/employee/release-documents/${docId}`, { method: 'DELETE' });
  },

  adminReleaseDocUrl(orgSlug, docId, download = false) {
    return `${API_BASE_URL}/api/org/${orgSlug}/employee/release-documents/${docId}/download${download ? '?download=1' : ''}`;
  },

  listMyReleaseDocs(orgSlug) {
    return api.request(`/api/org/${orgSlug}/employee/my-release-documents`);
  },

  myReleaseDocUrl(orgSlug, docId, download = false) {
    return `${API_BASE_URL}/api/org/${orgSlug}/employee/my-release-documents/${docId}/download${download ? '?download=1' : ''}`;
  },

  // Document Vault — global, identity-scoped (works for fully-archived ex-employees).
  listDocumentVault() {
    return api.request(`/api/me/document-vault`);
  },

  vaultDocUrl(docId, download = false) {
    return `${API_BASE_URL}/api/me/document-vault/${docId}/download${download ? '?download=1' : ''}`;
  },

  // Fetch an auth-protected file as a blob and either save it (download) or
  // return an object URL (preview). The download endpoints require the bearer
  // token + active-company header, so a plain <a href> can't be used.
  async fetchAuthedFile(url) {
    const token = localStorage.getItem('rivvra_token');
    const companyId = getActiveCompanyId();
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (companyId) headers['X-Company-Id'] = companyId;
    // Active workspace. This is the one builder here that serves URLs with no
    // slug in the path (`/api/me/document-vault/…`), so it needs the header;
    // for `/api/org/<slug>/…` URLs orgSlugForRequest reads the slug back out of
    // the URL itself, so path and header can never disagree.
    const orgSlug = orgSlugForRequest(url);
    if (orgSlug) headers['X-Org-Slug'] = orgSlug;
    const res = await fetch(url, { headers });
    if (!res.ok) {
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) { const data = await res.json(); throw new Error(data.error || 'Download failed'); }
      throw new Error(`Download failed with status ${res.status}`);
    }
    return res.blob();
  },

  async saveAuthedFile(url, fileName) {
    const blob = await this.fetchAuthedFile(url);
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = fileName || 'document';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(objectUrl);
  },

  // ── Rate Revision ──────────────────────────────────────────────────────────
  reviseRate(orgSlug, employeeId, assignmentIndex, data) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/assignments/${assignmentIndex}/revise-rate`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  getRateHistory(orgSlug, employeeId) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/rate-history`);
  },

  // ── CTC Management ───────────────────────────────────────────────────────
  setCtc(orgSlug, employeeId, data) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/set-ctc`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  reviseCtc(orgSlug, employeeId, data) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/revise-ctc`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  getSalaryHistory(orgSlug, employeeId) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/salary-history`);
  },

  // ── Employee ↔ User Linking ───────────────────────────────────────────────
  linkUser(orgSlug, employeeId, userId) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/link-user`, {
      method: 'PUT',
      body: JSON.stringify({ userId }),
    });
  },

  unlinkUser(orgSlug, employeeId) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/unlink-user`, {
      method: 'PUT',
    });
  },

  // ── Invite from Employee Page ──────────────────────────────────────────────
  inviteToWorkspace(orgSlug, employeeId, options = {}) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/invite`, {
      method: 'POST',
      body: JSON.stringify(options),
    });
  },

  // ── Send Onboarding Form Link ──────────────────────────────────────────────
  // resend: true = the person already completed the form; email the link
  // anyway (opens the form for updates) without asking them to fill it again.
  sendOnboardingLink(orgSlug, employeeId, { resend = false } = {}) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/send-onboarding-link`, {
      method: 'POST',
      body: JSON.stringify(resend ? { resend: true } : {}),
    });
  },

  // Send a submitted onboarding form back with HR's comments (2026-12-01).
  // The person is asked to fill it again; earlier answers stay filled in.
  requestOnboardingCorrection(orgSlug, employeeId, comments) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/request-onboarding-correction`, {
      method: 'POST',
      body: JSON.stringify({ comments }),
    });
  },

  // Onboarding timeline for HR (2026-11-18): stage, missing details, steps.
  getOnboardingTimeline(orgSlug, employeeId) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/onboarding`);
  },

  // ── Onboarding ─────────────────────────────────────────────────────────────
  checkOnboarding(orgSlug) {
    return api.request(`/api/org/${orgSlug}/employee/onboarding-check`);
  },

  getMyProfile(orgSlug) {
    return api.request(`/api/org/${orgSlug}/employee/my-profile`);
  },

  updateMyProfile(orgSlug, data) {
    return api.request(`/api/org/${orgSlug}/employee/my-profile`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  submitOnboarding(orgSlug, data) {
    return api.request(`/api/org/${orgSlug}/employee/my-profile/onboarding`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  // ── Plan Templates ─────────────────────────────────────────────────────────
  listPlanTemplates(orgSlug, planType, employeeType) {
    const params = [];
    if (planType) params.push(`planType=${planType}`);
    if (employeeType) params.push(`employeeType=${employeeType}`);
    const qs = params.length ? `?${params.join('&')}` : '';
    return api.request(`/api/org/${orgSlug}/employee/plan-templates${qs}`);
  },

  createPlanTemplate(orgSlug, data) {
    return api.request(`/api/org/${orgSlug}/employee/plan-templates`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updatePlanTemplate(orgSlug, id, data) {
    return api.request(`/api/org/${orgSlug}/employee/plan-templates/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  deletePlanTemplate(orgSlug, id) {
    return api.request(`/api/org/${orgSlug}/employee/plan-templates/${id}`, {
      method: 'DELETE',
    });
  },

  // ── Plan Instances ─────────────────────────────────────────────────────────
  launchPlan(orgSlug, employeeId, templateId, taskOverrides = []) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/launch-plan`, {
      method: 'POST',
      body: JSON.stringify({ templateId, taskOverrides }),
    });
  },

  listEmployeePlans(orgSlug, employeeId) {
    return api.request(`/api/org/${orgSlug}/employee/employees/${employeeId}/plans`);
  },

  getPlanInstance(orgSlug, instanceId) {
    return api.request(`/api/org/${orgSlug}/employee/plan-instances/${instanceId}`);
  },

  updatePlanTask(orgSlug, instanceId, taskId, data) {
    return api.request(`/api/org/${orgSlug}/employee/plan-instances/${instanceId}/tasks/${taskId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  getMyTasks(orgSlug, status) {
    const qs = status ? `?status=${status}` : '';
    return api.request(`/api/org/${orgSlug}/employee/my-tasks${qs}`);
  },
};

export default employeeApi;
