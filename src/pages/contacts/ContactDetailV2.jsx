import { authHeaders } from '../../utils/api';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useOrg } from '../../context/OrgContext';
import { usePlatform } from '../../context/PlatformContext';
import { useCompany } from '../../context/CompanyContext';
import { useToast } from '../../context/ToastContext';
import contactsApi from '../../utils/contactsApi';
import { engagementMeta } from '../../utils/engagementStatus';
import crmApi from '../../utils/crmApi';
import invoicingApi from '../../utils/invoicingApi';
import { getAddressLocale, validateZip } from '../../utils/addressLocale';
import { formatCurrency } from '../../utils/formatCurrency';
import { withFromContext } from '../../utils/entityDescribe';
import { usePageTitle } from '../../hooks/usePageTitle';
import useCompanyScoped404 from '../../hooks/useCompanyScoped404';
import {
  Avatar, Button, Chip, ConfirmDialog, DataTable, EditableHeading, EmptyState,
  EntityLookup, InlineComboField, InlineField, Modal, Panel, RecordMeta,
  SkeletonHeader, SkeletonPage, SkeletonTabs, SkeletonTwoCard, Spinner, Tabs, TagPicker,
} from '../../components/ds';
import ActivityPanelV2 from '../../components/shared/v2/ActivityPanelV2';
// SignRequestWidgetV2 — migrated with the Sign surface (phase 10). Its send
// path (createRequest) is byte-identical to the legacy widget.
import SignRequestWidgetV2 from '../../components/shared/v2/SignRequestWidgetV2';
import DocumentPreviewModal from '../../components/shared/DocumentPreviewModal';
import NewRequirementModal from '../../components/crm/NewRequirementModal';
import {
  Activity, Archive, ArchiveRestore, Briefcase, Building2, Eye, FileText, Globe, Mail, MapPin,
  MoreHorizontal, Paperclip, Phone, Plus, Receipt, Tag, Trash2, Upload, User, Users,
} from 'lucide-react';

const GST_TREATMENT_OPTIONS = [
  { value: '', label: 'Select GST Treatment' },
  { value: 'Registered Business - Regular', label: 'Registered Business - Regular' },
  { value: 'Registered Business - Composition', label: 'Registered Business - Composition' },
  { value: 'Unregistered Business', label: 'Unregistered Business' },
  { value: 'Consumer', label: 'Consumer' },
  { value: 'Overseas', label: 'Overseas' },
  { value: 'Special Economic Zone', label: 'Special Economic Zone' },
  { value: 'Deemed Export', label: 'Deemed Export' },
];

const CURRENCY_OPTIONS = [
  { value: '', label: '— None —' },
  { value: 'INR', label: 'INR - Indian Rupee' },
  { value: 'USD', label: 'USD - US Dollar' },
  { value: 'CAD', label: 'CAD - Canadian Dollar' },
  { value: 'EUR', label: 'EUR - Euro' },
  { value: 'GBP', label: 'GBP - British Pound' },
  { value: 'AED', label: 'AED - UAE Dirham' },
  { value: 'SGD', label: 'SGD - Singapore Dollar' },
  { value: 'AUD', label: 'AUD - Australian Dollar' },
];

const TITLE_PREFIX_RE = /^(Mr\.|Mrs\.|Miss|Ms\.|Dr\.|Prof\.)\s*/i;

const REFERENCE_LABELS = {
  invoices: 'Invoices',
  creditNotes: 'Credit notes',
  followUpLogs: 'Follow-up logs',
  crmOpportunitiesByContact: 'CRM opportunities (as contact)',
  crmOpportunitiesByCompany: 'CRM opportunities (as company)',
  incentiveRecords: 'Incentive records',
  childContacts: 'Child contacts',
  employeeAssignments: 'Employee assignments',
  tsClients: 'Timesheet client records',
  timesheets: 'Timesheets',
};

const TABS = [
  { key: 'details', label: 'Details' },
  { key: 'activities', label: 'Activities' },
  { key: 'pipeline', label: 'Pipeline' },
  { key: 'engagement', label: 'Engagement' },
  { key: 'attachments', label: 'Attachments' },
];

const JOB_STATUS_META = {
  open: { label: 'Open', tone: 'info' },
  on_hold: { label: 'On hold', tone: 'warn' },
  closed: { label: 'Closed', tone: 'neutral' },
};

// Module-scoped pipeline cache, carried over from the legacy page so tab-flips
// and back-nav don't re-hit /crm/opportunities. 5-min TTL.
const pipelineCache = new Map();
const PIPELINE_TTL_MS = 5 * 60 * 1000;

const fmtDate = (d) => (d
  ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  : '');

/* v2 Contact Detail (Phase 3a) — the detail archetype: header + Tabs +
   Panels of InlineFields, on ds only.

   Scope: the Details tab is fully migrated. Activities, Pipeline and
   Attachments render the existing legacy components inside the v2 shell.
   Create mode (/contacts/new-record) stays on the legacy page — it is a
   different flow (local-only state, explicit Save/Discard) and is not part of
   this phase. */
export default function ContactDetailV2() {
  const { contactId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { currentOrg, getAppRole, isOrgAdmin, hasAppAccess } = useOrg();
  const { orgPath } = usePlatform();
  const { companyCountry, currentCompany } = useCompany();
  const { showToast } = useToast();
  const handleScoped404 = useCompanyScoped404('contact');
  const orgSlug = currentOrg?.slug;

  const fromInvoiceId = searchParams.get('from') === 'invoice' ? searchParams.get('invoiceId') : null;

  const [contact, setContact] = useState(null);
  const [childContacts, setChildContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [attachments, setAttachments] = useState([]);
  const [attachLoading, setAttachLoading] = useState(false);
  const [attachUploading, setAttachUploading] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);

  const [opportunities, setOpportunities] = useState([]);
  const [pipelineLoading, setPipelineLoading] = useState(false);

  // Engagement tab (2026-09-04): rollup + jobs + assignments, lazy on tab.
  const [engagement, setEngagement] = useState(null);
  const [engagementLoading, setEngagementLoading] = useState(false);

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  // 2026-11-24: raise an ATS job for this client in one step (CRM users).
  const [showRequirement, setShowRequirement] = useState(false);
  // 2026-11-24: hand this client to a colleague (salesperson, lead or admin).
  const [transferOpts, setTransferOpts] = useState(null);
  const [showTransfer, setShowTransfer] = useState(false);
  // "New person" form on a company (2026-11-26): the Add person search only
  // offered a create entry BELOW the results — off-screen once a few names
  // matched — and it took a name only.
  const [newPerson, setNewPerson] = useState(null); // null = closed, else { name, jobTitle, email, phone }
  const [newPersonError, setNewPersonError] = useState('');
  const [savingPerson, setSavingPerson] = useState(false);
  const [transferTo, setTransferTo] = useState('');
  const [transferring, setTransferring] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteConflict, setDeleteConflict] = useState(null);
  // The contact the blocked records will be moved onto, when the user picks
  // that route instead of orphaning them.
  const [reassignTarget, setReassignTarget] = useState(null);
  const [showArchiveModal, setShowArchiveModal] = useState(false);
  const [archivePreview, setArchivePreview] = useState(null);
  const [archiving, setArchiving] = useState(false);
  const [showKebab, setShowKebab] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const [salespersons, setSalespersons] = useState([]);
  const [paymentTerms, setPaymentTerms] = useState([]);
  const [products, setProducts] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [tagVocab, setTagVocab] = useState([]);

  usePageTitle(contact?.name || '');

  // Tab lives in the URL so a tab is linkable and survives reload. An unknown
  // ?tab= falls back to details rather than rendering nothing.
  const tabParam = searchParams.get('tab');
  const activeTab = TABS.some((t) => t.key === tabParam) ? tabParam : 'details';
  const setActiveTab = (key) => {
    const next = new URLSearchParams(searchParams);
    if (key === 'details') next.delete('tab'); else next.set('tab', key);
    setSearchParams(next, { replace: true });
  };

  // Archived contacts are read-only across the page, so the archive state is
  // folded into `isAdmin` and every `editable=` gate inherits it. `isAdminRaw`
  // is what gates un-archiving, which must stay available.
  const isAdminRaw = getAppRole('contacts') === 'admin';
  const isAdmin = isAdminRaw && !contact?.archived;

  // -- Fetch contact ----------------------------------------------------------
  const fetchContact = useCallback(async () => {
    if (!orgSlug || !contactId) return;
    setLoading(true);
    setNotFound(false);
    setChildContacts([]);
    try {
      const res = await contactsApi.get(orgSlug, contactId);
      if (res.success && res.contact) {
        setContact(res.contact);
        setChildContacts(res.childContacts || []);
      } else {
        setNotFound(true);
      }
    } catch (err) {
      if (handleScoped404(err)) return;
      showToast('Failed to load contact', 'error');
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  }, [orgSlug, contactId, currentCompany?._id, showToast, handleScoped404]);

  useEffect(() => { fetchContact(); }, [fetchContact]);

  // Who may this client be transferred to? Asked per company page; a failure
  // just hides the button.
  useEffect(() => {
    let dead = false;
    setTransferOpts(null);
    if (!orgSlug || !contactId || contact?.type !== 'company') return undefined;
    contactsApi.transferOptions(orgSlug, contactId)
      .then((res) => { if (!dead && res?.success) setTransferOpts(res); })
      .catch(() => {});
    return () => { dead = true; };
  }, [orgSlug, contactId, contact?.type, contact?.salespersonId]);

  // 404 → toast once and bounce to the list. Ref-guarded because StrictMode
  // double-invokes effects in dev.
  const notFoundFiredRef = useRef(false);
  useEffect(() => {
    if (!notFound || notFoundFiredRef.current) return;
    notFoundFiredRef.current = true;
    showToast('Contact not found', 'error');
    navigate(orgPath('/contacts/list'), { replace: true });
  }, [notFound, navigate, orgPath, showToast]);

  // -- Dropdown data ----------------------------------------------------------
  // Reset first so a company switch can't leave the previous company's options
  // on screen if the new fetch returns nothing.
  useEffect(() => {
    if (!orgSlug) return undefined;
    let cancelled = false;
    setSalespersons([]); setPaymentTerms([]); setProducts([]); setCompanies([]); setTagVocab([]);

    contactsApi.listSalespersons(orgSlug).catch(() => ({ success: false }))
      .then((res) => { if (!cancelled && res.success) setSalespersons(res.salespersons || []); });
    invoicingApi.listPaymentTerms(orgSlug)
      .then((res) => { if (!cancelled) setPaymentTerms(res?.paymentTerms || []); }).catch(() => {});
    invoicingApi.listProducts(orgSlug)
      .then((res) => { if (!cancelled) setProducts(res?.products || []); }).catch(() => {});
    contactsApi.listTags(orgSlug)
      .then((res) => { if (!cancelled && res?.success) setTagVocab(res.tags || []); }).catch(() => {});
    // The parent-company picker filters client-side over the full company
    // list — the same thing the legacy ContactLookup does for type='company'.
    contactsApi.listCompanies(orgSlug)
      .then((res) => { if (!cancelled) setCompanies(res?.companies || []); }).catch(() => {});

    return () => { cancelled = true; };
  }, [orgSlug, currentCompany?._id]);

  // -- Attachments ------------------------------------------------------------
  const loadAttachments = useCallback(async () => {
    if (!orgSlug || !contactId) return;
    setAttachLoading(true);
    try {
      const res = await contactsApi.listAttachments(orgSlug, contactId);
      if (res.success) setAttachments(res.documents || []);
    } catch { /* the panel's own empty state covers this */ }
    finally { setAttachLoading(false); }
  }, [orgSlug, contactId]);

  useEffect(() => { loadAttachments(); }, [loadAttachments]);

  // -- Pipeline (lazy, on tab activation) -------------------------------------
  const loadPipeline = useCallback(async () => {
    if (!orgSlug || !contact?._id) return;
    const cacheKey = `${orgSlug}:${contact._id}`;
    const cached = pipelineCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < PIPELINE_TTL_MS) {
      setOpportunities(cached.data);
      return;
    }
    setPipelineLoading(true);
    try {
      const params = contact.type === 'company'
        ? { contactCompanyId: contact._id, limit: 100 }
        : { contactId: contact._id, limit: 100 };
      const res = await crmApi.listOpportunities(orgSlug, params);
      if (res.success) {
        const data = res.opportunities || [];
        setOpportunities(data);
        pipelineCache.set(cacheKey, { data, ts: Date.now() });
      }
    } catch {
      showToast('Failed to load pipeline', 'error');
    } finally {
      setPipelineLoading(false);
    }
  }, [orgSlug, contact?._id, contact?.type, showToast]);

  useEffect(() => {
    if (activeTab === 'pipeline') loadPipeline();
  }, [activeTab, loadPipeline]);

  const loadEngagement = useCallback(async () => {
    if (!orgSlug || !contactId) return;
    setEngagementLoading(true);
    try {
      const res = await contactsApi.engagement(orgSlug, contactId);
      if (res?.success) setEngagement(res);
    } catch {
      showToast('Failed to load engagement', 'error');
    } finally {
      setEngagementLoading(false);
    }
  }, [orgSlug, contactId, showToast]);

  useEffect(() => {
    if (activeTab === 'engagement' && !engagement) loadEngagement();
  }, [activeTab, engagement, loadEngagement]);

  // -- Inline save ------------------------------------------------------------
  // These REJECT on failure: ds InlineField is pessimistic and needs the
  // rejection to keep the editor open with the user's text. The toast is a
  // second signal, not the only one.
  const saveField = useCallback(async (field, value) => {
    try {
      await contactsApi.update(orgSlug, contactId, { [field]: value });
    } catch (err) {
      showToast(err.message || 'Failed to save', 'error');
      throw err;
    }
    setContact((prev) => ({ ...prev, [field]: value }));
    showToast('Saved');
  }, [orgSlug, contactId, showToast]);

  const saveAddressField = useCallback(async (field, value) => {
    const nextAddress = { ...(contact?.address || {}), [field]: value };
    try {
      await contactsApi.update(orgSlug, contactId, { address: nextAddress });
    } catch (err) {
      showToast(err.message || 'Failed to save', 'error');
      throw err;
    }
    setContact((prev) => ({ ...prev, address: nextAddress }));
    showToast('Saved');
  }, [orgSlug, contactId, contact?.address, showToast]);

  // -- Destructive actions ----------------------------------------------------
  const handleDelete = async ({ force = false, reassignTo = null } = {}) => {
    setDeleting(true);
    try {
      const res = await contactsApi.delete(orgSlug, contactId, { force, reassignTo });
      if (res.status === 409) {
        setDeleteConflict(res);
        setShowDeleteModal(false);
        setDeleting(false);
        return;
      }
      if (res.success) {
        const count = res.childrenDeleted || 0;
        const moved = res.reassigned
          ? Object.values(res.reassigned).reduce((sum, n) => sum + n, 0)
          : 0;
        showToast(moved
          ? `${moved} record(s) moved to ${reassignTarget?.label || 'the other contact'}, then contact deleted`
          : contact.type === 'company' && count > 0
            ? `Company and ${count} related contact(s) deleted`
            : 'Contact deleted successfully');
        navigate(orgPath('/contacts/list'), { replace: true });
        return;
      }
      showToast(res.error || 'Failed to delete', 'error');
    } catch (err) {
      showToast(err?.message || 'Failed to delete contact', 'error');
    }
    setDeleting(false);
    setShowDeleteModal(false);
    setDeleteConflict(null);
  };

  const openArchiveModal = async () => {
    setShowArchiveModal(true);
    setArchivePreview(null);
    try {
      const res = await contactsApi.archivePreview(orgSlug, contactId);
      setArchivePreview(res || { dependencies: [] });
    } catch {
      setArchivePreview({ dependencies: [] });
    }
  };

  const handleArchive = async (cascade = false) => {
    setArchiving(true);
    try {
      const res = await contactsApi.archive(orgSlug, contactId, { cascade });
      setShowArchiveModal(false);
      setContact((c) => ({ ...c, archived: true }));
      const cnt = res?.cascadedChildCount || 0;
      showToast(cascade && cnt > 0 ? `Archived (with ${cnt} contact${cnt === 1 ? '' : 's'})` : 'Archived');
    } catch (err) {
      showToast(err?.message || 'Failed to archive', 'error');
    } finally {
      setArchiving(false);
    }
  };

  const handleUnarchive = async () => {
    try {
      await contactsApi.unarchive(orgSlug, contactId);
      setContact((c) => ({ ...c, archived: false }));
      showToast('Unarchived');
    } catch (err) {
      showToast(err?.message || 'Failed to unarchive', 'error');
    }
  };

  // -- Child-contact picker ---------------------------------------------------
  // Rejects rather than toasting alone: EntityLookup is pessimistic and keeps
  // its own error state.
  const handleAddPerson = async (individualId) => {
    if (!individualId || !contactId) return;
    try {
      await contactsApi.update(orgSlug, individualId, { parentCompanyId: contactId });
    } catch (err) {
      showToast(err?.message || 'Failed to link person', 'error');
      throw err;
    }
    showToast('Person linked');
    fetchContact();
  };

  const linkedIds = childContacts.map((c) => c._id);
  const searchIndividuals = useCallback(async (query) => {
    const res = await contactsApi.list(orgSlug, { type: 'individual', search: query, limit: 25 });
    return (res?.contacts || [])
      // Already-linked people would be a no-op pick.
      .filter((c) => !linkedIds.includes(c._id))
      .map((c) => ({ value: c._id, label: c.name, sub: c.jobTitle || c.email || '' }));
  }, [orgSlug, linkedIds.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  // Candidates for "reassign then delete": same TYPE only. A company's
  // records include contactCompanyId, which must point at a company; moving
  // them onto a person would put a person in the client column. The server
  // enforces this too — this just avoids offering an invalid choice.
  // EntityLookup calls onSelect(field, value) — the option object is not passed
  // back — so keep the last result set to recover the chosen label from.
  const reassignOptionsRef = useRef([]);
  const searchReassignTargets = useCallback(async (query) => {
    const res = await contactsApi.list(orgSlug, { type: contact?.type, search: query, limit: 25 });
    const options = (res?.contacts || [])
      .filter((c) => c._id !== contactId && !c.archived)
      .map((c) => ({ value: c._id, label: c.name, sub: c.email || c.jobTitle || '' }));
    reassignOptionsRef.current = options;
    return options;
  }, [orgSlug, contactId, contact?.type]);

  const saveNewPerson = async () => {
    const name = (newPerson?.name || '').trim();
    if (!name) { setNewPersonError('Enter a name.'); return; }
    setSavingPerson(true);
    setNewPersonError('');
    try {
      const res = await contactsApi.create(orgSlug, {
        type: 'individual',
        name,
        jobTitle: newPerson.jobTitle.trim() || undefined,
        email: newPerson.email.trim() || undefined,
        phone: newPerson.phone.trim() || undefined,
        parentCompanyId: contactId,
      });
      if (!res?.contact?._id) throw new Error(res?.error || 'Could not create that contact');
      setNewPerson(null);
      showToast(`${name} added`);
      fetchContact();
    } catch (err) {
      setNewPersonError(err?.message || 'Could not create that contact');
    } finally {
      setSavingPerson(false);
    }
  };

  const createIndividual = useCallback(async (name) => {
    const res = await contactsApi.create(orgSlug, { type: 'individual', name, parentCompanyId: contactId });
    const created = res?.contact;
    if (!created?._id) throw new Error('Could not create that contact');
    return { value: created._id, label: created.name };
  }, [orgSlug, contactId]);

  // -- Derived options --------------------------------------------------------
  // Sales team lead: may reassign a contact that is unassigned or owned by
  // someone on their team, to someone on their team. Admins keep full edit.
  const [spScope, setSpScope] = useState(null);
  useEffect(() => {
    if (!orgSlug || isAdminRaw) { setSpScope(null); return undefined; }
    let cancelled = false;
    contactsApi.salespersonScope(orgSlug)
      .then((res) => { if (!cancelled && res.success) setSpScope(res); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [orgSlug, isAdminRaw]);
  const teamIds = useMemo(() => new Set(spScope?.mode === 'team' ? spScope.employeeIds : []), [spScope]);
  const followsCompany = contact?.type === 'individual' && !!contact?.parentCompanyId;
  const leadCanReassign = !isAdminRaw && !contact?.archived && spScope?.mode === 'team'
    && (!contact?.salespersonId || teamIds.has(String(contact.salespersonId)));

  const salespersonOptions = useMemo(
    () => salespersons
      .filter((sp) => !leadCanReassign || teamIds.has(String(sp._id)))
      .map((sp) => ({ value: sp._id, label: sp.name })), [salespersons, leadCanReassign, teamIds]);
  const companyOptions = useMemo(
    () => companies.map((c) => ({ value: c._id, label: c.name })), [companies]);
  const paymentTermOptions = useMemo(
    () => [{ value: '', label: '— None —' }, ...paymentTerms.map((pt) => ({ value: pt._id, label: pt.name }))],
    [paymentTerms]);
  const productOptions = useMemo(
    () => [{ value: '', label: '— None —' },
      ...products.map((p) => ({ value: p._id, label: (p.internalRef ? `[${p.internalRef}] ` : '') + p.name }))],
    [products]);
  const tagOptions = useMemo(
    () => tagVocab.map((t) => ({ value: t._id, label: t.name })), [tagVocab]);

  if (loading) {
    return (
      <SkeletonPage style={{ padding: 'clamp(12px, 2vw, 24px)', maxWidth: 1080 }}>
        <SkeletonHeader withButton />
        <SkeletonTabs widths={[62, 78, 70, 92]} />
        <SkeletonTwoCard />
      </SkeletonPage>
    );
  }
  if (notFound || !contact) {
    // The redirect effect is already in flight; hold the frame rather than
    // flashing an error the user can't act on.
    return <div style={{ display: 'grid', placeItems: 'center', minHeight: 320 }}><Spinner /></div>;
  }

  const addr = contact.address || {};
  const isCompany = contact.type === 'company';
  const handleTransfer = async () => {
    if (!transferTo) return;
    setTransferring(true);
    try {
      if (transferTo === '__none__') {
        await contactsApi.unassignClient(orgSlug, contactId);
        showToast(`${contact.name} now has no salesperson`);
        setShowTransfer(false);
        fetchContact();
        return;
      }
      const res = await contactsApi.transferClient(orgSlug, contactId, transferTo);
      const extra = [res.opportunities ? `${res.opportunities} open ${res.opportunities === 1 ? 'opportunity' : 'opportunities'}` : null, res.jobs ? `${res.jobs} ${res.jobs === 1 ? 'job' : 'jobs'}` : null].filter(Boolean).join(' and ');
      showToast(`${contact.name} is now ${res.salespersonName}'s client${extra ? ` — ${extra} moved too` : ''}`);
      setShowTransfer(false);
      fetchContact();
    } catch (err) {
      showToast(err?.message || 'Could not transfer the client', 'error');
    } finally {
      setTransferring(false);
    }
  };
  const billingLocale = getAddressLocale(addr.country);

  const websiteHref = contact.website
    ? (/^https?:\/\//i.test(contact.website) ? contact.website : `https://${contact.website}`)
    : null;

  const quickLink = (href, icon, text, title, external) => (
    <a
      href={href}
      title={title}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : null)}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 9px',
        borderRadius: 'var(--r-1, 7px)', background: 'var(--surface-2, #141b24)',
        boxShadow: 'inset 0 0 0 1px var(--line, rgba(255,255,255,.07))',
        font: "500 11.5px/1.6 'Inter', system-ui, sans-serif", color: 'var(--fg-3, #98a4b2)',
      }}
    >
      {icon} {text}
    </a>
  );

  return (
    <div style={{ padding: 'clamp(12px, 2vw, 24px)', maxWidth: 1080 }}>
      {fromInvoiceId && (
        <button
          type="button"
          onClick={() => navigate(orgPath(`/invoicing/invoices/${fromInvoiceId}`))}
          style={{
            display: 'flex', alignItems: 'center', gap: 6, marginBottom: 14,
            font: "500 12.5px/1 'Inter', system-ui, sans-serif", color: 'var(--brand, #22c55e)',
          }}
        >
          ← Back to Invoice
        </button>
      )}

      {/* ── Header ── */}
      <Panel style={{ marginBottom: 18 }}>
        <div style={{ display: 'flex', gap: 16, padding: 10, flexWrap: 'wrap' }}>
          <div style={{
            width: 64, height: 64, borderRadius: 999, flexShrink: 0,
            display: 'grid', placeItems: 'center',
            background: isCompany ? 'color-mix(in srgb, var(--info, #38bdf8) 14%, transparent)' : undefined,
          }}>
            {isCompany
              ? <Building2 size={26} style={{ color: 'var(--info, #38bdf8)' }} />
              : <Avatar name={contact.name} size="lg" />}
          </div>

          <div style={{ flex: 1, minWidth: 240 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' }}>
              <div style={{ minWidth: 0 }}>
                <EditableHeading
                  value={contact.title ? `${contact.title} ${contact.name}` : contact.name}
                  editable={isAdmin}
                  placeholder={isCompany ? 'e.g. Lumber Inc' : 'e.g. John Doe'}
                  // Strip an honorific the user may have typed back in — the
                  // API stores it separately in `title`.
                  transform={(v) => v.replace(TITLE_PREFIX_RE, '').trim() || v}
                  onSave={(next) => saveField('name', next)}
                />
                {contact.jobTitle && (
                  <p style={{ font: "450 13px/1.5 'Inter', system-ui, sans-serif", color: 'var(--fg-4, #828e9f)', marginTop: 2 }}>
                    {contact.jobTitle}
                  </p>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 10 }}>
                  {contact.archived && <Chip tone="warn" uppercase dot>Archived</Chip>}
                  <Chip tone={isCompany ? 'info' : 'brand'}>{isCompany ? 'Company' : 'Individual'}</Chip>
                  {contact.isCustomer && <Chip tone="brand">Customer</Chip>}
                  {contact.isSupplier && <Chip tone="warn">Supplier</Chip>}
                  {(contact.tagNames || []).map((t, i) => <Chip key={i}>{t}</Chip>)}
                </div>

                {(contact.email || contact.phone || contact.mobile || contact.website) && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                    {contact.email && quickLink(`mailto:${contact.email}`, <Mail size={12} />, 'Email', contact.email)}
                    {(contact.phone || contact.mobile) && quickLink(`tel:${contact.phone || contact.mobile}`, <Phone size={12} />, 'Call', contact.phone || contact.mobile)}
                    {websiteHref && quickLink(websiteHref, <Globe size={12} />, 'Website', contact.website, true)}
                  </div>
                )}

                <RecordMeta
                  style={{ marginTop: 10 }}
                  createdAt={contact.createdAt}
                  createdByName={contact.createdByName}
                  updatedAt={contact.updatedAt}
                  updatedByName={contact.updatedByName}
                />
              </div>

              {!contact.archived && hasAppAccess?.('crm') && (
                <Button variant="secondary" size="sm" iconLeft={<Briefcase size={14} />} onClick={() => setShowRequirement(true)} style={{ flexShrink: 0 }}>
                  New requirement
                </Button>
              )}
              {isAdminRaw && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                  {contact.archived ? (
                    <Button variant="secondary" size="sm" iconLeft={<ArchiveRestore size={14} />} onClick={handleUnarchive}>
                      Unarchive
                    </Button>
                  ) : (
                    <Button variant="ghost" size="sm" iconLeft={<Archive size={14} />} onClick={openArchiveModal}>
                      Archive
                    </Button>
                  )}
                  <div style={{ position: 'relative' }}>
                    <Button variant="ghost" size="sm" aria-label="More actions" onClick={() => setShowKebab((o) => !o)}>
                      <MoreHorizontal size={16} />
                    </Button>
                    {showKebab && (
                      <>
                        <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setShowKebab(false)} />
                        <div style={{
                          position: 'absolute', right: 0, top: '100%', marginTop: 4, zIndex: 50, width: 232, padding: 4,
                          background: 'var(--surface-1, #0e131a)', borderRadius: 'var(--r-2, 10px)',
                          boxShadow: '0 0 0 1px var(--line-2, rgba(255,255,255,.11)), var(--sh-3, 0 14px 34px -10px rgba(0,0,0,.6))',
                        }}>
                          {isOrgAdmin ? (
                            <button
                              type="button"
                              onClick={() => { setShowKebab(false); setShowDeleteModal(true); }}
                              style={{
                                width: '100%', display: 'flex', gap: 8, alignItems: 'flex-start', textAlign: 'left',
                                padding: '8px 10px', borderRadius: 'var(--r-1, 7px)', background: 'transparent',
                                color: 'var(--danger, #ef4444)',
                              }}
                              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-2, #141b24)'; }}
                              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                            >
                              <Trash2 size={13} style={{ marginTop: 2, flexShrink: 0 }} />
                              <span>
                                <span style={{ display: 'block', font: "550 12px/1.4 'Inter', system-ui, sans-serif" }}>Delete permanently</span>
                                <span style={{ display: 'block', font: "450 10.5px/1.4 'Inter', system-ui, sans-serif", color: 'var(--fg-4, #828e9f)', marginTop: 1 }}>
                                  Cannot be recovered. Use Archive instead.
                                </span>
                              </span>
                            </button>
                          ) : (
                            <div style={{ padding: '8px 10px', font: "450 11px/1.4 'Inter', system-ui, sans-serif", fontStyle: 'italic', color: 'var(--fg-4, #828e9f)' }}>
                              No admin actions available.
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </Panel>

      <Tabs tabs={TABS} value={activeTab} onChange={setActiveTab} style={{ marginBottom: 18 }} />

      {/* ── Details ── */}
      {activeTab === 'details' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16, alignItems: 'start' }}>
            <Panel icon={<Mail size={14} />} title="Contact Information">
              <InlineField label="Email" field="email" type="email" value={contact.email} editable={isAdmin} onSave={saveField} placeholder="Add email" />
              <InlineField label="Phone" field="phone" type="phone" value={contact.phone} editable={isAdmin} onSave={saveField} placeholder="Add phone" />
              <InlineField label="Mobile" field="mobile" type="phone" value={contact.mobile} editable={isAdmin} onSave={saveField} placeholder="Add mobile" />
              <InlineField label="Website" field="website" type="url" value={contact.website} editable={isAdmin} onSave={saveField} placeholder="Add website" />
              <InlineField label="LinkedIn" field="linkedinUrl" type="url" value={contact.linkedinUrl} editable={isAdmin} onSave={saveField} placeholder="Add LinkedIn URL" />
            </Panel>

            <Panel
              icon={isCompany ? <Building2 size={14} /> : <Briefcase size={14} />}
              title={isCompany ? 'Company Details' : 'Work Details'}
            >
              {isCompany ? (
                <InlineField
                  label="Employees" field="_childCount" editable={false} onSave={saveField}
                  displayValue={childContacts.length > 0 ? `${childContacts.length} contact(s)` : '—'}
                />
              ) : (
                <>
                  <InlineField label="Job Title" field="jobTitle" value={contact.jobTitle} editable={isAdmin} onSave={saveField} placeholder="Add job title" />
                  <InlineComboField
                    label="Company"
                    field="parentCompanyId"
                    value={contact.parentCompanyId || ''}
                    options={companyOptions}
                    // The name is denormalised onto the contact, so the row
                    // reads correctly even before the company list lands.
                    displayValue={contact.parentCompanyName}
                    editable={isAdmin}
                    onSave={async (field, val) => {
                      // Moving someone to a company adopts its salesperson (API
                      // inherit rule) — take it from the response.
                      let res;
                      try {
                        res = await contactsApi.update(orgSlug, contactId, { parentCompanyId: val || null });
                      } catch (err) {
                        showToast(err.message || 'Failed to save', 'error');
                        throw err;
                      }
                      setContact((prev) => ({
                        ...prev,
                        parentCompanyId: val || null,
                        parentCompanyName: companies.find((c) => c._id === val)?.name || null,
                        salespersonId: res?.contact?.salespersonId ?? prev.salespersonId,
                        salespersonName: res?.contact?.salespersonName ?? prev.salespersonName,
                      }));
                      showToast(val ? 'Saved — salesperson now follows the company' : 'Saved');
                    }}
                    placeholder="Search companies…"
                  />
                  {contact.parentCompanyId && (
                    <div style={{ padding: '2px 0 6px 148px' }}>
                      <Link
                        to={orgPath(`/contacts/${contact.parentCompanyId}`)}
                        style={{ font: "450 11.5px/1.4 'Inter', system-ui, sans-serif", color: 'var(--brand, #22c55e)' }}
                      >
                        Open company →
                      </Link>
                    </div>
                  )}
                </>
              )}
            </Panel>

            {/* Country leads the section so the rest of the rows re-label
                before the user types into them. */}
            <Panel icon={<MapPin size={14} />} title="Billing Address">
              <InlineField label="Country" field="country" value={addr.country} editable={isAdmin} onSave={saveAddressField} placeholder="Add country" />
              <InlineField label={billingLocale.street1Label} field="street" value={addr.street} editable={isAdmin} onSave={saveAddressField} placeholder={billingLocale.street1Placeholder || 'Add street'} />
              <InlineField label={billingLocale.street2Label} field="street2" value={addr.street2} editable={isAdmin} onSave={saveAddressField} placeholder={billingLocale.street2Placeholder || 'Apt, Suite, Floor'} />
              <InlineField label={billingLocale.cityLabel} field="city" value={addr.city} editable={isAdmin} onSave={saveAddressField} placeholder={billingLocale.cityPlaceholder || 'Add city'} />
              <InlineField label={billingLocale.stateLabel} field="state" value={addr.state} editable={isAdmin} onSave={saveAddressField} placeholder={billingLocale.statePlaceholder || 'Add state'} />
              <InlineField label={billingLocale.zipLabel} field="zip" value={addr.zip} editable={isAdmin} onSave={saveAddressField} placeholder={billingLocale.zipPlaceholder || 'Add postal code'} warn={validateZip(addr.zip, addr.country)} />
            </Panel>

            <Panel icon={<Users size={14} />} title="Classification">
              <InlineComboField
                label="Salesperson"
                field="salespersonId"
                value={contact.salespersonId || ''}
                options={salespersonOptions}
                // Inherit rule (2026-09-22): a person attached to a company has
                // the company's salesperson — shown read-only, set on the company.
                displayValue={followsCompany
                  ? (
                    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
                      <span>{contact.salespersonName || '— None —'}</span>
                      <span style={{ color: 'var(--fg-4)', fontSize: 12 }}>from {contact.parentCompanyName || 'company'}</span>
                    </span>
                  )
                  : contact.salespersonName}
                // 2026-11-24: a company's salesperson is read-only for everyone —
                // it changes only through "Transfer client" below, so its open
                // opportunities and jobs move with it.
                editable={!followsCompany && !isCompany && (isAdmin || leadCanReassign)}
                onSave={async (field, val) => {
                  // A company's people who were following it move too (API
                  // cascade, 2026-09-22) — say how many, so it isn't a surprise.
                  let cascaded = 0;
                  try {
                    if (isAdmin) {
                      const res = await contactsApi.update(orgSlug, contactId, { salespersonId: val || null });
                      cascaded = res?.cascadedSalesperson || 0;
                    } else {
                      const res = await contactsApi.setSalesperson(orgSlug, contactId, val || null);
                      cascaded = res?.cascaded || 0;
                    }
                  } catch (err) {
                    showToast(err.message || 'Failed to change salesperson', 'error');
                    throw err;
                  }
                  setContact((prev) => ({ ...prev, salespersonId: val || null }));
                  showToast(cascaded > 0
                    ? `Salesperson updated — ${cascaded} ${cascaded === 1 ? 'person' : 'people'} at this company moved too`
                    : 'Salesperson updated');
                  setContact((prev) => ({
                    ...prev,
                    salespersonName: salespersons.find((sp) => sp._id === val)?.name || null,
                  }));
                }}
                placeholder="Search employees…"
              />
              {/* 2026-11-24 account rule: say whether this client is protected for
                  its salesperson or open to whoever wins a job here. The words
                  are "Protected" / "Open to others" on purpose — the engagement
                  chip above already uses "active". */}
              {isCompany && contact.accountProtection && (() => {
                const a = contact.accountProtection;
                const until = a.until ? new Date(a.until).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : null;
                const isProtected = a.state === 'protected';
                const text = isProtected
                  ? `Protected${until ? ` until ${until}` : ''}: ${a.reasons.join(', ')}.`
                  : a.state === 'open'
                    ? `Open to others: nothing of the salesperson's here in ${a.days} days. A logged follow-up or a new job keeps it; otherwise it goes to whoever wins a job here first.`
                    : a.state === 'left'
                      ? 'Open to others: the salesperson has left. It goes to whoever wins a job here first.'
                      : 'No salesperson: it goes to whoever wins a job here first.';
                return (
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '8px 10px', margin: '2px 0 8px', borderRadius: 'var(--r-2, 10px)', background: isProtected ? 'var(--brand-soft)' : 'var(--warn-soft)', font: "450 12.5px/1.45 'Inter', system-ui, sans-serif", color: 'var(--fg-2)' }}>
                    <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 99, marginTop: 5, flexShrink: 0, background: isProtected ? 'var(--brand)' : 'var(--warn, #f59e0b)' }} />
                    <span style={{ flex: 1, minWidth: 0 }}>{text}</span>
                  </div>
                );
              })()}
              {isCompany && transferOpts?.allowed && !contact.archived && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '0 0 8px' }}>
                  <Button variant="secondary" size="sm" iconLeft={<Users size={14} />} onClick={() => { setTransferTo(''); setShowTransfer(true); }}>
                    {contact.salespersonId ? 'Transfer client' : 'Assign salesperson'}
                  </Button>
                </div>
              )}
              {/* Legacy passed the product/payment-term *label* as `value`, so
                  the select opened with nothing selected. These pass the id. */}
              <InlineField
                label="Product" field="defaultProductId" type="select" options={productOptions}
                value={contact.defaultProductId || ''} editable={isAdmin}
                onSave={(field, val) => saveField(field, val || null)}
                placeholder="Select default product"
              />
              <InlineField label="Customer" field="isCustomer" type="toggle" value={!!contact.isCustomer} editable={isAdmin} onSave={saveField} />
              <InlineField label="Supplier" field="isSupplier" type="toggle" value={!!contact.isSupplier} editable={isAdmin} onSave={saveField} />
            </Panel>

            <Panel icon={<Receipt size={14} />} title="Tax Information">
              {companyCountry === 'IN' && (
                <>
                  <InlineField label="GST Treatment" field="gstTreatment" type="select" options={GST_TREATMENT_OPTIONS} value={contact.gstTreatment} editable={isAdmin} onSave={saveField} />
                  <InlineField label="GSTIN" field="gstin" value={contact.gstin} editable={isAdmin} onSave={saveField} placeholder="29AALCR0152L1Z2" maxLength={15} transform={(v) => v.toUpperCase()} />
                  <InlineField label="PAN" field="pan" value={contact.pan} editable={isAdmin} onSave={saveField} placeholder="AALCR0152L" maxLength={10} transform={(v) => v.toUpperCase()} />
                  <InlineField label="TAN" field="tan" value={contact.tan} editable={isAdmin} onSave={saveField} placeholder="BLRR12345A" maxLength={10} transform={(v) => v.toUpperCase()} />
                  <InlineField label="Place of Supply" field="placeOfSupply" value={contact.placeOfSupply} editable={isAdmin} onSave={saveField} placeholder="e.g. Karnataka (KA)" />
                </>
              )}
              {companyCountry === 'US' && (
                <>
                  <InlineField label="Tax ID (EIN)" field="taxId" value={contact.taxId || contact.gstin} editable={isAdmin} onSave={saveField} placeholder="XX-XXXXXXX" />
                  <InlineField label="State" field="placeOfSupply" value={contact.placeOfSupply || addr.state} editable={isAdmin} onSave={saveField} placeholder="e.g. California" />
                </>
              )}
              {companyCountry === 'CA' && (
                <>
                  <InlineField label="GST/HST Number" field="taxId" value={contact.taxId || contact.gstin} editable={isAdmin} onSave={saveField} placeholder="123456789 RT0001" />
                  <InlineField label="Province" field="placeOfSupply" value={contact.placeOfSupply || addr.state} editable={isAdmin} onSave={saveField} placeholder="e.g. Ontario" />
                </>
              )}
              <InlineField label="Country Code" field="countryCode" value={contact.countryCode} editable={isAdmin} onSave={saveField} placeholder={companyCountry || 'IN'} />
              <InlineField
                label="Payment Terms" field="defaultPaymentTermId" type="select" options={paymentTermOptions}
                value={contact.defaultPaymentTermId || ''} editable={isAdmin}
                onSave={(field, val) => saveField(field, val || null)}
              />
              <InlineField
                label="Default Currency" field="defaultCurrency" type="select" options={CURRENCY_OPTIONS}
                value={contact.defaultCurrency || ''} editable={isAdmin}
                onSave={(field, val) => saveField(field, val || null)}
              />
            </Panel>

            <Panel icon={<Tag size={14} />} title="Tags">
              <TagPicker
                value={contact.tags || []}
                options={tagOptions}
                editable={isAdmin}
                onChange={(nextIds) => {
                  const prev = contact.tags || [];
                  const prevNames = contact.tagNames || [];
                  setContact((c) => ({
                    ...c,
                    tags: nextIds,
                    tagNames: nextIds.map((id) => tagOptions.find((o) => o.value === id)?.label || id),
                  }));
                  contactsApi.update(orgSlug, contactId, { tags: nextIds })
                    .then(() => showToast('Tags updated'))
                    .catch((err) => {
                      // TagPicker is fire-and-forget, so the revert is ours.
                      setContact((c) => ({ ...c, tags: prev, tagNames: prevNames }));
                      showToast(err.message || 'Failed to save tags', 'error');
                    });
                }}
              />
            </Panel>
          </div>

          {isCompany && (
            <Panel
              icon={<Users size={14} />}
              title={`Contacts at ${contact.name}`}
              flush
              actions={isAdmin ? (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <Button variant="secondary" size="sm" iconLeft={<Plus size={14} />}
                  onClick={() => { setNewPersonError(''); setNewPerson({ name: '', jobTitle: '', email: '', phone: '' }); }}>
                  New person
                </Button>
                <EntityLookup
                  variant="button"
                  triggerLabel="Link existing"
                  editable
                  placeholder="Search people…"
                  search={searchIndividuals}
                  onCreate={createIndividual}
                  onSelect={(_f, id) => handleAddPerson(id)}
                />
                </div>
              ) : null}
            >
              <DataTable
                columns={[
                  {
                    key: 'name', header: 'Name',
                    render: (c) => (
                      <Link to={orgPath(`/contacts/${c._id}`)} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <Avatar name={c.name} size="sm" />
                        <span style={{ color: 'var(--fg, #eef2f6)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.name}</span>
                      </Link>
                    ),
                  },
                  { key: 'jobTitle', header: 'Job Title', render: (c) => (c.jobTitle ? <Chip>{c.jobTitle}</Chip> : '—') },
                  { key: 'email', header: 'Email', muted: true },
                  { key: 'phone', header: 'Phone', muted: true },
                  ...(isAdmin ? [{
                    key: '_actions', header: '', width: 44, align: 'right',
                    render: (c) => (
                      <button
                        type="button"
                        title="Delete contact"
                        aria-label={`Delete ${c.name}`}
                        onClick={(e) => { e.stopPropagation(); setConfirmDelete({ kind: 'child', item: c }); }}
                        style={{ display: 'grid', placeItems: 'center', color: 'var(--fg-4, #828e9f)' }}
                      >
                        <Trash2 size={14} />
                      </button>
                    ),
                  }] : []),
                ]}
                rows={childContacts}
                rowKey={(c) => c._id}
                resizable={false}
                empty={(
                  <EmptyState icon={<Users size={22} />} title="No people linked yet" compact>
                    {isAdmin ? 'Use “New person” to add someone, or “Link existing” to pick a contact already in Rivvra.' : 'Nobody is linked to this company.'}
                  </EmptyState>
                )}
              />
            </Panel>
          )}

          <Panel icon={<FileText size={14} />} title="Internal Notes">
            <InlineField
              label="Notes" field="internalNotes" type="textarea" value={contact.internalNotes}
              editable={isAdmin} onSave={saveField}
              placeholder="Add internal notes about this contact…"
            />
          </Panel>
        </div>
      )}

      {/* ── Activities (legacy island) ── */}
      {activeTab === 'activities' && (
        <>
          <ActivityPanelV2 orgSlug={orgSlug} entityType="crm_contact" entityId={contactId} canEdit={isAdmin} />
          <div style={{ marginTop: 16 }}>
            <SignRequestWidgetV2
              orgSlug={orgSlug}
              linkedModel="contact"
              linkedId={contactId}
              prefillData={{
                name: contact.name || '', email: contact.email || '',
                phone: contact.phone || '', company: contact.parentCompanyName || '',
              }}
            />
          </div>
        </>
      )}

      {/* ── Pipeline ── */}
      {activeTab === 'pipeline' && (
        <Panel
          icon={<Briefcase size={14} />}
          title="Pipeline"
          actions={<Chip>{pipelineLoading ? '…' : `${opportunities.length} deal${opportunities.length !== 1 ? 's' : ''}`}</Chip>}
        >
          {pipelineLoading ? (
            <div style={{ display: 'grid', placeItems: 'center', padding: 24 }}><Spinner /></div>
          ) : opportunities.length === 0 ? (
            <EmptyState icon={<Briefcase size={22} />} title="No deals yet" compact>
              Opportunities linked to this contact will appear here.
            </EmptyState>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {opportunities.map((opp) => (
                <button
                  key={opp._id}
                  type="button"
                  onClick={() => navigate(withFromContext(orgPath(`/crm/opportunities/${opp._id}`), 'crm_contact', contactId))}
                  style={{
                    display: 'block', width: '100%', textAlign: 'left', padding: 12,
                    borderRadius: 'var(--r-2, 10px)', background: 'var(--surface-2, #141b24)',
                    boxShadow: 'inset 0 0 0 1px var(--line, rgba(255,255,255,.07))',
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <span style={{ font: "550 13px/1.4 'Inter', system-ui, sans-serif", color: 'var(--fg, #eef2f6)' }}>{opp.name}</span>
                    {opp.isLost
                      ? <Chip tone="danger">Lost</Chip>
                      : opp.wonAt ? <Chip tone="warn">Won</Chip> : <Chip>{opp.stageName || 'Unknown'}</Chip>}
                    {opp.isConverted && <Chip tone="brand">Converted</Chip>}
                  </div>
                  {/* Joined rather than per-item prefixed: legacy hardcoded a
                      leading "· " on every part after the first, so a deal
                      with no revenue opened with a stray separator.
                      Per-currency: the opp's own currency, then the contact's
                      default, then INR. Never a hardcoded ₹. */}
                  <div style={{ font: "450 11.5px/1.5 'Inter', system-ui, sans-serif", color: 'var(--fg-4, #828e9f)' }}>
                    {[
                      opp.expectedRevenue ? formatCurrency(opp.expectedRevenue, opp.currency || contact.defaultCurrency || 'INR') : null,
                      opp.expectedRole || null,
                      opp.salespersonName || null,
                      opp.updatedAt ? fmtDate(opp.updatedAt) : null,
                    ].filter(Boolean).join(' · ')}
                  </div>
                </button>
              ))}
            </div>
          )}
        </Panel>
      )}

      {/* ── Engagement ── */}
      {activeTab === 'engagement' && (() => {
        const e = engagement?.engagement;
        const meta = e ? engagementMeta(e.status) : null;
        const jobs = engagement?.jobs || [];
        const assignments = engagement?.assignments || [];
        const canOpenAts = !!getAppRole('ats');
        const stat = (label, value) => (
          <div key={label} style={{ padding: '10px 12px', borderRadius: 'var(--r-2, 10px)', background: 'var(--surface-2, #141b24)', boxShadow: 'inset 0 0 0 1px var(--line, rgba(255,255,255,.07))', minWidth: 0 }}>
            <div style={{ font: "450 11px/1.3 'Inter', system-ui, sans-serif", color: 'var(--fg-4, #828e9f)', textTransform: 'uppercase', letterSpacing: '.04em' }}>{label}</div>
            <div style={{ font: "600 18px/1.3 'Inter', system-ui, sans-serif", color: 'var(--fg, #eef2f6)', marginTop: 2 }}>{value}</div>
          </div>
        );
        const jobColumns = [
          { key: 'name', header: 'Job', width: 260, render: (j) => <span style={{ color: 'var(--fg)', fontWeight: 550 }}>{j.name}</span> },
          { key: 'status', header: 'Status', width: 100, render: (j) => { const m = JOB_STATUS_META[j.status] || { label: j.status || '—', tone: 'neutral' }; return <Chip tone={m.tone}>{m.label}</Chip>; } },
          { key: 'hires', header: 'Hired', width: 80, align: 'right', render: (j) => `${j.hiredCount}/${j.expectedHires}` },
          { key: 'createdAt', header: 'Received', width: 110, muted: true, render: (j) => fmtDate(j.createdAt) },
          { key: 'closedAt', header: 'Closed', width: 110, muted: true, render: (j) => j.closedAt ? fmtDate(j.closedAt) : null },
          { key: 'accountOwnerName', header: 'Account owner', width: 150, muted: true },
        ];
        const asgColumns = [
          { key: 'employeeName', header: 'Consultant', width: 220, render: (a) => <span style={{ color: 'var(--fg)', fontWeight: 550 }}>{a.employeeName}</span> },
          { key: 'projectName', header: 'Project', width: 200, muted: true },
          { key: 'status', header: 'Status', width: 100, render: (a) => <Chip tone={a.status === 'active' ? 'brand' : 'neutral'} dot={a.status === 'active'}>{a.status === 'active' ? 'Active' : 'Ended'}</Chip> },
          { key: 'startDate', header: 'Start', width: 110, muted: true, render: (a) => fmtDate(a.startDate) },
          { key: 'endDate', header: 'End', width: 110, muted: true, render: (a) => a.endDate ? fmtDate(a.endDate) : null },
        ];
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Panel
              icon={<Activity size={14} />}
              title="Engagement"
              actions={meta && <Chip tone={meta.tone} dot>{meta.label}</Chip>}
            >
              {engagementLoading && !engagement ? (
                <div style={{ display: 'grid', placeItems: 'center', padding: 24 }}><Spinner /></div>
              ) : !e ? (
                <EmptyState icon={<Activity size={22} />} title="No engagement data" compact>
                  {contact.type === 'individual'
                    ? 'Link this person to a company to see its engagement.'
                    : 'Jobs, placements and assignments for this company will be summarised here.'}
                </EmptyState>
              ) : (
                <>
                  {engagement.inheritedFrom && (
                    <div style={{ font: "450 12px/1.5 'Inter', system-ui, sans-serif", color: 'var(--fg-3, #a4adb9)', marginBottom: 10 }}>
                      Showing engagement for{' '}
                      <Link to={orgPath(`/contacts/${engagement.inheritedFrom._id}?tab=engagement`)} style={{ color: 'var(--brand, #22c55e)' }}>{String(engagement.inheritedFrom.name || '').trim()}</Link>.
                    </div>
                  )}
                  <div style={{ font: "450 12.5px/1.5 'Inter', system-ui, sans-serif", color: 'var(--fg-3, #a4adb9)', marginBottom: 12 }}>{meta.hint}.</div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
                    {stat('Active assignments', e.activeAssignments || 0)}
                    {stat('Ended assignments', e.endedAssignments || 0)}
                    {stat('Jobs received', e.totalJobs || 0)}
                    {stat('Open jobs', e.openJobs || 0)}
                    {stat('Hires', e.hires || 0)}
                    {stat('Last engaged', e.lastEngagedAt ? fmtDate(e.lastEngagedAt) : '—')}
                  </div>
                  {(e.opportunities || 0) > 0 && (
                    <div style={{ font: "450 12px/1.5 'Inter', system-ui, sans-serif", color: 'var(--fg-4, #828e9f)', marginTop: 10 }}>
                      {e.opportunities} opportunit{e.opportunities === 1 ? 'y' : 'ies'} in CRM ({e.wonOpportunities || 0} won, {e.lostOpportunities || 0} lost) —{' '}
                      <button type="button" onClick={() => setActiveTab('pipeline')} style={{ color: 'var(--brand, #22c55e)', background: 'none', border: 0, padding: 0, font: 'inherit', cursor: 'pointer' }}>see pipeline</button>
                    </div>
                  )}
                </>
              )}
            </Panel>

            {e && (
              <Panel icon={<Briefcase size={14} />} title="Jobs received" actions={<Chip>{jobs.length}</Chip>}>
                {jobs.length === 0 ? (
                  <EmptyState icon={<Briefcase size={22} />} title="No jobs yet" compact>This client has not sent a job position.</EmptyState>
                ) : (
                  <DataTable
                    columns={jobColumns}
                    rows={jobs}
                    rowKey="_id"
                    onRowClick={canOpenAts ? (j) => navigate(orgPath(`/ats/jobs/${j._id}`)) : undefined}
                  />
                )}
              </Panel>
            )}

            {e && (
              <Panel icon={<Users size={14} />} title="Assignments" actions={<Chip>{assignments.length}</Chip>}>
                {assignments.length === 0 ? (
                  <EmptyState icon={<Users size={22} />} title="No assignments" compact>No consultant has been placed with this client on a project.</EmptyState>
                ) : (
                  <DataTable columns={asgColumns} rows={assignments} rowKey={(a, i) => `${a.employeeId}-${i}`} />
                )}
              </Panel>
            )}
          </div>
        );
      })()}

      {/* ── Attachments ── */}
      {activeTab === 'attachments' && (
        <Panel
          icon={<Paperclip size={14} />}
          title="Attachments"
          actions={<Chip>{attachments.length} file{attachments.length !== 1 ? 's' : ''}</Chip>}
        >
          {isAdmin && (
            <label
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                padding: '12px 16px', marginBottom: 12, cursor: attachUploading ? 'default' : 'pointer',
                borderRadius: 'var(--r-2, 10px)', border: '1.5px dashed var(--line-2, rgba(255,255,255,.11))',
                font: "450 12.5px/1 'Inter', system-ui, sans-serif", color: 'var(--fg-4, #828e9f)',
              }}
            >
              {attachUploading ? <><Spinner size={14} /> Uploading…</> : <><Upload size={15} /> Click to upload a file</>}
              <input
                type="file"
                style={{ display: 'none' }}
                disabled={attachUploading}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setAttachUploading(true);
                  try {
                    await contactsApi.uploadAttachment(orgSlug, contactId, file);
                    showToast('File uploaded');
                    await loadAttachments();
                  } catch (err) {
                    showToast(err.message || 'Upload failed', 'error');
                  } finally {
                    setAttachUploading(false);
                    e.target.value = '';
                  }
                }}
              />
            </label>
          )}

          {attachLoading ? (
            <div style={{ display: 'grid', placeItems: 'center', padding: 24 }}><Spinner /></div>
          ) : attachments.length === 0 ? (
            <EmptyState icon={<Paperclip size={22} />} title="No attachments" compact>
              {isAdmin ? 'Upload a file to attach it to this contact.' : 'Nothing has been attached to this contact.'}
            </EmptyState>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {attachments.map((doc) => {
                const isImage = doc.mimeType?.startsWith('image/');
                const isPdf = doc.mimeType === 'application/pdf';
                const previewable = isImage || isPdf;
                const openDoc = () => {
                  if (previewable) { setPreviewDoc(doc); return; }
                  const url = contactsApi.getAttachmentUrl(orgSlug, contactId, doc._id);
                  fetch(url, { headers: authHeaders() })
                    .then((r) => r.blob())
                    .then((blob) => {
                      const a = document.createElement('a');
                      a.href = URL.createObjectURL(blob);
                      a.download = doc.filename;
                      a.click();
                    })
                    .catch(() => showToast('Download failed', 'error'));
                };
                return (
                  <div
                    key={doc._id}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 12, padding: 10,
                      borderRadius: 'var(--r-2, 10px)', background: 'var(--surface-2, #141b24)',
                      boxShadow: 'inset 0 0 0 1px var(--line, rgba(255,255,255,.07))',
                    }}
                  >
                    <button
                      type="button"
                      onClick={openDoc}
                      style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, textAlign: 'left', background: 'transparent' }}
                      title={previewable ? 'Preview' : 'Download'}
                    >
                      <span style={{
                        width: 34, height: 34, flexShrink: 0, display: 'grid', placeItems: 'center',
                        borderRadius: 'var(--r-1, 7px)', background: 'var(--surface-3, #1c242f)',
                      }}>
                        {isImage ? <Eye size={15} style={{ color: 'var(--info, #38bdf8)' }} />
                          : isPdf ? <FileText size={15} style={{ color: 'var(--danger, #ef4444)' }} />
                            : <Paperclip size={15} style={{ color: 'var(--fg-4, #828e9f)' }} />}
                      </span>
                      <span style={{ minWidth: 0 }}>
                        <span style={{ display: 'block', font: "450 13px/1.4 'Inter', system-ui, sans-serif", color: 'var(--fg, #eef2f6)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {doc.filename}
                        </span>
                        <span style={{ display: 'block', font: "450 11px/1.4 'Inter', system-ui, sans-serif", color: 'var(--fg-4, #828e9f)' }}>
                          {doc.size ? `${(doc.size / 1024).toFixed(0)} KB` : ''}{doc.uploadedAt ? ` · ${fmtDate(doc.uploadedAt)}` : ''}
                        </span>
                      </span>
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete({ kind: 'attachment', item: doc })}
                        title="Delete"
                        aria-label={`Delete ${doc.filename}`}
                        style={{ display: 'grid', placeItems: 'center', color: 'var(--fg-4, #828e9f)', flexShrink: 0 }}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {previewDoc && (
            <DocumentPreviewModal
              filename={previewDoc.filename}
              mimeType={previewDoc.mimeType}
              fetchUrl={contactsApi.getAttachmentUrl(orgSlug, contactId, previewDoc._id)}
              onClose={() => setPreviewDoc(null)}
            />
          )}
        </Panel>
      )}

      {/* ── Archive ── */}
      <Modal
        open={showTransfer}
        onClose={transferring ? undefined : () => setShowTransfer(false)}
        size="sm"
        icon={<Users size={16} />}
        title={contact.salespersonId ? `Transfer ${contact.name}` : `Assign ${contact.name}`}
        sub={transferTo === '__none__' ? 'Leave this client with no salesperson.' : 'The new salesperson gets this client and the account-manager incentive on anything paid from now on.'}
        footer={(
          <>
            <Button variant="ghost" size="sm" disabled={transferring} onClick={() => setShowTransfer(false)}>Cancel</Button>
            <Button variant="primary" size="sm" disabled={transferring || !transferTo} onClick={handleTransfer}>
              {transferring ? 'Saving…' : transferTo === '__none__' ? 'Remove salesperson' : contact.salespersonId ? 'Transfer' : 'Assign'}
            </Button>
          </>
        )}
      >
        <div style={{ display: 'grid', gap: 12, font: "450 13px/1.5 'Inter', system-ui, sans-serif", color: 'var(--fg-2)' }}>
          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ font: "550 12.5px/1.3 'Inter', system-ui, sans-serif", color: 'var(--fg)' }}>Transfer to</span>
            <select
              value={transferTo}
              onChange={(e) => setTransferTo(e.target.value)}
              aria-label="Transfer to"
              style={{ font: 'inherit', padding: '9px 10px', borderRadius: 'var(--r-2, 10px)', border: '1px solid var(--border)', background: 'var(--surface-2)', color: 'var(--fg)' }}
            >
              <option value="">Select a salesperson…</option>
              {(transferOpts?.candidates || []).map((c) => <option key={c.employeeId} value={c.employeeId}>{c.name}</option>)}
              {transferOpts?.canUnassign && <option value="__none__">— No salesperson —</option>}
            </select>
          </label>
          {transferTo === '__none__' ? (
            <div>
              The client and its contact people will have no salesperson. It then goes to whoever wins a job here first. Open opportunities and jobs stay with whoever has them.
            </div>
          ) : (<>
          <div>
            Moves with the client: its contact people, {contact.salespersonName ? `${contact.salespersonName}'s` : 'the current'} open opportunities here, and the account owner on their open and on-hold jobs and applications in progress.
          </div>
          <div style={{ color: 'var(--fg-3)' }}>
            Stays as it is: won and lost opportunities, closed jobs, past hires, and incentive drafts already created.
            {transferOpts?.mode === 'self' ? ' Your team lead is notified.' : ''}
          </div>
          </>)}
        </div>
      </Modal>
      <Modal
        open={!!newPerson}
        onClose={savingPerson ? undefined : () => setNewPerson(null)}
        size="sm"
        icon={<User size={16} />}
        title={`New person at ${contact.name}`}
        sub="Creates a contact and links it to this company."
        footer={(
          <>
            <Button variant="ghost" size="sm" disabled={savingPerson} onClick={() => setNewPerson(null)}>Cancel</Button>
            <Button variant="primary" size="sm" disabled={savingPerson || !(newPerson?.name || '').trim()} onClick={saveNewPerson}>
              {savingPerson ? 'Saving…' : 'Add person'}
            </Button>
          </>
        )}
      >
        {newPerson && (
          <form
            onSubmit={(e) => { e.preventDefault(); saveNewPerson(); }}
            style={{ display: 'grid', gap: 12, font: "450 13px/1.5 'Inter', system-ui, sans-serif", color: 'var(--fg-2)' }}
          >
            {[
              ['name', 'Name', 'text', true],
              ['jobTitle', 'Job title', 'text', false],
              ['email', 'Email', 'email', false],
              ['phone', 'Phone', 'tel', false],
            ].map(([key, label, type, required]) => (
              <label key={key} style={{ display: 'grid', gap: 6 }}>
                <span style={{ font: "550 12.5px/1.3 'Inter', system-ui, sans-serif", color: 'var(--fg)' }}>
                  {label}{required ? ' *' : ''}
                </span>
                <input
                  type={type}
                  value={newPerson[key]}
                  autoFocus={key === 'name'}
                  disabled={savingPerson}
                  onChange={(e) => { const v = e.target.value; setNewPerson((p) => ({ ...p, [key]: v })); }}
                  style={{ font: 'inherit', padding: '9px 10px', borderRadius: 'var(--r-2, 10px)', border: '1px solid var(--border)', background: 'var(--surface-2)', color: 'var(--fg)' }}
                />
              </label>
            ))}
            {newPersonError && <div style={{ color: 'var(--danger, #ef4444)' }}>{newPersonError}</div>}
            <button type="submit" hidden />
          </form>
        )}
      </Modal>
      <NewRequirementModal
        open={showRequirement}
        onClose={() => setShowRequirement(false)}
        contact={isCompany ? null : contact}
        companyName={isCompany ? contact.name : ''}
        companyId={isCompany ? contact._id : ''}
      />
      <Modal
        open={showArchiveModal}
        onClose={archiving ? undefined : () => setShowArchiveModal(false)}
        tone="warn"
        icon={<Archive size={16} />}
        title={`Archive ${isCompany ? 'company' : 'contact'}`}
        sub={`${contact.name} will be hidden from list views and become read-only. You can restore it at any time.`}
        footer={(
          <>
            <span style={{ flex: 1 }} />
            <Button variant="ghost" size="sm" disabled={archiving} onClick={() => setShowArchiveModal(false)}>Cancel</Button>
            <Button variant="secondary" size="sm" disabled={archiving} onClick={() => handleArchive(false)}>
              Archive {isCompany ? 'company' : 'contact'} only
            </Button>
            {isCompany && archivePreview?.dependencies?.some((d) => d.type === 'contacts_individual') && (
              <Button variant="primary" size="sm" disabled={archiving} onClick={() => handleArchive(true)}>
                Archive with child contacts
              </Button>
            )}
          </>
        )}
      >
        {archivePreview === null ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, font: "450 12px/1.4 'Inter', system-ui, sans-serif", color: 'var(--fg-4, #828e9f)' }}>
            <Spinner size={13} /> Checking linked records…
          </div>
        ) : archivePreview.dependencies?.length > 0 ? (
          <div style={{
            padding: 12, borderRadius: 'var(--r-2, 10px)',
            background: 'color-mix(in srgb, var(--warn, #f59e0b) 8%, transparent)',
            boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--warn, #f59e0b) 22%, transparent)',
          }}>
            <p style={{ font: "550 11.5px/1.4 'Inter', system-ui, sans-serif", color: 'var(--warn, #f59e0b)', marginBottom: 6 }}>Linked records</p>
            <ul style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              {archivePreview.dependencies.map((d, i) => (
                <li key={i} style={{ font: "450 12px/1.5 'Inter', system-ui, sans-serif", color: 'var(--fg-2, #c3ccd6)' }}>
                  {d.label}
                  {d.informational && <span style={{ color: 'var(--fg-4, #828e9f)' }}> (won&apos;t be archived)</span>}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Modal>

      {/* ── Delete ── */}
      <Modal
        open={showDeleteModal}
        onClose={deleting ? undefined : () => setShowDeleteModal(false)}
        tone="danger"
        icon={<Trash2 size={16} />}
        title={`Delete ${isCompany ? 'company' : 'contact'}`}
        sub={`${contact.name} will be permanently removed. This cannot be undone.`}
        footer={(
          <>
            <span style={{ flex: 1 }} />
            <Button variant="ghost" size="sm" disabled={deleting} onClick={() => setShowDeleteModal(false)}>Cancel</Button>
            <Button variant="primary" size="sm" disabled={deleting} onClick={() => handleDelete()}>
              {deleting ? 'Deleting…' : 'Delete'}
            </Button>
          </>
        )}
      >
        {isCompany && childContacts.length > 0 && (
          <p style={{ font: "450 12.5px/1.5 'Inter', system-ui, sans-serif", color: 'var(--danger, #ef4444)' }}>
            This also deletes {childContacts.length} related individual contact{childContacts.length !== 1 ? 's' : ''}.
          </p>
        )}
      </Modal>

      {/* ── Delete blocked by FK references (409) ── */}
      <Modal
        open={!!deleteConflict}
        onClose={deleting ? undefined : () => { setDeleteConflict(null); setReassignTarget(null); setDeleting(false); }}
        tone="danger"
        size="md"
        icon={<Trash2 size={16} />}
        title={`Can't delete ${contact.name}`}
        sub={`Referenced by ${deleteConflict?.totalRefs || 0} other record${(deleteConflict?.totalRefs || 0) === 1 ? '' : 's'}. Move them to another ${contact?.type === 'company' ? 'company' : 'contact'} and delete, or force the delete and leave them orphaned.`}
        footer={(
          <>
            <span style={{ flex: 1 }} />
            <Button variant="ghost" size="sm" disabled={deleting} onClick={() => { setDeleteConflict(null); setReassignTarget(null); setDeleting(false); }}>Cancel</Button>
            <Button
              variant="primary"
              size="sm"
              disabled={deleting || !reassignTarget}
              title={reassignTarget ? '' : 'Pick where these records should go first'}
              onClick={() => handleDelete({ reassignTo: reassignTarget.value })}
            >
              {deleting ? 'Moving…' : 'Reassign & delete'}
            </Button>
            <Button variant="ghost" size="sm" disabled={deleting} onClick={() => handleDelete({ force: true })}>
              {deleting ? 'Deleting…' : 'Force delete anyway'}
            </Button>
          </>
        )}
      >
        {deleteConflict && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ borderRadius: 'var(--r-2, 10px)', boxShadow: 'inset 0 0 0 1px var(--line, rgba(255,255,255,.07))', overflow: 'hidden' }}>
              {Object.entries(deleteConflict.references || {}).filter(([, n]) => n > 0).map(([key, count], i) => (
                <div key={key} style={{
                  display: 'flex', justifyContent: 'space-between', padding: '7px 12px',
                  borderTop: i === 0 ? 'none' : '1px solid var(--line, rgba(255,255,255,.07))',
                  font: "450 12px/1.5 'Inter', system-ui, sans-serif", color: 'var(--fg-2, #c3ccd6)',
                }}>
                  <span>{REFERENCE_LABELS[key] || key}</span>
                  <span style={{ color: 'var(--danger, #ef4444)', fontWeight: 550 }}>{count}</span>
                </div>
              ))}
            </div>

            {/* Move the records somewhere instead of stranding them. Picking a
                target enables "Reassign & delete"; leaving it empty leaves only
                the force option, which is what used to be the ONLY way out. */}
            <div style={{
              borderRadius: 'var(--r-2, 10px)', padding: 12,
              boxShadow: 'inset 0 0 0 1px var(--line, rgba(255,255,255,.07))',
              display: 'flex', flexDirection: 'column', gap: 8,
            }}>
              <p style={{ font: "550 10.5px/1.4 'Inter', system-ui, sans-serif", textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--fg-4, #828e9f)' }}>
                Move these records to
              </p>
              <EntityLookup
                variant="inline"
                editable
                value={reassignTarget?.value || ''}
                displayValue={reassignTarget?.label || ''}
                placeholder={`Search ${contact?.type === 'company' ? 'companies' : 'people'}…`}
                search={searchReassignTargets}
                /* Picking only fills this draft — nothing is written until
                   "Reassign & delete" — so no green "saved" tick. */
                confirmsSave={false}
                onSelect={(_f, value) => {
                  if (!value) { setReassignTarget(null); return; }
                  const opt = reassignOptionsRef.current.find((o) => o.value === value);
                  setReassignTarget(opt || { value, label: '' });
                }}
              />
              {reassignTarget && (
                <p style={{ font: "450 11.5px/1.5 'Inter', system-ui, sans-serif", color: 'var(--fg-3, #9aa6b4)' }}>
                  All {deleteConflict.totalRefs} record(s) will point at <strong>{reassignTarget.label}</strong>, then {contact?.name} is deleted. Nothing is orphaned.
                </p>
              )}
            </div>
            {deleteConflict.samples?.invoices?.length > 0 && (
              <div>
                <p style={{ font: "550 10.5px/1.4 'Inter', system-ui, sans-serif", textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--fg-4, #828e9f)', marginBottom: 4 }}>Sample invoices</p>
                <ul style={{ paddingLeft: 16 }}>
                  {deleteConflict.samples.invoices.map((inv) => (
                    <li key={inv._id} style={{ listStyle: 'disc', font: "450 12px/1.6 'Inter', system-ui, sans-serif", color: 'var(--fg-2, #c3ccd6)' }}>
                      {inv.invoiceNumber || inv._id}{inv.type === 'credit_note' ? ' (credit note)' : ''}{inv.status ? ` — ${inv.status}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {deleteConflict.samples?.childContacts?.length > 0 && (
              <div>
                <p style={{ font: "550 10.5px/1.4 'Inter', system-ui, sans-serif", textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--fg-4, #828e9f)', marginBottom: 4 }}>Sample child contacts</p>
                <ul style={{ paddingLeft: 16 }}>
                  {deleteConflict.samples.childContacts.map((c) => (
                    <li key={c._id} style={{ listStyle: 'disc', font: "450 12px/1.6 'Inter', system-ui, sans-serif", color: 'var(--fg-2, #c3ccd6)' }}>
                      {c.name}{c.email ? ` — ${c.email}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Child-contact and attachment deletes. `danger`, so Enter does not
          confirm — see ds/Overlay/ConfirmDialog. */}
      <ConfirmDialog
        open={!!confirmDelete}
        title={confirmDelete?.kind === 'child' ? 'Delete contact?' : confirmDelete?.kind === 'attachment' ? 'Delete attachment?' : ''}
        message={
          confirmDelete?.kind === 'child'
            ? `Delete contact "${confirmDelete.item?.name}"? This cannot be undone.`
            : confirmDelete?.kind === 'attachment'
              ? `Delete "${confirmDelete.item?.filename}"? This cannot be undone.`
              : ''
        }
        confirmLabel="Delete"
        danger
        busy={!!confirmDelete?.busy}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (!confirmDelete) return;
          setConfirmDelete((p) => p && { ...p, busy: true });
          try {
            if (confirmDelete.kind === 'child') {
              const child = confirmDelete.item;
              const res = await contactsApi.delete(orgSlug, child._id);
              if (res.status === 409) {
                showToast('Contact has linked records and can’t be deleted here. Open the contact to review.', 'error');
              } else if (res.success) {
                showToast('Contact deleted');
                setChildContacts((prev) => prev.filter((c) => c._id !== child._id));
              } else {
                showToast(res.error || 'Failed to delete', 'error');
              }
            } else if (confirmDelete.kind === 'attachment') {
              await contactsApi.deleteAttachment(orgSlug, contactId, confirmDelete.item._id);
              showToast('Attachment deleted');
              await loadAttachments();
            }
          } catch (err) {
            showToast(err?.message || 'Failed to delete', 'error');
          } finally {
            setConfirmDelete(null);
          }
        }}
      />
    </div>
  );
}
