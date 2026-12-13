// Shared by the Follow-ups queue and the opportunity page (2026-12-13): the
// four things a rep can say happened, and when the next step falls due.
import { Phone, Mail, Users, PhoneOff } from 'lucide-react';

export const OUTCOMES = [
  { value: 'called', label: 'Called', Icon: Phone },
  { value: 'emailed', label: 'Emailed', Icon: Mail },
  { value: 'met', label: 'Met', Icon: Users },
  { value: 'no_answer', label: 'No answer', Icon: PhoneOff },
];

export const DUE_CHOICES = [
  { value: '1', label: 'Tomorrow' },
  { value: '3', label: 'In 3 days' },
  { value: '7', label: 'Next week' },
  { value: '14', label: 'In 2 weeks' },
];

// A due date is a calendar day. Send YYYY-MM-DD of the viewer's local day; the
// API stores it at UTC midnight, same as the opportunity page.
export function ymdInDays(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  // Skip the weekend: a follow-up "tomorrow" on a Friday means Monday.
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 2026-12-13 (owner): saving the very same follow-up twice in a row is almost
// always a slip. `last` = { outcome, at, nextStep } of the latest logged
// follow-up. Two calls an hour apart are real work and never flagged.
const REPEAT_WINDOW_MS = 2 * 60 * 1000;
export function isRepeatFollowUp({ outcome, nextStep }, last) {
  if (!last?.at || !last.outcome || last.outcome !== outcome) return false;
  const at = new Date(last.at).getTime();
  if (!Number.isFinite(at) || Math.abs(Date.now() - at) > REPEAT_WINDOW_MS) return false;
  const norm = (s) => String(s || '').trim().toLowerCase();
  return norm(nextStep) === norm(last.nextStep);
}

// Default "due in" for an outcome: chase a missed call tomorrow.
export const defaultDueFor = (outcome) => (outcome === 'no_answer' ? '1' : '3');
