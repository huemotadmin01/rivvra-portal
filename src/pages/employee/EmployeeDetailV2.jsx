import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useOrg } from '../../context/OrgContext';
import { usePlatform } from '../../context/PlatformContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import employeeApi from '../../utils/employeeApi';
import api, { authHeaders } from '../../utils/api';
import assetApi from '../../utils/assetApi';
import { getPublicPlatformSetting } from '../../utils/payrollApi';
import timesheetApi from '../../utils/timesheetApi';
import AssetClearance from '../../components/employee/AssetClearance';
import FnFSettlement from '../../components/employee/FnFSettlement';
import { usePageTitle } from '../../hooks/usePageTitle';
import useCompanyScoped404 from '../../hooks/useCompanyScoped404';
import { InlineField, InlineComboField, Panel, Button } from '../../components/ds';
import { getFieldPermission } from '../../config/employeeFieldPermissions';
import { formatDateUTC, toDateInputValue, todayStr } from '../../utils/dateUtils';
import { currencySymbol as currencySymbolOf } from '../../utils/formatCurrency';
import { getAddressLocale, validateZip } from '../../utils/addressLocale';
import {
  Building2,
  Calendar,
  Phone,
  Mail,
  MapPin,
  Shield,
  User,
  IndianRupee,
  Loader2,
  Briefcase,
  Link2,
  UserPlus,
  Rocket,
  GraduationCap,
  Users,
  FileText,
  Send,
  Trash2,
  AlertTriangle,
  PenLine,
  Plus,
  X,
  History,
  TrendingUp,
  ChevronDown,
  ChevronUp,
  Clock,
  Upload,
  Download,
  Package,
  ExternalLink,
  Eye,
  CalendarX, FileSignature,
} from 'lucide-react';
import InviteEmployeeModal from '../../components/employee/InviteEmployeeModal';
import LaunchPlanModal from '../../components/employee/LaunchPlanModal';
import AppointmentLetterModal from '../../components/employee/AppointmentLetterModal';
import ConsultantAgreementModal from '../../components/employee/ConsultantAgreementModal';
import FullTimeOfferModal from '../../components/employee/FullTimeOfferModal';
import ExitLetterModal from '../../components/employee/ExitLetterModal';
import PlanProgress from '../../components/employee/PlanProgress';
import ActivityPanelV2 from '../../components/shared/v2/ActivityPanelV2';
import SignRequestWidgetV2 from '../../components/shared/v2/SignRequestWidgetV2';
import DocumentPreviewModal from '../../components/shared/DocumentPreviewModal';
import ReleaseDocumentsPanel from '../../components/employee/ReleaseDocumentsPanel';
import { withFromContext } from '../../utils/entityDescribe';
import ComboSelect from '../../components/ComboSelect';
import QuickAddClientModal from '../../components/QuickAddClientModalV2';
import AssignmentDocs from '../../components/employee/AssignmentDocs';
import { Paperclip } from 'lucide-react';
import OnboardingTimelinePanel from '../../components/employee/OnboardingTimelinePanel';
import OnboardingCorrectionModal from '../../components/employee/OnboardingCorrectionModal';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatDate(val) {
  return formatDateUTC(val);
}

function formatCurrency(val) {
  if (val == null) return null;
  return `\u20B9${Number(val).toLocaleString()}`;
}

function getInitials(name) {
  if (!name) return '?';
  return name
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

// ---------------------------------------------------------------------------
// Small reusable pieces
// ---------------------------------------------------------------------------

function Badge({ children, className }) {
  return (
    <span
      className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${className}`}
    >
      {children}
    </span>
  );
}

function InfoRow({ label, value }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-2 py-2">
      <span className="text-dark-400 text-sm">{label}</span>
      <span className="text-white text-sm">{value ?? '\u2014'}</span>
    </div>
  );
}

/**
 * Resolve an employee FK (manager / sourcedByEmployeeId) to the same chip
 * shape the EmployeePicker trigger renders \u2014 "Name  #empId". Keeps the
 * read-mode display visually identical to the editing-mode trigger so
 * the InlineField transition between them feels seamless instead of
 * snapping between two layouts.
 *
 * If `idValue` is null/empty, return null \u2014 the field is cleared and the
 * InlineField renders its em-dash placeholder. Critically, do NOT fall
 * through to `fallbackName` in that case: a stale pre-resolved name
 * (e.g. emp.managerName left over from before the clear) would otherwise
 * make a freshly-cleared field still display the old name until the page
 * reloads or the user re-enters edit mode.
 *
 * Fallback is only used when there IS an id but the live options haven't
 * resolved it yet (e.g. managerOptions is still loading on first render),
 * so the API-provided pre-resolved name fills in until the lookup works.
 */
function renderEmployeeChip(options, idValue, fallbackName) {
  const idStr = idValue == null ? '' : String(idValue);
  if (!idStr) return null;
  const match = options.find(o => String(o._id) === idStr);
  if (match) {
    return (
      <span className="inline-flex items-baseline gap-1.5">
        <span>{match.fullName}</span>
        {match.employeeId && (
          <span className="text-dark-500 text-xs">#{match.employeeId}</span>
        )}
      </span>
    );
  }
  return fallbackName || null;
}


// ---------------------------------------------------------------------------
// Employment type / status badge helpers
// ---------------------------------------------------------------------------

const EMPLOYMENT_TYPE_CONFIG = {
  confirmed: { label: 'Confirmed', className: 'bg-emerald-500/10 text-emerald-400' },
  internal_consultant: { label: 'Internal Consultant', className: 'bg-purple-500/10 text-purple-400' },
  external_consultant: { label: 'External Consultant', className: 'bg-blue-500/10 text-blue-400' },
  intern: { label: 'Intern', className: 'bg-amber-500/10 text-amber-400' },
};

function employmentTypeBadge(type, configMap) {
  if (!type) return null;
  const map = configMap || EMPLOYMENT_TYPE_CONFIG;
  const cfg = map[type] || { label: type, className: 'bg-dark-700 text-dark-300' };
  return <Badge className={cfg.className}>{cfg.label}</Badge>;
}

function statusBadge(status) {
  if (!status) return null;
  const lower = status.toLowerCase();
  if (lower === 'active') {
    return <Badge className="bg-green-500/10 text-green-400">Active</Badge>;
  }
  if (lower === 'resigned') {
    return <Badge className="bg-red-500/10 text-red-400">Resigned</Badge>;
  }
  if (lower === 'terminated') {
    return <Badge className="bg-red-600/10 text-red-500">Terminated</Badge>;
  }
  return (
    <Badge className="bg-dark-700 text-dark-400">
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </Badge>
  );
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

// 'PAN Card' is the stored label for every existing upload = the payee's card.
const docSubLabel = (sub) => (sub === 'PAN Card' ? 'PAN Card – Payee' : sub);

export default function EmployeeDetail() {
  const { employeeId } = useParams();
  const navigate = useNavigate();
  const { currentOrg, getAppRole } = useOrg();
  const { orgPath } = usePlatform();
  const { user } = useAuth();
  const { showToast } = useToast();
  const handleScoped404 = useCompanyScoped404('employee');

  const [employee, setEmployee] = useState(null);
  // Employee records use fullName (not name). Previous `employee?.name`
  // never resolved, so the breadcrumb leaf was always empty — most
  // visible on cross-entity arrivals where the trail stopped at the
  // source ("ATS > Applications > Brijesh Shukla") with no indication
  // of which Employee the page actually shows.
  usePageTitle(employee?.fullName);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showLaunchPlanModal, setShowLaunchPlanModal] = useState(false);
  const [showAppointmentLetter, setShowAppointmentLetter] = useState(false); // 2026-10-12
  const [showConsultantAgreement, setShowConsultantAgreement] = useState(false); // 2026-12-03 engagement letter / contractor agreement re-issue
  const [showBond, setShowBond] = useState(false); // 2026-12-02 employment bond
  const [showNda, setShowNda] = useState(false); // 2026-10-12 employee NDA
  const [showFullTimeOffer, setShowFullTimeOffer] = useState(false); // 2026-11-13 intern/consultant → full-time
  const [showLettersMenu, setShowLettersMenu] = useState(false); // 2026-11-13 Letters menu
  const [exitLetterType, setExitLetterType] = useState(null); // 2026-11-29 experience | relieving | internship
  useEffect(() => {
    if (!showLettersMenu) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setShowLettersMenu(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showLettersMenu]);
  const [sendingOnboardingLink, setSendingOnboardingLink] = useState(false);
  const [onboardingRefresh, setOnboardingRefresh] = useState(0);
  const [correctionModal, setCorrectionModal] = useState(null); // { completedAt } | null
  const [resendingInvite, setResendingInvite] = useState(false);
  const [employeeDocs, setEmployeeDocs] = useState([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [docImporting, setDocImporting] = useState(false);
  const [docUploadOpen, setDocUploadOpen] = useState(null); // category key of open dropdown
  const [docUploading, setDocUploading] = useState(null); // category key currently uploading
  const [docPreview, setDocPreview] = useState(null); // { _id, filename, mimeType }
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Employee assets
  const [employeeAssets, setEmployeeAssets] = useState([]);
  const [assetsLoading, setAssetsLoading] = useState(false);

  // Inline editing context
  const [myEmployeeId, setMyEmployeeId] = useState(null); // current user's employee _id
  const [departments, setDepartments] = useState([]);
  const [managerOptions, setManagerOptions] = useState([]);

  // Dynamic employment types
  const [empTypeMap, setEmpTypeMap] = useState(EMPLOYMENT_TYPE_CONFIG);

  useEffect(() => {
    getPublicPlatformSetting('employment_types')
      .then(res => {
        if (res?.items?.length) {
          const colorPool = ['bg-teal-500/10 text-teal-400', 'bg-pink-500/10 text-pink-400', 'bg-cyan-500/10 text-cyan-400', 'bg-rose-500/10 text-rose-400'];
          const merged = { ...EMPLOYMENT_TYPE_CONFIG };
          res.items.forEach((t, i) => {
            if (!merged[t.key]) {
              merged[t.key] = { label: t.label, className: colorPool[i % colorPool.length] };
            } else {
              merged[t.key] = { ...merged[t.key], label: t.label };
            }
          });
          setEmpTypeMap(merged);
        }
      })
      .catch(() => {});
  }, []);

  // Fetch disbursement rules from payroll settings
  useEffect(() => {
    timesheetApi.get('/payroll-settings')
      .then(r => { if (r.data?.disbursementRules) setDisbursementRules(r.data.disbursementRules); })
      .catch(() => {});
  }, []);

  // CTC management state
  const [showSetCtc, setShowSetCtc] = useState(false);
  const [showReviseCtc, setShowReviseCtc] = useState(false);
  const [ctcForm, setCtcForm] = useState({ ctcAnnual: '', effectiveFrom: '', reason: '', employmentType: '' });
  // Cross-reminder nudge: after revising CTC (cost) on a billable employee with
  // an active assignment, prompt to review the client/bill rate — and vice-versa.
  // These are deliberately independent decisions (an appraisal rarely moves the
  // client rate), so this is a non-blocking reminder, never an auto-sync.
  // Shape: { kind: 'rate', assignmentIndex } | { kind: 'ctc' }
  const [crossNudge, setCrossNudge] = useState(null);
  const [ctcSaving, setCtcSaving] = useState(false);
  const [salaryHistory, setSalaryHistory] = useState([]);
  const [salaryHistoryLoading, setSalaryHistoryLoading] = useState(false);

  // Disbursement rules from payroll settings (read-only display)
  const [disbursementRules, setDisbursementRules] = useState(null);

  // Assignment edit modal state
  const [editAssignment, setEditAssignment] = useState(null); // { index, ...assignmentData }
  const [assignmentSaving, setAssignmentSaving] = useState(false);
  const [tsClients, setTsClients] = useState([]);
  const [quickAddClient, setQuickAddClient] = useState(null); // { name } when sub-modal is open

  // Rate revision state
  const [reviseModal, setReviseModal] = useState(null); // { assignmentIndex, currentRates }
  const [reviseForm, setReviseForm] = useState({ effectiveDate: '', billingRate: { daily: '', hourly: '', monthly: '' }, clientBillingRate: { daily: '', hourly: '', monthly: '' }, paidLeavePerMonth: '', reason: '' });
  const [revisingRate, setRevisingRate] = useState(false);
  const [expandedHistory, setExpandedHistory] = useState({});
  const [expandedDocs, setExpandedDocs] = useState({});
  const [editingName, setEditingName] = useState(false);
  const [deletingAssignment, setDeletingAssignment] = useState(null);
  const [sepForm, setSepForm] = useState({ status: '', lwd: '', reason: '', notes: '' });
  const [sepSaving, setSepSaving] = useState(false);
  // 2026-11-11: active direct reports of this employee + who they move to
  // when this employee leaves (separation dialog / leaver banner).
  const [directReports, setDirectReports] = useState([]);
  const [reportsTo, setReportsTo] = useState('');
  const [reportsSaving, setReportsSaving] = useState(false);
  // Audit M1 — confirm modal before firing an irreversible separation.
  const [showSeparationConfirm, setShowSeparationConfirm] = useState(false);
  // Handover prompt — the PROMPTED half of offboarding. Access revocation is
  // automatic on the server; who inherits the leaver's records is a decision
  // only a human can make (this employee had no manager on record, which is
  // exactly why it can't be inferred).
  const [handover, setHandover] = useState(null);   // { owned, members, to, saving, done }
  const openHandover = useCallback(async (userId) => {
    if (!userId || !currentOrg?.slug) return;
    setHandover({ loading: true });
    try {
      const [sum, mem] = await Promise.all([
        api.getMemberDataSummary(currentOrg.slug, userId),
        api.getOrgMembers(currentOrg.slug),
      ]);
      const owned = sum?.owned || {};
      if (!owned.total) { setHandover(null); return; }   // nothing to hand over
      setHandover({
        userId,
        owned,
        members: (mem?.members || []).filter(m => m.status === 'active' && String(m.userId) !== String(userId)),
        to: '',
      });
    } catch (_) { setHandover(null); }
  }, [currentOrg?.slug]);
  // Audit M2 — separation reasons from platform settings (not hardcoded).
  const [separationReasons, setSeparationReasons] = useState([
    'Better opportunity', 'Personal reasons', 'Performance',
    'Redundancy/Layoff', 'Contract end', 'Absconding', 'Mutual agreement', 'Other',
  ]);
  useEffect(() => {
    getPublicPlatformSetting('separation_reasons')
      .then(res => { if (res?.items?.length) setSeparationReasons(res.items.map(r => r.label || r)); })
      .catch(() => {});
  }, []);

  // Extracted so both the inline button (for scheduled exits) and the
  // confirm modal (for actual separations) can invoke the same write.
  const runSeparationSave = useCallback(async () => {
    if (!employee?._id || !currentOrg?.slug) return;
    if (!sepForm.lwd) { showToast('Last Working Date is required', 'error'); return; }
    const effStatus = sepForm.status || 'active';
    setSepSaving(true);
    try {
      const payload = {
        status: effStatus,
        lastWorkingDate: sepForm.lwd,
        separationReason: sepForm.reason || 'Other',
        separationNotes: sepForm.notes || '',
        // Their direct reports move to the manager HR picked (actual
        // separation only — a scheduled exit keeps them until the date).
        ...(effStatus !== 'active' && directReports.length > 0 && reportsTo ? { reassignReportsTo: reportsTo } : {}),
      };
      const res = await employeeApi.update(currentOrg.slug, employee._id, payload);
      if (res.success) {
        setEmployee(prev => prev ? {
          ...prev,
          status: effStatus,
          lastWorkingDate: sepForm.lwd,
          separationReason: payload.separationReason,
          separationNotes: sepForm.notes || '',
        } : prev);
        showToast(effStatus === 'active' ? 'Exit scheduled' : `Employee marked as ${effStatus}`, 'success');
        if (res.reportsMoved?.error) showToast(`Direct reports not moved: ${res.reportsMoved.error}`, 'error');
        else if (res.reportsMoved?.moved) {
          showToast(`${res.reportsMoved.moved} direct report${res.reportsMoved.moved === 1 ? '' : 's'} now report to ${res.reportsMoved.newManagerName}`, 'success');
          setDirectReports([]);
        }
        setShowSeparationConfirm(false);
        // Only for an actual separation, not a scheduled future exit.
        if (effStatus !== 'active' && employee.linkedUserId) openHandover(employee.linkedUserId);
      } else {
        showToast(res.error || res.message || 'Failed to update', 'error');
      }
    } catch (err) {
      showToast(err.message || 'Failed to update', 'error');
    } finally {
      setSepSaving(false);
    }
  }, [employee?._id, currentOrg?.slug, sepForm, showToast, directReports.length, reportsTo]);

  // Pre-fill separation form from employee record (e.g. existing scheduled exit)
  useEffect(() => {
    if (!employee) return;
    const lwdStr = employee.lastWorkingDate
      ? new Date(employee.lastWorkingDate).toISOString().split('T')[0]
      : '';
    setSepForm({
      status: employee.status || 'active',
      lwd: lwdStr,
      reason: employee.separationReason || '',
      notes: employee.separationNotes || '',
    });
  }, [employee?._id, employee?.lastWorkingDate, employee?.status, employee?.separationReason, employee?.separationNotes]);
  const [showEmpTypePrompt, setShowEmpTypePrompt] = useState(false);
  const [pendingEmpType, setPendingEmpType] = useState('');

  const isAdmin = getAppRole('employee') === 'admin';
  const appRole = getAppRole('employee') || 'member';

  // Admins: load who still reports to this person (drives the separation
  // dialog's "new manager" picker and the leaver banner).
  useEffect(() => {
    if (!isAdmin || !employee?._id || !currentOrg?.slug) { setDirectReports([]); return; }
    let live = true;
    employeeApi.getDirectReports(currentOrg.slug, employee._id)
      .then((r) => { if (live && r?.success) setDirectReports(r.reports || []); })
      .catch(() => {});
    return () => { live = false; };
  }, [isAdmin, employee?._id, employee?.status, currentOrg?.slug]);

  const moveDirectReports = async () => {
    if (!reportsTo || !employee?._id) return;
    setReportsSaving(true);
    try {
      const r = await employeeApi.reassignReports(currentOrg.slug, employee._id, reportsTo);
      if (r?.success) {
        showToast(`${r.moved} direct report${r.moved === 1 ? '' : 's'} now report to ${r.newManagerName}`, 'success');
        setDirectReports([]);
        setReportsTo('');
      } else showToast(r?.error || 'Could not move direct reports', 'error');
    } catch (err) {
      showToast(err.message || 'Could not move direct reports', 'error');
    } finally {
      setReportsSaving(false);
    }
  };

  // Determine viewer context for inline editing
  const isSelf = !!(employee && user && employee.linkedUserId === user._id);
  const isDirectReport = !!(employee && myEmployeeId && employee.manager &&
    employee.manager.toString() === myEmployeeId);
  const canInlineEdit = isAdmin || isSelf || isDirectReport;

  // Fetch current user's employee ID (for manager check) + dropdown options
  useEffect(() => {
    if (!currentOrg?.slug) return;
    // Get current user's linked employee (for isDirectReport check)
    if (!isAdmin) {
      employeeApi.getMyProfile(currentOrg.slug)
        .then(res => { if (res.success && res.employee) setMyEmployeeId(res.employee._id); })
        .catch(() => {});
    }
    // Fetch departments + manager options for admin/manager dropdowns
    if (isAdmin || appRole === 'manager' || appRole === 'member') {
      employeeApi.listDepartments(currentOrg.slug)
        .then(res => { if (res.success) setDepartments((res.departments || []).map(d => ({ value: d._id, label: d.name }))); })
        .catch(() => {});
      employeeApi.getManagerOptions(currentOrg.slug)
        .then(res => { if (res.success) setManagerOptions((res.managers || []).map(m => ({
          // Dual-shape: legacy {value,label} for type='select', plus full
          // record fields for type='employee-picker' (which renders the
          // EmployeePicker typeahead and shows fullName + #employeeId chip).
          _id: m._id,
          fullName: m.fullName,
          employeeId: m.employeeId || null,
          designation: m.designation || null,
          value: m._id,
          label: m.fullName,
        }))); })
        .catch(() => {});
    }
    // Fetch client/project options for assignment editing (admin only)
    if (isAdmin) {
      employeeApi.getTimesheetOptions(currentOrg.slug)
        .then(res => {
          if (res.success) {
            setTsClients((res.clients || []).map(c => ({ _id: c._id, name: c.name, defaultCurrency: c.defaultCurrency || null })));
          }
        })
        .catch(() => {});
    }
  }, [currentOrg?.slug, isAdmin, appRole]);

  // Inline save handler
  // 2026-10-28: changing a consultant's PAN / bank account (e.g. salary to a
  // relative's account) needs a reason — the API refuses without one and
  // keeps it in the change history. Promise-based prompt so InlineField's
  // async onSave can await it (cancel = throw → field reverts).
  const [reasonAsk, setReasonAsk] = useState(null); // { label, isPan, resolve }
  const [reasonText, setReasonText] = useState('');
  const [payeeChoice, setPayeeChoice] = useState(''); // '' | 'switch' | 'correct' (PAN only)
  const lastReasonRef = useRef('');
  const askChangeReason = useCallback((label, isPan = false) => new Promise((resolve) => {
    setReasonText(lastReasonRef.current);
    setPayeeChoice('');
    setReasonAsk({ label, isPan, resolve });
  }), []);
  const closeReason = (value) => {
    const r = reasonAsk; setReasonAsk(null);
    if (value) lastReasonRef.current = value;
    r?.resolve(value ? { reason: value, payeeChanged: payeeChoice === 'switch' } : null);
  };

  const handleFieldSave = useCallback(async (field, value) => {
    const slug = currentOrg?.slug;
    if (!slug || !employee) throw new Error('Missing context');

    // Build payload — use dot-notation for nested fields so the backend
    // can $set only the changed sub-field without replacing the entire object.
    const payload = { [field]: value };
    const REASON_FIELDS = { 'bankDetails.pan': 'PAN', 'bankDetails.accountNumber': 'bank account number' };
    if (REASON_FIELDS[field] && !(isSelf && !isAdmin)
        && ['internal_consultant', 'external_consultant'].includes(employee.employmentType)
        && String(value || '').trim().toUpperCase() !== String(employee.bankDetails?.[field.split('.')[1]] || '').trim().toUpperCase()) {
      const answer = await askChangeReason(REASON_FIELDS[field], field === 'bankDetails.pan');
      if (!answer) throw new Error('Change cancelled — a reason is needed for a consultant’s PAN / bank account');
      payload.changeReason = answer.reason;
      if (field === 'bankDetails.pan') payload.payeeChanged = answer.payeeChanged;
    }

    let res;
    if (isSelf && !isAdmin) {
      res = await employeeApi.updateMyProfile(slug, payload);
    } else {
      res = await employeeApi.update(slug, employee._id, payload);
    }

    if (!res.success) throw new Error(res.error || 'Update failed');
    if (res.payeeCardsRelabelled > 0) {
      showToast('The old PAN card is now filed as "PAN Card – Consultant". Upload the new payee\'s PAN card under ID Documents → PAN Card – Payee.', 'info');
      employeeApi.listEmployeeDocs(slug, employee._id)
        .then((fresh) => { if (fresh?.success) setEmployeeDocs(fresh.documents || []); })
        .catch(() => {});
    }

    // Update local state
    setEmployee(prev => {
      if (!prev) return prev;
      if (field.includes('.')) {
        const [parent, child] = field.split('.');
        return { ...prev, [parent]: { ...(prev[parent] || {}), [child]: value } };
      }
      // For department/manager/sourcedBy lookups, keep the pre-resolved
      // display names in sync with the FK so the rest of the UI doesn't
      // read stale data after a save. When the FK is cleared (value falsy)
      // we explicitly null the name — otherwise the stale prev.* leaks
      // through and any consumer falling back to it shows the old name.
      const updated = { ...prev, [field]: value };
      if (field === 'department') {
        const dept = departments.find(d => d.value === value);
        updated.departmentName = value ? (dept?.label || prev.departmentName) : null;
      }
      if (field === 'manager') {
        const mgr = managerOptions.find(m => String(m._id) === String(value ?? ''));
        updated.managerName = value ? (mgr?.fullName || prev.managerName) : null;
      }
      if (field === 'sourcedByEmployeeId') {
        const src = managerOptions.find(m => String(m._id) === String(value ?? ''));
        updated.sourcedByName = value ? (src?.fullName || prev.sourcedByName) : null;
      }
      return updated;
    });
  }, [currentOrg?.slug, employee, isSelf, isAdmin, departments, managerOptions, askChangeReason, showToast]);

  // Helper to get permission for a field
  const fp = useCallback((fieldKey) => {
    return getFieldPermission(fieldKey, appRole, isSelf, isDirectReport);
  }, [appRole, isSelf, isDirectReport]);

  // Open assignment edit modal
  const openEditAssignment = useCallback((index) => {
    const a = employee?.assignments?.[index];
    if (!a) return;
    const br = a.billingRate || {};
    const cbr = typeof a.clientBillingRate === 'number'
      ? { daily: a.clientBillingRate, hourly: '', monthly: '' }
      : (a.clientBillingRate || {});
    setEditAssignment({
      index,
      clientId: a.clientId || '',
      clientName: a.clientName || '',
      projectId: a.projectId || '',
      projectName: a.projectName || '',
      billingRate: { daily: br.daily || '', hourly: br.hourly || '', monthly: br.monthly || '' },
      clientBillingRate: { daily: cbr.daily || '', hourly: cbr.hourly || '', monthly: cbr.monthly || '' },
      clientBillingCurrency: a.clientBillingCurrency || 'INR',
      startDate: toDateInputValue(a.startDate),
      endDate: toDateInputValue(a.endDate),
      status: a.status || 'active',
      paidLeavePerMonth: a.paidLeavePerMonth ?? 0,
      notInvoiced: a.notInvoiced === true,
    });
  }, [employee]);

  // Save assignment changes
  const handleSaveAssignment = useCallback(async () => {
    if (!editAssignment || !currentOrg?.slug || !employee) return;

    // Validate: backend silently drops assignments missing client/project, so
    // catch it here and tell the user instead of letting the row vanish.
    const clientName = (editAssignment.clientName || '').trim();
    if (!clientName && !editAssignment.clientId) {
      showToast('Client is required', 'error');
      return;
    }
    // Project is optional — the server auto-creates/reuses a project named
    // after the client when none is given (each engagement needs its own
    // project; it's the timesheet join key).
    if (editAssignment.endDate && editAssignment.startDate && editAssignment.endDate < editAssignment.startDate) {
      showToast('End date cannot be before start date', 'error');
      return;
    }

    setAssignmentSaving(true);
    try {
      const { index, isNew, ...data } = editAssignment;
      // The input holds a raw string while focused (so "1.5" can be typed at
      // all — clamping per-keystroke ate the decimal point). Coerce back to a
      // bounded number here; blur normally does it, but Save can fire first.
      if (data.paidLeavePerMonth !== undefined) {
        const plm = Number(data.paidLeavePerMonth);
        data.paidLeavePerMonth = Number.isFinite(plm) ? Math.min(3, Math.max(0, plm)) : 0;
      }
      const existing = employee.assignments || [];
      // Build cleaned assignments array — preserve server-managed fields
      // (rateHistory in particular) on rows we're not editing so we don't
      // wipe rate-revision history when saving an unrelated assignment.
      const baseFields = (a) => ({
        clientId: a.clientId || '', clientName: a.clientName || '',
        projectId: a.projectId || '', projectName: a.projectName || '',
        billingRate: a.billingRate || {}, clientBillingRate: a.clientBillingRate || {},
        clientBillingCurrency: a.clientBillingCurrency || 'INR',
        startDate: a.startDate || '', endDate: a.endDate || '',
        status: a.status || 'active', paidLeavePerMonth: a.paidLeavePerMonth ?? 0,
        rateHistory: Array.isArray(a.rateHistory) ? a.rateHistory : [],
        notInvoiced: a.notInvoiced === true,
      });
      const editedRow = { ...baseFields(existing[index] || {}), ...data };
      let assignments;
      if (isNew) {
        assignments = [...existing.map(baseFields), editedRow];
      } else {
        assignments = existing.map((a, i) => i === index ? editedRow : baseFields(a));
      }
      const res = await employeeApi.update(currentOrg.slug, employee._id, { assignments });
      if (!res.success) throw new Error(res.error || 'Update failed');
      // Refresh employee to get server-resolved data
      const refreshed = await employeeApi.get(currentOrg.slug, employee._id);
      if (refreshed.success && refreshed.employee) setEmployee(refreshed.employee);
      setEditAssignment(null);
      showToast(isNew ? 'Assignment added' : 'Assignment updated', 'success');
    } catch (err) {
      showToast(err.message || 'Failed to save assignment', 'error');
    } finally {
      setAssignmentSaving(false);
    }
  }, [editAssignment, currentOrg?.slug, employee, showToast]);

  // Add new assignment — open modal in "new" mode without mutating
  // employee.assignments. The row is only persisted when the user saves;
  // cancelling drops it cleanly without leaving a phantom row in the UI.
  const handleAddAssignment = useCallback(() => {
    if (!employee) return;
    setEditAssignment({
      index: (employee.assignments || []).length,
      isNew: true,
      clientId: '', clientName: '', projectId: '', projectName: '',
      billingRate: { daily: '', hourly: '', monthly: '' },
      clientBillingRate: { daily: '', hourly: '', monthly: '' },
      clientBillingCurrency: 'INR',
      paidLeavePerMonth: 0,
      startDate: todayStr(),
      endDate: '',
      status: 'active',
      notInvoiced: false,
    });
  }, [employee]);

  // Delete assignment
  const handleDeleteAssignment = useCallback(async (idx) => {
    if (!currentOrg?.slug || !employee) return;
    if (!window.confirm('Delete this assignment?')) return;
    setDeletingAssignment(idx);
    try {
      const res = await employeeApi.deleteAssignment(currentOrg.slug, employee._id, idx);
      if (res.success) {
        // Removing the last active assignment benches the employee (API rule,
        // 2026-09-10) — carry `billable` over too so the toggle doesn't lie.
        const benched = employee.billable !== false && res.employee.billable === false;
        setEmployee(prev => prev ? { ...prev, assignments: res.employee.assignments, billable: res.employee.billable } : prev);
        showToast(benched ? 'Assignment deleted — marked non-billable (no active assignment)' : 'Assignment deleted', 'success');
      }
    } catch (err) {
      const msg = err.message || '';
      // Check if blocked due to linked timesheets
      const tsMatch = msg.match(/(\d+) linked timesheet/);
      if (tsMatch) {
        const count = tsMatch[1];
        if (window.confirm(`This assignment has ${count} linked timesheet(s). Delete them too?\n\nThis action cannot be undone.`)) {
          try {
            const forceRes = await employeeApi.deleteAssignment(currentOrg.slug, employee._id, idx, true);
            if (forceRes.success) {
              setEmployee(prev => prev ? { ...prev, assignments: forceRes.employee.assignments, billable: forceRes.employee.billable } : prev);
              showToast(`Assignment deleted with ${forceRes.deletedTimesheets || count} timesheet(s)`, 'success');
            }
          } catch (forceErr) {
            showToast(forceErr.message || 'Failed to delete', 'error');
          }
        }
      } else {
        showToast(msg || 'Failed to delete assignment', 'error');
      }
    } finally {
      setDeletingAssignment(null);
    }
  }, [currentOrg?.slug, employee]);

  // Close the Edit Assignment modal on Escape — matches the X / Cancel button
  // behavior so keyboard users aren't stuck once the modal is open.
  useEffect(() => {
    if (!editAssignment) return;
    const onKey = (e) => { if (e.key === 'Escape') setEditAssignment(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editAssignment]);

  useEffect(() => {
    if (!currentOrg?.slug || !employeeId) return;

    let cancelled = false;
    setLoading(true);
    setNotFound(false);

    employeeApi
      .get(currentOrg.slug, employeeId)
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.employee) {
          setEmployee(res.employee);
        } else {
          setNotFound(true);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (handleScoped404(err)) return;
        setNotFound(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentOrg?.slug, employeeId, handleScoped404]);

  // Fetch employee documents
  useEffect(() => {
    if (!currentOrg?.slug || !employeeId) return;
    setDocsLoading(true);
    employeeApi.listEmployeeDocs(currentOrg.slug, employeeId)
      .then(res => { if (res.success) setEmployeeDocs(res.documents || []); })
      .catch(() => {})
      .finally(() => setDocsLoading(false));
  }, [currentOrg?.slug, employeeId]);

  // Fetch assets assigned to this employee
  useEffect(() => {
    if (!currentOrg?.slug || !employeeId) return;
    setAssetsLoading(true);
    assetApi.list(currentOrg.slug, { assignee: employeeId })
      .then(res => { if (res.success) setEmployeeAssets(res.data || []); })
      .catch(() => {})
      .finally(() => setAssetsLoading(false));
  }, [currentOrg?.slug, employeeId]);

  // Compensation tracking is available for all non-billable employees on payroll
  const isCompensationEligible = employee && (
    employee.employmentType === 'confirmed' ||
    employee.employmentType === 'internal_consultant' ||
    employee.employmentType === 'intern'
  );
  // Flat TDS mode employees (consultants & interns — admin enters both CTC and gross independently)
  const isFlatTdsEmployee = employee && (
    employee.employmentType === 'internal_consultant' ||
    employee.employmentType === 'intern'
  );
  const fetchSalaryHistory = async () => {
    if (!currentOrg?.slug || !employeeId || !isAdmin) return;
    setSalaryHistoryLoading(true);
    try {
      const res = await employeeApi.getSalaryHistory(currentOrg.slug, employeeId);
      if (res.success) setSalaryHistory(res.history || []);
    } catch (err) {}
    setSalaryHistoryLoading(false);
  };
  useEffect(() => {
    if (isCompensationEligible) fetchSalaryHistory();
  }, [currentOrg?.slug, employeeId, isCompensationEligible]);

  const handleSetCtc = async () => {
    if (!ctcForm.ctcAnnual || !ctcForm.effectiveFrom || ctcSaving) return;
    setCtcSaving(true);
    try {
      const data = {
        ctcAnnual: Number(ctcForm.ctcAnnual),
        effectiveFrom: ctcForm.effectiveFrom,
      };
      const res = await employeeApi.setCtc(currentOrg.slug, employeeId, data);
      if (res.success) {
        setShowSetCtc(false);
        setCtcForm({ ctcAnnual: '', effectiveFrom: '', reason: '', employmentType: '' });
        // Re-fetch employee + salary history
        const empRes = await employeeApi.get(currentOrg.slug, employeeId);
        if (empRes.success) setEmployee(empRes.employee);
        fetchSalaryHistory();
      } else {
        alert(res.error || 'Failed to set CTC');
      }
    } catch (err) {
      alert(err.message || 'Failed to set CTC');
    }
    setCtcSaving(false);
  };

  const handleReviseCtc = async () => {
    if (!ctcForm.ctcAnnual || !ctcForm.effectiveFrom || !ctcForm.reason || ctcSaving) return;
    setCtcSaving(true);
    try {
      const data = {
        ctcAnnual: Number(ctcForm.ctcAnnual),
        effectiveFrom: ctcForm.effectiveFrom,
        reason: ctcForm.reason,
      };
      // Only send employmentType if admin explicitly changed it — otherwise
      // omit so the backend keeps the current type. This avoids confusing
      // "no-op" type updates on routine CTC revisions.
      if (ctcForm.employmentType && ctcForm.employmentType !== emp?.employmentType) {
        data.employmentType = ctcForm.employmentType;
      }
      const res = await employeeApi.reviseCtc(currentOrg.slug, employeeId, data);
      if (res.success) {
        setShowReviseCtc(false);
        setCtcForm({ ctcAnnual: '', effectiveFrom: '', reason: '', employmentType: '' });
        const empRes = await employeeApi.get(currentOrg.slug, employeeId);
        if (empRes.success) setEmployee(empRes.employee);
        fetchSalaryHistory();
        // Nudge: billable employee on an active assignment — the client/bill rate
        // may need a matching review (kept separate from CTC on purpose).
        const activeIdx = (empRes.employee?.assignments || []).findIndex(a => a.status === 'active');
        if (empRes.employee?.billable && activeIdx >= 0) {
          setCrossNudge({ kind: 'rate', assignmentIndex: activeIdx });
        }
      } else {
        alert(res.error || 'Failed to revise CTC');
      }
    } catch (err) {
      alert(err.message || 'Failed to revise CTC');
    }
    setCtcSaving(false);
  };

  // ── Send back for correction / resend only (from the correction modal) ───
  const handleSendBackForCorrection = async (comments) => {
    const res = await employeeApi.requestOnboardingCorrection(currentOrg.slug, employeeId, comments);
    if (!res.success) throw new Error(res.error || 'Could not send the form back');
    setCorrectionModal(null);
    setEmployee((prev) => (prev ? { ...prev, onboardingStatus: 'pending' } : prev));
    setOnboardingRefresh((n) => n + 1);
    showToast(`Sent back to ${employee?.fullName || 'the employee'} for correction`, 'success');
  };
  const handleResendOnboardingLinkOnly = async () => {
    const res = await employeeApi.sendOnboardingLink(currentOrg.slug, employeeId, { resend: true });
    if (!res.success) throw new Error(res.error || 'Failed to send onboarding link');
    setCorrectionModal(null);
    setOnboardingRefresh((n) => n + 1);
    showToast('Onboarding form link sent to ' + (employee?.email || 'the employee'), 'success');
  };

  // ── Send Onboarding Form Link ────────────────────────────────────────────
  const handleSendOnboardingLink = async () => {
    if (!currentOrg?.slug || !employeeId || sendingOnboardingLink) return;
    setSendingOnboardingLink(true);
    try {
      let res;
      try {
        res = await employeeApi.sendOnboardingLink(currentOrg.slug, employeeId);
      } catch (err) {
        // Already filled in (2026-11-18): never silently ask them to fill it
        // again. 2026-12-01: HR chooses — send it back for correction with
        // comments, or only resend the link.
        if (err.code !== 'ONBOARDING_ALREADY_COMPLETED') throw err;
        setCorrectionModal({ completedAt: err.completedAt || null });
        return;
      }
      if (res.success) {
        setOnboardingRefresh((n) => n + 1);
        alert('Onboarding form link sent successfully to ' + employee?.email);
      } else {
        alert(res.error || 'Failed to send onboarding link');
      }
    } catch (err) {
      alert(err.message || 'Failed to send onboarding link');
    } finally {
      setSendingOnboardingLink(false);
    }
  };

  const handleResendInvite = async () => {
    if (!currentOrg?.slug || !employee?.email || resendingInvite) return;
    setResendingInvite(true);
    try {
      const res = await api.resendOrgInvite(currentOrg.slug, employee.email);
      if (res.success) {
        showToast('Invite resent to ' + employee.email, 'success');
      } else {
        showToast(res.error || 'Failed to resend invite', 'error');
      }
    } catch (err) {
      showToast(err.message || 'Failed to resend invite', 'error');
    } finally {
      setResendingInvite(false);
    }
  };

  // ── Rate Revision ──────────────────────────────────────────────────────────
  const openReviseModal = (idx) => {
    const a = employee.assignments[idx];
    setReviseModal({ assignmentIndex: idx, currentRates: a });
    setReviseForm({
      effectiveDate: todayStr(),
      billingRate: { daily: '', hourly: '', monthly: '' },
      clientBillingRate: { daily: '', hourly: '', monthly: '' },
      paidLeavePerMonth: a.paidLeavePerMonth ?? 0,
      reason: '',
    });
  };

  const handleReviseRate = async () => {
    if (!reviseModal || !employeeId || revisingRate) return;
    if (!reviseForm.effectiveDate) return;
    const hasBR = Object.values(reviseForm.billingRate).some(v => v && Number(v) > 0);
    const hasCBR = Object.values(reviseForm.clientBillingRate).some(v => v && Number(v) > 0);
    if (!hasBR && !hasCBR) return;
    setRevisingRate(true);
    try {
      const payload = {
        effectiveDate: reviseForm.effectiveDate,
        paidLeavePerMonth: Number(reviseForm.paidLeavePerMonth) || 0,
        reason: reviseForm.reason || '',
      };
      if (hasBR) payload.billingRate = { daily: Number(reviseForm.billingRate.daily) || 0, hourly: Number(reviseForm.billingRate.hourly) || 0, monthly: Number(reviseForm.billingRate.monthly) || 0 };
      if (hasCBR) payload.clientBillingRate = { daily: Number(reviseForm.clientBillingRate.daily) || 0, hourly: Number(reviseForm.clientBillingRate.hourly) || 0, monthly: Number(reviseForm.clientBillingRate.monthly) || 0 };
      const result = await employeeApi.reviseRate(currentOrg.slug, employeeId, reviseModal.assignmentIndex, payload);
      if (result.success) {
        setReviseModal(null);
        const empRes = await employeeApi.get(currentOrg.slug, employeeId);
        if (empRes.success) setEmployee(empRes.employee);
        // Mirror nudge: rate moved — if this is a billable employee paid via the
        // CTC chain, prompt to review whether their CTC also needs revising.
        if (empRes.employee?.billable) {
          setCrossNudge({ kind: 'ctc' });
        }
      } else {
        alert(result.error || 'Failed to revise rate');
      }
    } catch (err) {
      alert(err.message || 'Failed to revise rate');
    } finally {
      setRevisingRate(false);
    }
  };

  // ── Delete Employee ────────────────────────────────────────────────────────
  const handleDeleteEmployee = async () => {
    if (!currentOrg?.slug || !employeeId || deleting) return;
    setDeleting(true);
    try {
      const res = await employeeApi.remove(currentOrg.slug, employeeId);
      if (res.success) {
        navigate(orgPath('/employee/directory'));
      } else {
        alert(res.error || 'Failed to delete employee');
      }
    } catch (err) {
      // Handle 409 — blocking dependencies
      if (err.message && (err.message.includes('timesheet') || err.message.includes('payroll') || err.message.includes('Cannot delete'))) {
        alert(err.message);
      } else {
        alert(err.message || 'Failed to delete employee');
      }
    } finally {
      setDeleting(false);
      setShowDeleteConfirm(false);
    }
  };

  // ── Loading state ────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <Loader2 size={32} className="animate-spin text-dark-400" />
      </div>
    );
  }

  // ── 404 state ────────────────────────────────────────────────────────────
  if (notFound || !employee) {
    return (
      <div className="p-6">
        <div className="flex flex-col items-center justify-center h-72 text-dark-400">
          <User size={48} className="mb-4 opacity-40" />
          <p className="text-lg">Employee not found</p>
        </div>
      </div>
    );
  }

  const emp = employee;
  // Searchable picker rows for Manager / Sourced By: "Name  #empId", never
  // the employee themselves.
  const personPickerOptions = managerOptions
    .filter((m) => String(m._id) !== String(emp?._id))
    .map((m) => ({ value: String(m._id), label: m.employeeId ? `${m.fullName}  #${m.employeeId}` : m.fullName }));
  const addr = emp.address || {};
  const emergency = emp.emergencyContact || {};
  const bank = emp.bankDetails || {};

  const hasBankData = bank.accountNumber || bank.ifsc || bank.pan || bank.bankName;

  const maskedAccount = bank.accountNumber
    ? `****${bank.accountNumber.slice(-4)}`
    : null;

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="p-3 sm:p-6 max-w-5xl">
      {/* ── Header ──────────────────────────────────────────────────────── */}
      {/* 2026-11-13: raised while the Letters menu is open — the banner card below painted over the menu */}
      <div className={`card p-4 sm:p-6 mb-6 relative ${showLettersMenu ? 'z-30' : ''}`}>
        <div className="flex flex-col sm:flex-row items-start gap-4 sm:gap-5">
          {/* Avatar */}
          <div className="w-20 h-20 rounded-full bg-orange-500/20 flex items-center justify-center flex-shrink-0">
            <span className="text-2xl font-bold text-orange-400">
              {getInitials(emp.fullName)}
            </span>
          </div>

          {/* Info */}
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-4 gap-y-2">
              <div>
                <div className="flex items-center gap-2">
                  {editingName ? (
                    <input
                      autoFocus
                      type="text"
                      defaultValue={emp.fullName}
                      className="text-2xl font-bold text-white bg-dark-800 border border-dark-600 rounded-lg px-2 py-0.5 focus:outline-none focus:border-rivvra-500"
                      onBlur={async (e) => {
                        const newName = e.target.value.trim();
                        if (newName && newName !== emp.fullName) {
                          try {
                            const res = await employeeApi.update(currentOrg.slug, emp._id, { fullName: newName });
                            if (res.success) {
                              setEmployee(prev => prev ? { ...prev, fullName: newName } : prev);
                              showToast('Name updated', 'success');
                            }
                          } catch (err) { showToast(err.message || 'Failed to update name', 'error'); }
                        }
                        setEditingName(false);
                      }}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setEditingName(false); }}
                    />
                  ) : (
                    <h1 className="text-2xl font-bold text-white">{emp.fullName}</h1>
                  )}
                  {isAdmin && !editingName && (
                    <button onClick={() => setEditingName(true)} className="p-1 text-dark-500 hover:text-white transition-colors" title="Edit name">
                      <PenLine size={14} />
                    </button>
                  )}
                </div>
                {emp.designation && (
                  <p className="text-dark-400 mt-0.5">{emp.designation}</p>
                )}
                <div className="flex flex-wrap items-center gap-2 mt-3">
                  {emp.departmentName && (
                    <Badge className="bg-dark-700 text-dark-300">
                      {emp.departmentName}
                    </Badge>
                  )}
                  {employmentTypeBadge(emp.employmentType, empTypeMap)}
                  {statusBadge(emp.status)}
                </div>
              </div>

              {/* Action buttons (admin only) */}
              {isAdmin && (
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {/* Request Details — smart button: invite if not linked, send form if linked.
                      When an invite is already sent but not yet accepted, show a
                      Pending state + Resend instead of re-opening the invite modal
                      (which the backend rejects with a 409). */}
                  {emp.email && emp.status === 'active' && (
                    emp.inviteStatus === 'invited' && !emp.linkedUserId ? (
                      <div className="flex items-center gap-2">
                        <span
                          title="A workspace invite has been sent and is awaiting acceptance"
                          className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400 text-sm font-medium"
                        >
                          <Clock size={14} />
                          Invite Pending
                        </span>
                        <button
                          onClick={handleResendInvite}
                          disabled={resendingInvite}
                          title="Resend the invite email"
                          className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-dark-700 hover:bg-dark-600 text-white text-sm font-medium transition-colors disabled:opacity-50"
                        >
                          {resendingInvite ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                          {resendingInvite ? 'Resending...' : 'Resend'}
                        </button>
                        <Link
                          to={orgPath('/settings/users')}
                          className="text-xs text-dark-400 hover:text-white underline"
                        >
                          Manage
                        </Link>
                      </div>
                    ) : (
                      <button
                        onClick={() => {
                          // If employment type is default 'confirmed' and no onboarding completed yet,
                          // ask admin to confirm/select the employment type first
                          if (emp.employmentType === 'confirmed' && !emp._employmentTypeConfirmed && !emp.onboardingCompleted) {
                            setShowEmpTypePrompt(true);
                            setPendingEmpType(emp.employmentType);
                            return;
                          }
                          emp.linkedUserId ? handleSendOnboardingLink() : setShowInviteModal(true);
                        }}
                        disabled={sendingOnboardingLink}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors disabled:opacity-50"
                      >
                        {sendingOnboardingLink ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                        {sendingOnboardingLink ? 'Sending...' : 'Request Details'}
                      </button>
                    )
                  )}
                  {/* 2026-11-13: one "Letters" menu instead of three letter buttons (the row overflowed the card).
                      Each item: Send / Re-send + the last envelope's state. */}
                  {(() => {
                    const live = (x) => x && !['cancelled', 'refused', 'expired'].includes(x.state);
                    const when = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '');
                    const statusOf = (x) => (!x ? 'Not sent' : x.state === 'signed' ? `Signed ${when(x.signedAt)}${x.atHiring ? ' · at hiring' : ''}` : x.state === 'sent' ? `Awaiting signature · sent ${when(x.sentAt)}` : `Last one ${x.state}`);
                    const payroll = ['confirmed', 'intern', 'internal_consultant'].includes(emp.employmentType);
                    // 2026-11-29: once the last working date has passed, the joining
                    // letters (offer, appointment, NDA) leave the menu and the exit
                    // letters take their place.
                    const left = !!emp.lastWorkingDate && String(emp.lastWorkingDate).slice(0, 10) < new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
                    const items = [
                      !left && payroll && emp.status !== 'inactive' && { key: 'offer', label: 'Full-time Offer', rec: live(emp.conversionOffer) ? emp.conversionOffer : (emp.hiringOffer || emp.conversionOffer), open: () => setShowFullTimeOffer(true) },
                      !left && emp.employmentType === 'confirmed' && { key: 'apt', label: 'Appointment Letter', rec: emp.appointmentLetter, open: () => setShowAppointmentLetter(true) },
                      !left && payroll && { key: 'nda', label: 'NDA', rec: emp.ndaAgreement, open: () => setShowNda(true) },
                      // 2026-11-29: figures come from the saved salary revision; the screen says so if there is none
                      !left && ['confirmed', 'full-time', 'fulltime', 'full_time'].includes(emp.employmentType) && { key: 'inc', label: 'Increment Letter', rec: emp.incrementLetter, open: () => setExitLetterType('increment') },
                      // 2026-12-04: also interns and consultants — the API prints the wording that fits each type
                      !left && ['confirmed', 'full-time', 'fulltime', 'full_time', 'intern', 'internal_consultant', 'external_consultant'].includes(emp.employmentType) && { key: 'dep', label: 'Dual Employment Policy', rec: emp.dualEmploymentPolicy, open: () => setExitLetterType('dualpolicy') },
                      // 2026-12-02: client-placed consultants — the Independent Contractor Agreement is signed
                      // on the hiring application, so this line only reports it and opens the signed copy.
                      // 2026-12-02: consultant version of the NDA (adds to the Contractor Agreement)
                      !left && emp.employmentType === 'external_consultant' && { key: 'cnda', label: 'NDA', rec: emp.ndaAgreement, open: () => setShowNda(true) },
                      // 2026-12-03: consultants can be re-issued their agreement with new terms (fee / rate revision).
                      // Until one is sent from here, the line shows the copy signed at hiring.
                      !left && emp.employmentType === 'internal_consultant' && {
                        key: 'eng', label: 'Engagement Letter',
                        rec: live(emp.engagementLetter) ? emp.engagementLetter : (emp.hiringEngagement || emp.engagementLetter),
                        open: () => setShowConsultantAgreement(true),
                      },
                      emp.employmentType === 'external_consultant' && {
                        key: 'ica', label: 'Contractor Agreement',
                        rec: live(emp.contractorAgreement) ? emp.contractorAgreement : (emp.hiringAgreement?.state === 'on_file' ? null : (emp.hiringAgreement || emp.contractorAgreement)),
                        status: !live(emp.contractorAgreement) && emp.hiringAgreement?.state === 'on_file' ? 'On file · signed before Rivvra' : null,
                        tone: !live(emp.contractorAgreement) && emp.hiringAgreement?.state === 'on_file' ? 'ok' : null,
                        resend: !!emp.hiringAgreement,
                        open: () => { if (left) { showToast('This consultant has left, so a new agreement cannot be sent.', 'error'); return; } setShowConsultantAgreement(true); },
                      },
                      // 2026-12-02: Employment Bond (full-time staff; Director signs, then the employee)
                      !left && ['confirmed', 'full-time', 'fulltime', 'full_time'].includes(emp.employmentType) && { key: 'bond', label: 'Employment Bond', rec: emp.employmentBond, open: () => setShowBond(true) },
                      ...(() => {
                        if (!left) return [];
                        if (emp.employmentType === 'intern') return [{ key: 'int', label: 'Internship Certificate', rec: emp.internshipCertificate, open: () => setExitLetterType('internship') }];
                        if (['confirmed', 'full-time', 'fulltime', 'full_time'].includes(emp.employmentType)) return [
                          { key: 'exp', label: 'Experience Letter', rec: emp.experienceLetter, open: () => setExitLetterType('experience') },
                          { key: 'rel', label: 'Relieving Letter', rec: emp.relievingLetter, open: () => setExitLetterType('relieving') },
                        ];
                        return [];
                      })(),
                    ].filter(Boolean);
                    if (!items.length) return null;
                    return (
                      <div className="relative">
                        <button
                          onClick={() => setShowLettersMenu((v) => !v)}
                          className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-blue-500/30 bg-blue-500/10 text-blue-300 hover:bg-blue-500/20 text-sm transition-colors"
                          aria-haspopup="menu" aria-expanded={showLettersMenu}
                        >
                          <FileSignature size={14} />
                          Letters
                          <ChevronDown size={14} className={`transition-transform ${showLettersMenu ? 'rotate-180' : ''}`} />
                        </button>
                        {showLettersMenu && (
                          <>
                            <div className="fixed inset-0 z-30" onClick={() => setShowLettersMenu(false)} />
                            <div role="menu" className="absolute left-0 mt-2 z-40 w-72 rounded-xl border border-dark-700 bg-dark-800 shadow-2xl p-1.5">
                              {items.map((it) => (
                                <button
                                  key={it.key}
                                  role="menuitem"
                                  onClick={() => { setShowLettersMenu(false); it.open(); }}
                                  className="w-full text-left px-3 py-2 rounded-lg hover:bg-dark-700 transition-colors"
                                >
                                  <div className="text-sm text-white">{it.title || `${live(it.rec) || it.resend ? 'Re-send' : 'Send'} ${it.label}`}</div>
                                  <div className={`text-[11px] mt-0.5 ${it.rec?.state === 'signed' || it.tone === 'ok' ? 'text-emerald-400' : it.status ? 'text-dark-400' : live(it.rec) ? 'text-amber-400' : 'text-dark-400'}`}>
                                    {it.status || statusOf(it.rec)}{it.rec?.refNo ? ` · ${it.rec.refNo}` : ''}
                                  </div>
                                </button>
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()}
                  {/* Launch Plan */}
                  <button
                    onClick={() => setShowLaunchPlanModal(true)}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-dark-700 hover:bg-dark-600 text-white text-sm transition-colors"
                  >
                    <Rocket size={14} />
                    Launch Plan
                  </button>
                  {/* Delete — available for any employee (backend checks for blocking data) */}
                  <button
                    onClick={() => setShowDeleteConfirm(true)}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-red-500/30 text-red-400 hover:bg-red-500/10 text-sm transition-colors"
                  >
                    <Trash2 size={14} />
                    Delete
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Scheduled Exit Banner (active employee with future LWD) ────── */}
      {emp.status === 'active' && emp.lastWorkingDate && (
        <div className="mb-5 px-4 py-3 rounded-xl border border-amber-500/30 bg-amber-500/10 flex items-start gap-3">
          <CalendarX size={18} className="text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="text-sm text-amber-200">
            <div className="font-semibold">Scheduled exit on {formatDateUTC(emp.lastWorkingDate, { day: '2-digit', month: 'short', year: 'numeric' })}</div>
            <div className="text-xs text-amber-300/80 mt-0.5">
              The employee will be auto-separated the day after their last working date. Final-month payroll will be prorated to days worked. F&F can be prepared in advance below.
            </div>
          </div>
        </div>
      )}

      {/* ── Cross-reminder nudge (CTC ↔ assignment rate) ───────────────── */}
      {crossNudge && isAdmin && (
        <div className="mb-5 px-4 py-3 rounded-xl border border-sky-500/30 bg-sky-500/10 flex items-start gap-3">
          {crossNudge.kind === 'rate'
            ? <TrendingUp size={18} className="text-sky-400 flex-shrink-0 mt-0.5" />
            : <IndianRupee size={18} className="text-sky-400 flex-shrink-0 mt-0.5" />}
          <div className="text-sm text-sky-100 flex-1">
            <div className="font-semibold">
              {crossNudge.kind === 'rate' ? 'CTC revised — review the assignment rate?' : 'Rate revised — review the CTC?'}
            </div>
            <div className="text-xs text-sky-200/80 mt-0.5">
              {crossNudge.kind === 'rate'
                ? 'This employee is billable on an active assignment. If this change affects what the client is billed, revise the client/candidate rate too. They are tracked separately and won’t update automatically.'
                : 'If this rate change reflects a compensation change, the employee’s CTC may also need revising. CTC drives the payslip and is tracked separately from the assignment rate.'}
            </div>
            <button
              type="button"
              onClick={() => {
                if (crossNudge.kind === 'rate') {
                  openReviseModal(crossNudge.assignmentIndex);
                } else {
                  setCtcForm({ ctcAnnual: '', effectiveFrom: '', reason: '', employmentType: '' });
                  setShowReviseCtc(true);
                }
                setCrossNudge(null);
              }}
              className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 text-xs font-medium transition-colors"
            >
              {crossNudge.kind === 'rate' ? <><TrendingUp size={13} /> Revise Rate</> : <><IndianRupee size={13} /> Revise CTC</>}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setCrossNudge(null)}
            className="text-sky-300/70 hover:text-sky-100 transition-colors flex-shrink-0"
            title="Dismiss"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* 2026-11-13: full-time offer status — terms come from the letter that was sent */}
      {emp.conversionOffer && !['cancelled', 'refused', 'expired'].includes(emp.conversionOffer.state) && (() => {
        const t = emp.conversionOfferTerms || {};
        const signed = emp.conversionOffer.state === 'signed';
        const when = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
        const done = emp.employmentType === 'confirmed';
        return (
          <div className={`rounded-xl border p-4 mb-5 text-sm flex items-start gap-3 ${signed && !done ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100' : 'border-dark-700 bg-dark-800/40 text-dark-200'}`}>
            <FileSignature size={16} className="mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="font-medium">
                Full-time offer {signed ? `signed on ${when(emp.conversionOffer.signedAt)}` : `sent on ${when(emp.conversionOffer.sentAt)} — waiting for signatures`}
              </div>
              <div className="text-xs mt-0.5 opacity-90">
                {t.designation || '—'} · ₹{Number(t.ctcAnnual || 0).toLocaleString('en-IN')}/yr ({t.structureName || 'structure'}) · from {when(t.effectiveDate)}
              </div>
              {signed && !done && (
                <div className="text-xs mt-1.5">Next: change Employment Type to Full-time and set the new CTC in Payroll from {when(t.effectiveDate)}. Nothing has been changed automatically.</div>
              )}
            </div>
          </div>
        );
      })()}

      {/* ── Onboarding timeline (HR admins, 2026-11-18) ─────────────────── */}
      {isAdmin && (
        <div className="mb-5">
          <OnboardingTimelinePanel orgSlug={currentOrg?.slug} employeeId={emp._id} refreshKey={onboardingRefresh}
            onRequestCorrection={emp.status === 'active' && emp.linkedUserId && emp.email ? (completedAt) => setCorrectionModal({ completedAt: completedAt || null }) : undefined} />
          <OnboardingCorrectionModal
            open={!!correctionModal}
            onClose={() => setCorrectionModal(null)}
            employeeName={emp.fullName}
            employeeEmail={emp.email}
            completedAt={correctionModal?.completedAt}
            onSendBack={handleSendBackForCorrection}
            onResendOnly={handleResendOnboardingLinkOnly}
          />
        </div>
      )}

      {/* ── Info Sections (2-col grid) ──────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Work Information */}
        <Panel title="Work Information" icon={<Building2 size={14} />}>
          <InlineField label="Email" field="email" value={emp.email} type="email"
            editable={fp('email').editable} required={fp('email').required} onSave={handleFieldSave} />
          <InlineField label="Phone" field="phone" value={emp.phone} type="phone"
            editable={fp('phone').editable} required={fp('phone').required} onSave={handleFieldSave} />
          <InlineField label="Employee ID" field="employeeId" value={emp.employeeId}
            editable={fp('employeeId').editable} required={fp('employeeId').required} onSave={handleFieldSave} />
          <InlineField label="Department" field="department" value={emp.department} type="select"
            options={departments} editable={fp('department').editable} required={fp('department').required}
            onSave={handleFieldSave} displayValue={emp.departmentName || null} />
          <InlineField label="Designation" field="designation" value={emp.designation}
            editable={fp('designation').editable} onSave={handleFieldSave} />
          {/* Render an EmployeePicker-shaped read display so the visual
              transition from edit → read is seamless (no jump in font/format
              when the InlineField flips state). renderEmployeeChip() shows
              "Name  #10000003" — same as the picker trigger. */}
          {/* 2026-11-11: searchable picker. These were InlineField with
              type="employee-picker", which the ds InlineField does not have —
              it fell back to a free-text box and saved whatever was typed. */}
          <InlineComboField label="Manager" field="manager" value={emp.manager ? String(emp.manager) : ''}
            options={personPickerOptions}
            editable={fp('manager').editable} required={fp('manager').required}
            allowClear={!fp('manager').required}
            onSave={handleFieldSave}
            displayValue={renderEmployeeChip(managerOptions, emp.manager, emp.managerName)} />
          <InlineComboField label="Sourced By" field="sourcedByEmployeeId" value={emp.sourcedByEmployeeId ? String(emp.sourcedByEmployeeId) : ''}
            options={personPickerOptions}
            editable={fp('sourcedByEmployeeId').editable}
            onSave={handleFieldSave}
            displayValue={renderEmployeeChip(managerOptions, emp.sourcedByEmployeeId, emp.sourcedByName)} />
          <InlineField label="Employment Type" field="employmentType" value={emp.employmentType} type="select"
            options={Object.entries(empTypeMap).map(([key, cfg]) => ({ value: key, label: cfg.label }))}
            editable={fp('employmentType').editable} onSave={handleFieldSave}
            displayValue={empTypeMap[emp.employmentType]?.label || emp.employmentType} />
          {/* Probation */}
          {emp.probation?.enabled && emp.employmentType === 'confirmed' && (
            <div className="flex items-center justify-between py-2 border-b border-dark-800">
              <span className="text-dark-400 text-sm">Probation</span>
              <div className="flex items-center gap-2">
                {emp.probation.status === 'on_probation' ? (
                  <>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/10 text-amber-400">
                      On Probation
                    </span>
                    <span className="text-xs text-dark-400">
                      {Math.max(0, Math.ceil((new Date(emp.probation.endDate) - new Date()) / (1000*60*60*24)))} days left
                    </span>
                    <span className="text-[10px] text-dark-500">
                      ({emp.probation.durationDays} days, ends {formatDateUTC(emp.probation.endDate, { day: '2-digit' })})
                    </span>
                  </>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-green-500/10 text-green-400">
                    Completed
                  </span>
                )}
              </div>
            </div>
          )}
          <InfoRow
            label="Related User"
            value={
              emp.linkedUserName ? (
                <Link to={orgPath(`/settings/users/${emp.linkedUserId}`)} className="flex items-center gap-1.5 group">
                  <Link2 size={12} className="text-rivvra-400" />
                  <span className="text-rivvra-400 group-hover:underline">{emp.linkedUserName}</span>
                  {emp.linkedUserEmail && (
                    <span className="text-dark-400">({emp.linkedUserEmail})</span>
                  )}
                </Link>
              ) : null
            }
          />
          {isCompensationEligible && (
            <InfoRow
              label="Annual CTC"
              value={
                (emp.ctcAnnual || salaryHistory.length > 0) ? (
                  <span className="flex items-center gap-2">
                    {formatCurrency(emp.ctcAnnual || salaryHistory[0]?.ctcAnnual)}
                    {isAdmin && (
                      <button
                        onClick={() => {
                          setCtcForm({ ctcAnnual: '', effectiveFrom: '', reason: '', employmentType: '' });
                          setShowReviseCtc(true);
                        }}
                        className="text-dark-400 hover:text-rivvra-400 transition-colors"
                        title="Revise CTC"
                      >
                        <PenLine size={13} />
                      </button>
                    )}
                  </span>
                ) : isAdmin ? (
                  <button
                    onClick={() => {
                      setCtcForm({ ctcAnnual: '', effectiveFrom: '', reason: '', employmentType: '' });
                      setShowSetCtc(true);
                    }}
                    className="flex items-center gap-1 text-xs text-rivvra-400 hover:text-rivvra-300 transition-colors"
                  >
                    <Plus size={12} /> Set CTC
                  </button>
                ) : '—'
              }
            />
          )}
          {/* 2026-10-15: derived from the assignment set (bench / unbench rule), never edited by hand —
              it drives the ESS mode, the payroll path, holidays/leave and the pay formula. */}
          <InlineField label="Billable" field="billable" value={emp.billable} type="toggle" editable={false}
            displayValue={`${emp.billable === true ? 'Yes' : 'No'} · set by project assignments`} />
          {/* 2026-11-25: for people who never file a timesheet or attendance (directors, holding accounts). */}
          {isAdmin && (
            <InlineField label="Timesheet / attendance reminders" field="reminderExempt" value={emp.reminderExempt !== true} type="toggle"
              editable onSave={(_field, on) => handleFieldSave('reminderExempt', !on)}
              displayValue={emp.reminderExempt === true ? 'Off for this person' : 'On'} />
          )}
          <InlineField label="Joining Date" field="joiningDate" value={emp.joiningDate} type="date"
            editable={fp('joiningDate').editable} required={fp('joiningDate').required} onSave={handleFieldSave} />
          {/* 2026-11-13 (owner): notice is company policy (Letter Defaults) for every type — read-only here.
              A stored figure is what the person signed; blank = the current policy. */}
          {emp.employmentType === 'confirmed' ? (
            <>
              <InfoRow label="Notice (after confirmation)" value={emp.noticePeriodDays != null ? `${emp.noticePeriodDays} days` : 'Company policy (Letter Defaults)'} />
              <InfoRow label="Notice (during probation)" value={emp.noticeDuringProbationDays != null ? `${emp.noticeDuringProbationDays} days` : 'Company policy (Letter Defaults)'} />
            </>
          ) : (
            <InfoRow label="Notice period" value={emp.noticePeriodDays != null ? `${emp.noticePeriodDays} days` : 'Company policy (Letter Defaults)'} />
          )}
          <InfoRow label="Salary Disbursement" value={(() => {
            const ruleLabels = {
              'last-working-day': 'Last working day of salary month',
              'next-month-15': 'On/before 15th of next month',
              '30-day-cycle': '30-day cycle from joining date',
              'fixed-date': 'Fixed day of next month',
            };
            const defaultRules = {
              confirmed: { type: 'last-working-day' },
              internal_consultant: { type: 'last-working-day' },
              external_consultant: { type: 'next-month-15' },
              intern: { type: 'last-working-day' },
            };
            const empType = emp.employmentType || 'confirmed';
            const rules = disbursementRules || defaultRules;
            const rule = rules[empType]?.type || defaultRules[empType]?.type || 'last-working-day';
            return ruleLabels[rule] || rule;
          })()} />
        </Panel>

        {/* Personal Information */}
        <Panel title="Personal Information" icon={<User size={14} />}>
          <InlineField label="Private Email" field="privateEmail" value={emp.privateEmail} type="email"
            editable={fp('privateEmail').editable} onSave={handleFieldSave} />
          <InlineField label="Private Phone" field="privatePhone" value={emp.privatePhone} type="phone"
            editable={fp('privatePhone').editable} onSave={handleFieldSave} />
          <InlineField label="Alternate Phone" field="alternatePhone" value={emp.alternatePhone} type="phone"
            editable={fp('alternatePhone').editable} onSave={handleFieldSave} />
          <InlineField label="Date of Birth" field="dateOfBirth" value={emp.dateOfBirth} type="date"
            editable={fp('dateOfBirth').editable} required={fp('dateOfBirth').required} onSave={handleFieldSave} />
          <InlineField label="Gender" field="gender" value={emp.gender} type="select"
            options={[{ value: 'Male', label: 'Male' }, { value: 'Female', label: 'Female' }, { value: 'Other', label: 'Other' }]}
            editable={fp('gender').editable} required={fp('gender').required} onSave={handleFieldSave} />
          <InlineField label="Blood Group" field="bloodGroup" value={emp.bloodGroup} type="select"
            options={['A+','A-','B+','B-','AB+','AB-','O+','O-'].map(v => ({ value: v, label: v }))}
            editable={fp('bloodGroup').editable} onSave={handleFieldSave} />
          <InlineField label="Father's Name" field="fatherName" value={emp.fatherName}
            editable={fp('fatherName').editable} required={fp('fatherName').required} onSave={handleFieldSave} />
          <InlineField label="Nationality" field="nationality" value={emp.nationality}
            editable={fp('nationality').editable} onSave={handleFieldSave} />
          <InlineField label="Marital Status" field="maritalStatus" value={emp.maritalStatus} type="select"
            options={[{ value: 'Single', label: 'Single' }, { value: 'Married', label: 'Married' }, { value: 'Divorced', label: 'Divorced' }, { value: 'Widowed', label: 'Widowed' }]}
            editable={fp('maritalStatus').editable} onSave={handleFieldSave} />
          {emp.maritalStatus === 'Married' && (
            <InlineField label="Spouse Name" field="spouseName" value={emp.spouseName}
              editable={fp('spouseName').editable} onSave={handleFieldSave} />
          )}
          <InlineField label="Religion" field="religion" value={emp.religion}
            editable={fp('religion').editable} onSave={handleFieldSave} />
        </Panel>

        {/* Address — six inline-editable rows matching FIELD_PERMISSIONS
            entries. Was a read-only InfoRow before; that blocked self-
            service users from updating their own address (audit H6).
            Labels + zip hint are country-aware, driven by addr.country
            (not the company switcher — see utils/addressLocale.js).
            Country is intentionally the FIRST row so that setting it
            relabels the rows below before the user types into them. */}
        {(() => {
          const addrLocale = getAddressLocale(addr.country);
          return (
            <Panel title="Address" icon={<MapPin size={14} />}>
              <InlineField label="Country" field="address.country" value={addr.country}
                editable={fp('address.country').editable} onSave={handleFieldSave} />
              <InlineField label={addrLocale.street1Label} field="address.street" value={addr.street}
                placeholder={addrLocale.street1Placeholder}
                editable={fp('address.street').editable} onSave={handleFieldSave} />
              <InlineField label={addrLocale.street2Label} field="address.street2" value={addr.street2}
                placeholder={addrLocale.street2Placeholder}
                editable={fp('address.street2').editable} onSave={handleFieldSave} />
              <InlineField label={addrLocale.cityLabel} field="address.city" value={addr.city}
                placeholder={addrLocale.cityPlaceholder}
                editable={fp('address.city').editable} onSave={handleFieldSave} />
              <InlineField label={addrLocale.stateLabel} field="address.state" value={addr.state}
                placeholder={addrLocale.statePlaceholder}
                editable={fp('address.state').editable} onSave={handleFieldSave} />
              <InlineField label={addrLocale.zipLabel} field="address.zip" value={addr.zip}
                placeholder={addrLocale.zipPlaceholder}
                warn={validateZip(addr.zip, addr.country)}
                editable={fp('address.zip').editable} onSave={handleFieldSave} />
            </Panel>
          );
        })()}

        {/* Emergency Contact */}
        <Panel title="Emergency Contact" icon={<Phone size={14} />}>
          <InlineField label="Name" field="emergencyContact.name" value={emergency.name}
            editable={fp('emergencyContact.name').editable} onSave={handleFieldSave} />
          <InlineField label="Phone" field="emergencyContact.phone" value={emergency.phone} type="phone"
            editable={fp('emergencyContact.phone').editable} onSave={handleFieldSave} />
          <InlineField label="Relation" field="emergencyContact.relation" value={emergency.relation}
            editable={fp('emergencyContact.relation').editable} onSave={handleFieldSave} />
        </Panel>

        {/* Bank Details (admin only) */}
        {isAdmin && (
          <Panel title="Bank Details" icon={<Shield size={14} />}>
            <InlineField label="Account Number" field="bankDetails.accountNumber" value={bank.accountNumber}
              type="masked" maskFn={v => v ? '****' + String(v).slice(-4) : null}
              editable={fp('bankDetails.accountNumber').editable} onSave={handleFieldSave} />
            <InlineField label="IFSC" field="bankDetails.ifsc" value={bank.ifsc}
              editable={fp('bankDetails.ifsc').editable} onSave={handleFieldSave} />
            <InlineField label="PAN" field="bankDetails.pan" value={bank.pan}
              editable={fp('bankDetails.pan').editable} required={fp('bankDetails.pan').required} onSave={handleFieldSave} />
            <InlineField label="Bank Name" field="bankDetails.bankName" value={bank.bankName}
              editable={fp('bankDetails.bankName').editable} onSave={handleFieldSave} />
          </Panel>
        )}
      </div>

      {/* ── Separate Employee (for active employees — admin only) ────────── */}
      {isAdmin && emp.status === 'active' && (
        <div className="mt-5">
          <div className="card p-5 border-dark-700">
            <div className="flex items-center gap-2 mb-4">
              <AlertTriangle size={16} className="text-amber-400" />
              <h3 className="text-white font-semibold">Separation</h3>
            </div>
            {(() => { const effStatus = sepForm.status || 'active'; return (
            <>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label className="text-dark-500 text-xs uppercase tracking-wider mb-1 block">Status</label>
                <select
                  value={effStatus}
                  onChange={(e) => setSepForm(prev => ({ ...prev, status: e.target.value }))}
                  className="w-full bg-dark-800 border border-dark-700 rounded-lg px-3 py-2 text-sm text-white"
                >
                  <option value="active">Active</option>
                  <option value="resigned">Resigned</option>
                  <option value="terminated">Terminated</option>
                </select>
              </div>
              <div>
                <label className="text-dark-500 text-xs uppercase tracking-wider mb-1 block">
                  Last Working Date {(effStatus === 'resigned' || effStatus === 'terminated') ? '*' : ''}
                </label>
                <input
                  type="date"
                  value={sepForm.lwd}
                  onChange={(e) => setSepForm(prev => ({ ...prev, lwd: e.target.value }))}
                  className="w-full bg-dark-800 border border-dark-700 rounded-lg px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-dark-500 text-xs uppercase tracking-wider mb-1 block">Reason</label>
                <select value={sepForm.reason} onChange={(e) => setSepForm(prev => ({ ...prev, reason: e.target.value }))}
                  className="w-full bg-dark-800 border border-dark-700 rounded-lg px-3 py-2 text-sm text-white">
                  <option value="">Select reason</option>
                  {separationReasons.map(r => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  disabled={!sepForm.lwd || sepSaving}
                  onClick={() => {
                    if (!sepForm.lwd) { showToast('Last Working Date is required', 'error'); return; }
                    // Audit M1 — destructive flow gated behind a confirm
                    // modal. Scheduled exits (status still `active`) go
                    // through without the modal since they're reversible.
                    if (effStatus === 'active') {
                      runSeparationSave();
                    } else {
                      setShowSeparationConfirm(true);
                    }
                  }}
                  className={`px-4 py-2 border rounded-lg text-sm font-medium disabled:opacity-40 flex items-center gap-2 ${
                    effStatus === 'active'
                      ? 'bg-amber-500/10 text-amber-400 border-amber-500/20 hover:bg-amber-500/20'
                      : 'bg-red-500/10 text-red-400 border-red-500/20 hover:bg-red-500/20'
                  }`}
                >
                  {sepSaving && <Loader2 size={14} className="animate-spin" />}
                  {effStatus === 'active' ? 'Schedule Exit' : 'Confirm Separation'}
                </button>
              </div>
            </div>
            <div className="mt-3">
              <label className="text-dark-500 text-xs uppercase tracking-wider mb-1 block">Notes (optional)</label>
              <input type="text" value={sepForm.notes} onChange={(e) => setSepForm(prev => ({ ...prev, notes: e.target.value }))}
                placeholder="Additional notes about the separation"
                className="w-full bg-dark-800 border border-dark-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-dark-600" />
            </div>
            {effStatus === 'active' && sepForm.lwd && (
              <p className="mt-2 text-[11px] text-amber-400/80">
                This schedules an exit without changing status. The employee will be auto-separated the day after their Last Working Date.
              </p>
            )}
            {emp.lastWorkingDate && emp.status === 'active' && (
              <div className="mt-3 pt-3 border-t border-dark-700 flex items-center justify-between gap-3">
                <p className="text-[11px] text-dark-400">
                  This employee currently has a scheduled exit. Clear it to revert to a normal active employee.
                </p>
                <button
                  disabled={sepSaving}
                  onClick={async () => {
                    if (!window.confirm('Clear the scheduled exit and revert this employee to a normal active state? This will remove the LWD, reason, and notes.')) return;
                    setSepSaving(true);
                    try {
                      const res = await employeeApi.update(currentOrg.slug, emp._id, {
                        status: 'active',
                        lastWorkingDate: null,
                        separationReason: null,
                        separationNotes: null,
                      });
                      if (res.success) {
                        setEmployee(prev => prev ? { ...prev, status: 'active', lastWorkingDate: null, separationReason: null, separationNotes: null } : prev);
                        setSepForm({ status: 'active', lwd: '', reason: '', notes: '' });
                        showToast('Scheduled exit cleared', 'success');
                      } else {
                        showToast(res.error || res.message || 'Failed to clear', 'error');
                      }
                    } catch (err) {
                      showToast(err.message || 'Failed to clear', 'error');
                    } finally {
                      setSepSaving(false);
                    }
                  }}
                  className="px-3 py-1.5 border border-dark-600 rounded-lg text-xs text-dark-300 hover:bg-dark-700 disabled:opacity-40 flex items-center gap-2 shrink-0"
                >
                  {sepSaving && <Loader2 size={12} className="animate-spin" />}
                  Clear Scheduled Exit
                </button>
              </div>
            )}
            </>
            ); })()}
          </div>
        </div>
      )}

      {/* ── Separation Details (for resigned / terminated) ─────────────── */}
      {(emp.status === 'resigned' || emp.status === 'terminated') && (
        <div className="mt-5">
          <div className="card p-5 border-red-500/20">
            <div className="flex items-center gap-2 mb-4">
              <AlertTriangle size={16} className="text-red-400" />
              <h3 className="text-white font-semibold">Separation Details</h3>
              {isAdmin && (
                <button
                  onClick={async () => {
                    // 2026-11-17: Rejoin keeps the finished stint in Employment
                    // history; the rejoin date becomes the joining date. (The
                    // old Reactivate wiped the LWD and separation reason.)
                    const lwdDay = emp.lastWorkingDate ? String(emp.lastWorkingDate).slice(0, 10) : '';
                    const nextAssign = (emp.assignments || [])
                      .filter((a) => a.status === 'active' && a.startDate && String(a.startDate).slice(0, 10) > lwdDay)
                      .map((a) => String(a.startDate).slice(0, 10)).sort()[0];
                    const date = window.prompt(
                      `Rejoin ${emp.fullName} — date they started again (YYYY-MM-DD).\nThis becomes the joining date; the earlier stint (to ${formatDate(emp.lastWorkingDate) || '—'}) is kept in Employment history.`,
                      nextAssign || new Date().toISOString().slice(0, 10),
                    );
                    if (!date) return;
                    if (!/^\d{4}-\d{2}-\d{2}$/.test(date.trim())) { showToast('Use the format YYYY-MM-DD', 'error'); return; }
                    try {
                      const res = await employeeApi.rejoin(currentOrg.slug, emp._id, { rejoinDate: date.trim() });
                      if (res.success && res.employee) {
                        setEmployee(res.employee);
                        showToast(`${emp.fullName} rejoined from ${formatDate(date.trim())}`, 'success');
                      } else {
                        showToast(res.error || 'Failed to rejoin', 'error');
                      }
                    } catch (err) {
                      showToast(err.message || 'Failed to rejoin', 'error');
                    }
                  }}
                  className="ml-auto flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-lg hover:bg-emerald-500/20 transition-colors"
                >
                  <UserPlus size={13} /> Rejoin
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <p className="text-dark-500 text-xs uppercase tracking-wider mb-1">Status</p>
                <p className="text-red-400 font-medium capitalize">{emp.status}</p>
              </div>
              <div>
                <p className="text-dark-500 text-xs uppercase tracking-wider mb-1">Last Working Date</p>
                <p className="text-white">{formatDate(emp.lastWorkingDate) || '—'}</p>
              </div>
              <div>
                <p className="text-dark-500 text-xs uppercase tracking-wider mb-1">Separation Reason</p>
                <p className="text-white">{emp.separationReason || 'Not specified'}</p>
              </div>
            </div>
            {emp.separationNotes && (
              <div className="mt-3 pt-3 border-t border-dark-700">
                <p className="text-dark-500 text-xs uppercase tracking-wider mb-1">Notes</p>
                <p className="text-dark-300 text-sm">{emp.separationNotes}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Employment history (2026-11-17): earlier stints of a rejoiner ── */}
      {Array.isArray(emp.employmentHistory) && emp.employmentHistory.length > 0 && (
        <div className="mt-5">
          <div className="card p-5">
            <div className="flex items-center gap-2 mb-3">
              <Calendar size={16} className="text-dark-400" />
              <h3 className="text-white font-semibold">Employment history</h3>
              <span className="text-xs text-dark-500">current stint from {formatDate(emp.joiningDate) || '—'}</span>
            </div>
            <div className="space-y-2">
              {[...emp.employmentHistory].reverse().map((s, i) => (
                <div key={i} className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-sm border-t border-dark-700 pt-2 first:border-t-0 first:pt-0">
                  <div><p className="text-dark-500 text-xs">Period</p><p className="text-white">{formatDate(s.joiningDate) || '—'} – {formatDate(s.lastWorkingDate) || '—'}</p></div>
                  <div><p className="text-dark-500 text-xs">Ended as</p><p className="text-dark-300 capitalize">{s.status || '—'}</p></div>
                  <div><p className="text-dark-500 text-xs">Reason</p><p className="text-dark-300">{s.separationReason || '—'}</p></div>
                  <div><p className="text-dark-500 text-xs">Notes</p><p className="text-dark-300">{s.separationNotes || '—'}</p></div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Compute exit-related flags once for downstream sections */}
      {(() => null)()}

      {/* ── Leaver still has direct reports (2026-11-11) ───────────────── */}
      {(emp.status === 'resigned' || emp.status === 'terminated' || (emp.status === 'active' && emp.lastWorkingDate)) && isAdmin && directReports.length > 0 && (
        <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-5">
          <h3 className="text-white font-semibold mb-1">
            {directReports.length} {directReports.length === 1 ? 'person still reports' : 'people still report'} to {emp.fullName}
          </h3>
          <p className="text-dark-400 text-sm mb-3">
            {emp.status === 'active' ? 'They leave soon. ' : 'They have left. '}
            Pick a new manager for: {directReports.map((r) => r.fullName).join(', ')}.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={reportsTo}
              onChange={(e) => setReportsTo(e.target.value)}
              className="min-w-[260px] bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 text-white text-sm"
            >
              <option value="">Select the new manager…</option>
              {personPickerOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <Button size="sm" disabled={!reportsTo || reportsSaving} onClick={moveDirectReports}
              iconLeft={reportsSaving ? <Loader2 size={14} className="animate-spin" /> : null}>
              Move {directReports.length} {directReports.length === 1 ? 'person' : 'people'}
            </Button>
          </div>
        </div>
      )}

      {/* ── Asset Clearance (for separated or scheduled-exit employees) ── */}
      {(emp.status === 'resigned' || emp.status === 'terminated' || (emp.status === 'active' && emp.lastWorkingDate)) && isAdmin && (
        <div className="mt-5">
          <AssetClearance employeeId={emp._id} employeeStatus={emp.status} isAdmin={isAdmin} />
        </div>
      )}

      {/* ── F&F Settlement (resigned/terminated OR active with LWD set) ── */}
      {(emp.status === 'resigned' || emp.status === 'terminated' || (emp.status === 'active' && emp.lastWorkingDate)) && emp.employmentType === 'confirmed' && isAdmin && (
        <div className="mt-5 card p-5 border-amber-500/20">
          {emp.status === 'active' && emp.lastWorkingDate && (
            <div className="mb-4 px-3 py-2 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200">
              <span className="font-semibold">Scheduled exit:</span> This employee is still active. Their last working date is {formatDateUTC(emp.lastWorkingDate, { day: '2-digit', month: 'short', year: 'numeric' })}. F&F can be prepared in advance and finalized after auto-separation.
            </div>
          )}
          <FnFSettlement employeeId={emp._id.toString()} employee={emp} />
        </div>
      )}

      {/* ── Statutory Details (admin only) ──────────────────────────────── */}
      {isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mt-5">
          <Panel title="Statutory Details" icon={<FileText size={14} />}>
            <InlineField label="Aadhaar" field="statutory.aadhaar" value={emp.statutory?.aadhaar}
              editable={fp('statutory.aadhaar').editable} onSave={handleFieldSave} />
            <InlineField label="UAN" field="statutory.uan" value={emp.statutory?.uan}
              editable={fp('statutory.uan').editable} onSave={handleFieldSave} />
            <InlineField label="PF Number" field="statutory.pfNumber" value={emp.statutory?.pfNumber}
              editable={fp('statutory.pfNumber').editable} onSave={handleFieldSave} />
            <InlineField label="ESIC" field="statutory.esicNumber" value={emp.statutory?.esicNumber}
              editable={fp('statutory.esicNumber').editable} onSave={handleFieldSave} />
          </Panel>
        </div>
      )}

      {/* ── Family Members ─────────────────────────────────────────────── */}
      {Array.isArray(emp.familyMembers) && emp.familyMembers.length > 0 && (
        <div className="mt-5">
          <Panel title={`Family Members (${emp.familyMembers.length})`} icon={<Users size={14} />}>
            <div className="space-y-2">
              {emp.familyMembers.map((fm, i) => (
                <div key={i} className="flex items-center justify-between py-2 border-b border-dark-800 last:border-0">
                  <div>
                    <span className="text-white text-sm">{fm.name}</span>
                    {fm.relation && <span className="text-dark-400 text-xs ml-2">({fm.relation})</span>}
                  </div>
                  <div className="flex items-center gap-3 text-xs text-dark-500">
                    {fm.phone && <span>{fm.phone}</span>}
                    {fm.isDependent && <Badge className="bg-blue-500/10 text-blue-400">Dependent</Badge>}
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      )}

      {/* ── Education ──────────────────────────────────────────────────── */}
      {Array.isArray(emp.education) && emp.education.length > 0 && (
        <div className="mt-5">
          <Panel title={`Education (${emp.education.length})`} icon={<GraduationCap size={14} />}>
            <div className="space-y-2">
              {emp.education.map((ed, i) => (
                <div key={i} className="flex items-center justify-between py-2 border-b border-dark-800 last:border-0">
                  <div>
                    <span className="text-white text-sm font-medium">{ed.degree}</span>
                    {ed.institution && <span className="text-dark-400 text-sm ml-2">— {ed.institution}</span>}
                    {ed.specialization && <span className="text-dark-500 text-xs ml-2">({ed.specialization})</span>}
                  </div>
                  <div className="flex items-center gap-3 text-xs text-dark-500">
                    {ed.yearOfPassing && <span>{ed.yearOfPassing}</span>}
                    {ed.percentage && <span>{ed.percentage}%</span>}
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      )}

      {/* ── Documents ────────────────────────────────────────────────────── */}
      {(() => {
        const DOCUMENT_CATEGORIES = [
          // 2026-10-28: a consultant's pay can go to a relative, so two PAN
          // cards may be on file. 'PAN Card' (all existing uploads) = the
          // PAYEE's — the one that must match the PAN on the record.
          { key: 'id_document', label: 'ID Documents', subcategories: ['Aadhaar Card', 'PAN Card', 'PAN Card – Consultant', 'Passport', 'Voter ID', 'Driving License'] },
          { key: 'bank_proof', label: 'Bank Proof', subcategories: ['Cancelled Cheque', 'Digital Passbook', 'Bank Statement'] },
          { key: 'education_certificate', label: 'Education Certificates', subcategories: ['10th Marksheet', '12th Marksheet', 'Degree Certificate', 'Diploma', 'Post Graduation'] },
          { key: 'employment', label: 'Employment Documents', subcategories: ['Offer Letter', 'Appointment Letter', 'Relieving Letter', 'Experience Certificate', 'Salary Slip'] },
          { key: 'other', label: 'Other', subcategories: [] },
        ];

        const handleDocUpload = async (category, subcategory) => {
          setDocUploadOpen(null); // close dropdown
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = '.pdf,.docx,.xlsx,.png,.jpg,.jpeg';
          input.onchange = async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            if (file.size > 5 * 1024 * 1024) { showToast('File size must be under 5MB', 'error'); return; }
            setDocUploading(category);
            try {
              const uploadRes = await employeeApi.uploadEmployeeDoc(currentOrg.slug, employeeId, file, category, subcategory);
              // Optimistically add the new doc to state from upload response
              if (uploadRes?.document) {
                setEmployeeDocs(prev => [uploadRes.document, ...prev]);
              }
              showToast('Document uploaded');
            } catch (err) { console.error('Doc upload error:', err); showToast('Upload failed', 'error'); }
            finally { setDocUploading(null); }
          };
          input.click();
        };

        const handleDocDelete = async (docId, filename) => {
          if (!confirm(`Delete "${filename}"?`)) return;
          try {
            await employeeApi.deleteEmployeeDoc(currentOrg.slug, employeeId, docId);
            setEmployeeDocs(prev => prev.filter(d => d._id !== docId));
            showToast('Document deleted');
          } catch (err) { showToast('Delete failed', 'error'); }
        };

        const handleDocDownload = async (docId, filename) => {
          try {
            const url = employeeApi.getEmployeeDocUrl(currentOrg.slug, employeeId, docId);
            const res = await fetch(url, { headers: authHeaders() });
            if (!res.ok) throw new Error();
            const blob = await res.blob();
            const blobUrl = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = blobUrl; a.download = filename;
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            URL.revokeObjectURL(blobUrl);
          } catch (_) { showToast('Download failed', 'error'); }
        };

        // 2026-10-15: carry the hire's ATS documents (checklist attachments, signed
        // offer, rate confirmation) onto the record. Idempotent on the API side.
        const handleImportFromAts = async () => {
          setDocImporting(true);
          try {
            const r = await employeeApi.importDocsFromAts(currentOrg.slug, employeeId);
            if (!r?.success) throw new Error(r?.error || 'Import failed');
            if (r.copied?.length) {
              const fresh = await employeeApi.listEmployeeDocs(currentOrg.slug, employeeId);
              if (fresh?.success) setEmployeeDocs(fresh.documents || []);
              showToast(`${r.copied.length} document(s) imported from the application`, 'success');
            } else {
              const why = (r.skipped || []).map((x) => `${x.what}: ${x.reason}`).slice(0, 3).join('; ');
              showToast(why ? `Nothing new to import (${why})` : 'Nothing new to import', 'info');
            }
          } catch (e) { showToast(e?.message || 'Import failed', 'error'); }
          finally { setDocImporting(false); }
        };

        return (
          <div className="mt-5">
            <Panel title={`Documents (${employeeDocs.length})`} icon={<FileText size={14} />}
              actions={isAdmin ? (
                <Button size="sm" variant="secondary" onClick={handleImportFromAts} disabled={docImporting}
                  iconLeft={docImporting ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}>
                  {docImporting ? 'Importing…' : 'Import from application'}
                </Button>
              ) : null}>
              {docsLoading ? (
                <div className="flex items-center gap-2 text-dark-500 text-sm py-2">
                  <Loader2 size={14} className="animate-spin" /> Loading...
                </div>
              ) : (
                <div className="space-y-5">
                  {DOCUMENT_CATEGORIES.map(({ key, label, subcategories }) => {
                    const catDocs = employeeDocs.filter(d => d.category === key);
                    const isUploading = docUploading === key;
                    return (
                      <div key={key}>
                        <div className="flex items-center justify-between mb-2">
                          <p className="text-[11px] text-dark-500 uppercase tracking-wider font-medium">{label}</p>
                          {/* Upload button with click-based dropdown */}
                          <div className="relative">
                            {isUploading ? (
                              <span className="flex items-center gap-1 text-[10px] text-rivvra-400">
                                <Loader2 size={10} className="animate-spin" /> Uploading...
                              </span>
                            ) : (
                              <button
                                onClick={() => setDocUploadOpen(docUploadOpen === key ? null : key)}
                                className="flex items-center gap-1 text-[10px] text-rivvra-400 hover:text-rivvra-300 transition-colors"
                              >
                                <Upload size={10} /> Upload
                              </button>
                            )}
                            {docUploadOpen === key && (
                              <>
                                {/* Backdrop to close dropdown */}
                                <div className="fixed inset-0 z-10" onClick={() => setDocUploadOpen(null)} />
                                <div className="absolute right-0 top-full mt-1 bg-dark-800 border border-dark-700 rounded-lg shadow-xl py-1 z-20 min-w-[200px] max-w-[calc(100vw-1.5rem)]">
                                  {subcategories.length > 0 && subcategories.map(sub => (
                                    <button key={sub} onClick={() => handleDocUpload(key, sub)}
                                      className="block w-full text-left px-3 py-2 text-xs text-dark-300 hover:bg-dark-700 hover:text-white transition-colors">
                                      {docSubLabel(sub)}
                                    </button>
                                  ))}
                                  <button onClick={() => {
                                    setDocUploadOpen(null);
                                    const custom = prompt('Enter document label:');
                                    if (custom?.trim()) handleDocUpload(key, custom.trim());
                                  }}
                                    className={`block w-full text-left px-3 py-2 text-xs text-dark-400 hover:bg-dark-700 hover:text-white transition-colors ${subcategories.length > 0 ? 'border-t border-dark-700' : ''}`}>
                                    + Custom...
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                        {catDocs.length > 0 ? (
                          <div className="space-y-1.5">
                            {catDocs.map(doc => {
                              const canPreview = doc.mimeType?.startsWith('image/') || doc.mimeType === 'application/pdf';
                              return (
                              <div key={doc._id} className={`flex items-center gap-3 bg-dark-900/50 rounded-lg px-4 py-2.5 group/doc ${canPreview ? 'cursor-pointer hover:bg-dark-800/50' : ''}`}
                                onClick={() => canPreview && setDocPreview(doc)}>
                                <FileText size={14} className="text-dark-400 flex-shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <button type="button" onClick={(e) => { e.stopPropagation(); canPreview ? setDocPreview(doc) : handleDocDownload(doc._id, doc.filename); }}
                                    className="text-sm text-blue-400 hover:underline truncate block text-left w-full">
                                    {doc.filename}
                                  </button>
                                  {doc.subcategory && <span className="text-[10px] text-dark-500">{docSubLabel(doc.subcategory)}</span>}
                                </div>
                                <span className="text-xs text-dark-500 flex-shrink-0">
                                  {doc.size < 1024 * 1024 ? `${(doc.size / 1024).toFixed(0)}KB` : `${(doc.size / (1024 * 1024)).toFixed(1)}MB`}
                                </span>
                                <span className="text-xs text-dark-600 flex-shrink-0">
                                  {formatDateUTC(doc.uploadedAt)}
                                </span>
                                {canPreview && (
                                  <button onClick={(e) => { e.stopPropagation(); setDocPreview(doc); }}
                                    className="text-dark-600 hover:text-rivvra-400 opacity-100 sm:opacity-0 group-hover/doc:opacity-100 transition-opacity flex-shrink-0" title="Preview">
                                    <Eye size={13} />
                                  </button>
                                )}
                                <button onClick={(e) => { e.stopPropagation(); handleDocDownload(doc._id, doc.filename); }}
                                  className="text-dark-600 hover:text-blue-400 opacity-100 sm:opacity-0 group-hover/doc:opacity-100 transition-opacity flex-shrink-0" title="Download">
                                  <Download size={13} />
                                </button>
                                <button onClick={(e) => { e.stopPropagation(); handleDocDelete(doc._id, doc.filename); }}
                                  className="text-dark-600 hover:text-red-400 opacity-100 sm:opacity-0 group-hover/doc:opacity-100 transition-opacity flex-shrink-0" title="Delete">
                                  <Trash2 size={13} />
                                </button>
                              </div>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-xs text-dark-600 italic">No documents uploaded</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Panel>
          </div>
        );
      })()}

      {/* ── Documents Shared with Employee (HR-managed, admin only) ───────── */}
      {isAdmin && (
        <ReleaseDocumentsPanel
          orgSlug={currentOrg?.slug}
          employeeId={employeeId}
          showToast={showToast}
        />
      )}

      {/* Document Preview Modal */}
      {docPreview && (
        <DocumentPreviewModal
          filename={docPreview.filename}
          mimeType={docPreview.mimeType}
          fetchUrl={employeeApi.getEmployeeDocUrl(currentOrg.slug, employeeId, docPreview._id)}
          onClose={() => setDocPreview(null)}
        />
      )}

      {/* ── Sign Requests ──────────────────────────────────────────────── */}
      <div className="mt-5">
        <SignRequestWidgetV2
          orgSlug={currentOrg?.slug}
          linkedModel="employee"
          linkedId={employeeId}
          prefillData={{ name: emp?.name || '', email: emp?.email || '', phone: emp?.phone || emp?.mobile || '' }}
          alsoLinked={emp?.atsApplicationId ? [{ linkedModel: 'ats_application', linkedId: String(emp.atsApplicationId), tag: 'From hiring' }] : []}
          refreshKey={`${emp?.appointmentLetter?.envelopeId || ''}|${emp?.ndaAgreement?.envelopeId || ''}|${emp?.employmentBond?.envelopeId || ''}|${emp?.engagementLetter?.envelopeId || ''}|${emp?.contractorAgreement?.envelopeId || ''}|${emp?.conversionOffer?.envelopeId || ''}|${emp?.incrementLetter?.envelopeId || ''}|${emp?.dualEmploymentPolicy?.envelopeId || ''}`}
        />
      </div>

      {/* ── Project Assignments (full-width) ────────────────────────────── */}
      {(Array.isArray(emp.assignments) && emp.assignments.length > 0 || isAdmin) && (
        <div className="card p-5 mt-5">
          <div className="flex items-center gap-2 mb-4">
            <Briefcase size={16} className="text-orange-400" />
            <h3 className="text-white font-semibold">Project Assignments</h3>
            <span className="ml-auto text-xs bg-orange-500/10 text-orange-400 px-2 py-0.5 rounded-full font-medium">
              {(emp.assignments || []).filter(a => a.status === 'active').length} active
            </span>
            {isAdmin && (
              <button onClick={handleAddAssignment} className="ml-2 flex items-center gap-1 px-2.5 py-1 bg-dark-700 text-dark-300 rounded-lg hover:bg-dark-600 hover:text-white transition-colors text-xs">
                <Plus size={12} /> Add
              </button>
            )}
          </div>
          {Array.isArray(emp.assignments) && emp.assignments.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-dark-700">
                  <th className="text-left px-3 py-2 text-xs font-medium text-dark-400 uppercase tracking-wider">Client</th>
                  <th className="text-left px-3 py-2 text-xs font-medium text-dark-400 uppercase tracking-wider">Project</th>
                  <th className="text-right px-3 py-2 text-xs font-medium text-dark-400 uppercase tracking-wider">Candidate Rate</th>
                  <th className="text-right px-3 py-2 text-xs font-medium text-dark-400 uppercase tracking-wider">Client Rate</th>
                  <th className="text-left px-3 py-2 text-xs font-medium text-dark-400 uppercase tracking-wider">Start Date</th>
                  <th className="text-left px-3 py-2 text-xs font-medium text-dark-400 uppercase tracking-wider">End Date</th>
                  <th className="text-center px-3 py-2 text-xs font-medium text-dark-400 uppercase tracking-wider">Status</th>
                  {isAdmin && <th className="w-10"></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-800">
                {emp.assignments.map((a, i) => {
                  const br = a.billingRate || {};
                  const cbr = typeof a.clientBillingRate === 'number'
                    ? { daily: a.clientBillingRate }
                    : (a.clientBillingRate || {});
                  const fmtRate = (r) => {
                    if (r.daily) return `${formatCurrency(r.daily)}/day`;
                    if (r.hourly) return `₹${Number(r.hourly).toLocaleString()}/hr`;
                    if (r.monthly) return `${formatCurrency(r.monthly)}/mo`;
                    return '\u2014';
                  };
                  const clientSym = currencySymbolOf(a.clientBillingCurrency || 'INR');
                  const fmtClientRate = (r) => {
                    if (r.daily) return `${clientSym}${Number(r.daily).toLocaleString()}/day`;
                    if (r.hourly) return `${clientSym}${Number(r.hourly).toLocaleString()}/hr`;
                    if (r.monthly) return `${clientSym}${Number(r.monthly).toLocaleString()}/mo`;
                    return '\u2014';
                  };
                  // \u2500\u2500 CTC \u2194 rate drift hint \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
                  // For a billable employee on an active assignment, surface
                  // when the latest CTC revision and the latest rate revision
                  // have drifted far apart in time \u2014 a cue that one may be
                  // stale. Self-gates: non-billable / contractors have no CTC
                  // chain, so lastCtcDate is empty and nothing renders.
                  const lastCtcDate = salaryHistory?.[0]?.effectiveFrom;
                  const rateDates = (a.rateHistory || []).map(e => e.effectiveDate).filter(Boolean);
                  const lastRateDate = rateDates.length
                    ? rateDates.reduce((m, d) => (new Date(d) > new Date(m) ? d : m))
                    : a.startDate;
                  const driftDays = (lastCtcDate && lastRateDate)
                    ? Math.abs((new Date(lastCtcDate) - new Date(lastRateDate)) / 86400000)
                    : null;
                  const showDrift = a.status === 'active' && emp.billable && driftDays != null && driftDays > 30;
                  return (<>
                    <tr key={i} className="hover:bg-dark-800/30 transition-colors group">
                      <td className="px-3 py-2.5 text-sm">
                        {a.clientId ? (
                          <Link to={withFromContext(orgPath(`/contacts/${a.clientId}`), 'employee', employeeId)} className="text-rivvra-400 hover:text-rivvra-300 hover:underline transition-colors">
                            {a.clientName || '\u2014'}
                          </Link>
                        ) : (
                          <span className="text-white">{a.clientName || '\u2014'}</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-sm text-white">{a.projectName || '\u2014'}</td>
                      <td className="px-3 py-2.5 text-sm text-white text-right">{fmtRate(br)}</td>
                      <td className="px-3 py-2.5 text-sm text-white text-right">{fmtClientRate(cbr)}</td>
                      <td className="px-3 py-2.5 text-sm text-dark-300">{formatDate(a.startDate)}</td>
                      <td className="px-3 py-2.5 text-sm text-dark-300">{formatDate(a.endDate) || '\u2014'}</td>
                      <td className="px-3 py-2.5 text-center">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${
                          a.status === 'active'
                            ? 'bg-green-500/10 text-green-400'
                            : 'bg-dark-700 text-dark-400'
                        }`}>
                          {a.status === 'active' ? 'Active' : 'Ended'}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="px-2 py-2.5 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              onClick={() => setExpandedDocs(p => ({ ...p, [i]: !p[i] }))}
                              className={`p-1 transition-colors ${expandedDocs[i] ? 'text-blue-400' : 'text-dark-500 hover:text-blue-400'}`}
                              title="Documents"
                            >
                              <Paperclip size={14} />
                            </button>
                            {a.status === 'active' && (
                              <button
                                onClick={() => openReviseModal(i)}
                                className="p-1 text-amber-500/60 hover:text-amber-400 transition-colors"
                                title="Revise Rate"
                              >
                                <TrendingUp size={14} />
                              </button>
                            )}
                            <button
                              onClick={() => openEditAssignment(i)}
                              className="p-1 text-dark-400 hover:text-white transition-colors"
                              title="Edit assignment"
                            >
                              <PenLine size={14} />
                            </button>
                            <button
                              onClick={() => handleDeleteAssignment(i)}
                              disabled={deletingAssignment === i}
                              className="p-1 text-dark-500 hover:text-red-400 transition-colors"
                              title="Delete assignment"
                            >
                              {deletingAssignment === i ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                    {/* CTC ↔ rate drift hint */}
                    {showDrift && (
                      <tr key={`drift-${i}`}>
                        <td colSpan={isAdmin ? 8 : 7} className="px-3 pt-0 pb-2 bg-amber-500/5">
                          <div className="flex items-center gap-2 text-xs text-amber-300/90">
                            <AlertTriangle size={11} className="flex-shrink-0" />
                            <span>
                              CTC last revised {formatDateUTC(lastCtcDate)} · rate last revised {formatDateUTC(lastRateDate)} — these have drifted apart. Check whether both are up to date.
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}
                    {/* Rate History */}
                    {a.rateHistory?.length > 0 && (
                      <tr key={`hist-${i}`}>
                        <td colSpan={isAdmin ? 8 : 7} className="px-3 py-0 bg-dark-900/30">
                          <button
                            type="button"
                            onClick={() => setExpandedHistory(p => ({ ...p, [i]: !p[i] }))}
                            className="flex items-center gap-2 text-xs text-dark-400 hover:text-dark-200 transition-colors py-1.5 w-full"
                          >
                            <Clock size={11} />
                            <span className="font-medium">Rate History ({a.rateHistory.length})</span>
                            {expandedHistory[i] ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                          </button>
                          {expandedHistory[i] && (
                            <div className="pb-3 space-y-1.5 pl-4 border-l-2 border-dark-700/50 ml-1">
                              {[...a.rateHistory].reverse().map((entry, hIdx) => {
                                const effDate = formatDateUTC(entry.effectiveDate) || '—';
                                const endDate = formatDateUTC(entry.endDate) || 'Current';
                                const fmtR = (r) => { if (!r) return '—'; if (r.monthly) return `₹${Number(r.monthly).toLocaleString()}/mo`; if (r.hourly) return `₹${Number(r.hourly).toLocaleString()}/hr`; if (r.daily) return `₹${Number(r.daily).toLocaleString()}/day`; return '—'; };
                                const histClientSym = currencySymbolOf(a.clientBillingCurrency || 'INR');
                                const fmtRC = (r) => { if (!r) return '—'; if (r.monthly) return `${histClientSym}${Number(r.monthly).toLocaleString()}/mo`; if (r.hourly) return `${histClientSym}${Number(r.hourly).toLocaleString()}/hr`; if (r.daily) return `${histClientSym}${Number(r.daily).toLocaleString()}/day`; return '—'; };
                                return (
                                  <div key={hIdx} className="flex items-start gap-3 text-xs">
                                    <span className="text-dark-500 whitespace-nowrap">{effDate} → {endDate}</span>
                                    <span className="text-dark-300">Candidate: <span className="text-white">{fmtR(entry.billingRate)}</span></span>
                                    <span className="text-dark-300">Client: <span className="text-white">{fmtRC(entry.clientBillingRate)}</span></span>
                                    {entry.reason && <span className="text-dark-500 italic">"{entry.reason}"</span>}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                    {/* Assignment Documents */}
                    {isAdmin && expandedDocs[i] && (
                      <tr key={`docs-${i}`}>
                        <td colSpan={8} className="px-4 py-3 bg-dark-900/20">
                          <AssignmentDocs orgSlug={currentOrg?.slug} employeeId={employee._id} assignmentIdx={i} />
                        </td>
                      </tr>
                    )}
                  </>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}
        </div>
      )}

      {/* ── Compensation History ─────────────────────────────────────── */}
      {isCompensationEligible && isAdmin && salaryHistory.length > 0 && (
        <div className="card p-5 mt-5">
          <div className="flex items-center gap-2 mb-4">
            <IndianRupee size={16} className="text-emerald-400" />
            <h3 className="text-white font-semibold">Compensation</h3>
            <span className="ml-auto text-xs bg-emerald-500/10 text-emerald-400 px-2 py-0.5 rounded-full font-medium">
              {salaryHistory.length} revision{salaryHistory.length > 1 ? 's' : ''}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-dark-700">
                  <th className="text-left px-3 py-2 text-xs font-medium text-dark-400 uppercase tracking-wider">Effective From</th>
                  <th className="text-right px-3 py-2 text-xs font-medium text-dark-400 uppercase tracking-wider">CTC / Year</th>
                  <th className="text-right px-3 py-2 text-xs font-medium text-dark-400 uppercase tracking-wider">Gross / Mo</th>
                  <th className="text-left px-3 py-2 text-xs font-medium text-dark-400 uppercase tracking-wider">Structure</th>
                  <th className="text-left px-3 py-2 text-xs font-medium text-dark-400 uppercase tracking-wider">Changed By</th>
                  <th className="text-left px-3 py-2 text-xs font-medium text-dark-400 uppercase tracking-wider">Reason</th>
                  <th className="text-center px-3 py-2 text-xs font-medium text-dark-400 uppercase tracking-wider">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-800">
                {salaryHistory.map((s, i) => (
                  <tr key={s._id} className="hover:bg-dark-800/30 transition-colors">
                    <td className="px-3 py-2.5 text-sm text-dark-300">{formatDate(s.effectiveFrom)}</td>
                    <td className="px-3 py-2.5 text-sm text-white text-right font-medium">{formatCurrency(s.ctcAnnual)}</td>
                    <td className="px-3 py-2.5 text-sm text-dark-300 text-right" title={s.ctcInclusive ? 'Employer PF/ESI sit inside CTC — gross is what the payslip shows, same as the offer letter' : undefined}>
                      {formatCurrency(s.grossMonthly)}
                      {s.ctcInclusive && <span className="block text-[10px] text-dark-500 leading-tight">excl. employer PF</span>}
                    </td>
                    <td className="px-3 py-2.5 text-sm text-dark-300">{s.structureName || '—'}</td>
                    <td className="px-3 py-2.5 text-sm text-dark-300">{s.changedByName || s.createdBy || '—'}</td>
                    <td className="px-3 py-2.5 text-sm text-dark-400 max-w-[200px] truncate" title={s.reason}>{s.reason || '—'}</td>
                    <td className="px-3 py-2.5 text-center">
                      {!s.effectiveTo ? (
                        <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400">Current</span>
                      ) : (
                        <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-dark-700 text-dark-400">
                          Until {formatDate(s.effectiveTo)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Assets ─────────────────────────────────────────────────── */}
      {(employeeAssets.length > 0 || isAdmin) && (
        <div className="card p-5 mt-5">
          <div className="flex items-center gap-2 mb-4">
            <Package size={16} className="text-cyan-400" />
            <h3 className="text-white font-semibold">Assets</h3>
            <span className="ml-auto text-xs bg-cyan-500/10 text-cyan-400 px-2 py-0.5 rounded-full font-medium">
              {employeeAssets.filter(a => a.status === 'assigned' && a.assignedTo === emp._id).length} assigned
            </span>
          </div>
          {assetsLoading ? (
            <div className="flex justify-center py-6"><Loader2 size={20} className="animate-spin text-dark-500" /></div>
          ) : employeeAssets.length === 0 ? (
            <p className="text-sm text-dark-500 text-center py-4">No assets assigned to this employee</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-dark-400 text-xs border-b border-dark-700">
                    <th className="text-left pb-2 font-medium">Asset</th>
                    <th className="text-left pb-2 font-medium">Type</th>
                    <th className="text-left pb-2 font-medium">Condition</th>
                    <th className="text-left pb-2 font-medium">Status</th>
                    <th className="text-left pb-2 font-medium">Assigned Date</th>
                    <th className="pb-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {employeeAssets.map(a => {
                    const isCurrentlyAssigned = a.status === 'assigned' && a.assignedTo === emp._id;
                    const historyEntry = !isCurrentlyAssigned
                      ? (a.assignmentHistory || []).find(h => h.employeeId?.toString() === emp._id || h.employeeId === emp._id)
                      : null;
                    const statusCfg = {
                      assigned: 'bg-blue-500/10 text-blue-400',
                      returned: 'bg-dark-700/50 text-dark-300',
                      available: 'bg-emerald-500/10 text-emerald-400',
                      lost: 'bg-red-500/10 text-red-400',
                      retired: 'bg-dark-800 text-dark-500',
                    };
                    const displayStatus = isCurrentlyAssigned ? 'assigned' : (historyEntry?.returnedDate ? 'returned' : a.status);
                    return (
                      <tr key={a._id} className="border-b border-dark-800 hover:bg-dark-800/40 transition-colors">
                        <td className="py-2.5 text-white font-medium">
                          {a.name}{a.modelName ? <span className="text-dark-400 ml-1.5 text-xs">({a.modelName})</span> : ''}
                        </td>
                        <td className="py-2.5 text-dark-300">{a.assetTypeName}</td>
                        <td className="py-2.5 text-dark-300 capitalize">{a.condition || '—'}</td>
                        <td className="py-2.5">
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${statusCfg[displayStatus] || statusCfg.available}`}>
                            {displayStatus === 'assigned' ? 'Assigned' : displayStatus === 'returned' ? 'Returned' : displayStatus}
                          </span>
                        </td>
                        <td className="py-2.5 text-dark-400 text-xs">
                          {isCurrentlyAssigned ? formatDate(a.assignedDate) : historyEntry ? formatDate(historyEntry.assignedDate) : '—'}
                        </td>
                        <td className="py-2.5 text-right">
                          <Link to={orgPath(`/employee/assets/${a._id}`)} className="text-rivvra-400 hover:text-rivvra-300 text-xs flex items-center gap-1 justify-end">
                            View <ExternalLink size={11} />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── Onboarding/Offboarding Plans ─────────────────────────────── */}
      <div className="mt-5">
        <PlanProgress employeeId={emp._id} isAdmin={isAdmin} />
      </div>

      {/* ── Activities & Log Notes (always last per platform convention) ── */}
      <div className="mt-5">
        <ActivityPanelV2 orgSlug={currentOrg?.slug} entityType="employee" entityId={employeeId} />
      </div>

      {/* ── Change-reason prompt (consultant PAN / bank account) ──────── */}
      {reasonAsk && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" onClick={() => closeReason(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="reason-title" className="bg-dark-800 rounded-xl p-6 w-full max-w-md border border-dark-600 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 id="reason-title" className="text-white font-semibold text-lg mb-1">Why is the {reasonAsk.label} changing?</h3>
            <p className="text-dark-400 text-xs mb-3">
              {emp?.fullName} is a consultant. The reason is saved in the change history (for your CA / TDS records).
            </p>
            {reasonAsk.isPan && (
              <div className="mb-3 space-y-1.5" role="radiogroup" aria-label="What kind of PAN change">
                {[
                  ['switch', 'Payment now goes to a different person (e.g. a relative)', 'The current PAN card is moved to “PAN Card – Consultant”; upload the new payee’s card after saving.'],
                  ['correct', 'Correcting a wrong PAN for the same person', 'The PAN card on file stays as the payee’s.'],
                ].map(([v, t, sub]) => (
                  <label key={v} className={`flex gap-2 items-start rounded-lg border px-3 py-2 cursor-pointer ${payeeChoice === v ? 'border-rivvra-500 bg-rivvra-500/10' : 'border-dark-600'}`}>
                    <input type="radio" name="payee-choice" value={v} checked={payeeChoice === v} onChange={() => setPayeeChoice(v)} className="mt-1 accent-rivvra-500" />
                    <span><span className="block text-sm text-white">{t}</span><span className="block text-[11px] text-dark-400">{sub}</span></span>
                  </label>
                ))}
              </div>
            )}
            <textarea
              autoFocus
              rows={3}
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
              placeholder="e.g. Salary to be credited to his relative's account at the consultant's request"
              className="w-full rounded-lg bg-dark-900 border border-dark-600 px-3 py-2 text-sm text-white placeholder:text-dark-500 focus:outline-none focus:border-rivvra-500"
            />
            <div className="flex justify-end gap-3 mt-4">
              <button type="button" onClick={() => closeReason(null)} className="px-4 py-2 text-sm text-dark-400 hover:text-white">Cancel</button>
              <button
                type="button"
                disabled={reasonText.trim().length < 3 || (reasonAsk.isPan && !payeeChoice)}
                onClick={() => closeReason(reasonText.trim())}
                className="px-4 py-2 rounded-lg text-sm font-medium bg-rivvra-500 text-dark-950 hover:bg-rivvra-400 disabled:opacity-40"
              >Save change</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Separation Confirm Modal (audit M1) ──────────────────────── */}
      {showSeparationConfirm && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" onClick={() => !sepSaving && setShowSeparationConfirm(false)}>
          <div className="bg-dark-800 rounded-xl p-6 w-full max-w-md border border-red-500/30 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-3">
              <AlertTriangle size={18} className="text-red-400" />
              <h3 className="text-white font-semibold text-lg">Confirm Separation</h3>
            </div>
            <p className="text-dark-300 text-sm mb-2">
              Mark <span className="text-white font-medium">{emp.fullName}</span> as <span className="text-red-400 font-medium">{sepForm.status}</span>?
            </p>
            <ul className="text-xs text-dark-400 space-y-1 mb-4 list-disc list-inside">
              <li>All active assignments will be ended.</li>
              {emp.linkedUserId && <li>Their login sessions end and stored Gmail access is revoked. They keep read-only alumni access to payslips and tax documents.</li>}
              {emp.linkedUserId && <li>You&apos;ll be asked who should take over their records.</li>}
              <li>Last working date: <span className="text-white">{sepForm.lwd || '—'}</span></li>
              {sepForm.reason && <li>Reason: <span className="text-white">{sepForm.reason}</span></li>}
            </ul>
            {directReports.length > 0 && (
              <div className="mb-4">
                <label className="block text-sm text-dark-300 mb-1">
                  New manager for their {directReports.length} direct report{directReports.length === 1 ? '' : 's'} <span className="text-red-400">*</span>
                </label>
                <p className="text-xs text-dark-500 mb-2">{directReports.map((r) => r.fullName).join(', ')}</p>
                <select
                  value={reportsTo}
                  onChange={(e) => setReportsTo(e.target.value)}
                  className="w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 text-white text-sm"
                >
                  <option value="">Select the new manager…</option>
                  {personPickerOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
            )}
            <p className="text-xs text-amber-400/80 mb-4">
              This cannot be fully undone — you can only revert to active state by re-activating the record.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={sepSaving}
                onClick={() => setShowSeparationConfirm(false)}
                className="px-4 py-2 text-sm text-dark-400 hover:text-white transition-colors disabled:opacity-40"
              >Cancel</button>
              <button
                type="button"
                disabled={sepSaving || (directReports.length > 0 && !reportsTo)}
                title={directReports.length > 0 && !reportsTo ? 'Pick the new manager for their direct reports first' : undefined}
                onClick={runSeparationSave}
                className="px-4 py-2 bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/20 rounded-lg text-sm font-medium flex items-center gap-2 disabled:opacity-40"
              >
                {sepSaving && <Loader2 size={14} className="animate-spin" />}
                Confirm Separation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Handover Prompt (offboarding: prompted ownership) ─────────── */}
      {handover && !handover.loading && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-dark-800 rounded-xl p-6 w-full max-w-lg border border-dark-700 shadow-xl">
            <h3 className="text-white font-semibold text-lg mb-1">Who takes over their records?</h3>
            <p className="text-dark-400 text-sm mb-4">
              {emp.fullName}&apos;s access is already revoked. These records still belong to them —
              until they&apos;re handed over, nobody can work them.
            </p>

            <div className="rounded-lg border border-dark-700 bg-dark-900/60 p-3 mb-4 max-h-44 overflow-y-auto">
              {Object.entries({
                leads: 'Outreach leads', sequences: 'Sequences', lists: 'Lead lists',
                atsCandidates: 'Candidates (as manager)', atsApplications: 'Applications',
                atsJobs: 'Jobs (as recruiter)', crmOpportunities: 'Open CRM opportunities',
                invoices: 'Invoices (as salesperson)', todos: 'Tasks',
                activities: 'Activities', directReports: 'Direct reports', contacts: 'Contacts (as salesperson)',
                atsJobsAccountOwner: 'Open / on-hold jobs (as account owner)', atsApplicationsAccountOwner: 'Applications in progress (as account owner)',
              }).filter(([k]) => handover.owned?.[k] > 0).map(([k, label]) => (
                <div key={k} className="flex justify-between text-sm py-1">
                  <span className="text-dark-300">{label}</span>
                  <span className="text-white font-medium">{handover.owned[k]}</span>
                </div>
              ))}
            </div>

            <label className="block text-sm text-dark-300 mb-2">Hand over to</label>
            <select
              value={handover.to}
              onChange={(e) => setHandover(h => ({ ...h, to: e.target.value }))}
              className="w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 text-white text-sm mb-4"
            >
              <option value="">Select a team member…</option>
              {(handover.members || []).map(m => (
                <option key={m.userId} value={m.userId}>{m.name || m.email}</option>
              ))}
            </select>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={handover.saving}
                onClick={() => setHandover(null)}
                className="px-4 py-2 text-sm text-dark-400 hover:text-white transition-colors disabled:opacity-40"
              >Do this later</button>
              <button
                type="button"
                disabled={!handover.to || handover.saving}
                onClick={async () => {
                  setHandover(h => ({ ...h, saving: true }));
                  try {
                    const res = await api.reassignMemberRecords(currentOrg.slug, handover.userId, handover.to);
                    if (res?.success) {
                      const n = Object.values(res.moved || {}).reduce((a, b) => a + (Number(b) || 0), 0);
                      showToast(`${n} records handed over`, 'success');
                      setHandover(null);
                    } else {
                      showToast(res?.error || 'Handover failed', 'error');
                      setHandover(h => ({ ...h, saving: false }));
                    }
                  } catch (err) {
                    showToast(err.message || 'Handover failed', 'error');
                    setHandover(h => ({ ...h, saving: false }));
                  }
                }}
                className="px-4 py-2 bg-rivvra-500 hover:bg-rivvra-600 text-white rounded-lg text-sm font-medium flex items-center gap-2 disabled:opacity-40"
              >
                {handover.saving && <Loader2 size={14} className="animate-spin" />}
                Hand over records
              </button>
            </div>
            <p className="text-[11px] text-dark-500 mt-3">
              Every transferred record keeps a link back to {emp.fullName}, so this can be traced or reversed.
            </p>
          </div>
        </div>
      )}

      {/* ── Employment Type Prompt Modal ─────────────────────────────── */}
      {showEmpTypePrompt && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-dark-800 rounded-xl p-6 w-full max-w-md border border-dark-700 shadow-xl">
            <h3 className="text-white font-semibold text-lg mb-2">Confirm Employment Type</h3>
            <p className="text-dark-400 text-sm mb-4">
              Please confirm the employment type for <span className="text-white">{emp.fullName}</span> before sending the onboarding form.
            </p>
            <select
              value={pendingEmpType}
              onChange={(e) => setPendingEmpType(e.target.value)}
              className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2.5 text-sm text-white mb-4"
            >
              {Object.entries(empTypeMap).map(([key, cfg]) => (
                <option key={key} value={key}>{cfg.label}</option>
              ))}
            </select>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => { setShowEmpTypePrompt(false); setPendingEmpType(''); }}
                className="px-4 py-2 text-sm text-dark-400 hover:text-white transition-colors"
              >Cancel</button>
              <button
                onClick={async () => {
                  try {
                    await employeeApi.update(currentOrg.slug, emp._id, {
                      employmentType: pendingEmpType,
                      _employmentTypeConfirmed: true,
                    });
                    setEmployee(prev => prev ? { ...prev, employmentType: pendingEmpType, _employmentTypeConfirmed: true } : prev);
                    setShowEmpTypePrompt(false);
                    showToast('Employment type updated', 'success');
                    // Now proceed with the original action
                    setTimeout(() => {
                      emp.linkedUserId ? handleSendOnboardingLink() : setShowInviteModal(true);
                    }, 300);
                  } catch (err) {
                    showToast(err.message || 'Failed to update', 'error');
                  }
                }}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-500 text-sm font-medium"
              >Confirm & Continue</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modals ───────────────────────────────────────────────────── */}
      <AppointmentLetterModal
        kind="nda"
        show={showNda}
        onClose={() => setShowNda(false)}
        orgSlug={currentOrg?.slug}
        employee={emp}
        onSent={(msg) => { setShowNda(false); if (msg) showToast(msg, 'success'); if (currentOrg?.slug && employee?._id) employeeApi.get(currentOrg.slug, employee._id).then((r) => { if (r?.success && r.employee) setEmployee(r.employee); }).catch(() => {}); }}
      />
      <ConsultantAgreementModal
        show={showConsultantAgreement}
        onClose={() => setShowConsultantAgreement(false)}
        orgSlug={currentOrg?.slug}
        employee={emp}
        onSent={(msg) => { setShowConsultantAgreement(false); if (msg) showToast(msg, 'success'); if (currentOrg?.slug && employee?._id) employeeApi.get(currentOrg.slug, employee._id).then((r) => { if (r?.success && r.employee) setEmployee(r.employee); }).catch(() => {}); }}
      />
      <AppointmentLetterModal
        kind="bond"
        show={showBond}
        onClose={() => setShowBond(false)}
        orgSlug={currentOrg?.slug}
        employee={emp}
        onSent={(msg) => { setShowBond(false); if (msg) showToast(msg, 'success'); if (currentOrg?.slug && employee?._id) employeeApi.get(currentOrg.slug, employee._id).then((r) => { if (r?.success && r.employee) setEmployee(r.employee); }).catch(() => {}); }}
      />
      <ExitLetterModal
        show={!!exitLetterType}
        type={exitLetterType || 'experience'}
        onClose={() => setExitLetterType(null)}
        orgSlug={currentOrg?.slug}
        employee={emp}
        onSent={(msg) => { setExitLetterType(null); if (msg) showToast(msg, 'success'); if (currentOrg?.slug && employee?._id) employeeApi.get(currentOrg.slug, employee._id).then((r) => { if (r?.success && r.employee) setEmployee(r.employee); }).catch(() => {}); }}
      />
      <FullTimeOfferModal
        show={showFullTimeOffer}
        onClose={() => setShowFullTimeOffer(false)}
        orgSlug={currentOrg?.slug}
        employee={emp}
        onSent={(msg) => { setShowFullTimeOffer(false); if (msg) showToast(msg, 'success'); if (currentOrg?.slug && employee?._id) employeeApi.get(currentOrg.slug, employee._id).then((r) => { if (r?.success && r.employee) setEmployee(r.employee); }).catch(() => {}); }}
      />
      <AppointmentLetterModal
        show={showAppointmentLetter}
        onClose={() => setShowAppointmentLetter(false)}
        orgSlug={currentOrg?.slug}
        employee={emp}
        onSent={(msg) => { setShowAppointmentLetter(false); if (msg) showToast(msg, 'success'); if (currentOrg?.slug && employee?._id) employeeApi.get(currentOrg.slug, employee._id).then((r) => { if (r?.success && r.employee) setEmployee(r.employee); }).catch(() => {}); }}
      />
      <InviteEmployeeModal
        isOpen={showInviteModal}
        onClose={() => setShowInviteModal(false)}
        onInviteSent={() => {
          employeeApi.get(currentOrg.slug, employeeId).then((res) => {
            if (res.success && res.employee) setEmployee(res.employee);
          });
        }}
        employee={emp}
        orgSlug={currentOrg?.slug}
      />

      <LaunchPlanModal
        isOpen={showLaunchPlanModal}
        onClose={() => setShowLaunchPlanModal(false)}
        onLaunched={() => {
          employeeApi.get(currentOrg.slug, employeeId).then((res) => {
            if (res.success && res.employee) setEmployee(res.employee);
          });
        }}
        employee={emp}
        orgSlug={currentOrg?.slug}
      />

      {/* ── Set CTC Modal ──────────────────────────────────────────────── */}
      {showSetCtc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-dark-800 border border-dark-600 rounded-xl p-6 max-w-md w-full mx-4 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-white font-semibold text-lg">Set CTC</h3>
              <button onClick={() => setShowSetCtc(false)} className="text-dark-400 hover:text-white"><X size={18} /></button>
            </div>
            {isFlatTdsEmployee && (
              <div className="bg-dark-900/50 rounded-lg p-3 mb-4">
                <span className="text-dark-400 text-xs">
                  {emp?.employmentType === 'intern' ? 'No deductions (LOP only)' : 'Deduction: Flat TDS only (no PF / ESI / PT)'}
                </span>
              </div>
            )}
            <div className="space-y-4">
              <div>
                <label className="block text-sm text-dark-400 mb-1">Annual CTC (₹)</label>
                <input
                  type="number"
                  value={ctcForm.ctcAnnual}
                  onChange={e => setCtcForm(f => ({ ...f, ctcAnnual: e.target.value }))}
                  className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-rivvra-500 focus:outline-none"
                  placeholder="e.g. 3000000"
                />
              </div>
              <div>
                <label className="block text-sm text-dark-400 mb-1">Effective From</label>
                <input
                  type="date"
                  value={ctcForm.effectiveFrom}
                  onChange={e => setCtcForm(f => ({ ...f, effectiveFrom: e.target.value }))}
                  className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-rivvra-500 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button onClick={() => setShowSetCtc(false)} className="px-4 py-2 text-sm text-dark-400 hover:text-white transition-colors">Cancel</button>
              <button
                onClick={handleSetCtc}
                disabled={!ctcForm.ctcAnnual || !ctcForm.effectiveFrom || ctcSaving}
                className="px-4 py-2 bg-rivvra-600 text-white rounded-lg hover:bg-rivvra-700 text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {ctcSaving && <Loader2 size={14} className="animate-spin" />}
                Set CTC
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Revise CTC Modal ─────────────────────────────────────────── */}
      {showReviseCtc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-dark-800 border border-dark-600 rounded-xl p-6 max-w-md w-full mx-4 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-white font-semibold text-lg">Revise CTC</h3>
              <button onClick={() => setShowReviseCtc(false)} className="text-dark-400 hover:text-white"><X size={18} /></button>
            </div>
            <div className="bg-dark-900/50 rounded-lg p-3 mb-4">
              <div className="flex gap-6">
                <div>
                  <span className="text-dark-400 text-xs">Current CTC</span>
                  <p className="text-white font-medium">{formatCurrency(emp?.ctcAnnual)}</p>
                </div>
              </div>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-sm text-dark-400 mb-1">New Annual CTC (₹)</label>
                <input
                  type="number"
                  value={ctcForm.ctcAnnual}
                  onChange={e => setCtcForm(f => ({ ...f, ctcAnnual: e.target.value }))}
                  className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-rivvra-500 focus:outline-none"
                  placeholder="e.g. 3600000"
                />
              </div>
              <div>
                <label className="block text-sm text-dark-400 mb-1">
                  Employment Type
                  <span className="text-dark-500 text-xs ml-2">(change here to promote/demote in the same step)</span>
                </label>
                <select
                  value={ctcForm.employmentType || emp?.employmentType || 'confirmed'}
                  onChange={e => setCtcForm(f => ({ ...f, employmentType: e.target.value }))}
                  className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-rivvra-500 focus:outline-none"
                >
                  <option value="confirmed">Confirmed</option>
                  <option value="intern">Intern</option>
                  <option value="internal_consultant">Internal Consultant (non-billable)</option>
                </select>
                {ctcForm.employmentType && ctcForm.employmentType !== emp?.employmentType && (
                  <p className="text-amber-400 text-xs mt-1">
                    This will also change the employee's type from <span className="font-medium">{emp?.employmentType}</span> to <span className="font-medium">{ctcForm.employmentType}</span> — structure, PF/ESI applicability, and components will be re-derived.
                  </p>
                )}
              </div>
              <div>
                <label className="block text-sm text-dark-400 mb-1">Effective From</label>
                <input
                  type="date"
                  value={ctcForm.effectiveFrom}
                  onChange={e => setCtcForm(f => ({ ...f, effectiveFrom: e.target.value }))}
                  className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-rivvra-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-sm text-dark-400 mb-1">Reason <span className="text-red-400">*</span></label>
                <input
                  type="text"
                  value={ctcForm.reason}
                  onChange={e => setCtcForm(f => ({ ...f, reason: e.target.value }))}
                  className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-rivvra-500 focus:outline-none"
                  placeholder="e.g. Annual appraisal, Promotion"
                />
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button onClick={() => setShowReviseCtc(false)} className="px-4 py-2 text-sm text-dark-400 hover:text-white transition-colors">Cancel</button>
              <button
                onClick={handleReviseCtc}
                disabled={!ctcForm.ctcAnnual || !ctcForm.effectiveFrom || !ctcForm.reason || ctcSaving}
                className="px-4 py-2 bg-rivvra-600 text-white rounded-lg hover:bg-rivvra-700 text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {ctcSaving && <Loader2 size={14} className="animate-spin" />}
                Revise CTC
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Edit Assignment Modal ──────────────────────────────────────── */}
      {editAssignment && (() => {
        const isNewAssignment = !!editAssignment.isNew;
        const hasClient = !!(editAssignment.clientId || (editAssignment.clientName || '').trim());
        // Project intentionally NOT required — server auto-creates a
        // client-named project when omitted.
        const dateRangeInvalid = !!(editAssignment.endDate && editAssignment.startDate && editAssignment.endDate < editAssignment.startDate);
        const canSave = hasClient && !dateRangeInvalid && !assignmentSaving;
        return (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setEditAssignment(null)}
        >
          <div
            className="bg-dark-800 border border-dark-600 rounded-xl p-6 max-w-lg w-full mx-4 shadow-2xl max-h-[90vh] max-h-[90dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-assignment-title"
          >
            <div className="flex items-center justify-between mb-5">
              <h3 id="edit-assignment-title" className="text-white font-semibold text-lg">
                {isNewAssignment ? 'Add Assignment' : 'Edit Assignment'}
              </h3>
              <button onClick={() => setEditAssignment(null)} className="text-dark-400 hover:text-white" aria-label="Close"><X size={18} /></button>
            </div>

            <div className="space-y-4">
              {/* Client */}
              <div>
                <label className="block text-sm text-dark-400 mb-1">
                  Client <span className="text-red-400">*</span>
                </label>
                <ComboSelect
                  value={editAssignment.clientId}
                  displayValue={editAssignment.clientName}
                  options={tsClients}
                  onChange={(id, name) => {
                    const picked = tsClients.find(c => c._id === id);
                    setEditAssignment(prev => ({
                      ...prev,
                      clientId: id,
                      clientName: name,
                      clientBillingCurrency: picked?.defaultCurrency || 'INR',
                    }));
                  }}
                  onCreateNew={(typed) => setQuickAddClient({ name: typed })}
                  createLabel="Add new client"
                  placeholder="Select or add new client"
                />
              </div>

              {/* Project — fully automatic (org convention: project = client
                  name, always). The server creates/reuses a project named
                  after the client, suffixing "(2)" on re-engagements. No
                  picker: General/Internal remain only on historical
                  assignments; a client engagement can no longer be parked on
                  a generic project. */}
              {isNewAssignment ? (
                <div>
                  <label className="block text-sm text-dark-400 mb-1">Project</label>
                  <div className="text-dark-300 text-sm bg-dark-900/60 border border-dark-700 rounded-lg px-3 py-2">
                    Automatic — a project named after the client is created/reused when you save.
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-sm text-dark-400 mb-1">Project</label>
                  <div className="text-white text-sm">
                    {editAssignment.projectName || '—'}
                    <span className="ml-2 text-[11px] text-amber-300/90">Read-only — project is the timesheet anchor. To switch projects, mark this assignment Ended and add a new one.</span>
                  </div>
                </div>
              )}

              {/* Candidate + Client Billing Rate */}
              {isNewAssignment ? (
                <>
                  <div>
                    <label className="block text-sm text-dark-400 mb-1.5">Candidate Billing Rate</label>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <span className="text-xs text-dark-500 mb-0.5 block">Daily (₹)</span>
                        <input type="number" min="0" step="0.01" value={editAssignment.billingRate.daily}
                          onChange={e => setEditAssignment(prev => ({ ...prev, billingRate: { daily: e.target.value, hourly: '', monthly: '' } }))}
                          className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-rivvra-500 focus:outline-none"
                          placeholder="0" />
                      </div>
                      <div>
                        <span className="text-xs text-dark-500 mb-0.5 block">Hourly (₹)</span>
                        <input type="number" min="0" step="0.01" value={editAssignment.billingRate.hourly}
                          onChange={e => setEditAssignment(prev => ({ ...prev, billingRate: { daily: '', hourly: e.target.value, monthly: '' } }))}
                          className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-rivvra-500 focus:outline-none"
                          placeholder="0" />
                      </div>
                      <div>
                        <span className="text-xs text-dark-500 mb-0.5 block">Monthly (₹)</span>
                        <input type="number" min="0" step="0.01" value={editAssignment.billingRate.monthly}
                          onChange={e => setEditAssignment(prev => ({ ...prev, billingRate: { daily: '', hourly: '', monthly: e.target.value } }))}
                          className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-rivvra-500 focus:outline-none"
                          placeholder="0" />
                      </div>
                    </div>
                    <p className="text-xs text-dark-500 mt-1">Pick one cadence — the others clear automatically. After saving, use Revise Rate to change.</p>
                  </div>

                  <div>
                    <label className="block text-sm text-dark-400 mb-1.5">Client Billing Rate <span className="text-xs text-dark-500">({editAssignment.clientBillingCurrency || 'INR'})</span></label>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <span className="text-xs text-dark-500 mb-0.5 block">Daily ({currencySymbolOf(editAssignment.clientBillingCurrency || 'INR')})</span>
                        <input type="number" min="0" step="0.01" value={editAssignment.clientBillingRate.daily}
                          onChange={e => setEditAssignment(prev => ({ ...prev, clientBillingRate: { daily: e.target.value, hourly: '', monthly: '' } }))}
                          className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-rivvra-500 focus:outline-none"
                          placeholder="0" />
                      </div>
                      <div>
                        <span className="text-xs text-dark-500 mb-0.5 block">Hourly ({currencySymbolOf(editAssignment.clientBillingCurrency || 'INR')})</span>
                        <input type="number" min="0" step="0.01" value={editAssignment.clientBillingRate.hourly}
                          onChange={e => setEditAssignment(prev => ({ ...prev, clientBillingRate: { daily: '', hourly: e.target.value, monthly: '' } }))}
                          className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-rivvra-500 focus:outline-none"
                          placeholder="0" />
                      </div>
                      <div>
                        <span className="text-xs text-dark-500 mb-0.5 block">Monthly ({currencySymbolOf(editAssignment.clientBillingCurrency || 'INR')})</span>
                        <input type="number" min="0" step="0.01" value={editAssignment.clientBillingRate.monthly}
                          onChange={e => setEditAssignment(prev => ({ ...prev, clientBillingRate: { daily: '', hourly: '', monthly: e.target.value } }))}
                          className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-rivvra-500 focus:outline-none"
                          placeholder="0" />
                      </div>
                    </div>
                  </div>
                </>
              ) : (() => {
                const fmtR = (r) => {
                  if (!r) return '—';
                  if (r.monthly) return `₹${Number(r.monthly).toLocaleString()}/mo`;
                  if (r.hourly)  return `₹${Number(r.hourly).toLocaleString()}/hr`;
                  if (r.daily)   return `₹${Number(r.daily).toLocaleString()}/day`;
                  return '—';
                };
                const cSym = currencySymbolOf(editAssignment.clientBillingCurrency || 'INR');
                const fmtRC = (r) => {
                  if (!r) return '—';
                  if (r.monthly) return `${cSym}${Number(r.monthly).toLocaleString()}/mo`;
                  if (r.hourly)  return `${cSym}${Number(r.hourly).toLocaleString()}/hr`;
                  if (r.daily)   return `${cSym}${Number(r.daily).toLocaleString()}/day`;
                  return '—';
                };
                return (
                  <div className="rounded-lg border border-dark-700 bg-dark-900/40 p-3">
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <div className="text-dark-500 mb-0.5">Candidate Billing Rate</div>
                        <div className="text-white">{fmtR(editAssignment.billingRate)}</div>
                      </div>
                      <div>
                        <div className="text-dark-500 mb-0.5">Client Billing Rate</div>
                        <div className="text-white">{fmtRC(editAssignment.clientBillingRate)}</div>
                      </div>
                    </div>
                    <p className="text-[11px] text-amber-300/90 mt-2 leading-snug">
                      Rates are read-only here to keep an audit trail. To change rates with a mid-month effective date and revision history, close this dialog and click <span className="font-medium">Revise Rate</span> on the assignment row.
                    </p>
                  </div>
                );
              })()}

              {/* Dates + Status row */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-sm text-dark-400 mb-1">Start Date</label>
                  <input type="date" value={editAssignment.startDate}
                    onChange={e => setEditAssignment(prev => ({ ...prev, startDate: e.target.value }))}
                    className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-rivvra-500 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-sm text-dark-400 mb-1">End Date</label>
                  <input type="date" value={editAssignment.endDate}
                    min={editAssignment.startDate || undefined}
                    onChange={e => setEditAssignment(prev => ({ ...prev, endDate: e.target.value }))}
                    className={`w-full bg-dark-900 border rounded-lg px-3 py-2 text-white text-sm focus:outline-none ${dateRangeInvalid ? 'border-red-500 focus:border-red-400' : 'border-dark-600 focus:border-rivvra-500'}`} />
                </div>
                <div>
                  <label className="block text-sm text-dark-400 mb-1">Status</label>
                  <select value={editAssignment.status}
                    onChange={e => setEditAssignment(prev => ({ ...prev, status: e.target.value }))}
                    className="w-full bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-rivvra-500 focus:outline-none">
                    <option value="active">Active</option>
                    <option value="ended">Ended</option>
                  </select>
                </div>
              </div>
              {dateRangeInvalid && (
                <p className="text-xs text-red-400 -mt-2">End date cannot be before start date.</p>
              )}

              {/* Not invoiced to client (2026-10-17) */}
              <label className="flex items-start gap-2 text-sm text-dark-300 cursor-pointer">
                <input type="checkbox" checked={!!editAssignment.notInvoiced}
                  onChange={e => setEditAssignment(prev => ({ ...prev, notInvoiced: e.target.checked }))}
                  className="mt-0.5" />
                <span>
                  Not invoiced to client
                  <span className="block text-xs text-dark-500">Tick when this work is deliberately not billed. Consultant Margin will stop flagging it as missing an invoice.</span>
                </span>
              </label>

              {/* Paid Leave */}
              {isNewAssignment ? (
                <div>
                  <label className="block text-sm text-dark-400 mb-1">Paid Leave / Month</label>
                  <input type="number" min="0" max="3" step="0.5" value={editAssignment.paidLeavePerMonth}
                    onChange={e => setEditAssignment(prev => ({ ...prev, paidLeavePerMonth: e.target.value }))}
                    onBlur={e => {
                      const v = e.target.value;
                      const n = v === '' ? 0 : Math.min(3, Math.max(0, Number(v)));
                      setEditAssignment(prev => ({ ...prev, paidLeavePerMonth: Number.isFinite(n) ? n : 0 }));
                    }}
                    className="w-32 bg-dark-900 border border-dark-600 rounded-lg px-3 py-2 text-white text-sm focus:border-rivvra-500 focus:outline-none"
                    placeholder="0" />
                  <span className="ml-2 text-xs text-dark-500">Up to 3 days. After saving, use Revise Rate to change.</span>
                </div>
              ) : (
                <div>
                  <label className="block text-sm text-dark-400 mb-1">Paid Leave / Month</label>
                  <div className="text-white text-sm">
                    {Number(editAssignment.paidLeavePerMonth) || 0} day{Number(editAssignment.paidLeavePerMonth) === 1 ? '' : 's'}
                    <span className="ml-2 text-[11px] text-amber-300/90">Read-only — change via Revise Rate to preserve the audit trail.</span>
                  </div>
                </div>
              )}
            </div>

            {/* Documents section — only for already-saved assignments with a client */}
            {!isNewAssignment && employee?.assignments?.[editAssignment.index]?.clientId && (
              <div className="mt-4 pt-4 border-t border-dark-700">
                <AssignmentDocs orgSlug={currentOrg?.slug} employeeId={employee._id} assignmentIdx={editAssignment.index} />
              </div>
            )}

            <div className="flex justify-end gap-3 mt-6">
              <button onClick={() => setEditAssignment(null)} className="px-4 py-2 text-sm text-dark-400 hover:text-white transition-colors">Cancel</button>
              <button
                onClick={handleSaveAssignment}
                disabled={!canSave}
                title={!hasClient ? 'Client is required' : dateRangeInvalid ? 'Fix the date range' : ''}
                className="px-4 py-2 bg-rivvra-600 text-white rounded-lg hover:bg-rivvra-700 text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {assignmentSaving && <Loader2 size={14} className="animate-spin" />}
                {isNewAssignment ? 'Add Assignment' : 'Save Assignment'}
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* ── Quick-add Client sub-modal ─────────────────────────────────── */}
      <QuickAddClientModal
        isOpen={!!quickAddClient}
        orgSlug={currentOrg?.slug}
        initialName={quickAddClient?.name || ''}
        onClose={() => setQuickAddClient(null)}
        onCreated={(contact) => {
          // Add new contact to local options so the typeahead shows it as selected
          setTsClients(prev => {
            if (prev.some(c => c._id === contact._id)) return prev;
            return [{ _id: contact._id, name: contact.name }, ...prev];
          });
          // Auto-select in the Edit Assignment modal
          setEditAssignment(prev => prev ? { ...prev, clientId: contact._id, clientName: contact.name } : prev);
          setQuickAddClient(null);
          showToast(
            <span>
              Created client &ldquo;{contact.name}&rdquo; —{' '}
              <a
                href={`/org/${currentOrg?.slug}/contacts/${contact._id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold"
                onClick={(e) => e.stopPropagation()}
              >
                Edit details
              </a>
            </span>,
            'success'
          );
        }}
      />

      {/* ── Delete Confirmation Dialog ────────────────────────────────── */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-dark-800 border border-dark-600 rounded-xl p-6 max-w-md w-full mx-4 shadow-2xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-500/20 flex items-center justify-center">
                <Trash2 size={20} className="text-red-400" />
              </div>
              <h3 className="text-white font-semibold text-lg">Delete Employee</h3>
            </div>

            <p className="text-dark-300 text-sm mb-4">
              This will permanently delete <strong className="text-white">{emp.fullName}</strong> and all their associated documents. This action cannot be undone.
            </p>

            <div className="bg-red-500/5 border border-red-500/20 rounded-lg p-3 mb-6">
              <p className="text-red-400 text-xs font-medium">
                Employees with existing timesheets or payroll records cannot be deleted.
              </p>
            </div>

            <div className="flex items-center gap-3 justify-end">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="bg-dark-700 hover:bg-dark-600 text-white rounded-lg px-4 py-2 text-sm transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteEmployee}
                disabled={deleting}
                className="bg-red-600 hover:bg-red-700 text-white rounded-lg px-4 py-2 text-sm font-medium transition-colors flex items-center gap-2"
              >
                {deleting ? (
                  <><Loader2 size={14} className="animate-spin" /> Deleting...</>
                ) : (
                  <><Trash2 size={14} /> Delete Permanently</>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Revise Rate Modal ────────────────────────────────────────── */}
      {reviseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-dark-800 border border-dark-600 rounded-xl p-6 max-w-lg w-full mx-4 shadow-2xl max-h-[90vh] max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-amber-500/20 flex items-center justify-center">
                  <TrendingUp size={20} className="text-amber-400" />
                </div>
                <h3 className="text-white font-semibold text-lg">Revise Rate</h3>
              </div>
              <button type="button" onClick={() => setReviseModal(null)} className="text-dark-400 hover:text-white transition-colors"><X size={18} /></button>
            </div>

            {/* Current rates */}
            <div className="bg-dark-900/50 rounded-lg p-3 mb-4">
              <p className="text-xs text-dark-500 uppercase tracking-wider font-medium mb-1">Current Rates</p>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div><span className="text-dark-400">Candidate:</span> <span className="text-white">
                  {(() => { const r = reviseModal.currentRates?.billingRate || {}; if (r.monthly) return `₹${Number(r.monthly).toLocaleString()}/mo`; if (r.hourly) return `₹${Number(r.hourly).toLocaleString()}/hr`; if (r.daily) return `₹${Number(r.daily).toLocaleString()}/day`; return '—'; })()}
                </span></div>
                <div><span className="text-dark-400">Client:</span> <span className="text-white">
                  {(() => { const r = reviseModal.currentRates?.clientBillingRate || {}; const sym = currencySymbolOf(reviseModal.currentRates?.clientBillingCurrency || 'INR'); if (r.hourly) return `${sym}${Number(r.hourly).toLocaleString()}/hr`; if (r.monthly) return `${sym}${Number(r.monthly).toLocaleString()}/mo`; if (r.daily) return `${sym}${Number(r.daily).toLocaleString()}/day`; return '—'; })()}
                </span></div>
              </div>
            </div>

            {/* Effective Date */}
            <div className="mb-4">
              <label className="block text-sm font-medium text-dark-300 mb-1">Effective Date <span className="text-red-400">*</span></label>
              <input type="date" value={reviseForm.effectiveDate} onChange={e => setReviseForm(p => ({ ...p, effectiveDate: e.target.value }))} className="input-field w-full text-sm" />
            </div>

            {/* New Candidate Rate */}
            <div className="mb-4">
              <label className="block text-sm font-medium text-dark-300 mb-2">New Candidate Rate</label>
              <div className="grid grid-cols-3 gap-2">
                {[['daily', '₹'], ['hourly', '₹'], ['monthly', '₹']].map(([key, symbol]) => (
                  <div key={key}>
                    <span className="text-xs text-dark-500 capitalize">{key}</span>
                    <div className="relative mt-1">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-dark-400 text-xs">{symbol}</span>
                      <input type="number" value={reviseForm.billingRate[key]} onChange={e => setReviseForm(p => ({ ...p, billingRate: { ...p.billingRate, [key]: e.target.value } }))} className="input-field w-full pl-7 text-sm" placeholder="0" min="0" />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* New Client Billing Rate */}
            <div className="mb-4">
              <label className="block text-sm font-medium text-dark-300 mb-2">New Client Billing Rate <span className="text-xs text-dark-500">({reviseModal.currentRates?.clientBillingCurrency || 'INR'})</span></label>
              <div className="grid grid-cols-3 gap-2">
                {(() => { const sym = currencySymbolOf(reviseModal.currentRates?.clientBillingCurrency || 'INR'); return [['daily', sym], ['hourly', sym], ['monthly', sym]]; })().map(([key, symbol]) => (
                  <div key={key}>
                    <span className="text-xs text-dark-500 capitalize">{key}</span>
                    <div className="relative mt-1">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-dark-400 text-xs">{symbol}</span>
                      <input type="number" value={reviseForm.clientBillingRate[key]} onChange={e => setReviseForm(p => ({ ...p, clientBillingRate: { ...p.clientBillingRate, [key]: e.target.value } }))} className="input-field w-full pl-7 text-sm" placeholder="0" min="0" />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Paid Leave */}
            <div className="mb-4">
              <label className="block text-sm font-medium text-dark-300 mb-1">Paid Leave / Month</label>
              <select value={reviseForm.paidLeavePerMonth} onChange={e => setReviseForm(p => ({ ...p, paidLeavePerMonth: e.target.value }))} className="input-field w-full text-sm">
                {[0, 1, 1.5, 2, 3].map(v => <option key={v} value={v}>{v} day{v !== 1 ? 's' : ''}</option>)}
              </select>
            </div>

            {/* Reason */}
            <div className="mb-6">
              <label className="block text-sm font-medium text-dark-300 mb-1">Reason</label>
              <input type="text" value={reviseForm.reason} onChange={e => setReviseForm(p => ({ ...p, reason: e.target.value }))} className="input-field w-full text-sm" placeholder="e.g. Annual rate revision" />
            </div>

            {/* Actions */}
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setReviseModal(null)} className="px-4 py-2 text-sm text-dark-400 hover:text-white transition-colors">Cancel</button>
              <button type="button" onClick={handleReviseRate} disabled={revisingRate || !reviseForm.effectiveDate} className="bg-amber-600 hover:bg-amber-700 text-white rounded-lg px-4 py-2 text-sm font-medium transition-colors flex items-center gap-2 disabled:opacity-50">
                {revisingRate && <Loader2 size={14} className="animate-spin" />}
                Apply Revision
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
