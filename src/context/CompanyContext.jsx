// ============================================================================
// CompanyContext.jsx — Multi-company state provider (like Odoo)
// ============================================================================
//
// Provides:
//   - companies: all companies the user has access to
//   - currentCompany: the currently active company
//   - switchCompany(id): change active company
//   - loading: boolean
//
// Usage:
//   const { currentCompany, switchCompany, companies } = useCompany();
//
// ============================================================================

import { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useOrg } from './OrgContext';
import { usePlatform } from './PlatformContext';
import { useAuth } from './AuthContext';
import api, { getActiveCompanyKey } from '../utils/api';

// ── Companies cache (2026-11-23) ────────────────────────────────────────────
// PlatformLayout waits for the first /companies answer before it renders any
// page (it must: the page is keyed on the company id, and rendering before it
// is known mounted every page twice — see 2026-11-09). That answer takes about
// a second, so EVERY page in EVERY app started its own data a second late:
// measured on the CRM, page data began at 1.6–2.2 s although the frame was up
// at 0.3 s.
//
// Same remedy as OrgContext: remember the last list (per user AND workspace),
// render from it at once, and refresh it in the background. The list changes
// only when an admin adds or renames a company; a stale copy costs at most one
// re-render when the fresh one lands.
const COMPANIES_CACHE_KEY = 'rivvra_companies_cache_v1';
function readCompaniesCache(identity) {
  if (!identity || typeof window === 'undefined') return null;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(COMPANIES_CACHE_KEY) || 'null');
    return parsed?.identity === identity && Array.isArray(parsed.companies) ? parsed.companies : null;
  } catch { return null; }
}
function writeCompaniesCache(identity, companies) {
  if (!identity || typeof window === 'undefined') return;
  try {
    // The API already leaves logo / signature images and e-invoice secrets out of this list.
    window.localStorage.setItem(COMPANIES_CACHE_KEY, JSON.stringify({ identity, companies: companies || [], savedAt: Date.now() }));
  } catch { /* storage full / blocked — the app still works, just without the head start */ }
}

const CompanyContext = createContext(null);

// Parent paths that don't have a route at the bare segment and need a
// canonical list path instead. e.g. `/org/x/contacts` isn't a route; the
// list lives at `/org/x/contacts/list`.
const DETAIL_PARENT_FALLBACKS = {
  '/contacts': '/contacts/list',
  '/employee': '/employee/directory',
  '/employee/edit': '/employee/directory',
  '/outreach/engage/edit-sequence': '/outreach/engage',
};

// Given a pathname, if it ends in an ObjectId-looking detail segment (with an
// optional trailing `/edit`), return the parent list path. Otherwise null.
// Used when switching companies so users don't land on a 404'd detail page
// that belongs to the previous company scope.
export function stripDetailIdFromPath(pathname) {
  const cleaned = pathname.replace(/\/[a-f0-9]{24}(?:\/edit)?\/?$/i, '');
  if (cleaned === pathname) return null;
  const orgMatch = cleaned.match(/^(\/org\/[^/]+)(\/.*)?$/);
  if (!orgMatch) return cleaned;
  const suffix = orgMatch[2] || '';
  const fallback = DETAIL_PARENT_FALLBACKS[suffix];
  return fallback ? orgMatch[1] + fallback : cleaned;
}

export function CompanyProvider({ children }) {
  const { currentOrg, membership, loading: orgLoading } = useOrg();
  const { orgSlug: platformOrgSlug } = usePlatform();
  const { user } = useAuth();
  const navigate = useNavigate();

  // Use org slug from OrgContext (authoritative) with PlatformContext as fallback
  const orgSlug = currentOrg?.slug || platformOrgSlug;
  // Cache identity: the signed-in user AND the workspace (never one without the other).
  const cacheIdentity = (user?.email || user?.id) && orgSlug ? `${user.email || user.id}::${orgSlug}` : null;

  const [companies, setCompanies] = useState(() => readCompaniesCache(cacheIdentity) || []);
  const [currentCompanyId, setCurrentCompanyId] = useState(null);
  const [loading, setLoading] = useState(() => !readCompaniesCache(cacheIdentity));
  const [switching, setSwitching] = useState(false);
  // hydrated = OrgContext has settled and we've reconciled localStorage with
  // membership.currentCompanyId (the server-side preference). Until this is
  // true, api.js suppresses the X-Company-Id header so any early page fetch
  // resolves under the authoritative membership preference instead of a
  // possibly-stale localStorage value left over from a prior session in
  // another tab. PlatformLayout also gates render on this so page-level
  // useEffects don't fire twice (once with stale state, once after sync).
  const [hydrated, setHydrated] = useState(false);

  // Derive current company from ID — use string comparison to handle ObjectId serialization
  const currentCompany = useMemo(() => {
    if (!currentCompanyId || companies.length === 0) {
      // Default to first company (the default one)
      return companies[0] || null;
    }
    return companies.find(c => String(c._id) === String(currentCompanyId)) || companies[0] || null;
  }, [currentCompanyId, companies]);

  // Persist currentCompanyId to localStorage for the api.js header
  useEffect(() => {
    const effectiveId = currentCompany?._id || null;
    if (effectiveId) {
      localStorage.setItem(getActiveCompanyKey(), String(effectiveId));
    } else {
      localStorage.removeItem(getActiveCompanyKey());
    }
  }, [currentCompany]);

  // Signed out → forget the remembered list (it holds the company's own details).
  useEffect(() => {
    if (!user) { try { window.localStorage.removeItem(COMPANIES_CACHE_KEY); } catch { /* ignore */ } }
  }, [user]);

  // Fetch companies when org loads
  useEffect(() => {
    if (!orgSlug) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    // A remembered list for THIS user + workspace renders at once; the request
    // below then refreshes it quietly. No remembered list → wait, as before.
    const cached = readCompaniesCache(cacheIdentity);
    if (cached) { setCompanies(cached); setLoading(false); } else { setCompanies([]); setLoading(true); }

    api.request(`/api/org/${orgSlug}/companies`)
      .then((res) => {
        if (cancelled) return;
        if (res.success) {
          const fresh = res.companies || [];
          // Keep the same array when nothing changed, so nothing re-renders.
          setCompanies((prev) => (JSON.stringify(prev) === JSON.stringify(fresh) ? prev : fresh));
          writeCompaniesCache(cacheIdentity, fresh);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [orgSlug, cacheIdentity]);

  // Initialize currentCompanyId from membership AND mark hydration complete.
  //
  // This effect handles two related responsibilities together so the
  // localStorage write is atomic with the hydrated flag:
  //
  //   1. Wait for OrgContext to settle (orgLoading=false). After that we
  //      know membership has been read from cache or fetched.
  //   2. Synchronously write the authoritative membership.currentCompanyId
  //      to localStorage BEFORE flipping the hydrated flag — so the very
  //      first fetch that goes out post-hydration sees the right header.
  //   3. Flip both the React state and the window.__rivvra_company_hydrated
  //      flag (read by api.js getActiveCompanyId() to decide whether to
  //      send the header).
  //
  // If the user has no membership (e.g. not in any org), we still hydrate
  // so PlatformLayout can render — currentCompanyId stays null and api.js
  // skips the header entirely, which is the correct behaviour.
  //
  // 2026-08-29: the key is now namespaced per workspace
  // (`rivvra_current_company:<slug>`), because the URL can switch workspaces
  // and one global key would offer workspace A's company inside workspace B.
  // No migration is needed — `membership.currentCompanyId` is the server-side
  // source of truth and is rewritten here on every load, so a user whose only
  // stored value is under the old key is re-seeded correctly on first paint.
  // The stale global key is dropped so it doesn't linger indefinitely.
  useEffect(() => {
    if (orgLoading) return;
    try { localStorage.removeItem('rivvra_current_company'); } catch (_) { /* ignore */ }
    if (membership?.currentCompanyId) {
      const newId = String(membership.currentCompanyId);
      try { localStorage.setItem(getActiveCompanyKey(), newId); } catch (_) { /* ignore */ }
      setCurrentCompanyId(newId);
    } else {
      try { localStorage.removeItem(getActiveCompanyKey()); } catch (_) { /* ignore */ }
    }
    if (typeof window !== 'undefined') window.__rivvra_company_hydrated = true;
    setHydrated(true);
  }, [orgLoading, membership]);

  // Switch company — optimistic SPA-style.
  //
  // Old flow: PUT /my-company → wait for ACK → window.location.reload().
  // The full page reload re-ran the JS bundle, all contexts, and every page
  // fetch, costing 1–3s of dead time after the click.
  //
  // New flow:
  //   1. setCurrentCompanyId() runs immediately. The localStorage useEffect
  //      below this function picks it up in the same tick, so the X-Company-Id
  //      header on the very next fetch already reflects the new company.
  //   2. The orgMiddleware on the API was extended to accept that header as
  //      an override of membership.currentCompanyId (gated by allowedCompanyIds
  //      / admin), so requests fired before the membership PUT lands resolve
  //      under the new company anyway.
  //   3. PlatformLayout's <Outlet> is keyed on currentCompanyId — when the id
  //      changes React unmounts and remounts the routed page, which re-fires
  //      every page-level useEffect and re-fetches data with the new header.
  //   4. The PUT /my-company call still happens, but in the background, just
  //      to persist the user's "preferred current company" for next session.
  //      A failure rolls back the optimistic state.
  //
  // For company-scoped detail pages (/.../<24-hex-id>[/edit]), we navigate to
  // the parent list before remount so the user doesn't sit on a 404.
  //
  // `stayOnPage` (2026-12-01): the caller is switching TO the company the open
  // record belongs to ("Switch to Huemot Inc" on a read-only candidate), so
  // the record is valid after the switch — stay on it instead of the list.
  const switchCompany = useCallback(async (companyId, { stayOnPage = false } = {}) => {
    if (!orgSlug || !companyId) return;
    if (String(companyId) === String(currentCompanyId)) return;

    const prevCompanyId = currentCompanyId;
    const newId = String(companyId);

    // (0) IMPORTANT: write to localStorage synchronously, BEFORE any state
    //     update or fetch. api.js reads `rivvra_current_company` at the
    //     moment the request goes out, and the localStorage useEffect at
    //     line 78 only commits AFTER React processes the state update.
    //     If we set state first and then immediately fire a fetch from a
    //     re-running useEffect (e.g. a page that depends on currentCompanyId),
    //     the fetch sees the OLD localStorage and the backend resolves the
    //     request under the previous company — that's the "switch shows
    //     stale data" bug. Writing here removes the race.
    try {
      localStorage.setItem(getActiveCompanyKey(), newId);
    } catch (_) { /* private mode etc. — ignore */ }

    // (1) Instant UI update — dropdown reflects the new company immediately.
    setCurrentCompanyId(newId);

    // (2) If we were on a record-detail page that belongs to the previous
    // company, navigate to the parent list using react-router (no reload).
    const safePath = stayOnPage ? null : stripDetailIdFromPath(window.location.pathname);
    if (safePath) {
      navigate(safePath, { replace: true });
    }

    // (3) Persist the switch on the server, with rollback on failure.
    setSwitching(true);
    try {
      const res = await api.request(`/api/org/${orgSlug}/my-company`, {
        method: 'PUT',
        body: JSON.stringify({ companyId: newId }),
      });
      if (!res.success) throw new Error(res.error || 'Switch failed');
    } catch (err) {
      console.error('Failed to switch company:', err);
      // Roll back both the optimistic state AND the localStorage write.
      try {
        if (prevCompanyId) localStorage.setItem(getActiveCompanyKey(), String(prevCompanyId));
        else localStorage.removeItem(getActiveCompanyKey());
      } catch (_) {}
      setCurrentCompanyId(prevCompanyId);
    } finally {
      setSwitching(false);
    }
  }, [orgSlug, currentCompanyId, navigate]);

  // Refresh companies list (e.g., after CRUD in settings)
  const refreshCompanies = useCallback(async () => {
    if (!orgSlug) return;
    try {
      const res = await api.request(`/api/org/${orgSlug}/companies`);
      if (res.success) { setCompanies(res.companies || []); writeCompaniesCache(cacheIdentity, res.companies || []); }
    } catch {}
  }, [orgSlug, cacheIdentity]);

  // Derive company country for country-aware forms (India/US/Canada/etc.)
  const companyCountry = useMemo(() => {
    const country = (currentCompany?.address?.country || '').toLowerCase();
    const code = (currentCompany?.address?.countryCode || '').toUpperCase();
    if (country.includes('india') || code === 'IN') return 'IN';
    if (country.includes('united states') || country.includes('usa') || code === 'US') return 'US';
    if (country.includes('canada') || code === 'CA') return 'CA';
    if (country.includes('united kingdom') || code === 'UK' || code === 'GB') return 'GB';
    return code || 'IN'; // default to India
  }, [currentCompany]);

  const value = useMemo(() => ({
    companies,
    currentCompany,
    currentCompanyId: currentCompany?._id || null,
    companyCountry, // 'IN', 'US', 'CA', 'GB', etc.
    switchCompany,
    refreshCompanies,
    loading,
    switching,
    hydrated, // true once OrgContext has settled and localStorage is in sync
    hasMultipleCompanies: companies.length > 1,
  }), [companies, currentCompany, companyCountry, switchCompany, refreshCompanies, loading, switching, hydrated]);

  return (
    <CompanyContext.Provider value={value}>
      {children}
    </CompanyContext.Provider>
  );
}

export function useCompany() {
  const ctx = useContext(CompanyContext);
  if (!ctx) throw new Error('useCompany must be inside CompanyProvider');
  return ctx;
}
