import { API_BASE_URL } from './config';

/**
 * Read the active company id from localStorage, but ONLY after CompanyContext
 * has hydrated. The flag is set in src/context/CompanyContext.jsx once the
 * OrgContext has settled and localStorage has been reconciled with the
 * authoritative server-side preference (membership.currentCompanyId).
 *
 * Pre-hydration we deliberately omit the X-Company-Id header — the backend's
 * orgMiddleware then falls back to membership.currentCompanyId, which is the
 * correct authoritative value. This prevents an early page-load fetch from
 * resolving under a stale localStorage value left over from a different
 * company in a previous session/tab.
 *
 * Exported so utility files (contactsApi, employeeApi, payrollApi, etc.)
 * that build their own fetch headers use the same gating logic.
 */
export function getActiveCompanyId() {
  if (typeof window === 'undefined') return null;
  if (!window.__rivvra_company_hydrated) return null;
  try { return localStorage.getItem(companyKey()) || null; }
  catch { return null; }
}

/**
 * The workspace this request belongs to, read straight from the URL.
 *
 * `/org/:slug/` is authoritative: the portal resolves its OrgContext through
 * `GET /api/org/:slug/context`, and this mirrors the same slug onto every
 * request as `X-Org-Slug` so the ~200 API routes that carry no slug in their
 * path (`/api/timesheet/*`, `/api/sequences/*`, `/api/portal/*`, `/api/teams/*`,
 * `/api/lists/*`, `/api/engage/*`, `/api/dashboard`, `/api/me/*`,
 * `/api/org-company/*`) scope to the same workspace instead of the token's
 * defaultOrgId. The API verifies membership on every one of them — the header
 * selects among workspaces you already belong to, it never grants access.
 *
 * Read from `window.location.pathname` rather than React state on purpose: this
 * runs outside the component tree, and the app uses BrowserRouter, so the path
 * is the real path. Returns null off an /org/ route (marketing, auth, /admin/*,
 * the public signing page) — and no header means the API behaves exactly as it
 * did before, which is what keeps the Chrome extension working.
 *
 * Exported so the utility clients that build their own headers (timesheetApi,
 * employeeApi, the settings company pages) use identical logic.
 */
/**
 * Headers for a hand-rolled fetch() (blob downloads, previews, uploads) —
 * the SAME trio api.request() sends: Bearer token, active company, workspace.
 *
 * 2026-10-06: sixteen download/preview sites sent only the token. The API
 * then scoped the lookup to membership.currentCompanyId (the server-side
 * preference), not the company on screen, so an attachment in any OTHER
 * company came back 404 — a .docx résumé in Inc could not be downloaded
 * while the membership still pointed at Pvt Ltd.
 */
export function authHeaders(extra = {}) {
  const headers = { ...extra };
  try {
    const token = localStorage.getItem('rivvra_token');
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch { /* storage blocked */ }
  const companyId = getActiveCompanyId();
  if (companyId) headers['X-Company-Id'] = companyId;
  const orgSlug = getActiveOrgSlug();
  if (orgSlug) headers['X-Org-Slug'] = orgSlug;
  return headers;
}

export function getActiveOrgSlug() {
  if (typeof window === 'undefined') return null;
  const m = window.location.pathname.match(/^\/org\/([^/]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

/**
 * localStorage key for the active company, namespaced per workspace.
 *
 * It used to be one global key. Harmless while a session only ever had one
 * workspace; now that the URL switches workspaces, the un-namespaced key means
 * the company picked in workspace A is offered as the active company in
 * workspace B. The API rejects that (a company must belong to the org), so the
 * request still resolves — but the user's choice silently resets, and the
 * source of the reset is invisible. Keep them separate instead.
 */
function companyKey() {
  const slug = getActiveOrgSlug();
  return slug ? `rivvra_current_company:${slug}` : 'rivvra_current_company';
}

export { companyKey as getActiveCompanyKey };

/**
 * The workspace to declare for a specific request.
 *
 * An endpoint that already names a workspace in its path (`/api/org/<slug>/…`)
 * declares THAT one; everything else falls back to the workspace in the browser
 * URL. The API rejects a request whose path slug and `X-Org-Slug` disagree with
 * a 400, so deriving the header from the path when there is one makes that
 * mismatch structurally impossible rather than merely unlikely — a caller that
 * builds a URL for one workspace can't accidentally label it as another.
 */
export function orgSlugForRequest(pathOrUrl) {
  const m = String(pathOrUrl || '').match(/\/api\/org\/([^/?#]+)/);
  if (m) {
    const slug = decodeURIComponent(m[1]);
    // `/api/org/by-user/me` is not a workspace path — it resolves the caller's
    // default. Declaring "by-user" as a workspace would 404.
    if (slug !== 'by-user') return slug;
  }
  return getActiveOrgSlug();
}

class ApiClient {
  constructor() {
    this.baseUrl = API_BASE_URL;
    this._activeControllers = new Map(); // Track in-flight requests for cancellation
  }

  /**
   * Cancel all in-flight requests (e.g., on page navigation)
   */
  cancelAll() {
    for (const [key, controller] of this._activeControllers) {
      controller.abort();
    }
    this._activeControllers.clear();
  }

  /**
   * Cancel a specific request by its key
   */
  cancel(key) {
    const controller = this._activeControllers.get(key);
    if (controller) {
      controller.abort();
      this._activeControllers.delete(key);
    }
  }

  async request(endpoint, options = {}) {
    const url = `${this.baseUrl}${endpoint}`;
    const requestKey = options._requestKey || endpoint;

    // Cancel previous request with same key (deduplication)
    if (options._requestKey) {
      this.cancel(requestKey);
    }

    const controller = new AbortController();
    this._activeControllers.set(requestKey, controller);

    const config = {
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
      signal: controller.signal,
      ...options,
    };
    // Remove internal options before passing to fetch
    delete config._requestKey;

    // Add auth token if available
    const token = localStorage.getItem('rivvra_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    // Add active company header (multi-company support). Gated on
    // hydration — see getActiveCompanyId() for rationale.
    const companyId = getActiveCompanyId();
    if (companyId) {
      config.headers['X-Company-Id'] = companyId;
    }

    // Add the active workspace. See getActiveOrgSlug() — this is what makes
    // /org/:slug/ authoritative for the API routes that carry no slug in their
    // path. Not gated on hydration: it comes from the URL, which is correct the
    // moment the route renders.
    const orgSlug = orgSlugForRequest(endpoint);
    if (orgSlug) {
      config.headers['X-Org-Slug'] = orgSlug;
    }

    try {
      const response = await fetch(url, config);

      // Check Content-Type before parsing as JSON
      const contentType = response.headers.get('content-type') || '';
      let data;
      if (contentType.includes('application/json')) {
        data = await response.json();
      } else {
        // Non-JSON response — create meaningful error from status
        if (!response.ok) {
          throw new Error(`Request failed with status ${response.status} (${response.statusText || 'Unknown error'})`);
        }
        // Try parsing as JSON anyway (some servers don't set Content-Type correctly)
        const text = await response.text();
        try {
          data = JSON.parse(text);
        } catch {
          throw new Error(`Unexpected response format (status ${response.status})`);
        }
      }

      if (!response.ok) {
        // Carry the full API error envelope onto the thrown Error so callers
        // can read fields like `requiresOffer`, `requiresHire`, `fieldErrors`
        // without losing them at the throw boundary. Without this, only
        // `err.message` survives and the gate-handling logic in
        // AtsApplicationDetail.handleMoveStage falls back to a generic toast.
        const err = new Error(data.error || 'Request failed');
        err.status = response.status;
        if (data && typeof data === 'object') {
          for (const k of Object.keys(data)) {
            if (k !== 'message' && !(k in err)) err[k] = data[k];
          }
        }
        // Expired/invalid session: if we sent a token but the server rejected
        // it as unauthenticated, broadcast a global event so the app can force
        // a clean re-login instead of every call site silently swallowing the
        // 401 (which made pages like "My Contacts" look empty — as if the
        // user's saved data had vanished). Guarded on `token` so genuine
        // not-logged-in / wrong-OTP 401s on the login screen don't loop.
        if (response.status === 401 && token) {
          try {
            window.dispatchEvent(new CustomEvent('rivvra:auth-expired', { detail: { endpoint } }));
          } catch { /* non-browser env */ }
        }

        // 2026-11-23: the workspace was suspended by Rivvra — one clear screen
        // instead of every page failing in its own way.
        if (response.status === 403 && data && data.code === 'ORG_SUSPENDED') {
          try { window.dispatchEvent(new CustomEvent('rivvra:org-suspended', { detail: { error: data.error } })); } catch { /* non-browser env */ }
        }

        // Plan-cap hit: broadcast a global event so a top-level listener can
        // show an "Upgrade to continue" prompt without every call site handling it.
        if (
          response.status === 402 &&
          data &&
          ['RECORDS_LIMIT', 'EMAILS_LIMIT', 'SEATS_EXHAUSTED', 'STORAGE_LIMIT', 'AI_LIMIT'].includes(data.code)
        ) {
          try {
            window.dispatchEvent(
              new CustomEvent('rivvra:plan-limit', {
                detail: { code: data.code, error: data.error, limit: data.limit, used: data.used },
              }),
            );
          } catch { /* non-browser env */ }
        }
        throw err;
      }

      return data;
    } catch (error) {
      if (error.name === 'AbortError') {
        // Request was cancelled — don't treat as real error
        throw error;
      }
      throw error;
    } finally {
      this._activeControllers.delete(requestKey);
    }
  }

  /**
   * Upload a file via multipart/form-data.
   * @param {string} endpoint - API endpoint
   * @param {FormData} formData - FormData object with file and fields
   * @returns {Promise<Object>} parsed JSON response
   */
  async uploadFile(endpoint, formData) {
    const url = `${this.baseUrl}${endpoint}`;
    const headers = {};
    const token = localStorage.getItem('rivvra_token');
    if (token) headers.Authorization = `Bearer ${token}`;
    // CRITICAL: attach the active-company header just like request(). Without it
    // the backend falls back to the persisted membership.currentCompanyId, so an
    // upload made right after a company switch could land in the WRONG company.
    const companyId = getActiveCompanyId();
    if (companyId) headers['X-Company-Id'] = companyId;
    // Same for the workspace — an upload must land in the workspace the URL
    // names, not the token's default.
    const orgSlug = orgSlugForRequest(endpoint);
    if (orgSlug) headers['X-Org-Slug'] = orgSlug;
    // Do NOT set Content-Type — browser sets it with boundary for multipart

    // Bound the request: a stalled server/Cloudinary upload would otherwise leave
    // the UI spinner running forever. 90s comfortably covers a 50 MB upload.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90000);
    let response;
    try {
      response = await fetch(url, { method: 'POST', headers, body: formData, signal: controller.signal });
    } catch (err) {
      if (err.name === 'AbortError') {
        throw new Error('Upload timed out. Please check your connection and try again.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `Upload failed (${response.status})`);
    return data;
  }

  // Auth endpoints
  async sendOtp(email, isSignup = false, inviteToken = undefined, turnstileToken = undefined) {
    const payload = { email, isSignup };
    if (inviteToken) payload.inviteToken = inviteToken;
    if (turnstileToken) payload.turnstileToken = turnstileToken;
    return this.request('/api/auth/send-otp', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async verifyOtp(email, otp) {
    return this.request('/api/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ email, otp }),
    });
  }

  async verifyOtpOnly(email, otp) {
    return this.request('/api/auth/verify-otp-only', {
      method: 'POST',
      body: JSON.stringify({ email, otp }),
    });
  }

  async signupWithPassword(email, otp, name, password, inviteToken = undefined) {
    const payload = { email, otp, name, password };
    if (inviteToken) payload.inviteToken = inviteToken;
    return this.request('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async loginWithPassword(email, password) {
    return this.request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  }

  async googleAuth(userData) {
    return this.request('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify(userData),
    });
  }

  // List every org the authenticated user belongs to (universal login picker)
  async getMyOrgs() {
    return this.request('/api/auth/my-orgs');
  }

  // User endpoints
  async getProfile() {
    return this.request('/api/user/profile');
  }

  async getFeatures() {
    return this.request('/api/user/features');
  }

  async updateProfile(data) {
    return this.request('/api/user/profile', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async uploadProfilePhoto(file) {
    const formData = new FormData();
    formData.append('photo', file);
    const token = localStorage.getItem('rivvra_token');
    const companyId = getActiveCompanyId();
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (companyId) headers['X-Company-Id'] = companyId;
    const response = await fetch(`${this.baseUrl}/api/user/profile/photo`, {
      method: 'POST',
      body: formData,
      headers,
    });
    return response.json();
  }

  async deleteProfilePhoto() {
    return this.request('/api/user/profile/photo', { method: 'DELETE' });
  }

  async updateOnboarding(data) {
    return this.request('/api/user/onboarding', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async saveOnboarding(data) {
    return this.updateOnboarding(data);
  }

  // Company endpoints
  async searchCompanies(query) {
    return this.request(`/api/companies/search?q=${encodeURIComponent(query)}`);
  }

  async createOrUpdateCompany(data) {
    return this.request('/api/companies', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getCompany(id) {
    return this.request(`/api/companies/${id}`);
  }

  // Leads endpoints
  async createLead(data) {
    return this.request('/api/portal/leads/create', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // Bulk import: rows of { name, company, profileType?, email?, phone?, title?, location?, linkedinUrl? }
  async bulkImportLeads(rows) {
    return this.request('/api/portal/leads/bulk-import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
  }

  // `_requestKey` (optional): list pages pass a stable key so a newer page /
  // filter request aborts the older one. Without it, two quick page clicks
  // raced and whichever response landed LAST painted the table — page 2
  // could show page 1's rows (Kanishk, 2026-09-09). Same pattern as the
  // ATS / CRM / Contacts lists.
  async getLeads({ page = 1, limit = 50, search, profileType, outreachStatus, listName, createdFrom, createdTo, statusFrom, statusTo, tz, _requestKey } = {}) {
    const params = new URLSearchParams({ page, limit });
    if (search) params.set('search', search);
    if (profileType && profileType !== 'all') params.set('profileType', profileType);
    if (outreachStatus && outreachStatus !== 'all') params.set('outreachStatus', outreachStatus);
    if (listName) params.set('listName', listName);
    // 2026-11-25: dashboard "Scraped" deep link — created between two days.
    if (createdFrom) params.set('createdFrom', createdFrom);
    if (createdTo) params.set('createdTo', createdTo);
    // 2026-11-27: Status Breakdown deep link — status set between two days.
    if (statusFrom) params.set('statusFrom', statusFrom);
    if (statusTo) params.set('statusTo', statusTo);
    if (tz && (createdFrom || createdTo || statusFrom || statusTo)) params.set('tz', tz);
    return this.request(`/api/portal/leads?${params.toString()}`, _requestKey ? { _requestKey } : {});
  }

  async searchAllLeads({ search, location, title, profileType, company, emailStatus, listName, page = 1, limit = 25, sort = 'createdAt', sortDir = 'desc' } = {}) {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (location) params.set('location', location);
    if (title) params.set('title', title);
    if (profileType) params.set('profileType', profileType);
    if (company) params.set('company', company);
    if (emailStatus) params.set('emailStatus', emailStatus);
    if (listName) params.set('listName', listName);
    params.set('page', page.toString());
    params.set('limit', limit.toString());
    params.set('sort', sort);
    params.set('sortDir', sortDir);
    return this.request(`/api/portal/leads/search?${params.toString()}`);
  }

  async getLead(id) {
    return this.request(`/api/portal/leads/${id}`);
  }

  async saveLead(data) {
    return this.request('/api/portal/leads/save', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async deleteLead(id) {
    return this.request(`/api/portal/leads/${id}`, {
      method: 'DELETE',
    });
  }

  async updateLead(id, data) {
    return this.request(`/api/portal/leads/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async updateLeadNotes(id, notes) {
    return this.request(`/api/portal/leads/${id}/notes`, {
      method: 'PUT',
      body: JSON.stringify({ notes }),
    });
  }

  // One note operation, applied server-side to the notes as stored — so a
  // note the Chrome extension wrote meanwhile is not overwritten.
  async addLeadNote(id, text) {
    return this.request(`/api/portal/leads/${id}/notes`, {
      method: 'PUT',
      body: JSON.stringify({ op: 'add', text }),
    });
  }

  async removeLeadNote(id, note, index) {
    return this.request(`/api/portal/leads/${id}/notes`, {
      method: 'PUT',
      body: JSON.stringify({ op: 'remove', index, text: note?.text, date: note?.date }),
    });
  }

  async bulkDeleteLeads(ids) {
    return this.request('/api/portal/leads/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
  }

  // Lists endpoints
  async getLists() {
    return this.request('/api/lists');
  }

  async createList(name) {
    return this.request('/api/lists', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  }

  async deleteList(listId) {
    return this.request(`/api/lists/${listId}`, {
      method: 'DELETE',
    });
  }

  async getListLeads(listName, { page = 1, limit = 10, search, profileType, outreachStatus, deal, _requestKey } = {}) {
    const params = new URLSearchParams({ page, limit });
    if (search) params.set('search', search);
    if (profileType && profileType !== 'all') params.set('profileType', profileType);
    if (outreachStatus && outreachStatus !== 'all') params.set('outreachStatus', outreachStatus);
    if (deal && deal !== 'all') params.set('deal', deal);
    return this.request(`/api/lists/${encodeURIComponent(listName)}/leads?${params.toString()}`, _requestKey ? { _requestKey } : {});
  }

  async updateLeadLists(id, lists) {
    return this.request(`/api/portal/leads/${id}/lists`, {
      method: 'PUT',
      body: JSON.stringify({ lists }),
    });
  }

  async removeLeadFromList(leadId, listName) {
    return this.request(`/api/portal/leads/${leadId}/lists/${encodeURIComponent(listName)}`, {
      method: 'DELETE',
    });
  }

  // Sequence endpoints
  async getSequences() {
    return this.request('/api/sequences');
  }

  async getSequence(id) {
    return this.request(`/api/sequences/${id}`);
  }

  async createSequence(data) {
    return this.request('/api/sequences', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateSequence(id, data) {
    return this.request(`/api/sequences/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteSequence(id) {
    return this.request(`/api/sequences/${id}`, {
      method: 'DELETE',
    });
  }

  // Clears the enrolment gate on a lead whose scraped company name is not a
  // company. Pass companyName to correct it, or omit it to accept as-is for a
  // real company the detector cannot recognise.
  async confirmLeadCompany(leadId, companyName) {
    return this.request(`/api/portal/leads/${leadId}/confirm-company`, {
      method: 'POST',
      body: JSON.stringify(companyName === undefined ? {} : { companyName }),
    });
  }

  async enrollInSequence(sequenceId, leadIds) {
    return this.request(`/api/sequences/${sequenceId}/enroll`, {
      method: 'POST',
      body: JSON.stringify({ leadIds }),
    });
  }

  async pauseSequence(id) {
    return this.request(`/api/sequences/${id}/pause`, {
      method: 'POST',
    });
  }

  async resumeSequence(id) {
    return this.request(`/api/sequences/${id}/resume`, {
      method: 'POST',
    });
  }

  async getSequenceEnrollments(id, page = 1, limit = 50, { status, search, owner, dateFrom, dateTo } = {}) {
    let url = `/api/sequences/${id}/enrollments?page=${page}&limit=${limit}`;
    if (status && status !== 'all') url += `&status=${status}`;
    if (search) url += `&search=${encodeURIComponent(search)}`;
    if (owner && owner !== 'all') url += `&owner=${encodeURIComponent(owner)}`;
    if (dateFrom) url += `&dateFrom=${encodeURIComponent(dateFrom)}`;
    if (dateTo) url += `&dateTo=${encodeURIComponent(dateTo)}`;
    return this.request(url);
  }

  async duplicateSequence(id) {
    return this.request(`/api/sequences/${id}/duplicate`, {
      method: 'POST',
    });
  }

  async shareSequence(id) {
    return this.request(`/api/sequences/${id}/share`, {
      method: 'POST',
    });
  }

  async removeEnrollment(sequenceId, enrollmentId) {
    return this.request(`/api/sequences/${sequenceId}/enrollments/${enrollmentId}`, {
      method: 'DELETE',
    });
  }

  async markEnrollmentReplied(sequenceId, enrollmentId, replyType = 'interested') {
    return this.request(`/api/sequences/${sequenceId}/enrollments/${enrollmentId}/mark-replied`, {
      method: 'POST',
      body: JSON.stringify({ replyType }),
    });
  }

  // Tags management
  async updateLeadTags(leadId, tags) {
    return this.request(`/api/portal/leads/${leadId}/tags`, {
      method: 'PUT',
      body: JSON.stringify({ tags }),
    });
  }

  async getLeadReply(leadId) {
    return this.request(`/api/portal/leads/${leadId}/reply`);
  }

  // Account management
  async deleteAccount() {
    return this.request('/api/user/delete-account', {
      method: 'DELETE',
    });
  }

  // Gmail OAuth
  async getGmailOAuthUrl() {
    return this.request('/api/engage/oauth-url');
  }

  async connectGmail(code) {
    return this.request('/api/engage/connect-gmail', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  }

  async disconnectGmail() {
    return this.request('/api/engage/disconnect-gmail', {
      method: 'POST',
    });
  }

  async getGmailStatus() {
    return this.request('/api/engage/gmail-status');
  }

  // Engage Settings
  async getEngageSettings() {
    return this.request('/api/engage/settings');
  }

  async updateEngageSettings(settings) {
    return this.request('/api/engage/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
  }

  // Engage Stats
  async getEmailsSentToday() {
    return this.request('/api/engage/emails-sent-today');
  }

  // Sequence Email Log
  async getSequenceEmailLog(sequenceId, page = 1, limit = 50) {
    return this.request(`/api/sequences/${sequenceId}/email-log?page=${page}&limit=${limit}`);
  }

  // Exact templates of past sends + names of sequences a contact came from (2026-11-12)
  async getSequenceHistoryContext(sequenceId, versionIds = [], sequenceIds = []) {
    const q = new URLSearchParams({ versions: versionIds.join(','), sequences: sequenceIds.join(',') });
    return this.request(`/api/sequences/${sequenceId}/history-context?${q}`);
  }

  // Lightweight poll for sequence updates (stats + latest activity timestamp)
  async pollSequence(sequenceId) {
    return this.request(`/api/sequences/${sequenceId}/poll`);
  }

  // Attachment management
  async uploadAttachment(sequenceId, stepIndex, file) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('stepIndex', stepIndex);
    const url = `${this.baseUrl}/api/sequences/${sequenceId}/attachments`;
    const token = localStorage.getItem('rivvra_token');
    const res = await fetch(url, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    if (!res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await res.json();
        throw new Error(data.error || 'Upload failed');
      }
      throw new Error(`Upload failed with status ${res.status}`);
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error('Upload failed: unexpected response format');
    }
    const data = await res.json();
    return data;
  }

  async deleteAttachment(sequenceId, attachmentId) {
    return this.request(`/api/sequences/${sequenceId}/attachments/${attachmentId}`, { method: 'DELETE' });
  }

  async getStepAttachments(sequenceId, stepIndex) {
    return this.request(`/api/sequences/${sequenceId}/steps/${stepIndex}/attachments`);
  }

  // Sequence Schedule
  async updateSequenceSchedule(sequenceId, schedule) {
    return this.request(`/api/sequences/${sequenceId}/schedule`, {
      method: 'PUT',
      body: JSON.stringify({ schedule }),
    });
  }

  // Pause/Resume enrollment
  async pauseEnrollment(sequenceId, enrollmentId) {
    return this.request(`/api/sequences/${sequenceId}/enrollments/${enrollmentId}/pause`, {
      method: 'POST',
    });
  }

  // Toggle step enabled/disabled
  async toggleStep(sequenceId, stepIndex) {
    return this.request(`/api/sequences/${sequenceId}/steps/${stepIndex}/toggle`, {
      method: 'PUT',
    });
  }

  // Update single step (subject/body/days)
  async updateStep(sequenceId, stepIndex, data) {
    return this.request(`/api/sequences/${sequenceId}/steps/${stepIndex}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  // Delete single step
  async deleteStep(sequenceId, stepIndex) {
    return this.request(`/api/sequences/${sequenceId}/steps/${stepIndex}`, {
      method: 'DELETE',
    });
  }

  // Add step to sequence
  async addStep(sequenceId, step) {
    return this.request(`/api/sequences/${sequenceId}/steps`, {
      method: 'POST',
      body: JSON.stringify(step),
    });
  }

  // Bulk enrollment actions
  async bulkPauseEnrollments(sequenceId, enrollmentIds) {
    return this.request(`/api/sequences/${sequenceId}/enrollments/bulk-pause`, {
      method: 'POST',
      body: JSON.stringify({ enrollmentIds }),
    });
  }

  async bulkRemoveEnrollments(sequenceId, enrollmentIds) {
    return this.request(`/api/sequences/${sequenceId}/enrollments/bulk-remove`, {
      method: 'POST',
      body: JSON.stringify({ enrollmentIds }),
    });
  }

  // Export sequence to CSV (secure: token in header, not URL)
  async exportSequenceCsv(sequenceId) {
    const token = localStorage.getItem('rivvra_token');
    const response = await fetch(`${this.baseUrl}/api/sequences/${sequenceId}/export-csv`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!response.ok) {
      // Try to extract error message from JSON response
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await response.json();
        throw new Error(data.error || `Export failed with status ${response.status}`);
      }
      throw new Error(`Export failed with status ${response.status}`);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sequence-export-${sequenceId}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // Reconcile sequence stats
  async reconcileStats(sequenceId) {
    return this.request(`/api/sequences/${sequenceId}/reconcile-stats`, {
      method: 'POST',
    });
  }

  // Send test email
  async sendTestEmail(sequenceId, stepIndex, testEmail) {
    return this.request(`/api/sequences/${sequenceId}/send-test`, {
      method: 'POST',
      body: JSON.stringify({ stepIndex, testEmail }),
    });
  }

  // Update automation rules
  async updateAutomationRules(sequenceId, automationRules) {
    return this.request(`/api/sequences/${sequenceId}/automation-rules`, {
      method: 'PUT',
      body: JSON.stringify({ automationRules }),
    });
  }

  async updateEnteringCriteria(sequenceId, enteringCriteria) {
    return this.request(`/api/sequences/${sequenceId}/entering-criteria`, {
      method: 'PUT',
      body: JSON.stringify({ enteringCriteria }),
    });
  }

  // Suppression list
  async getSuppressions(page = 1, limit = 50, search = '') {
    let url = `/api/engage/suppressions?page=${page}&limit=${limit}`;
    if (search) url += `&search=${encodeURIComponent(search)}`;
    return this.request(url);
  }

  async addSuppression(email, reason = 'manual') {
    return this.request('/api/engage/suppressions', {
      method: 'POST',
      body: JSON.stringify({ email, reason }),
    });
  }

  // "Do not work with" companies (2026-11-20) — owner/org admins block a
  // whole company (email domain) from outreach.
  async getCompanyBlocks() {
    return this.request('/api/outreach/company-blocks');
  }

  async previewCompanyBlock(domainOrEmail) {
    return this.request(`/api/outreach/company-blocks/preview?domain=${encodeURIComponent(domainOrEmail)}`);
  }

  async blockCompany({ domain, reason, companyName }) {
    return this.request('/api/outreach/company-blocks', {
      method: 'POST',
      body: JSON.stringify({ domain, reason, companyName }),
    });
  }

  async unblockCompany(id) {
    return this.request(`/api/outreach/company-blocks/${id}/unblock`, { method: 'POST' });
  }

  async removeSuppression(id) {
    return this.request(`/api/engage/suppressions/${id}`, {
      method: 'DELETE',
    });
  }

  // Setup status (for engage setup guide)
  async getSetupStatus() {
    return this.request('/api/user/setup-status');
  }

  // Ensure default lists exist for user
  async ensureDefaultLists() {
    return this.request('/api/lists/ensure-defaults', {
      method: 'POST',
    });
  }

  // Team management
  async getTeamMembers() {
    return this.request('/api/team/members');
  }

  async updateMemberRole(userId, role) {
    return this.request(`/api/team/members/${userId}/role`, {
      method: 'PUT',
      body: JSON.stringify({ role }),
    });
  }

  async deleteTeamMember(userId) {
    return this.request(`/api/team/members/${userId}`, {
      method: 'DELETE',
    });
  }

  async inviteTeamMember(email, role = 'member') {
    return this.request('/api/team/invite', {
      method: 'POST',
      body: JSON.stringify({ email, role }),
    });
  }

  async getTeamInvites() {
    return this.request('/api/team/invites');
  }

  async cancelTeamInvite(inviteId) {
    return this.request(`/api/team/invites/${inviteId}`, {
      method: 'DELETE',
    });
  }

  async validateInviteToken(token) {
    return this.request('/api/team/invite/validate', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  }

  // Accept invite: { token, name, password } for new user, { token, credential } for Google, { token } for one-click
  async acceptInvite(data) {
    return this.request('/api/team/invite/accept', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // ─── Org Branding & Settings ──────────────────────────────────────────────

  async updateOrg(orgSlug, data) {
    return this.request(`/api/org/${orgSlug}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async uploadOrgLogo(orgSlug, formData) {
    const url = `${this.baseUrl}/api/org/${orgSlug}/logo`;
    const token = localStorage.getItem('rivvra_token');
    const res = await fetch(url, {
      method: 'POST',
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: formData,
    });
    return res.json();
  }

  async deleteOrgLogo(orgSlug) {
    return this.request(`/api/org/${orgSlug}/logo`, { method: 'DELETE' });
  }

  // ─── Org Membership Management ─────────────────────────────────────────────

  async getOrgMembers(orgSlug) {
    return this.request(`/api/org/${orgSlug}/members`);
  }

  async updateOrgMember(orgSlug, userId, data) {
    return this.request(`/api/org/${orgSlug}/members/${userId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async removeOrgMember(orgSlug, userId, reassignTo = null) {
    const options = { method: 'DELETE' };
    if (reassignTo) {
      options.body = JSON.stringify({ reassignTo });
    }
    return this.request(`/api/org/${orgSlug}/members/${userId}`, options);
  }

  async getMemberDataSummary(orgSlug, userId) {
    return this.request(`/api/org/${orgSlug}/members/${userId}/data-summary`);
  }

  // Transfer everything a departing member owns to a colleague. Distinct from
  // removeOrgMember, which also deletes the membership — wrong for a leaver,
  // who keeps read-only alumni access.
  async reassignMemberRecords(orgSlug, userId, reassignTo) {
    return this.request(`/api/org/${orgSlug}/members/${userId}/reassign-records`, {
      method: 'POST',
      body: JSON.stringify({ reassignTo }),
    });
  }

  async inviteOrgMember(orgSlug, data) {
    return this.request(`/api/org/${orgSlug}/invite`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async resendOrgInvite(orgSlug, email, newEmail = null) {
    const payload = { email };
    if (newEmail) payload.newEmail = newEmail;
    return this.request(`/api/org/${orgSlug}/invite/resend`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async cancelOrgInvite(orgSlug, email) {
    return this.request(`/api/org/${orgSlug}/invite/cancel`, {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  async sendWorkspaceLink(orgSlug, userId) {
    return this.request(`/api/org/${orgSlug}/send-workspace-link`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  }

  // ─── Member ↔ Employee Linking ──────────────────────────────────────────────

  async linkMemberEmployee(orgSlug, userId, employeeId) {
    return this.request(`/api/org/${orgSlug}/members/${userId}/link-employee`, {
      method: 'PUT',
      body: JSON.stringify({ employeeId }),
    });
  }

  async unlinkMemberEmployee(orgSlug, userId, employeeId) {
    // Pass employeeId to unlink one specific per-company row. Omit to unlink
    // every linked row for this user (legacy behaviour).
    return this.request(`/api/org/${orgSlug}/members/${userId}/unlink-employee`, {
      method: 'PUT',
      body: JSON.stringify(employeeId ? { employeeId } : {}),
    });
  }

  async getMemberLinkedEmployees(orgSlug, userId) {
    return this.request(`/api/org/${orgSlug}/members/${userId}/linked-employees`);
  }

  // Org invite validation + acceptance (public endpoints for invite flow)
  async validateOrgInvite(token) {
    return this.request('/api/org/invite/validate', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  }

  // Accept org invite: { token, credential } for Google, { token } for one-click, { token, name, password } for new
  async acceptOrgInvite(data) {
    return this.request('/api/org/invite/accept', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // Admin impersonation
  async impersonateUser(targetUserId) {
    return this.request('/api/admin/impersonate', {
      method: 'POST',
      body: JSON.stringify({ targetUserId }),
    });
  }

  // Super-admin cross-org "Login As" (any member of any workspace)
  async superImpersonateUser(orgId, userId) {
    return this.request(`/api/superadmin/workspaces/${orgId}/impersonate/${userId}`, {
      method: 'POST',
    });
  }

  // Sub-Teams CRUD
  async getTeams() {
    return this.request('/api/teams');
  }

  async createTeam(name, leaderId = null, type = 'sales') {
    return this.request('/api/teams', {
      method: 'POST',
      body: JSON.stringify({ name, leaderId, type }),
    });
  }

  async updateTeam(teamId, data) {
    return this.request(`/api/teams/${teamId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteTeam(teamId) {
    return this.request(`/api/teams/${teamId}`, {
      method: 'DELETE',
    });
  }

  async addTeamMembers(teamId, userIds) {
    return this.request(`/api/teams/${teamId}/members`, {
      method: 'POST',
      body: JSON.stringify({ userIds }),
    });
  }

  async removeTeamMember(teamId, userId) {
    return this.request(`/api/teams/${teamId}/members/${userId}`, {
      method: 'DELETE',
    });
  }

  // My Team widget — per-app per-member performance for the caller's team.
  // Returns { success, members: [] } for admins / non-leads (widget hides).
  // 2026-05-18: optional date-range so the widget's "Won/Hired in <range>"
  // column reflects the dashboard's range picker.
  async getCrmMyTeam(slug, params = {}) {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== '')),
    ).toString();
    return this.request(`/api/org/${slug}/crm/my-team${qs ? '?' + qs : ''}`);
  }

  async getAtsMyTeam(slug, params = {}) {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== '')),
    ).toString();
    return this.request(`/api/org/${slug}/ats/my-team${qs ? '?' + qs : ''}`);
  }

  // Team Member Rate Limits (admin only)
  async getMemberRateLimits() {
    return this.request('/api/teams/members/rate-limits');
  }

  async updateMemberRateLimits(userId, limits) {
    return this.request(`/api/teams/member/${userId}/rate-limits`, {
      method: 'PUT',
      body: JSON.stringify(limits),
    });
  }

  // Team Dashboard
  // 2026-11-09: "My Performance" — same payload as getDashboardStats, scoped
  // by the server to the caller's own leads and enrollments.
  async getMyDashboardStats({ dateFrom, dateTo } = {}) {
    const params = new URLSearchParams();
    if (dateFrom) params.append('dateFrom', dateFrom);
    if (dateTo) params.append('dateTo', dateTo);
    try { params.append('tz', Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'); } catch { /* server defaults to IST */ }
    const qs = params.toString();
    return this.request(`/api/dashboard/me${qs ? `?${qs}` : ''}`);
  }

  // 2026-11-09: rebuilt Outreach Home — the signed-in rep's day.
  async getHomeStats() {
    let tz = 'Asia/Kolkata';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch { /* default */ }
    return this.request(`/api/dashboard/home?tz=${encodeURIComponent(tz)}`);
  }

  async getDashboardStats({ dateFrom, dateTo } = {}) {
    const params = new URLSearchParams();
    if (dateFrom) params.append('dateFrom', dateFrom);
    if (dateTo) params.append('dateTo', dateTo);
    // 2026-11-09: the viewer's time zone, so "Today" means today in IST (the
    // server used to cut days in UTC).
    try { params.append('tz', Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'); } catch { /* server defaults to IST */ }
    const qs = params.toString();
    return this.request(`/api/dashboard/team${qs ? `?${qs}` : ''}`);
  }

  // Rename default list (admin only)
  async renameDefaultList(listId, newName) {
    return this.request(`/api/lists/${listId}/rename`, {
      method: 'PUT',
      body: JSON.stringify({ name: newName }),
    });
  }

  // Team Lists (admin/team_lead only)
  async getTeamLists() {
    return this.request('/api/lists/team');
  }

  async getTeamListLeads(listName, { page = 1, limit = 10, search, profileType, outreachStatus, owner, deal } = {}) {
    const params = new URLSearchParams({ page, limit });
    if (search) params.set('search', search);
    if (profileType && profileType !== 'all') params.set('profileType', profileType);
    if (outreachStatus && outreachStatus !== 'all') params.set('outreachStatus', outreachStatus);
    if (deal && deal !== 'all') params.set('deal', deal);
    if (owner && owner !== 'all') params.set('owner', owner);
    return this.request(`/api/lists/team/${encodeURIComponent(listName)}/leads?${params.toString()}`);
  }

  // Team Leads (admin/team_lead only)
  async getTeamLeads({ page = 1, limit = 50, search, owner, profileType, outreachStatus, listName, createdFrom, createdTo, statusFrom, statusTo, tz, _requestKey } = {}) {
    const params = new URLSearchParams({ page, limit });
    if (search) params.set('search', search);
    if (owner && owner !== 'all') params.set('owner', owner);
    if (profileType && profileType !== 'all') params.set('profileType', profileType);
    if (outreachStatus && outreachStatus !== 'all') params.set('outreachStatus', outreachStatus);
    if (listName) params.set('listName', listName);
    // 2026-11-25: dashboard "Scraped" deep link — created between two days.
    if (createdFrom) params.set('createdFrom', createdFrom);
    if (createdTo) params.set('createdTo', createdTo);
    // 2026-11-27: Status Breakdown deep link — status set between two days.
    if (statusFrom) params.set('statusFrom', statusFrom);
    if (statusTo) params.set('statusTo', statusTo);
    if (tz && (createdFrom || createdTo || statusFrom || statusTo)) params.set('tz', tz);
    return this.request(`/api/portal/leads/team?${params.toString()}`, _requestKey ? { _requestKey } : {});
  }

  async assignLeadOwner(leadId, newOwnerId) {
    return this.request(`/api/portal/leads/${leadId}/assign`, {
      method: 'PUT',
      body: JSON.stringify({ newOwnerId }),
    });
  }

  async archiveLead(leadId) {
    return this.request(`/api/portal/leads/${leadId}/archive`, { method: 'PATCH' });
  }

  async unarchiveLead(leadId) {
    return this.request(`/api/portal/leads/${leadId}/unarchive`, { method: 'PATCH' });
  }

  // ─── Public Org Info ────────────────────────────────────────────────────────

  async getOrgPublicInfo(slug) {
    return this.request(`/api/org/${slug}/public-info`);
  }

  // ─── Billing ──────────────────────────────────────────────────────────────

  async getOrgUsage(orgSlug) {
    return this.request(`/api/org/${orgSlug}/usage`);
  }

  async removeSampleData(orgSlug) {
    return this.request(`/api/org/${orgSlug}/sample-data`, { method: 'DELETE' });
  }

  // upgradeOrg removed — the no-payment /upgrade endpoint is gone; paid plans
  // go through the Stripe methods below.

  // ─── Stripe ─────────────────────────────────────────────────────────────

  async createCheckoutSession(orgSlug, data) {
    return this.request(`/api/org/${orgSlug}/stripe/create-checkout`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async createBillingPortalSession(orgSlug) {
    return this.request(`/api/org/${orgSlug}/stripe/billing-portal`, {
      method: 'POST',
    });
  }

  async getSubscriptionStatus(orgSlug) {
    return this.request(`/api/org/${orgSlug}/stripe/subscription`);
  }

  // ─── Super Admin ──────────────────────────────────────────────────────────

  async getSuperAdminStats() {
    return this.request('/api/superadmin/stats');
  }

  // Platform Health (2026-11-20) — read-only report; refresh re-runs every check.
  async getPlatformHealth(refresh = false) {
    return this.request(`/api/superadmin/health${refresh ? '?refresh=1' : ''}`);
  }

  async getPlatformHealthSummary() {
    return this.request('/api/superadmin/health/summary');
  }

  // New-workspace registration toggle (super-admin)
  async getRegistrationSetting() {
    return this.request('/api/superadmin/registration');
  }

  async setRegistrationSetting(open) {
    return this.request('/api/superadmin/registration', {
      method: 'PUT',
      body: JSON.stringify({ open }),
    });
  }

  // Public: whether self-service signup is open (no auth)
  async getRegistrationStatus() {
    return this.request('/api/auth/registration-status');
  }

  async getSuperAdminWorkspaces(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/api/superadmin/workspaces${qs ? '?' + qs : ''}`);
  }

  async getSuperAdminWorkspace(orgId) {
    return this.request(`/api/superadmin/workspaces/${orgId}`);
  }

  // Workspace lifecycle (2026-11-23): suspend · re-activate · delete.
  async suspendSuperAdminWorkspace(orgId, reason) {
    return this.request(`/api/superadmin/workspaces/${orgId}/suspend`, { method: 'POST', body: JSON.stringify({ reason }) });
  }

  async reactivateSuperAdminWorkspace(orgId) {
    return this.request(`/api/superadmin/workspaces/${orgId}/reactivate`, { method: 'POST' });
  }

  async previewDeleteSuperAdminWorkspace(orgId) {
    return this.request(`/api/superadmin/workspaces/${orgId}/delete-preview`);
  }

  async deleteSuperAdminWorkspace(orgId, confirmSlug) {
    return this.request(`/api/superadmin/workspaces/${orgId}`, { method: 'DELETE', body: JSON.stringify({ confirmSlug }) });
  }

  async updateSuperAdminWorkspace(orgId, data) {
    return this.request(`/api/superadmin/workspaces/${orgId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async getEmailTemplates() {
    return this.request('/api/superadmin/email-templates');
  }

  async getEmailTemplate(key) {
    return this.request(`/api/superadmin/email-templates/${key}`);
  }

  async updateEmailTemplate(key, data) {
    return this.request(`/api/superadmin/email-templates/${key}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  // `draft` = { subject, htmlBody } being edited, so the preview shows unsaved changes.
  async resetEmailTemplate(key) {
    return this.request(`/api/superadmin/email-templates/${key}/reset`, { method: 'POST' });
  }

  async previewEmailTemplate(key, sampleData, draft = {}) {
    return this.request(`/api/superadmin/email-templates/${key}/preview`, {
      method: 'POST',
      body: JSON.stringify({ sampleData, ...draft }),
    });
  }

  // ── Workspace Recovery ──
  async findWorkspace(email) {
    return this.request('/api/auth/find-workspace', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  async checkDomain(email) {
    return this.request(`/api/auth/check-domain?email=${encodeURIComponent(email)}`);
  }

  async resendWelcomeEmail() {
    return this.request('/api/user/resend-welcome', {
      method: 'POST',
    });
  }

  // ─── Auth Settings & Password Management ────────────────────────────────────

  // Support — in-app (signed in) and public (marketing site) requests → support@rivvra.com
  async sendSupportRequest(orgSlug, data) {
    return this.request(`/api/org/${orgSlug}/support`, { method: 'POST', body: JSON.stringify(data) });
  }
  async sendPublicSupportRequest(data) {
    return this.request('/api/public/support', { method: 'POST', body: JSON.stringify(data) });
  }

  // Email identity — custom sending domain + Powered-by footer (Settings → General)
  async getEmailDomain(orgSlug) {
    return this.request(`/api/org/${orgSlug}/email-domain`);
  }
  async createEmailDomain(orgSlug, domain) {
    return this.request(`/api/org/${orgSlug}/email-domain`, { method: 'POST', body: JSON.stringify({ domain }) });
  }
  async verifyEmailDomain(orgSlug) {
    return this.request(`/api/org/${orgSlug}/email-domain/verify`, { method: 'POST' });
  }
  async deleteEmailDomain(orgSlug) {
    return this.request(`/api/org/${orgSlug}/email-domain`, { method: 'DELETE' });
  }
  async updateEmailBranding(orgSlug, data) {
    return this.request(`/api/org/${orgSlug}/settings/email-branding`, { method: 'PUT', body: JSON.stringify(data) });
  }

  async updateOrgAuthSettings(orgSlug, data) {
    return this.request(`/api/org/${orgSlug}/settings/auth`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  // ─── Careers (public job board) ─────────────────────────────────────────────
  async getCareersSettings(orgSlug) {
    return this.request(`/api/org/${orgSlug}/settings/careers`);
  }

  async updateCareersSettings(orgSlug, data) {
    return this.request(`/api/org/${orgSlug}/settings/careers`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async sendPasswordReset(orgSlug, userId) {
    return this.request(`/api/org/${orgSlug}/members/${userId}/send-password-reset`, {
      method: 'POST',
    });
  }

  async validateResetToken(token) {
    return this.request(`/api/auth/validate-reset-token?token=${encodeURIComponent(token)}`);
  }

  async setPasswordWithToken(token, newPassword) {
    return this.request('/api/auth/set-password-with-token', {
      method: 'POST',
      body: JSON.stringify({ token, newPassword }),
    });
  }

  async selfSetPassword(newPassword) {
    return this.request('/api/auth/self-set-password', {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    });
  }

  async changePassword(currentPassword, newPassword) {
    return this.request('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  }

  async forgotPassword(email) {
    return this.request('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  async resetPassword(email, otp, newPassword) {
    return this.request('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ email, otp, newPassword }),
    });
  }
}

export const api = new ApiClient();
export default api;