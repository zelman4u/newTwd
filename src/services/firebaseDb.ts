import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  deleteDoc,
  writeBatch,
  query,
  limit,
  where,
  onSnapshot,
  Unsubscribe,
  disableNetwork,
  enableNetwork,
} from 'firebase/firestore';
import {
  db,
  auth,
  QUOTA_STORAGE_KEY,
  WRITE_QUOTA_SESSION_KEY,
  READ_QUOTA_SESSION_KEY,
  isFirestoreTransportPaused,
  isSessionQuotaCooldownActive,
  markFirestoreTransportPaused,
  getNextPacificMidnightMs,
} from '../firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  User,
  Consumer,
  MeterReader,
  WaterMeter,
  MeterReading,
  RouteAssignment,
  Announcement,
  AuditLog,
  ConsumerNotification,
  Barangay,
  ConsumerReport,
  WaterMeterInstallationRequest,
} from '../types';
import { dedupeNotifications } from '../utils/notificationDeduper';
import {
  inferNotificationType,
  isPersonalNotificationType,
  isTransactionalPaymentOrReceiptItem,
  sanitizeAnnouncements,
} from '../utils/announcementSanitizer';
import { isPendingConsumerStatus } from '../utils/installationWorkflow';
import { OFFICIAL_TARIFF_BASELINE_SCHEMA, sanitizeWaterTariffConfig } from '../utils/tariffCalculator';
import {
  compareAnnouncementsCanonical,
  compareBarangaysCanonical,
  compareConsumersCanonical,
  compareInstallationsCanonical,
  compareMetersCanonical,
  compareReadersCanonical,
  compareReadingsCanonical,
  compareReportsCanonical,
  compareUsersCanonical,
  ensureMeterSerialNumber,
} from '../utils/canonicalSort';
import { computeOdometerConsumption, normalizeOdometerReading, resolveReadingOdometer } from '../utils/odometer';
import { STANDARD_BARANGAYS } from '../constants';
import {
  safeStorageGetItem,
  safeStorageSetStructured,
  rehydrateValueFromSessionImages,
  stripOversizedImagesForSync,
} from './storageSafe';
import {
  mergeReadingRecordCanonical,
  normalizeReadingToOfficialBaseline,
  sanitizeMultiBillDuplicateArrears,
  evaluateCanonicalAccountDelinquency,
  isOfficialBillIssued,
  isConsumerExtensionActive,
  normalizeConsumerStatus,
} from '../utils/tariffCalculator';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function isPermissionDeniedError(err: unknown): boolean {
  if (!err) return false;
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message : String(err);
  return code === 'permission-denied' || msg.includes('Missing or insufficient permissions');
}

// Collection references in Firestore
export const COLLECTIONS = {
  USERS: 'users',
  CONSUMERS: 'consumers',
  READERS: 'readers',
  METERS: 'meters',
  READINGS: 'readings',
  ROUTES: 'routes',
  ANNOUNCEMENTS: 'announcements',
  AUDIT_LOGS: 'audit_logs',
  NOTIFICATIONS: 'notifications',
  BARANGAYS: 'barangays',
  SETTINGS: 'settings',
  REPORTS: 'consumer_reports',
  INSTALLATIONS: 'installation_requests',
};

// Storage prefix used by mockDb
const STORAGE_PREFIX = 'twd_live_v4_';
export const TERMINATED_ACCOUNTS_KEY = `${STORAGE_PREFIX}terminated_accounts`;

export const KEYS = {
  USERS: `${STORAGE_PREFIX}users`,
  CONSUMERS: `${STORAGE_PREFIX}consumers`,
  READERS: `${STORAGE_PREFIX}readers`,
  METERS: `${STORAGE_PREFIX}meters`,
  READINGS: `${STORAGE_PREFIX}readings`,
  ROUTES: `${STORAGE_PREFIX}routes`,
  ANNOUNCEMENTS: `${STORAGE_PREFIX}announcements`,
  AUDIT_LOGS: `${STORAGE_PREFIX}audit_logs`,
  NOTIFICATIONS: `${STORAGE_PREFIX}notifications`,
  REPORTS: `${STORAGE_PREFIX}consumer_reports`,
  INSTALLATIONS: `${STORAGE_PREFIX}installations`,
  BARANGAYS: `${STORAGE_PREFIX}barangays`,
  TARIFF_CONFIG: `${STORAGE_PREFIX}tariff_config`,
  CURRENT_USER: `${STORAGE_PREFIX}current_user`,
  TERMINATED: TERMINATED_ACCOUNTS_KEY,
};

export function isRealIssuedAccountNumber(acc?: string | null): boolean {
  if (!acc) return false;
  const clean = String(acc).replace(/^#/, '').trim().toUpperCase();
  if (!clean) return false;
  if (
    clean.startsWith('PENDING') ||
    clean === 'UNASSIGNED' ||
    clean === 'UNISSUED' ||
    clean === 'NONE' ||
    clean === 'N/A' ||
    clean === 'NULL' ||
    clean === 'UNDEFINED'
  ) {
    return false;
  }
  return true;
}

export function normalizeConsumerRecord(c: Consumer): Consumer {
  if (!c) return c;
  if (isRealIssuedAccountNumber(c.accountNumber)) {
    const accNum = String(c.accountNumber).replace(/^#/, '').trim().toUpperCase();
    const meterNum =
      c.meterNumber && !String(c.meterNumber).toUpperCase().startsWith('PENDING')
        ? String(c.meterNumber).trim()
        : `MT-${accNum}`;
    const normalizedStatus = normalizeConsumerStatus(c.status, c.isDisconnected);
    return {
      ...c,
      accountNumber: accNum,
      meterNumber: meterNum,
      status: normalizedStatus,
      isDisconnected: normalizedStatus === 'disconnected',
      accountValidationStatus: c.accountValidationStatus || 'validated',
      isRegistered: c.isRegistered ?? true,
    };
  }
  return c;
}

export function isIssuedActiveConsumer(c?: Partial<Consumer> | null): boolean {
  if (!c) return false;
  return isRealIssuedAccountNumber(c.accountNumber);
}

function normalizePhone11(phone?: string | null): string {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('639')) return '0' + digits.slice(2);
  if (digits.length === 10 && digits.startsWith('9')) return '0' + digits;
  return digits.length === 11 ? digits : '';
}

function sanitizeEmailDocId(email: string): string {
  return `email_${email.trim().toLowerCase().replace(/[^a-zA-Z0-9_-]/g, '_')}`.slice(0, 120);
}

function sanitizeDocId(rawId: string): string {
  return rawId.trim().replace(/\//g, '_').slice(0, 120);
}

const STRING_SCHEMA_KEYS: Record<string, number> = {
  id: 128,
  email: 256,
  name: 200,
  role: 64,
  status: 64,
  linkedAccountNumber: 64,
  password: 256,
  accountNumber: 64,
  address: 500,
  barangay: 128,
  barangayId: 64,
  sitioZone: 200,
  contactNumber: 64,
  meterNumber: 64,
  rfidTag: 64,
  linkedUserId: 128,
  consumerType: 64,
  userId: 128,
  consumerEmail: 256,
  title: 300,
  message: 2900,
  type: 64,
  applicationNumber: 64,
  consumerName: 200,
  preferredInstallationDate: 64,
  confirmedInstallationDate: 64,
  submissionDate: 64,
  adminRemarks: 1200,
  consumerRemarks: 1200,
  completionDate: 64,
  responsiblePersonnel: 200,
  accountValidationStatus: 64,
  assignedAccountNumber: 64,
  assignedMeterTagNumber: 64,
  meterSerialNumber: 64,
  serialNumber: 64,
  installedBy: 200,
  statusUpdatedAt: 64,
  profileUpdatedAt: 64,
  disconnectionNoticeDate: 64,
  disconnectionCutoffDate: 64,
  blockReason: 500,
  extensionStatus: 64,
  extensionGrantedUntil: 64,
  extensionReason: 300,
  lastReadingDate: 64,
  disconnectedAt: 64,
  assumedAt: 64,
  assumptionEligibleDate: 64,
  assumptionNotes: 500,
};

function sanitizeForFirestore<T>(input: T, keyName?: string): T {
  if (input === null || input === undefined) return input;
  if (keyName && STRING_SCHEMA_KEYS[keyName] !== undefined) {
    return String(input).slice(0, STRING_SCHEMA_KEYS[keyName]) as unknown as T;
  }
  if (typeof input === 'string') {
    return (input.length > 2900 ? input.slice(0, 2900) : input) as unknown as T;
  }
  if (Array.isArray(input)) {
    return input
      .filter((v) => v !== undefined)
      .slice(0, 100)
      .map((v) => sanitizeForFirestore(v)) as unknown as T;
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(input as Record<string, unknown>).slice(0, 58);
    for (const [k, v] of entries) {
      if (v !== undefined) {
        out[k] = sanitizeForFirestore(v, k);
      }
    }
    return out as T;
  }
  return input;
}

// Payload hash deduplication cache: ONLY marked AFTER Firestore write/read succeeds
const syncedPayloadCache = new Map<string, string>();

function isPayloadAlreadySynced(collectionName: string, docId: string, payload: unknown): boolean {
  try {
    const cacheKey = `${collectionName}/${docId}`;
    return syncedPayloadCache.get(cacheKey) === JSON.stringify(payload);
  } catch {
    return false;
  }
}

function markPayloadSynced(collectionName: string, docId: string, payload: unknown): void {
  try {
    const cacheKey = `${collectionName}/${docId}`;
    syncedPayloadCache.set(cacheKey, JSON.stringify(payload));
  } catch {}
}

export function getTerminatedAccountKeys(): Set<string> {
  try {
    if (typeof window === 'undefined') return new Set();
    const raw = localStorage.getItem(TERMINATED_ACCOUNTS_KEY);
    if (!raw) return new Set();
    const arr: string[] = JSON.parse(raw);
    return new Set(arr.map((s) => s.toLowerCase().trim()));
  } catch {
    return new Set();
  }
}

export function addTerminatedAccountKeys(keys: (string | undefined | null)[]) {
  try {
    if (typeof window === 'undefined') return;
    const current = getTerminatedAccountKeys();
    keys.forEach((k) => {
      if (k && typeof k === 'string' && k.trim()) {
        current.add(k.trim().toLowerCase());
      }
    });
    localStorage.setItem(TERMINATED_ACCOUNTS_KEY, JSON.stringify(Array.from(current)));
  } catch {}
}

export function removeTerminatedAccountKeys(keys: (string | undefined | null)[]) {
  try {
    if (typeof window === 'undefined') return;
    const current = getTerminatedAccountKeys();
    keys.forEach((k) => {
      if (k && typeof k === 'string' && k.trim()) {
        current.delete(k.trim().toLowerCase());
      }
    });
    localStorage.setItem(TERMINATED_ACCOUNTS_KEY, JSON.stringify(Array.from(current)));
  } catch {}
}

export function isAccountTerminated(account: {
  id?: string;
  employeeId?: string;
  username?: string;
  email?: string;
  accountNumber?: string;
  linkedUserId?: string;
  name?: string;
}): boolean {
  const set = getTerminatedAccountKeys();
  if (set.size === 0) return false;
  const cleanAcc = account.accountNumber
    ? String(account.accountNumber).replace(/^#/, '').trim().toLowerCase()
    : '';
  const candidates = [
    account.id,
    account.employeeId,
    account.username,
    account.email,
    account.linkedUserId,
    account.accountNumber,
    cleanAcc,
  ].filter(Boolean) as string[];
  return candidates.some((c) => set.has(c.trim().toLowerCase()));
}

const DELETED_READINGS_KEY = 'twd_live_v4_deleted_readings';
const DELETED_METERS_KEY = 'twd_live_v4_deleted_meters';

export function getDeletedReadingIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_READINGS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map((v) => String(v).trim())) : new Set();
  } catch {
    return new Set();
  }
}

export function addDeletedReadingId(id: string): void {
  const clean = String(id || '').trim();
  if (!clean) return;
  try {
    const set = getDeletedReadingIds();
    set.add(clean);
    localStorage.setItem(DELETED_READINGS_KEY, JSON.stringify(Array.from(set).slice(-1000)));
  } catch {}
}

export function getDeletedMeterNumbers(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_METERS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.map((v) => String(v).trim().toUpperCase()))
      : new Set();
  } catch {
    return new Set();
  }
}

export function addDeletedMeterNumber(meterNumber: string): void {
  const clean = String(meterNumber || '').trim().toUpperCase();
  if (!clean) return;
  try {
    const set = getDeletedMeterNumbers();
    set.add(clean);
    localStorage.setItem(DELETED_METERS_KEY, JSON.stringify(Array.from(set).slice(-1000)));
  } catch {}
}

function triggerLocalUpdateEvent(key: string) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('twd_database_updated', { detail: { key, timestamp: Date.now() } }));
    try {
      localStorage.setItem('twd_sync_ping', `${Date.now()}_${key}`);
    } catch {}
  }
}

// ============================================================================
// FIRESTORE QUOTA CIRCUIT BREAKER (SEPARATE WRITE VS READ QUOTA PROTECTION)
// ============================================================================
const SEEDED_STORAGE_KEY = 'twd_fs_seeded_v4';
const DELETED_ANNOUNCEMENTS_KEY = 'twd_live_v4_deleted_announcements';

let memoryWriteQuotaUntil = 0;
let memoryReadQuotaUntil = 0;

try {
  if (typeof window !== 'undefined') {
    [
      'twd_firestore_quota_exceeded',
      'twd_firestore_quota_exceeded_v1',
      'twd_firestore_quota_v2',
      'twd_fs_write_quota_until_v4',
      'twd_fs_read_quota_until_v4',
      QUOTA_STORAGE_KEY,
    ].forEach((k) => {
      localStorage.removeItem(k);
      sessionStorage.removeItem(k);
    });
    const savedWriteUntil = Math.max(
      Number(sessionStorage.getItem(WRITE_QUOTA_SESSION_KEY) || '0'),
      Number(localStorage.getItem(WRITE_QUOTA_SESSION_KEY) || '0')
    );
    if (savedWriteUntil > Date.now()) {
      memoryWriteQuotaUntil = savedWriteUntil;
    }
    const savedReadUntil = Math.max(
      Number(sessionStorage.getItem(READ_QUOTA_SESSION_KEY) || '0'),
      Number(localStorage.getItem(READ_QUOTA_SESSION_KEY) || '0')
    );
    if (savedReadUntil > Date.now()) {
      memoryReadQuotaUntil = savedReadUntil;
    }
    if (memoryWriteQuotaUntil > Date.now() || memoryReadQuotaUntil > Date.now() || isFirestoreTransportPaused()) {
      disableNetwork(db).catch(() => {});
    }
  }
} catch {}

const activeRestAbortCallbacks = new Set<() => void>();

function abortAllPendingRestRequests(): void {
  activeRestAbortCallbacks.forEach((abortFn) => {
    try {
      abortFn();
    } catch {}
  });
  activeRestAbortCallbacks.clear();
}

export function isQuotaError(err: any): boolean {
  if (!err) return false;
  const code = err?.code || '';
  const status = err?.status;
  const msg = err?.message || String(err);
  if (code === 'firestore-write-timeout' || code === 'firestore-read-timeout') {
    return false;
  }
  return (
    status === 429 ||
    code === 'resource-exhausted' ||
    msg.includes('Quota limit exceeded') ||
    msg.includes('Quota exceeded') ||
    msg.includes('resource-exhausted') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('429') ||
    msg.includes('Too Many Requests') ||
    msg.includes('Free daily write units') ||
    msg.includes('Free daily read units')
  );
}

export function isTransportBlockedError(err: any): boolean {
  if (!err) return false;
  const code = err?.code || '';
  const msg = (err?.message || String(err)).toLowerCase();
  return (
    code === 'firestore-write-timeout' ||
    code === 'firestore-read-timeout' ||
    code === 'unavailable' ||
    msg.includes('blocked_by_client') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore backend')
  );
}

export function isFirestoreWriteQuotaExceeded(): boolean {
  if (isFirestoreTransportPaused()) return true;
  if (Date.now() < memoryWriteQuotaUntil) return true;
  if (memoryWriteQuotaUntil !== 0) {
    memoryWriteQuotaUntil = 0;
    try {
      sessionStorage.removeItem(WRITE_QUOTA_SESSION_KEY);
      localStorage.removeItem(WRITE_QUOTA_SESSION_KEY);
    } catch {}
  }
  return false;
}

export function isFirestoreReadQuotaExceeded(): boolean {
  if (isFirestoreTransportPaused()) return true;
  return isReadQuotaOnlyExceeded();
}

export function isFirestoreQuotaExceeded(): boolean {
  return isFirestoreWriteQuotaExceeded();
}

export function markFirestoreQuotaExceeded(err?: any, mode: 'write' | 'read' = 'write') {
  if (isTransportBlockedError(err)) {
    stopRealtimeFirestoreListeners();
    markFirestoreTransportPaused(90_000);
    return;
  }
  const msg = err?.message || String(err || '');
  const code = err?.code || '';
  const isDailyLimit =
    code === 'resource-exhausted' ||
    err?.status === 429 ||
    msg.includes('Free daily write units') ||
    msg.includes('Free daily read units') ||
    msg.includes('429') ||
    msg.includes('Too Many Requests') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Quota limit exceeded');
  const until = isDailyLimit ? getNextPacificMidnightMs() : Date.now() + 10 * 60 * 1000;

  if (mode === 'read' || msg.includes('Free daily read units') || msg.includes('HTTP 429') || err?.status === 429) {
    memoryReadQuotaUntil = Math.max(memoryReadQuotaUntil, until);
    try {
      sessionStorage.setItem(READ_QUOTA_SESSION_KEY, String(memoryReadQuotaUntil));
      localStorage.setItem(READ_QUOTA_SESSION_KEY, String(memoryReadQuotaUntil));
    } catch {}
    abortAllPendingRestRequests();
  } else {
    memoryWriteQuotaUntil = Math.max(memoryWriteQuotaUntil, until);
    try {
      sessionStorage.setItem(WRITE_QUOTA_SESSION_KEY, String(memoryWriteQuotaUntil));
      localStorage.setItem(WRITE_QUOTA_SESSION_KEY, String(memoryWriteQuotaUntil));
    } catch {}
  }

  // Detach active listeners & disable Firestore network transport during quota cooldown so SDK stops exponential backoff retry storms
  stopRealtimeFirestoreListeners();
  disableNetwork(db).catch(() => {});
}

function handleTransportOrQuotaFailure(err: any, mode: 'write' | 'read' = 'write'): void {
  if (isQuotaError(err)) {
    markFirestoreQuotaExceeded(err, mode);
  } else if (isTransportBlockedError(err)) {
    stopRealtimeFirestoreListeners();
    markFirestoreTransportPaused(90_000);
  }
}

function withWriteTimeout<T>(promise: Promise<T>, timeoutMs = 3500): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const timeoutErr: any = new Error('Firestore write stream stalled or blocked by client');
      timeoutErr.code = 'firestore-write-timeout';
      reject(timeoutErr);
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function withReadTimeout<T>(promise: Promise<T>, timeoutMs = 5500): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const timeoutErr: any = new Error('Firestore read timed out or blocked by client');
      timeoutErr.code = 'firestore-read-timeout';
      reject(timeoutErr);
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function applyUserPasswordOverride(u: User): User {
  try {
    if (typeof window === 'undefined') return u;
    const raw = localStorage.getItem('twd_live_v4_password_overrides');
    if (!raw) return u;
    const ovMap = JSON.parse(raw) || {};
    const keys = [
      u.email ? u.email.trim().toLowerCase() : '',
      u.id ? u.id.trim().toLowerCase() : '',
      u.linkedAccountNumber ? u.linkedAccountNumber.trim().toLowerCase() : '',
    ].filter(Boolean);
    let bestPw = u.password;
    let bestTs = u.passwordUpdatedAt || 0;
    for (const k of keys) {
      const ov = ovMap[k];
      if (ov && ov.password && ov.passwordUpdatedAt >= bestTs) {
        bestPw = ov.password;
        bestTs = ov.passwordUpdatedAt;
      }
    }
    return bestTs > 0 ? { ...u, password: bestPw, passwordUpdatedAt: bestTs } : { ...u, password: bestPw };
  } catch {
    return u;
  }
}

/**
 * Merges two User objects belonging to the same identity, ALWAYS preferring
 * the newer passwordUpdatedAt (and local password override) plus active issued linkedAccountNumber.
 */
function mergeUserPair(a: User, b: User): User {
  const aHasRealAcc = isRealIssuedAccountNumber(a.linkedAccountNumber);
  const bHasRealAcc = isRealIssuedAccountNumber(b.linkedAccountNumber);
  const preferredAcc = bHasRealAcc
    ? b.linkedAccountNumber!.trim().toUpperCase()
    : aHasRealAcc
      ? a.linkedAccountNumber!.trim().toUpperCase()
      : b.linkedAccountNumber || a.linkedAccountNumber;

  const preferredStatus =
    aHasRealAcc || bHasRealAcc || a.status === 'active' || b.status === 'active'
      ? a.status === 'inactive' && b.status === 'inactive'
        ? 'inactive'
        : 'active'
      : b.status || a.status || 'pending_approval';

  const preferredId =
    a.id && !a.id.startsWith('email_')
      ? a.id
      : b.id && !b.id.startsWith('email_')
        ? b.id
        : b.id || a.id;

  const aPwTs = a.passwordUpdatedAt || 0;
  const bPwTs = b.passwordUpdatedAt || 0;
  // Prefer whichever record has a strictly newer passwordUpdatedAt; on tie (both 0), prefer `a` (local state) if it has a password!
  const chooseBPassword = bPwTs > aPwTs || (bPwTs === aPwTs && !a.password && Boolean(b.password));
  const chosenPassword = chooseBPassword ? b.password || a.password : a.password || b.password;
  const chosenPwTs = Math.max(aPwTs, bPwTs);

  const aProfTs = a.profileUpdatedAt ? Date.parse(a.profileUpdatedAt) || 0 : 0;
  const bProfTs = b.profileUpdatedAt ? Date.parse(b.profileUpdatedAt) || 0 : 0;
  const profileOwner = aProfTs > bProfTs ? a : b;
  const profileFallback = profileOwner === a ? b : a;
  const maxProfTs = Math.max(aProfTs, bProfTs);

  return applyUserPasswordOverride({
    ...a,
    ...b,
    id: preferredId,
    email: (profileOwner.email || profileFallback.email || '').trim(),
    name: profileOwner.name || profileFallback.name,
    contactNumber: profileOwner.contactNumber ?? profileFallback.contactNumber,
    ...(maxProfTs > 0 ? { profileUpdatedAt: new Date(maxProfTs).toISOString() } : {}),
    role: a.role === 'admin' || b.role === 'admin' ? 'admin' : b.role || a.role || 'consumer',
    status: preferredStatus,
    linkedAccountNumber: preferredAcc,
    password: chosenPassword,
    ...(chosenPwTs > 0 ? { passwordUpdatedAt: chosenPwTs } : {}),
  });
}

/**
 * Merges two Consumer objects belonging to the same household/applicant,
 * preferring the issued active record while retaining user/contact links.
 */
function mergeConsumerPair(existing: Consumer, incoming: Consumer): Consumer {
  const exActive = isIssuedActiveConsumer(existing);
  const inActive = isIssuedActiveConsumer(incoming);

  const primary = inActive && !exActive ? incoming : exActive && !inActive ? existing : { ...existing, ...incoming };
  const secondary = primary === incoming ? existing : incoming;

  const mergedAcc = isRealIssuedAccountNumber(primary.accountNumber)
    ? primary.accountNumber.trim().toUpperCase()
    : isRealIssuedAccountNumber(secondary.accountNumber)
      ? secondary.accountNumber.trim().toUpperCase()
      : primary.accountNumber || secondary.accountNumber || '';

  const mergedMeter =
    primary.meterNumber && !primary.meterNumber.toUpperCase().startsWith('PENDING')
      ? primary.meterNumber
      : secondary.meterNumber && !secondary.meterNumber.toUpperCase().startsWith('PENDING')
        ? secondary.meterNumber
        : mergedAcc
          ? `MT-${mergedAcc}`
          : '';

  const exTs = existing.statusUpdatedAt ? Date.parse(existing.statusUpdatedAt) || 0 : 0;
  const inTs = incoming.statusUpdatedAt ? Date.parse(incoming.statusUpdatedAt) || 0 : 0;
  const statusOwner = exTs > inTs ? existing : incoming;
  const otherOwner = statusOwner === existing ? incoming : existing;

  let resolvedStatus: Consumer['status'];
  if (isRealIssuedAccountNumber(mergedAcc)) {
    const ownerRaw = statusOwner.status;
    const otherRaw = otherOwner.status;
    const ownerNorm = !ownerRaw || isPendingConsumerStatus(ownerRaw)
      ? 'active'
      : normalizeConsumerStatus(ownerRaw, statusOwner.isDisconnected);
    const otherNorm = !otherRaw || isPendingConsumerStatus(otherRaw)
      ? 'active'
      : normalizeConsumerStatus(otherRaw, otherOwner.isDisconnected);

    const maxRecordedBal = Math.max(
      Number(existing.outstandingBalance ?? 0),
      Number(incoming.outstandingBalance ?? 0)
    );
    const hasApprovedExtension =
      (statusOwner.extensionStatus === 'approved' &&
        Boolean(statusOwner.extensionGrantedUntil) &&
        new Date(statusOwner.extensionGrantedUntil!).getTime() >= new Date().setHours(0, 0, 0, 0)) ||
      (otherOwner.extensionStatus === 'approved' &&
        Boolean(otherOwner.extensionGrantedUntil) &&
        new Date(otherOwner.extensionGrantedUntil!).getTime() >= new Date().setHours(0, 0, 0, 0));

    if (exTs !== inTs) {
      if (
        ownerNorm === 'active' &&
        otherNorm === 'Disconnection Notice' &&
        maxRecordedBal > 0.5 &&
        Number(statusOwner.outstandingBalance ?? maxRecordedBal) > 0.5 &&
        !hasApprovedExtension
      ) {
        resolvedStatus = 'Disconnection Notice';
      } else {
        resolvedStatus = ownerNorm;
      }
    } else {
      const effBal = Number(incoming.outstandingBalance ?? existing.outstandingBalance ?? 0);
      if (
        effBal <= 0.5 &&
        maxRecordedBal <= 0.5 &&
        (existing.unpaidCyclesCount || 0) === 0 &&
        (incoming.unpaidCyclesCount || 0) === 0 &&
        (ownerNorm === 'active' || otherNorm === 'active') &&
        (ownerNorm === 'Disconnection Notice' || otherNorm === 'Disconnection Notice')
      ) {
        resolvedStatus = 'active';
      } else if (
        ownerNorm !== 'disconnected' &&
        otherNorm !== 'disconnected' &&
        (ownerNorm === 'Disconnection Notice' || otherNorm === 'Disconnection Notice') &&
        !hasApprovedExtension
      ) {
        resolvedStatus = 'Disconnection Notice';
      } else {
        resolvedStatus = ownerNorm;
      }
    }
  } else {
    resolvedStatus = primary.status || secondary.status || 'pending_approval';
  }

  const maxStatusTs = Math.max(exTs, inTs);
  const clearNoticeFields = resolvedStatus === 'active';

  const exProfTs = existing.profileUpdatedAt ? Date.parse(existing.profileUpdatedAt) || 0 : 0;
  const inProfTs = incoming.profileUpdatedAt ? Date.parse(incoming.profileUpdatedAt) || 0 : 0;
  const profileOwner = exProfTs > inProfTs ? existing : exProfTs < inProfTs ? incoming : primary;
  const profileFallback = profileOwner === primary ? secondary : primary;
  const maxProfTs = Math.max(exProfTs, inProfTs);

  return {
    ...secondary,
    ...primary,
    accountNumber: mergedAcc,
    meterNumber: mergedMeter,
    name: profileOwner.name || profileFallback.name || '',
    address: profileOwner.address || profileFallback.address || '',
    barangay: profileOwner.barangay || profileFallback.barangay,
    barangayId: profileOwner.barangayId || profileFallback.barangayId,
    sitioZone: profileOwner.sitioZone ?? profileFallback.sitioZone,
    contactNumber: profileOwner.contactNumber ?? profileFallback.contactNumber ?? '',
    email: profileOwner.email || profileFallback.email || '',
    householdInfo: profileOwner.householdInfo ?? profileFallback.householdInfo,
    businessName: profileOwner.businessName ?? profileFallback.businessName,
    businessType: profileOwner.businessType ?? profileFallback.businessType,
    ...(maxProfTs > 0 ? { profileUpdatedAt: new Date(maxProfTs).toISOString() } : {}),
    status: resolvedStatus,
    isDisconnected: resolvedStatus === 'disconnected',
    ...(maxStatusTs > 0 ? { statusUpdatedAt: new Date(maxStatusTs).toISOString() } : {}),
    disconnectionNoticeDate: clearNoticeFields ? undefined : statusOwner.disconnectionNoticeDate ?? otherOwner.disconnectionNoticeDate,
    disconnectionCutoffDate: clearNoticeFields ? undefined : statusOwner.disconnectionCutoffDate ?? otherOwner.disconnectionCutoffDate,
    blockReason: clearNoticeFields ? undefined : statusOwner.blockReason ?? otherOwner.blockReason,
    gracePeriodOverdueDays: clearNoticeFields ? 0 : statusOwner.gracePeriodOverdueDays ?? otherOwner.gracePeriodOverdueDays,
    unpaidCyclesCount: clearNoticeFields ? 0 : statusOwner.unpaidCyclesCount ?? otherOwner.unpaidCyclesCount,
    extensionStatus: statusOwner.extensionStatus ?? otherOwner.extensionStatus,
    extensionGrantedUntil: statusOwner.extensionGrantedUntil ?? otherOwner.extensionGrantedUntil,
    extensionDays: statusOwner.extensionDays ?? otherOwner.extensionDays,
    extensionReason: statusOwner.extensionReason ?? otherOwner.extensionReason,
    linkedUserId: primary.linkedUserId || secondary.linkedUserId,
    applicationNumber: primary.applicationNumber || secondary.applicationNumber,
    hasExistingMeter: primary.hasExistingMeter ?? secondary.hasExistingMeter,
    installationRequestId: primary.installationRequestId || secondary.installationRequestId,
    installationStatus: primary.installationStatus || secondary.installationStatus,
    accountValidationStatus: isRealIssuedAccountNumber(mergedAcc)
      ? 'validated'
      : primary.accountValidationStatus || secondary.accountValidationStatus,
    isRegistered: primary.isRegistered ?? secondary.isRegistered ?? true,
  };
}

// Active Firestore Realtime Unsubscribe handles
let realtimeUnsubscribes: Unsubscribe[] = [];

function getActiveSessionRole(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = localStorage.getItem(KEYS.CURRENT_USER);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<User>;
    return parsed?.role ? String(parsed.role).trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

export function ensureRealtimeFirestoreListeners(roleHint?: string) {
  const effectiveRole = (roleHint || getActiveSessionRole() || '').trim().toLowerCase();
  if (effectiveRole !== 'admin' && effectiveRole !== 'reader') {
    return;
  }
  if (realtimeUnsubscribes.length > 0) return;
  startRealtimeFirestoreListeners(effectiveRole);
}

/**
 * Starts live real-time two-way Firestore synchronization (restricted to Admin/Reader consoles
 * so public visitors and consumer accounts never pull district-wide collections).
 */
export function startRealtimeFirestoreListeners(roleHint?: string) {
  const effectiveRole = (roleHint || getActiveSessionRole() || '').trim().toLowerCase();
  if (effectiveRole !== 'admin' && effectiveRole !== 'reader') {
    return;
  }
  if (isFirestoreReadQuotaExceeded() || isFirestoreTransportPaused()) {
    return;
  }
  stopRealtimeFirestoreListeners();

  try {
    // 1. Live USERS Listener
    const unsubUsers = onSnapshot(
      query(collection(db, COLLECTIONS.USERS), limit(250)),
      (snapshot) => {
        if (!snapshot.empty) {
          const cloudUsers: User[] = [];
          snapshot.forEach((d) => {
            const u = d.data() as User;
            if (!u.id) u.id = d.id;
            if (isRealIssuedAccountNumber(u.linkedAccountNumber) && isPendingConsumerStatus(u.status)) {
              u.status = 'active';
            }
            markPayloadSynced(COLLECTIONS.USERS, d.id, sanitizeForFirestore(u));
            if (!isAccountTerminated(u)) {
              cloudUsers.push(u);
            }
          });

          const localRaw = safeStorageGetItem(KEYS.USERS);
          const localUsers: User[] = localRaw ? JSON.parse(localRaw) : [];
          // Always retain local users with passwords or active sessions even if Write/channel was blocked
          const activeLocalUsers = localUsers.filter((u) => {
            if (isAccountTerminated(u)) return false;
            return true;
          });
          const mergedMap = new Map<string, User>();

          const adminUser: User = {
            id: 'admin-1',
            email: 'admin@tagoloanwater.gov.ph',
            name: 'Admin',
            role: 'admin',
            status: 'active',
            password: 'AdminWater2025!',
          };
          mergedMap.set('admin@tagoloanwater.gov.ph', adminUser);

          const upsertIntoMap = (u: User) => {
            if (isAccountTerminated(u)) return;
            const key = u.email ? u.email.trim().toLowerCase() : u.id;
            if (!key) return;
            const prev = mergedMap.get(key);
            mergedMap.set(key, prev ? mergeUserPair(prev, u) : u);
          };

          activeLocalUsers.forEach(upsertIntoMap);
          cloudUsers.forEach(upsertIntoMap);

          const finalUsers = Array.from(mergedMap.values())
            .filter((u) => !isAccountTerminated(u))
            .sort(compareUsersCanonical);
          const { changed: usersChanged } = safeStorageSetStructured(KEYS.USERS, finalUsers);
          let currentSessionUpgraded = false;

          // Also upgrade active session user if their account was confirmed on another device
          try {
            const currentRaw = safeStorageGetItem(KEYS.CURRENT_USER);
            if (currentRaw) {
              const currentSession: User = JSON.parse(currentRaw);
              if (currentSession && currentSession.role !== 'admin') {
                const matched = finalUsers.find(
                  (u) =>
                    (currentSession.email && u.email && u.email.toLowerCase() === currentSession.email.toLowerCase()) ||
                    (currentSession.id && u.id === currentSession.id)
                );
                if (
                  matched &&
                  isRealIssuedAccountNumber(matched.linkedAccountNumber) &&
                  (currentSession.linkedAccountNumber !== matched.linkedAccountNumber ||
                    currentSession.status !== 'active')
                ) {
                  safeStorageSetStructured(KEYS.CURRENT_USER, {
                    ...currentSession,
                    linkedAccountNumber: matched.linkedAccountNumber,
                    status: 'active',
                  });
                  currentSessionUpgraded = true;
                }
              }
            }
          } catch {}

          if (usersChanged || currentSessionUpgraded) {
            triggerLocalUpdateEvent(KEYS.USERS);
          }
        }
      },
      (err) => {
        if (isQuotaError(err)) markFirestoreQuotaExceeded(err, 'read');
        else if (isPermissionDeniedError(err)) {
          try {
            handleFirestoreError(err, OperationType.LIST, COLLECTIONS.USERS);
          } catch {}
        }
      }
    );
    realtimeUnsubscribes.push(unsubUsers);

    // 2. Live CONSUMERS Listener
    const unsubConsumers = onSnapshot(
      query(collection(db, COLLECTIONS.CONSUMERS), limit(400)),
      (snapshot) => {
        if (!snapshot.empty) {
          const cloudConsumers: Consumer[] = [];
          snapshot.forEach((d) => {
            const rawData = d.data() as Consumer;
            const cData = normalizeConsumerRecord(rawData);
            markPayloadSynced(COLLECTIONS.CONSUMERS, d.id, sanitizeForFirestore(cData));
            if (!isAccountTerminated(cData)) {
              cloudConsumers.push(cData);
            }
          });

          const localUsersRaw = safeStorageGetItem(KEYS.USERS);
          const localUsersAll: User[] = localUsersRaw ? JSON.parse(localUsersRaw) : [];

          const localRaw = safeStorageGetItem(KEYS.CONSUMERS);
          const localConsumers: Consumer[] = localRaw ? JSON.parse(localRaw) : [];

          // Filter out stale local pending records that no longer exist as pending in Cloud Firestore
          const nowMs = Date.now();
          const activeLocal = localConsumers
            .filter((c) => !isAccountTerminated(c))
            .map((c) => normalizeConsumerRecord(c))
            .filter((lc) => {
              if (isIssuedActiveConsumer(lc)) return true;

              const lcEmail = (lc.email || '').trim().toLowerCase();
              const lcUid = (lc.linkedUserId || '').trim();
              const lcPhone = normalizePhone11(lc.contactNumber);
              const lcName = (lc.name || '').trim().toLowerCase();

              // Drop immediately if Cloud Firestore already has an issued record for this person
              const cloudHasIssued = cloudConsumers.some((cc) => {
                if (!isIssuedActiveConsumer(cc)) return false;
                const ccEmail = (cc.email || '').trim().toLowerCase();
                const ccUid = (cc.linkedUserId || '').trim();
                const ccPhone = normalizePhone11(cc.contactNumber);
                const ccName = (cc.name || '').trim().toLowerCase();
                if (lcEmail && ccEmail && lcEmail !== ccEmail) return false;
                if (lcUid && ccUid && lcUid !== ccUid) return false;
                if (lcEmail && ccEmail && lcEmail === ccEmail) return true;
                if (lcUid && ccUid && lcUid === ccUid) return true;
                if (lcPhone && ccPhone && lcPhone === ccPhone) return true;
                if (lcName && ccName && lcName === ccName && !lcEmail && !ccEmail && (!lc.barangay || !cc.barangay || lc.barangay.toLowerCase() === cc.barangay.toLowerCase())) return true;
                return false;
              });
              if (cloudHasIssued) return false;

              // Keep local pending record ONLY if it still exists as pending in Cloud Firestore OR was just created locally (<45s ago)
              const stillPendingInCloud = cloudConsumers.some((cc) => {
                if (isIssuedActiveConsumer(cc)) return false;
                const ccEmail = (cc.email || '').trim().toLowerCase();
                const ccUid = (cc.linkedUserId || '').trim();
                const ccPhone = normalizePhone11(cc.contactNumber);
                const ccName = (cc.name || '').trim().toLowerCase();
                if (lcEmail && ccEmail && lcEmail !== ccEmail) return false;
                if (lcUid && ccUid && lcUid !== ccUid) return false;
                return Boolean(
                  (lcEmail && ccEmail && lcEmail === ccEmail) ||
                  (lcUid && ccUid && lcUid === ccUid) ||
                  (lcPhone && ccPhone && lcPhone === ccPhone) ||
                  (lcName && ccName && lcName === ccName && !lcEmail && !ccEmail)
                );
              });
              if (stillPendingInCloud) return true;

              const hasMatchingLocalUser = localUsersAll.some(
                (lu) =>
                  !isAccountTerminated(lu) &&
                  ((lcEmail && lu.email && lu.email.trim().toLowerCase() === lcEmail) ||
                    (lcUid && lu.id === lcUid))
              );
              if (hasMatchingLocalUser || isFirestoreWriteQuotaExceeded()) return true;

              const isFreshlyCreatedLocally = Boolean(lc.createdAt && nowMs - lc.createdAt < 45000);
              return isFreshlyCreatedLocally;
            });

          const allList = [...cloudConsumers, ...activeLocal];
          const mergedList: Consumer[] = [];

          for (const rawItem of allList) {
            // Also upgrade unissued consumer if linked User in localUsersAll already has an issued accountNumber
            let c = normalizeConsumerRecord(rawItem);
            if (!isIssuedActiveConsumer(c)) {
              const cEmail = (c.email || '').trim().toLowerCase();
              const cUid = (c.linkedUserId || '').trim();
              const matchedActiveUser = localUsersAll.find(
                (u) =>
                  u.role !== 'admin' &&
                  isRealIssuedAccountNumber(u.linkedAccountNumber) &&
                  ((cEmail && u.email && u.email.trim().toLowerCase() === cEmail) || (cUid && u.id === cUid))
              );
              if (matchedActiveUser && matchedActiveUser.linkedAccountNumber) {
                c = normalizeConsumerRecord({
                  ...c,
                  accountNumber: matchedActiveUser.linkedAccountNumber,
                  status: 'active',
                });
              }
            }

            const cAcc = isRealIssuedAccountNumber(c.accountNumber) ? c.accountNumber.trim().toUpperCase() : '';
            const cEmail = (c.email || '').trim().toLowerCase();
            const cUid = (c.linkedUserId || '').trim();
            const cPhone = normalizePhone11(c.contactNumber);
            const cName = (c.name || '').trim().toLowerCase();

            const existingIdx = mergedList.findIndex((m) => {
              const mAcc = isRealIssuedAccountNumber(m.accountNumber) ? m.accountNumber.trim().toUpperCase() : '';
              const mEmail = (m.email || '').trim().toLowerCase();
              const mUid = (m.linkedUserId || '').trim();
              const mPhone = normalizePhone11(m.contactNumber);
              const mName = (m.name || '').trim().toLowerCase();

              if (cAcc && mAcc && cAcc !== mAcc) return false;
              if (cEmail && mEmail && cEmail !== mEmail) return false;
              if (cUid && mUid && cUid !== mUid) return false;
              if (cAcc && mAcc && cAcc === mAcc) return true;
              if (cEmail && mEmail && cEmail === mEmail) return true;
              if (cUid && mUid && cUid === mUid) return true;
              if (cPhone && mPhone && cPhone === mPhone) return true;
              if (
                cName &&
                mName &&
                cName === mName &&
                !cEmail &&
                !mEmail &&
                (!cUid || !mUid || cUid === mUid || !cAcc || !mAcc)
              ) {
                if (!c.barangay || !m.barangay || c.barangay.toLowerCase() === m.barangay.toLowerCase()) {
                  return true;
                }
              }
              return false;
            });

            if (existingIdx === -1) {
              mergedList.push(c);
            } else {
              mergedList[existingIdx] = normalizeConsumerRecord(mergeConsumerPair(mergedList[existingIdx], c));
            }
          }

          // Final strict deduplication: ensure zero unissued pending records survive alongside an issued twin
          const finalMergedConsumers = mergedList.filter((item, _i, arr) => {
            if (isIssuedActiveConsumer(item)) return true;
            const iEmail = (item.email || '').trim().toLowerCase();
            const iUid = (item.linkedUserId || '').trim();
            const iPhone = normalizePhone11(item.contactNumber);
            const iName = (item.name || '').trim().toLowerCase();
            const hasIssuedTwin = arr.some((o) => {
              if (o === item || !isIssuedActiveConsumer(o)) return false;
              const oEmail = (o.email || '').trim().toLowerCase();
              const oUid = (o.linkedUserId || '').trim();
              const oPhone = normalizePhone11(o.contactNumber);
              const oName = (o.name || '').trim().toLowerCase();
              if (iEmail && oEmail && iEmail !== oEmail) return false;
              if (iUid && oUid && iUid !== oUid) return false;
              if (iEmail && oEmail && iEmail === oEmail) return true;
              if (iUid && oUid && iUid === oUid) return true;
              if (iPhone && oPhone && iPhone === oPhone) return true;
              if (iName && oName && iName === oName && !iEmail && !oEmail && (!item.barangay || !o.barangay || item.barangay.toLowerCase() === o.barangay.toLowerCase())) return true;
              return false;
            });
            return !hasIssuedTwin;
          });

          // Reconcile consumer outstandingBalance from authoritative issued readings so partial payments never revert
          try {
            const rawReads = safeStorageGetItem(KEYS.READINGS);
            if (rawReads) {
              const allReads = JSON.parse(rawReads) as MeterReading[];
              if (Array.isArray(allReads) && allReads.length > 0) {
                for (let i = 0; i < finalMergedConsumers.length; i++) {
                  const c = finalMergedConsumers[i];
                  if (!isRealIssuedAccountNumber(c.accountNumber)) continue;
                  const cAccUpper = c.accountNumber.trim().toUpperCase();
                  const accountIssuedBills = allReads.filter(
                    (r) =>
                      r &&
                      r.status !== 'cancelled' &&
                      String(r.accountNumber || '').trim().toUpperCase() === cAccUpper &&
                      isOfficialBillIssued(r)
                  );
                  const expectedUnpaidCycles = Number(c.unpaidCyclesCount || 0);
                  const hasCompleteLedger =
                    accountIssuedBills.length > 0 &&
                    (expectedUnpaidCycles < 2 || accountIssuedBills.length >= expectedUnpaidCycles);
                  const isExtActive = isConsumerExtensionActive(c);
                  if (accountIssuedBills.length > 0) {
                    const delinq = evaluateCanonicalAccountDelinquency(accountIssuedBills, c, c.consumerType);
                    const exactBal = delinq.outstandingBalance;
                    const normStatus = normalizeConsumerStatus(c.status, c.isDisconnected);
                    const isNotice = normStatus === 'Disconnection Notice';
                    const isDisc = normStatus === 'disconnected';
                    if (isNotice && hasCompleteLedger && (exactBal <= 0.5 || (!delinq.isGracePeriodNoticeEligible && delinq.overdueBills.length === 0))) {
                      finalMergedConsumers[i] = {
                        ...c,
                        outstandingBalance: exactBal,
                        status: 'active',
                        isDisconnected: false,
                        statusUpdatedAt: new Date().toISOString(),
                        disconnectionNoticeDate: undefined,
                        disconnectionCutoffDate: undefined,
                        blockReason: undefined,
                        gracePeriodOverdueDays: 0,
                        unpaidCyclesCount: 0,
                      };
                    } else if (!isNotice && !isDisc && !isExtActive && exactBal > 0.5 && delinq.isGracePeriodNoticeEligible) {
                      finalMergedConsumers[i] = {
                        ...c,
                        outstandingBalance: exactBal,
                        status: 'Disconnection Notice',
                        isDisconnected: false,
                        statusUpdatedAt: c.statusUpdatedAt || new Date().toISOString(),
                        unpaidCyclesCount: delinq.overdueCycles,
                      };
                    } else {
                      finalMergedConsumers[i] = {
                        ...c,
                        status: normStatus,
                        isDisconnected: isDisc,
                        outstandingBalance: exactBal,
                      };
                    }
                  } else if (
                    normalizeConsumerStatus(c.status, c.isDisconnected) === 'Disconnection Notice' &&
                    Number(c.outstandingBalance || 0) <= 0.5 &&
                    expectedUnpaidCycles === 0 &&
                    !c.disconnectionNoticeDate
                  ) {
                    finalMergedConsumers[i] = {
                      ...c,
                      status: 'active',
                      isDisconnected: false,
                      statusUpdatedAt: new Date().toISOString(),
                      disconnectionNoticeDate: undefined,
                      disconnectionCutoffDate: undefined,
                      blockReason: undefined,
                      gracePeriodOverdueDays: 0,
                      unpaidCyclesCount: 0,
                    };
                  }
                }
              }
            }
          } catch {}

          finalMergedConsumers.sort(compareConsumersCanonical);

          // Upgrade active session user if their consumer record in finalMergedConsumers is now issued
          let consumerSessionUpgraded = false;
          try {
            const currentRaw = safeStorageGetItem(KEYS.CURRENT_USER);
            if (currentRaw) {
              const currentSession: User = JSON.parse(currentRaw);
              if (currentSession && currentSession.role !== 'admin') {
                const sEmail = (currentSession.email || '').trim().toLowerCase();
                const sUid = (currentSession.id || '').trim();
                const matchedIssuedConsumer = finalMergedConsumers.find(
                  (mc) =>
                    isIssuedActiveConsumer(mc) &&
                    ((sEmail && mc.email && mc.email.trim().toLowerCase() === sEmail) ||
                      (sUid && mc.linkedUserId === sUid))
                );
                if (
                  matchedIssuedConsumer &&
                  (currentSession.linkedAccountNumber !== matchedIssuedConsumer.accountNumber ||
                    currentSession.status !== 'active')
                ) {
                  safeStorageSetStructured(KEYS.CURRENT_USER, {
                    ...currentSession,
                    linkedAccountNumber: matchedIssuedConsumer.accountNumber,
                    status: 'active',
                  });
                  consumerSessionUpgraded = true;
                }
              }
            }
          } catch {}

          // Auto-heal Cloud Firestore if localStorage has an Admin-issued consumer that still has pending twins in Cloud Firestore
          const localNotifsRaw = safeStorageGetItem(KEYS.NOTIFICATIONS);
          const localNotifsAll: ConsumerNotification[] = localNotifsRaw ? JSON.parse(localNotifsRaw) : [];

          finalMergedConsumers.forEach((lc) => {
            if (!isIssuedActiveConsumer(lc)) return;
            const lcAcc = lc.accountNumber.trim().toUpperCase();
            const lcEmail = (lc.email || '').trim().toLowerCase();
            const lcUid = (lc.linkedUserId || '').trim();
            if (!lcEmail && !lcUid && !lcAcc.startsWith('BRG-')) return;

            const cloudHasIssuedAcc = cloudConsumers.some(
              (cc) =>
                isIssuedActiveConsumer(cc) &&
                cc.accountNumber.trim().toUpperCase() === lcAcc &&
                !isPendingConsumerStatus(cc.status)
            );

            if (!cloudHasIssuedAcc && !isFirestoreWriteQuotaExceeded()) {
              const matchedU = localUsersAll.find(
                (u) =>
                  (lcUid && u.id === lcUid) ||
                  (lcEmail && (u.email || '').trim().toLowerCase() === lcEmail) ||
                  u.linkedAccountNumber === lcAcc
              );
              const matchedN = localNotifsAll.find(
                (n) =>
                  n.type === 'account_issue' &&
                  !(n.title || '').toLowerCase().includes('registration application submitted') &&
                  ((n.accountNumber || '').toUpperCase() === lcAcc ||
                    (lcEmail && (n.consumerEmail || '').trim().toLowerCase() === lcEmail))
              );
              pushIssuedConsumerToFirestore(lc, matchedN, matchedU, false).catch(() => {});
            }
          });

          const { changed: consChanged } = safeStorageSetStructured(KEYS.CONSUMERS, finalMergedConsumers);
          if (consChanged || consumerSessionUpgraded) {
            triggerLocalUpdateEvent(KEYS.CONSUMERS);
          }
        }
      },
      (err) => {
        if (isQuotaError(err)) markFirestoreQuotaExceeded(err, 'read');
        else if (isPermissionDeniedError(err)) {
          try {
            handleFirestoreError(err, OperationType.LIST, COLLECTIONS.CONSUMERS);
          } catch {}
        }
      }
    );
    realtimeUnsubscribes.push(unsubConsumers);

    // 3. Live READERS Listener
    const unsubReaders = onSnapshot(
      query(collection(db, COLLECTIONS.READERS), limit(100)),
      (snapshot) => {
        if (!snapshot.empty) {
          const cloudReaders: MeterReader[] = [];
          snapshot.forEach((d) => {
            const r = d.data() as MeterReader;
            if (!isAccountTerminated(r)) {
              cloudReaders.push(r);
            }
          });

          const localRaw = safeStorageGetItem(KEYS.READERS);
          const localReaders: MeterReader[] = localRaw ? JSON.parse(localRaw) : [];
          const activeLocalReaders = localReaders.filter((r) => !isAccountTerminated(r));
          const mergedList: MeterReader[] = [];
          const seen = new Set<string>();

          const sanitizeRoutes = (r: MeterReader): string[] => {
            const raw: string[] = Array.isArray(r.assignedRoutes) && r.assignedRoutes.length > 0
              ? r.assignedRoutes.flatMap((x) => String(x || '').split(','))
              : String(r.targetRoute || r.zone || '').split(',');
            const out: string[] = [];
            const seenRt = new Set<string>();
            for (const item of raw) {
              const clean = item.trim();
              if (!clean) continue;
              const k = clean.toLowerCase();
              if (!seenRt.has(k)) {
                seenRt.add(k);
                out.push(clean);
              }
            }
            return out.length > 0 ? out : ['Poblacion'];
          };

          const addUniqueReader = (r: MeterReader) => {
            if (isAccountTerminated(r)) return;
            const kId = (r.id || '').trim().toLowerCase();
            const kEmp = (r.employeeId || '').trim().toLowerCase();
            const kUser = (r.username || '').trim().toLowerCase();
            const kName = (r.name || '').trim().toLowerCase();
            const kEmail = (r.email || '').trim().toLowerCase();

            const existingIdx = mergedList.findIndex((m) => {
              const mId = (m.id || '').trim().toLowerCase();
              const mEmp = (m.employeeId || '').trim().toLowerCase();
              const mUser = (m.username || '').trim().toLowerCase();
              const mName = (m.name || '').trim().toLowerCase();
              const mEmail = (m.email || '').trim().toLowerCase();
              return (
                (kId && mId && kId === mId) ||
                (kEmp && mEmp && kEmp === mEmp) ||
                (kUser && mUser && kUser === mUser) ||
                (kName && mName && kName === mName) ||
                (kEmail && mEmail && kEmail === mEmail)
              );
            });

            const cleanRoutes = sanitizeRoutes(r);
            if (existingIdx >= 0) {
              const prevRoutes = sanitizeRoutes(mergedList[existingIdx]);
              if (cleanRoutes.length > prevRoutes.length) {
                mergedList[existingIdx] = {
                  ...mergedList[existingIdx],
                  assignedRoutes: cleanRoutes,
                  targetRoute: cleanRoutes.join(', '),
                  zone: cleanRoutes.join(', '),
                };
              }
              return;
            }

            if (kId) seen.add(kId);
            if (kEmp) seen.add(kEmp);
            if (kUser) seen.add(kUser);
            if (kName) seen.add(kName);
            if (kEmail) seen.add(kEmail);
            mergedList.push({
              ...r,
              employmentStatus: r.employmentStatus || 'active',
              assignedRoutes: cleanRoutes,
              targetRoute: cleanRoutes.join(', '),
              zone: cleanRoutes.join(', '),
            });
          };

          cloudReaders.forEach(addUniqueReader);
          activeLocalReaders.forEach(addUniqueReader);
          mergedList.sort(compareReadersCanonical);

          const { changed: readersChanged } = safeStorageSetStructured(KEYS.READERS, mergedList);
          if (readersChanged) {
            triggerLocalUpdateEvent(KEYS.READERS);
          }
        }
      },
      (err) => {
        if (isQuotaError(err)) markFirestoreQuotaExceeded(err, 'read');
      }
    );
    realtimeUnsubscribes.push(unsubReaders);

    // 4. Live METERS Listener (non-destructive merge preserving local meters, serial numbers, and status timestamps)
    const unsubMeters = onSnapshot(
      query(collection(db, COLLECTIONS.METERS), limit(400)),
      (snapshot) => {
        if (!snapshot.empty) {
          const deletedMeters = getDeletedMeterNumbers();
          const cloudMeters: WaterMeter[] = [];
          snapshot.forEach((d) => {
            const m = d.data() as WaterMeter;
            const mNum = String(m?.meterNumber || d.id || '').trim();
            if (m && mNum && !deletedMeters.has(mNum.toUpperCase())) {
              cloudMeters.push({ ...m, meterNumber: mNum });
            }
          });

          const localRaw = safeStorageGetItem(KEYS.METERS);
          const localMeters: WaterMeter[] = localRaw ? JSON.parse(localRaw) : [];
          const meterMap = new Map<string, WaterMeter>();

          localMeters.forEach((lm) => {
            const key = String(lm?.meterNumber || '').trim().toUpperCase();
            if (key && !deletedMeters.has(key)) {
              meterMap.set(key, ensureMeterSerialNumber(lm));
            }
          });

          cloudMeters.forEach((cm) => {
            const key = String(cm?.meterNumber || '').trim().toUpperCase();
            if (!key || deletedMeters.has(key)) return;
            const prev = meterMap.get(key);
            if (!prev) {
              meterMap.set(key, ensureMeterSerialNumber(cm));
            } else {
              const cmTime = new Date(cm.statusUpdatedAt || 0).getTime();
              const prevTime = new Date(prev.statusUpdatedAt || 0).getTime();
              const primary = cmTime >= prevTime ? cm : prev;
              const secondary = cmTime >= prevTime ? prev : cm;
              const mergedMeter = ensureMeterSerialNumber({
                ...secondary,
                ...primary,
                meterNumber: primary.meterNumber || secondary.meterNumber,
                serialNumber: cm.serialNumber || prev.serialNumber,
                linkedAccountNumber: primary.linkedAccountNumber ?? secondary.linkedAccountNumber,
                remarks: primary.remarks ?? secondary.remarks,
                installedBy: primary.installedBy || secondary.installedBy,
                completionDate: primary.completionDate || secondary.completionDate,
                installationRequestId: primary.installationRequestId || secondary.installationRequestId,
                applicationNumber: primary.applicationNumber || secondary.applicationNumber,
                lastReadingValue: normalizeOdometerReading(
                  primary.lastReadingValue ?? secondary.lastReadingValue ?? 0
                ),
              });
              meterMap.set(key, mergedMeter);
            }
          });

          const finalMeters = Array.from(meterMap.values()).sort(compareMetersCanonical);
          const { changed: metersChanged } = safeStorageSetStructured(KEYS.METERS, finalMeters);
          if (metersChanged) {
            triggerLocalUpdateEvent(KEYS.METERS);
          }
        }
      },
      (err) => {
        if (isQuotaError(err)) markFirestoreQuotaExceeded(err, 'read');
      }
    );
    realtimeUnsubscribes.push(unsubMeters);

    // 5. Live READINGS Listener
    const unsubReadings = onSnapshot(
      query(collection(db, COLLECTIONS.READINGS), limit(600)),
      (snapshot) => {
        if (!snapshot.empty) {
          const deletedReads = getDeletedReadingIds();
          const cloudReadings: MeterReading[] = [];
          snapshot.forEach((d) => {
            const r = d.data() as MeterReading;
            if (r?.id && !deletedReads.has(String(r.id).trim())) {
              cloudReadings.push(r);
            }
          });

          const localRaw = safeStorageGetItem(KEYS.READINGS);
          const localReadings: MeterReading[] = localRaw ? rehydrateValueFromSessionImages(JSON.parse(localRaw)) : [];
          const mergedMap = new Map<string, MeterReading>();

          localReadings.forEach((lr) => {
            if (lr?.id && !deletedReads.has(String(lr.id).trim())) {
              const odo = resolveReadingOdometer(lr);
              mergedMap.set(
                lr.id,
                normalizeReadingToOfficialBaseline({
                  ...lr,
                  previousReading: odo.previousReading,
                  presentReading: odo.currentReading,
                  currentReading: odo.currentReading,
                  consumption: odo.consumption,
                })
              );
            }
          });

          cloudReadings.forEach((cr) => {
            if (!cr?.id || deletedReads.has(String(cr.id).trim())) return;
            const odo = resolveReadingOdometer(cr);
            const normalizedCr: MeterReading = normalizeReadingToOfficialBaseline({
              ...cr,
              previousReading: odo.previousReading,
              presentReading: odo.currentReading,
              currentReading: odo.currentReading,
              consumption: odo.consumption,
            });
            const existingLocal = mergedMap.get(cr.id);
            if (!existingLocal) {
              mergedMap.set(cr.id, mergeReadingRecordCanonical(undefined, normalizedCr));
            } else {
              mergedMap.set(cr.id, mergeReadingRecordCanonical(existingLocal, normalizedCr));
            }
          });

          const finalReadings = sanitizeMultiBillDuplicateArrears(
            Array.from(mergedMap.values())
          ).sort(compareReadingsCanonical);
          const { changed: readingsChanged } = safeStorageSetStructured(KEYS.READINGS, finalReadings);
          if (readingsChanged) {
            // Keep consumer master outstandingBalance synced with updated readings
            try {
              const rawCons = safeStorageGetItem(KEYS.CONSUMERS);
              if (rawCons) {
                const consList = JSON.parse(rawCons) as Consumer[];
                let consUpdated = false;
                const nextCons = consList.map((c) => {
                  if (!isRealIssuedAccountNumber(c.accountNumber)) return c;
                  const cAccUpper = c.accountNumber.trim().toUpperCase();
                  const cMeterRaw = String(c.meterNumber || '').trim().toUpperCase();
                  const cMeterUpper =
                    cMeterRaw && !cMeterRaw.startsWith('PENDING') && cMeterRaw !== 'UNASSIGNED'
                      ? cMeterRaw
                      : '';
                  const accountIssuedBills = finalReadings.filter(
                    (r) =>
                      r &&
                      r.status !== 'cancelled' &&
                      (String(r.accountNumber || '').trim().toUpperCase() === cAccUpper ||
                        (cMeterUpper && String(r.meterNumber || '').trim().toUpperCase() === cMeterUpper)) &&
                      isOfficialBillIssued(r)
                  );
                  const normStatus = normalizeConsumerStatus(c.status, c.isDisconnected);
                  const isNotice = normStatus === 'Disconnection Notice';
                  const isDisc = normStatus === 'disconnected';
                  if (accountIssuedBills.length === 0) {
                    if ((c.outstandingBalance || 0) > 0.009) {
                      consUpdated = true;
                      return {
                        ...c,
                        outstandingBalance: 0,
                        ...(isNotice && !c.manualDisconnectionNotice
                          ? {
                              status: 'active' as const,
                              isDisconnected: false,
                              disconnectionNoticeDate: undefined,
                              disconnectionCutoffDate: undefined,
                              gracePeriodOverdueDays: 0,
                              unpaidCyclesCount: 0,
                            }
                          : {}),
                      };
                    }
                    return c;
                  }
                  const expectedUnpaidCycles = Number(c.unpaidCyclesCount || 0);
                  const hasCompleteLedger = expectedUnpaidCycles < 2 || accountIssuedBills.length >= expectedUnpaidCycles;
                  const delinq = evaluateCanonicalAccountDelinquency(accountIssuedBills, c, c.consumerType);
                  const exactBal = delinq.outstandingBalance;
                  const isExtActive = isConsumerExtensionActive(c);
                  if (isNotice && hasCompleteLedger && (exactBal <= 0.5 || (!delinq.isGracePeriodNoticeEligible && delinq.overdueBills.length === 0))) {
                    consUpdated = true;
                    return {
                      ...c,
                      outstandingBalance: exactBal,
                      status: 'active' as const,
                      isDisconnected: false,
                      statusUpdatedAt: new Date().toISOString(),
                      disconnectionNoticeDate: undefined,
                      disconnectionCutoffDate: undefined,
                      blockReason: undefined,
                      gracePeriodOverdueDays: 0,
                      unpaidCyclesCount: 0,
                    };
                  }
                  if (!isNotice && !isDisc && !isExtActive && exactBal > 0.5 && delinq.isGracePeriodNoticeEligible) {
                    consUpdated = true;
                    return {
                      ...c,
                      outstandingBalance: exactBal,
                      status: 'Disconnection Notice' as const,
                      isDisconnected: false,
                      statusUpdatedAt: c.statusUpdatedAt || new Date().toISOString(),
                      unpaidCyclesCount: delinq.overdueCycles,
                    };
                  }
                  if (Math.abs((c.outstandingBalance || 0) - exactBal) > 0.009 || c.status !== normStatus) {
                    consUpdated = true;
                    return { ...c, status: normStatus, isDisconnected: isDisc, outstandingBalance: exactBal };
                  }
                  return c;
                });
                if (consUpdated) {
                  safeStorageSetStructured(KEYS.CONSUMERS, nextCons);
                  triggerLocalUpdateEvent(KEYS.CONSUMERS);
                }
              }
            } catch {}
            triggerLocalUpdateEvent(KEYS.READINGS);
          }
        }
      },
      (err) => {
        if (isQuotaError(err)) markFirestoreQuotaExceeded(err, 'read');
      }
    );
    realtimeUnsubscribes.push(unsubReadings);

    // 6. Live ANNOUNCEMENTS Listener (merges cloud + local without wiping newly published local advisories)
    const unsubAnnouncements = onSnapshot(
      query(collection(db, COLLECTIONS.ANNOUNCEMENTS), limit(100)),
      (snapshot) => {
        if (!snapshot.empty) {
          let deletedIds = new Set<string>();
          try {
            const rawDel = localStorage.getItem(DELETED_ANNOUNCEMENTS_KEY);
            if (rawDel) deletedIds = new Set(JSON.parse(rawDel));
          } catch {}

          const cloudAnns: Announcement[] = [];
          snapshot.forEach((d) => {
            const a = d.data() as Announcement;
            const id = a.id || d.id;
            if (isTransactionalPaymentOrReceiptItem(a as unknown as Record<string, unknown>)) {
              if (!isFirestoreWriteQuotaExceeded()) {
                deleteDoc(d.ref).catch(() => {});
              }
              return;
            }
            if (id && !deletedIds.has(id)) {
              cloudAnns.push({ ...a, id });
            }
          });

          const localRaw = safeStorageGetItem(KEYS.ANNOUNCEMENTS);
          const localAnns: Announcement[] = sanitizeAnnouncements(localRaw ? JSON.parse(localRaw) : []);
          const mergedMap = new Map<string, Announcement>();

          localAnns.forEach((la) => {
            if (la?.id && !deletedIds.has(la.id)) mergedMap.set(la.id, la);
          });
          cloudAnns.forEach((ca) => {
            if (ca?.id && !deletedIds.has(ca.id)) {
              const prev = mergedMap.get(ca.id);
              mergedMap.set(ca.id, prev ? { ...prev, ...ca } : ca);
            }
          });

          const finalAnns = sanitizeAnnouncements(
            Array.from(mergedMap.values()).sort(compareAnnouncementsCanonical)
          ).sort(compareAnnouncementsCanonical);
          const { changed: annsChanged } = safeStorageSetStructured(KEYS.ANNOUNCEMENTS, finalAnns);
          if (annsChanged) {
            triggerLocalUpdateEvent(KEYS.ANNOUNCEMENTS);
          }
        }
      },
      (err) => {
        if (isQuotaError(err)) markFirestoreQuotaExceeded(err, 'read');
      }
    );
    realtimeUnsubscribes.push(unsubAnnouncements);

    // 7. Live BARANGAYS Listener (auto-heals newly added standard barangays like Rosario into cloud & local)
    const unsubBarangays = onSnapshot(
      query(collection(db, COLLECTIONS.BARANGAYS), limit(50)),
      (snapshot) => {
        if (!snapshot.empty) {
          const cloudBrgs: Barangay[] = [];
          snapshot.forEach((d) => cloudBrgs.push(d.data() as Barangay));

          let deletedBrgIds = new Set<string>();
          try {
            const rawDel = localStorage.getItem('twd_live_v4_deleted_barangays');
            if (rawDel) deletedBrgIds = new Set(JSON.parse(rawDel));
          } catch {}

          const defaultSchedules: Record<string, string> = {
            'BRG-01': '1st - 5th of Month',
            'BRG-02': '6th - 10th of Month',
            'BRG-03': '11th - 15th of Month',
            'BRG-04': '16th - 20th of Month',
            'BRG-05': '21st - 25th of Month',
            'BRG-06': '26th - End of Month',
            'BRG-07': '1st - 5th of Month',
            'BRG-08': '6th - 10th of Month',
            'BRG-09': '11th - 15th of Month',
            'BRG-10': '16th - 20th of Month',
          };

          STANDARD_BARANGAYS.forEach((sb) => {
            if (deletedBrgIds.has(sb.id)) return;
            const exists = cloudBrgs.some(
              (b) =>
                (b.id && b.id.toLowerCase() === sb.id.toLowerCase()) ||
                (b.name && b.name.trim().toLowerCase() === sb.name.trim().toLowerCase())
            );
            if (!exists) {
              const missingBrg: Barangay = {
                id: sb.id,
                name: sb.name,
                code: sb.code,
                consumers: 0,
                activeMeters: 0,
                schedule: defaultSchedules[sb.id] || '16th - 20th of Month',
                supervisor: 'District Operations Supervisor',
                ratePerM3: sb.ratePerM3,
              };
              cloudBrgs.push(missingBrg);
              syncDocToFirestore(COLLECTIONS.BARANGAYS, sb.id, missingBrg).catch(() => {});
            }
          });

          cloudBrgs.sort(compareBarangaysCanonical);

          const { changed: brgChanged } = safeStorageSetStructured(KEYS.BARANGAYS, cloudBrgs);
          if (brgChanged) {
            triggerLocalUpdateEvent(KEYS.BARANGAYS);
          }
        }
      },
      (err) => {
        if (isQuotaError(err)) markFirestoreQuotaExceeded(err, 'read');
      }
    );
    realtimeUnsubscribes.push(unsubBarangays);

    // 8. Live NOTIFICATIONS Listener (merges & deduplicates cloud + local without loop triggers)
    const unsubNotifs = onSnapshot(
      query(collection(db, COLLECTIONS.NOTIFICATIONS), limit(250)),
      (snapshot) => {
        if (!snapshot.empty) {
          const cloudNotifs: ConsumerNotification[] = [];
          snapshot.forEach((d) => cloudNotifs.push(d.data() as ConsumerNotification));

          const localRaw = safeStorageGetItem(KEYS.NOTIFICATIONS);
          const localNotifs: ConsumerNotification[] = localRaw
            ? rehydrateValueFromSessionImages(JSON.parse(localRaw))
            : [];
          const finalNotifs = dedupeNotifications([...localNotifs, ...cloudNotifs]);
          const { changed: notifsChanged } = safeStorageSetStructured(KEYS.NOTIFICATIONS, finalNotifs);
          if (notifsChanged) {
            triggerLocalUpdateEvent(KEYS.NOTIFICATIONS);
          }
        }
      },
      (err) => {
        if (isQuotaError(err)) markFirestoreQuotaExceeded(err, 'read');
        else if (isPermissionDeniedError(err)) {
          try {
            handleFirestoreError(err, OperationType.LIST, COLLECTIONS.NOTIFICATIONS);
          } catch {}
        }
      }
    );
    realtimeUnsubscribes.push(unsubNotifs);

    // 9. Live CONSUMER REPORTS Listener (merges replies without overwriting newer local/API replies)
    const unsubReports = onSnapshot(
      query(collection(db, COLLECTIONS.REPORTS), limit(250)),
      (snapshot) => {
        if (!snapshot.empty) {
          const cloudReports: ConsumerReport[] = [];
          snapshot.forEach((d) => cloudReports.push(d.data() as ConsumerReport));

          const localRaw = safeStorageGetItem(KEYS.REPORTS);
          const localReports: ConsumerReport[] = localRaw
            ? rehydrateValueFromSessionImages(JSON.parse(localRaw))
            : [];
          const mergedMap = new Map<string, ConsumerReport>();

          localReports.forEach((lr) => {
            if (lr && lr.id) mergedMap.set(lr.id, lr);
          });
          cloudReports.forEach((cr) => {
            if (!cr || (!cr.id && !cr.ticketNumber)) return;
            let key = cr.id && mergedMap.has(cr.id) ? cr.id : undefined;
            if (!key && cr.ticketNumber) {
              const found = Array.from(mergedMap.entries()).find(([, v]) => v.ticketNumber === cr.ticketNumber);
              if (found) key = found[0];
            }
            if (!key) {
              const newKey = cr.id || cr.ticketNumber;
              mergedMap.set(newKey, { ...cr, id: newKey, replies: Array.isArray(cr.replies) ? cr.replies : [] });
            } else {
              const prev = mergedMap.get(key)!;
              const combined = [...(prev.replies || []), ...(cr.replies || [])]
                .filter(Boolean)
                .sort((a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime());
              const mergedReplies: any[] = [];
              const seenIds = new Set<string>();
              let hasAck = false;
              for (const rep of combined) {
                const rid = (rep.id || '').trim();
                if (rid && seenIds.has(rid)) continue;
                const isAck =
                  rid.startsWith('ACK-') ||
                  rep.senderId === 'system-admin-ack' ||
                  (rep.senderRole === 'admin' &&
                    (rep.message || '').toLowerCase().includes('successfully delivered to the tagoloan water district'));
                if (isAck) {
                  if (hasAck) continue;
                  hasAck = true;
                  if (rid) seenIds.add(rid);
                  mergedReplies.push(rep);
                  continue;
                }
                const normMsg = (rep.message || '').trim().replace(/\s+/g, ' ').toLowerCase();
                const repTime = new Date(rep.timestamp || 0).getTime();
                const isDup = mergedReplies.some((ex) => {
                  if (ex.senderRole !== rep.senderRole) return false;
                  const exMsg = (ex.message || '').trim().replace(/\s+/g, ' ').toLowerCase();
                  if (exMsg !== normMsg) return false;
                  return Math.abs(repTime - new Date(ex.timestamp || 0).getTime()) <= 5 * 60 * 1000;
                });
                if (!isDup) {
                  if (rid) seenIds.add(rid);
                  mergedReplies.push(rep);
                }
              }
              const crNewer = new Date(cr.updatedAt || 0).getTime() >= new Date(prev.updatedAt || 0).getTime();
              const primary = crNewer ? cr : prev;
              const secondary = crNewer ? prev : cr;
              mergedMap.set(key, {
                ...secondary,
                ...primary,
                id: key,
                replies: mergedReplies,
              });
            }
          });

          const sortedReports = Array.from(mergedMap.values()).sort(compareReportsCanonical);
          const { changed: reportsChanged } = safeStorageSetStructured(KEYS.REPORTS, sortedReports);
          if (reportsChanged) {
            triggerLocalUpdateEvent(KEYS.REPORTS);
          }
        }
      },
      (err) => {
        if (isQuotaError(err)) markFirestoreQuotaExceeded(err, 'read');
      }
    );
    realtimeUnsubscribes.push(unsubReports);

    // 10. Live TARIFF CONFIG Listener (propagates Admin rate adjustments automatically to all Consumer devices)
    const unsubTariff = onSnapshot(
      doc(db, COLLECTIONS.SETTINGS, 'tariff_config'),
      (snap) => {
        if (snap.exists()) {
          const cloudCfg = snap.data() as Record<string, any>;
          if (
            cloudCfg &&
            cloudCfg.baselineSchema === OFFICIAL_TARIFF_BASELINE_SCHEMA &&
            cloudCfg.residential &&
            cloudCfg.commercial
          ) {
            try {
              const sanitizedCloudCfg = sanitizeWaterTariffConfig(cloudCfg as any);
              const localRaw = localStorage.getItem(KEYS.TARIFF_CONFIG);
              const localCfg = localRaw ? JSON.parse(localRaw) : null;
              const cloudVer = Number(sanitizedCloudCfg.version || 1);
              const localVer = Number(localCfg?.version || 0);
              const cloudTime = new Date(sanitizedCloudCfg.updatedAt || 0).getTime();
              const localTime = new Date(localCfg?.updatedAt || 0).getTime();
              const localMatchesSchema = localCfg?.baselineSchema === OFFICIAL_TARIFF_BASELINE_SCHEMA;
              if (!localCfg || !localMatchesSchema || cloudVer > localVer || (cloudVer === localVer && cloudTime > localTime)) {
                const nextJson = JSON.stringify(sanitizedCloudCfg);
                if (localRaw !== nextJson) {
                  localStorage.setItem(KEYS.TARIFF_CONFIG, nextJson);
                  if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('twd_tariff_updated', { detail: sanitizedCloudCfg }));
                  }
                  triggerLocalUpdateEvent(KEYS.TARIFF_CONFIG);
                }
              }
            } catch {}
          }
        }
      },
      (err) => {
        if (isQuotaError(err)) markFirestoreQuotaExceeded(err, 'read');
      }
    );
    realtimeUnsubscribes.push(unsubTariff);

    // 11. Live INSTALLATION REQUESTS Listener (propagates new installation scheduling & Admin validations live)
    const unsubInstallations = onSnapshot(
      query(collection(db, COLLECTIONS.INSTALLATIONS), limit(250)),
      (snapshot) => {
        if (!snapshot.empty) {
          const cloudReqs: WaterMeterInstallationRequest[] = [];
          snapshot.forEach((d) => {
            const item = d.data() as WaterMeterInstallationRequest;
            if (item && (item.id || d.id)) {
              cloudReqs.push({ ...item, id: item.id || d.id });
            }
          });

          const localRaw = safeStorageGetItem(KEYS.INSTALLATIONS);
          const localReqs: WaterMeterInstallationRequest[] = localRaw
            ? rehydrateValueFromSessionImages(JSON.parse(localRaw))
            : [];
          const mergedMap = new Map<string, WaterMeterInstallationRequest>();

          localReqs.forEach((lr) => {
            if (lr && lr.id) mergedMap.set(lr.id, lr);
          });

          cloudReqs.forEach((cr) => {
            if (!cr || (!cr.id && !cr.applicationNumber)) return;
            let key = cr.id && mergedMap.has(cr.id) ? cr.id : undefined;
            if (!key && cr.applicationNumber) {
              const found = Array.from(mergedMap.entries()).find(([, v]) => v.applicationNumber === cr.applicationNumber);
              if (found) key = found[0];
            }
            if (!key) {
              const newKey = cr.id || cr.applicationNumber;
              mergedMap.set(newKey, { ...cr, id: newKey, history: Array.isArray(cr.history) ? cr.history : [] });
            } else {
              const prev = mergedMap.get(key)!;
              const crNewer = new Date(cr.updatedAt || 0).getTime() >= new Date(prev.updatedAt || 0).getTime();
              const primary = crNewer ? cr : prev;
              const secondary = crNewer ? prev : cr;
              const histMap = new Map<string, any>();
              [...(prev.history || []), ...(cr.history || [])].forEach((h) => {
                if (h && h.id) histMap.set(h.id, h);
              });
              const mergedHistory = Array.from(histMap.values()).sort(
                (a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime()
              );
              mergedMap.set(key, {
                ...secondary,
                ...primary,
                id: key,
                meterSerialNumber: primary.meterSerialNumber || secondary.meterSerialNumber,
                assignedAccountNumber: primary.assignedAccountNumber || secondary.assignedAccountNumber,
                assignedMeterTagNumber: primary.assignedMeterTagNumber || secondary.assignedMeterTagNumber,
                history: mergedHistory,
              });
            }
          });

          const sorted = Array.from(mergedMap.values()).sort(compareInstallationsCanonical);
          const { changed: instChanged } = safeStorageSetStructured(KEYS.INSTALLATIONS, sorted);
          if (instChanged) {
            triggerLocalUpdateEvent(KEYS.INSTALLATIONS);
          }
        }
      },
      (err) => {
        if (isQuotaError(err)) markFirestoreQuotaExceeded(err, 'read');
      }
    );
    realtimeUnsubscribes.push(unsubInstallations);
  } catch (err) {
    console.warn('[Firestore Live Sync] Listener init notice:', err);
  }
}

export function stopRealtimeFirestoreListeners() {
  realtimeUnsubscribes.forEach((unsub) => {
    try {
      unsub();
    } catch {}
  });
  realtimeUnsubscribes = [];
}

const directUserInFlight = new Map<string, Promise<User | null>>();
const directUserCache = new Map<string, { ts: number; data: User | null }>();

/**
 * Direct Live Lookup for a User in Firestore (by Email or ID), merging all matching docs
 * so password AND issued linkedAccountNumber are both preserved.
 */
export async function directFindUserInFirestore(emailOrId: string): Promise<User | null> {
  const rawInput = emailOrId.trim();
  const cleanSearch = rawInput.toLowerCase();
  if (!cleanSearch) return null;
  if (isFirestoreReadQuotaExceeded()) return null;

  const cached = directUserCache.get(cleanSearch);
  if (cached && Date.now() - cached.ts < 15_000) {
    return cached.data;
  }
  const existingFlight = directUserInFlight.get(cleanSearch);
  if (existingFlight) {
    return existingFlight;
  }

  const restFindUser = async (): Promise<User | null> => {
    if (isFirestoreReadQuotaExceeded()) return null;
    const candidates: User[] = [];
    if (cleanSearch.includes('@')) {
      const byLower = await queryCollectionViaFirestoreRest(COLLECTIONS.USERS, 'email', cleanSearch, 5);
      byLower.forEach((d) => candidates.push(d as User));
      if (rawInput !== cleanSearch && !isFirestoreReadQuotaExceeded()) {
        const byRaw = await queryCollectionViaFirestoreRest(COLLECTIONS.USERS, 'email', rawInput, 5);
        byRaw.forEach((d) => candidates.push(d as User));
      }
    } else {
      const byId = await queryCollectionViaFirestoreRest(COLLECTIONS.USERS, 'id', rawInput, 5);
      byId.forEach((d) => candidates.push(d as User));
      if (!isFirestoreReadQuotaExceeded()) {
        const cleanAcc = rawInput.replace(/^#/, '').toUpperCase();
        const byAcc = await queryCollectionViaFirestoreRest(COLLECTIONS.USERS, 'linkedAccountNumber', cleanAcc, 5);
        byAcc.forEach((d) => candidates.push(d as User));
      }
    }
    if (candidates.length === 0) return null;
    return candidates.reduce((acc, item) => mergeUserPair(acc, item));
  };

  const task = (async (): Promise<User | null> => {
    if (isFirestoreTransportPaused()) {
      const restUser = await restFindUser().catch(() => null);
      directUserCache.set(cleanSearch, { ts: Date.now(), data: restUser });
      return restUser;
    }

    try {
      const sdkUser = await withReadTimeout(
        (async () => {
          const candidates: User[] = [];

          // 1. Check email_... doc ID
          if (cleanSearch.includes('@')) {
            const emailDoc = await getDoc(doc(db, COLLECTIONS.USERS, sanitizeEmailDocId(cleanSearch)));
            if (emailDoc.exists()) candidates.push(emailDoc.data() as User);
          }

          // 2. Check direct doc ID
          const directDoc = await getDoc(doc(db, COLLECTIONS.USERS, sanitizeDocId(rawInput)));
          if (directDoc.exists()) candidates.push(directDoc.data() as User);

          // 3. Query by email field (lowercase + raw casing if different)
          if (candidates.length === 0) {
            const q = query(collection(db, COLLECTIONS.USERS), where('email', '==', cleanSearch), limit(5));
            const snap = await getDocs(q);
            snap.forEach((d) => {
              const u = d.data() as User;
              if (!u.id) u.id = d.id;
              candidates.push(u);
            });
          }

          if (candidates.length === 0 && rawInput.includes('@') && rawInput !== cleanSearch) {
            const qRaw = query(collection(db, COLLECTIONS.USERS), where('email', '==', rawInput), limit(5));
            const snapRaw = await getDocs(qRaw);
            snapRaw.forEach((d) => {
              const u = d.data() as User;
              if (!u.id) u.id = d.id;
              candidates.push(u);
            });
          }

          // 4. Case-insensitive fallback scan across users ONLY if indexed lookup returned nothing
          if (candidates.length === 0) {
            const allUsersSnap = await getDocs(query(collection(db, COLLECTIONS.USERS), limit(150)));
            allUsersSnap.forEach((d) => {
              const u = d.data() as User;
              const uEmail = (u.email || '').trim().toLowerCase();
              const uAcc = (u.linkedAccountNumber || '').replace(/^#/, '').trim().toLowerCase();
              if (
                (cleanSearch.includes('@') && uEmail === cleanSearch) ||
                (!cleanSearch.includes('@') && uAcc && uAcc === cleanSearch.replace(/^#/, ''))
              ) {
                if (!u.id) u.id = d.id;
                candidates.push(u);
              }
            });
          }

          if (candidates.length === 0) return null;
          return candidates.reduce((acc, item) => mergeUserPair(acc, item));
        })(),
        5500
      );
      directUserCache.set(cleanSearch, { ts: Date.now(), data: sdkUser });
      return sdkUser;
    } catch (error) {
      handleTransportOrQuotaFailure(error, 'read');
      if (isPermissionDeniedError(error)) {
        try {
          handleFirestoreError(error, OperationType.GET, COLLECTIONS.USERS);
        } catch {}
      }
      if (!isReadQuotaOnlyExceeded()) {
        const restUser = await restFindUser().catch(() => null);
        directUserCache.set(cleanSearch, { ts: Date.now(), data: restUser });
        return restUser;
      }
      return null;
    }
  })();

  directUserInFlight.set(cleanSearch, task);
  try {
    return await task;
  } finally {
    directUserInFlight.delete(cleanSearch);
  }
}

/**
 * Pushes an Admin-issued (or reconciled) Consumer record, linked User activation,
 * and Account Issuance Notification to Cloud Firestore across all lookup keys
 * so every other device immediately receives the confirmed IDs & notification.
 */
export async function pushIssuedConsumerToFirestore(
  consumer: Consumer,
  notification?: ConsumerNotification,
  matchedUser?: Partial<User>,
  force: boolean = false,
  previousAccountNumber?: string
): Promise<void> {
  if (isFirestoreWriteQuotaExceeded()) return;
  if (!isRealIssuedAccountNumber(consumer.accountNumber)) return;

  const accNum = consumer.accountNumber.replace(/^#/, '').trim().toUpperCase();
  const meterNum =
    consumer.meterNumber && !consumer.meterNumber.toUpperCase().startsWith('PENDING')
      ? consumer.meterNumber.trim()
      : `MT-${accNum}`;
  const rfidTag =
    consumer.rfidTag && !consumer.rfidTag.toUpperCase().startsWith('PENDING')
      ? consumer.rfidTag.trim()
      : `RFID-${meterNum}`;
  const cleanEmail = (consumer.email || matchedUser?.email || '').trim().toLowerCase();
  const linkedUid = (consumer.linkedUserId || matchedUser?.id || '').trim();
  const cleanPhone = normalizePhone11(consumer.contactNumber);
  const cleanName = (consumer.name || matchedUser?.name || '').trim().toLowerCase();
  const cleanPrevAcc = (previousAccountNumber || '').replace(/^#/, '').trim().toUpperCase();

  const normalizedConsumer: Consumer = sanitizeForFirestore({
    ...consumer,
    accountNumber: accNum,
    meterNumber: meterNum,
    rfidTag,
    status:
      !consumer.status || isPendingConsumerStatus(consumer.status)
        ? 'active'
        : consumer.status,
    accountValidationStatus: 'validated',
    email: cleanEmail || consumer.email || '',
    linkedUserId: linkedUid || consumer.linkedUserId,
    isRegistered: true,
  });

  try {
    // 1. Write authoritative consumer record under Account Number, User ID, and Email doc IDs
    const consumerDocIds = new Set<string>([sanitizeDocId(accNum)]);
    if (linkedUid && !linkedUid.startsWith('email_')) {
      consumerDocIds.add(sanitizeDocId(linkedUid));
    }
    if (cleanEmail) {
      consumerDocIds.add(sanitizeEmailDocId(cleanEmail));
    }

    for (const cDocId of consumerDocIds) {
      if (force || !isPayloadAlreadySynced(COLLECTIONS.CONSUMERS, cDocId, normalizedConsumer)) {
        await withWriteTimeout(setDoc(doc(db, COLLECTIONS.CONSUMERS, cDocId), normalizedConsumer, { merge: true }));
        markPayloadSynced(COLLECTIONS.CONSUMERS, cDocId, normalizedConsumer);
      }
    }

    // 1b. Purge any stale pending or previousAccountNumber duplicate docs in Firestore `consumers`
    if (cleanPrevAcc && cleanPrevAcc !== accNum) {
      const prevDocId = sanitizeDocId(cleanPrevAcc);
      if (!consumerDocIds.has(prevDocId)) {
        syncedPayloadCache.delete(`${COLLECTIONS.CONSUMERS}/${prevDocId}`);
        await deleteDoc(doc(db, COLLECTIONS.CONSUMERS, prevDocId)).catch(() => {});
      }
    }

    const twinCleanupQueries = [];
    if (cleanEmail) {
      twinCleanupQueries.push(query(collection(db, COLLECTIONS.CONSUMERS), where('email', '==', cleanEmail), limit(15)));
    }
    if (linkedUid) {
      twinCleanupQueries.push(
        query(collection(db, COLLECTIONS.CONSUMERS), where('linkedUserId', '==', linkedUid), limit(15))
      );
    }

    for (const tq of twinCleanupQueries) {
      try {
        const snap = await getDocs(tq);
        for (const d of snap.docs) {
          if (consumerDocIds.has(d.id)) continue;
          const dData = d.data() as Consumer;
          const dAcc = (dData.accountNumber || '').trim().toUpperCase();
          const isStaleOrPending =
            !isRealIssuedAccountNumber(dAcc) ||
            isPendingConsumerStatus(dData.status) ||
            (cleanPrevAcc && dAcc === cleanPrevAcc) ||
            d.id.startsWith('user-') ||
            d.id.startsWith('email_');
          if (isStaleOrPending) {
            syncedPayloadCache.delete(`${COLLECTIONS.CONSUMERS}/${d.id}`);
            await deleteDoc(d.ref).catch(() => {});
          }
        }
      } catch {}
    }

    // When force === true (explicit Admin ID issuance or auto-heal), also purge any case-insensitive / phone / name pending twins
    if (force && (cleanEmail || cleanPhone || cleanName)) {
      try {
        const allConsSnap = await getDocs(query(collection(db, COLLECTIONS.CONSUMERS), limit(300)));
        for (const d of allConsSnap.docs) {
          if (consumerDocIds.has(d.id)) continue;
          const dData = d.data() as Consumer;
          const dAcc = (dData.accountNumber || '').trim().toUpperCase();
          const dIsPending = !isRealIssuedAccountNumber(dAcc) || isPendingConsumerStatus(dData.status);
          if (!dIsPending) continue;

          const dEmail = (dData.email || '').trim().toLowerCase();
          const dUid = (dData.linkedUserId || '').trim();
          const dPhone = normalizePhone11(dData.contactNumber);
          const dName = (dData.name || '').trim().toLowerCase();

          const sameApplicant =
            (cleanEmail && dEmail && cleanEmail === dEmail) ||
            (linkedUid && dUid && linkedUid === dUid) ||
            (cleanPhone && dPhone && cleanPhone === dPhone && (!cleanEmail || !dEmail || cleanEmail === dEmail)) ||
            (cleanName &&
              dName &&
              cleanName === dName &&
              (!cleanEmail || !dEmail || cleanEmail === dEmail) &&
              (!consumer.barangay || !dData.barangay || consumer.barangay.toLowerCase() === dData.barangay.toLowerCase()));

          if (sameApplicant) {
            if (dAcc === accNum) {
              await setDoc(d.ref, normalizedConsumer, { merge: true }).catch(() => {});
            } else {
              syncedPayloadCache.delete(`${COLLECTIONS.CONSUMERS}/${d.id}`);
              await deleteDoc(d.ref).catch(() => {});
            }
          }
        }
      } catch {}
    }

    // 2. Activate ALL matching User docs in Firestore (preserving password via merge: true)
    const userPatch: Record<string, unknown> = sanitizeForFirestore({
      ...(matchedUser?.id ? { id: matchedUser.id } : linkedUid ? { id: linkedUid } : {}),
      ...(cleanEmail ? { email: cleanEmail } : {}),
      name: consumer.name || matchedUser?.name || 'Consumer',
      role: 'consumer',
      status: 'active',
      linkedAccountNumber: accNum,
      ...(matchedUser?.password ? { password: matchedUser.password } : {}),
    });

    if (linkedUid && !linkedUid.startsWith('email_')) {
      const uidDoc = sanitizeDocId(linkedUid);
      if (force || !isPayloadAlreadySynced(COLLECTIONS.USERS, uidDoc, userPatch)) {
        await withWriteTimeout(setDoc(doc(db, COLLECTIONS.USERS, uidDoc), userPatch, { merge: true }));
        markPayloadSynced(COLLECTIONS.USERS, uidDoc, userPatch);
      }
    }
    if (cleanEmail) {
      const emailDoc = sanitizeEmailDocId(cleanEmail);
      if (force || !isPayloadAlreadySynced(COLLECTIONS.USERS, emailDoc, userPatch)) {
        await withWriteTimeout(setDoc(doc(db, COLLECTIONS.USERS, emailDoc), userPatch, { merge: true }));
        markPayloadSynced(COLLECTIONS.USERS, emailDoc, userPatch);
      }
      // Also update any additional user-* documents sharing this email so every device session gets activated
      if (force) {
        try {
          const uSnap = await getDocs(query(collection(db, COLLECTIONS.USERS), where('email', '==', cleanEmail), limit(10)));
          for (const ud of uSnap.docs) {
            const uData = ud.data() as User;
            if (uData.role === 'admin') continue;
            if (uData.linkedAccountNumber !== accNum || uData.status !== 'active') {
              await setDoc(
                ud.ref,
                sanitizeForFirestore({
                  status: 'active',
                  linkedAccountNumber: accNum,
                }),
                { merge: true }
              ).catch(() => {});
            }
          }
        } catch {}
      }
    }

    // 3. Ensure official Account Issuance Notification exists in Firestore (deterministic timestamp for payload dedupe)
    const deterministicNotifId = `notif-issued-${accNum.replace(/[^a-zA-Z0-9]/g, '')}`;
    const stableIssuedTimestamp = consumer.registrationDate
      ? `${consumer.registrationDate.split('T')[0]}T00:00:00.000Z`
      : '2026-01-01T00:00:00.000Z';
    const notifToSync: ConsumerNotification = sanitizeForFirestore(
      notification
        ? {
            ...notification,
            consumerEmail: notification.consumerEmail
              ? notification.consumerEmail.trim().toLowerCase()
              : cleanEmail || undefined,
          }
        : {
            id: deterministicNotifId,
            accountNumber: accNum,
            consumerId: consumer.id,
            userId: linkedUid || undefined,
            consumerEmail: cleanEmail || undefined,
            title: 'Official Account Number & Meter Issued!',
            message: `Your water service account has been officially activated by Tagoloan Water District Administration. Your permanent Account Number is #${accNum} and Meter Tag Number is #${meterNum}. Smart RFID Tag: ${rfidTag}. Your full dashboard and telemetry are now active.`,
            timestamp: stableIssuedTimestamp,
            type: 'account_issue',
            read: false,
          }
    );

    const nDocId = sanitizeDocId(notifToSync.id || deterministicNotifId);
    if (force || !isPayloadAlreadySynced(COLLECTIONS.NOTIFICATIONS, nDocId, notifToSync)) {
      await withWriteTimeout(setDoc(doc(db, COLLECTIONS.NOTIFICATIONS, nDocId), notifToSync, { merge: true }));
      markPayloadSynced(COLLECTIONS.NOTIFICATIONS, nDocId, notifToSync);
    }
  } catch (error: any) {
    handleTransportOrQuotaFailure(error, 'write');
    if (isPermissionDeniedError(error)) {
      try {
        handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.CONSUMERS}/${accNum}`);
      } catch {}
    }
  }
}

type ResolvedConsumerAccountPayload = {
  isIssued: boolean;
  user: User | null;
  consumer: Consumer | null;
  notifications: ConsumerNotification[];
};

const resolveAccountInFlight = new Map<string, Promise<ResolvedConsumerAccountPayload | null>>();
const resolveAccountCache = new Map<string, { ts: number; data: ResolvedConsumerAccountPayload | null }>();

/**
 * Resolves a Consumer's latest issued IDs, User profile, and Notifications directly
 * from Cloud Firestore so any phone, tablet, or secondary browser reflects Admin ID issuance immediately.
 */
export async function resolveConsumerAccountInFirestore(params: {
  email?: string;
  userId?: string;
  accountNumber?: string;
  name?: string;
  contactNumber?: string;
}): Promise<ResolvedConsumerAccountPayload | null> {
  const rawEmail = (params.email || '').trim();
  const cleanEmail = rawEmail.toLowerCase();
  const cleanUid = (params.userId || '').trim();
  const cleanAcc = isRealIssuedAccountNumber(params.accountNumber)
    ? params.accountNumber!.replace(/^#/, '').trim().toUpperCase()
    : '';
  const cleanName = (params.name || '').trim().toLowerCase();
  const cleanPhone = normalizePhone11(params.contactNumber);

  if (!cleanEmail && !cleanUid && !cleanAcc && !cleanName) return null;
  if (isFirestoreReadQuotaExceeded()) return null;

  const flightKey = `${cleanEmail}|${cleanUid}|${cleanAcc}`;
  const cached = resolveAccountCache.get(flightKey);
  const cacheTtlMs = cached?.data?.isIssued ? 120_000 : 45_000;
  if (cached && Date.now() - cached.ts < cacheTtlMs) {
    return cached.data;
  }
  const existing = resolveAccountInFlight.get(flightKey);
  if (existing) {
    return existing;
  }

  const restResolveAccount = async () => {
    if (isFirestoreReadQuotaExceeded()) return null;
    let resolvedUser: User | null = null;
    if (rawEmail) resolvedUser = await directFindUserInFirestore(rawEmail);
    else if (cleanUid) resolvedUser = await directFindUserInFirestore(cleanUid);
    else if (cleanAcc) resolvedUser = await directFindUserInFirestore(cleanAcc);
    if (isFirestoreReadQuotaExceeded()) return null;

    const effAcc =
      cleanAcc ||
      (resolvedUser && isRealIssuedAccountNumber(resolvedUser.linkedAccountNumber)
        ? resolvedUser.linkedAccountNumber!.trim().toUpperCase()
        : '');
    const effEmail = cleanEmail || (resolvedUser?.email || '').trim().toLowerCase();
    const effUid = cleanUid || (resolvedUser?.id || '').trim();

    const cands: Consumer[] = [];
    if (effAcc && !isFirestoreReadQuotaExceeded()) {
      const rAcc = await queryCollectionViaFirestoreRest(COLLECTIONS.CONSUMERS, 'accountNumber', effAcc, 5);
      rAcc.forEach((d) => cands.push(d as Consumer));
    }
    if (!cands.some(isIssuedActiveConsumer) && effEmail && !isFirestoreReadQuotaExceeded()) {
      const rEmail = await queryCollectionViaFirestoreRest(COLLECTIONS.CONSUMERS, 'email', effEmail, 5);
      rEmail.forEach((d) => cands.push(d as Consumer));
    }
    if (!cands.some(isIssuedActiveConsumer) && effUid && !isFirestoreReadQuotaExceeded()) {
      const rUid = await queryCollectionViaFirestoreRest(COLLECTIONS.CONSUMERS, 'linkedUserId', effUid, 5);
      rUid.forEach((d) => cands.push(d as Consumer));
    }
    if (isFirestoreReadQuotaExceeded()) return null;

    let resolvedConsumer: Consumer | null = null;
    if (cands.length > 0) {
      cands.sort((a, b) => (isIssuedActiveConsumer(b) ? 1 : 0) - (isIssuedActiveConsumer(a) ? 1 : 0));
      resolvedConsumer = cands.reduce((acc, item) => mergeConsumerPair(acc, item));
    }

    const isIssued = isIssuedActiveConsumer(resolvedConsumer);
    const finalAcc = isIssued && resolvedConsumer ? resolvedConsumer.accountNumber.trim().toUpperCase() : effAcc;

    const notifMap = new Map<string, ConsumerNotification>();
    const addRestNotifs = (rows: Record<string, any>[]) => {
      rows.forEach((n) => {
        if (n && n.title) {
          notifMap.set(n.id, n as ConsumerNotification);
        }
      });
    };
    if (finalAcc && !isFirestoreReadQuotaExceeded()) {
      addRestNotifs(await queryCollectionViaFirestoreRest(COLLECTIONS.NOTIFICATIONS, 'accountNumber', finalAcc, 30));
    }
    if (effEmail && !isFirestoreReadQuotaExceeded()) {
      addRestNotifs(await queryCollectionViaFirestoreRest(COLLECTIONS.NOTIFICATIONS, 'consumerEmail', effEmail, 30));
    }
    if (effUid && !isFirestoreReadQuotaExceeded()) {
      addRestNotifs(await queryCollectionViaFirestoreRest(COLLECTIONS.NOTIFICATIONS, 'userId', effUid, 30));
    }

    return {
      isIssued,
      user: resolvedUser,
      consumer: resolvedConsumer ? normalizeConsumerRecord(resolvedConsumer) : null,
      notifications: dedupeNotifications(Array.from(notifMap.values())),
    };
  };

  const task = (async (): Promise<ResolvedConsumerAccountPayload | null> => {
    if (isFirestoreReadQuotaExceeded()) {
      return null;
    }
    if (isFirestoreTransportPaused()) {
      const restRes = await restResolveAccount().catch(() => null);
      resolveAccountCache.set(flightKey, { ts: Date.now(), data: restRes });
      return restRes;
    }

  try {
    return await withReadTimeout(
      (async () => {
        // 1. Resolve User docs
        let resolvedUser: User | null = null;
        if (rawEmail) {
          resolvedUser = await directFindUserInFirestore(rawEmail);
        } else if (cleanUid) {
          resolvedUser = await directFindUserInFirestore(cleanUid);
        } else if (cleanAcc) {
          resolvedUser = await directFindUserInFirestore(cleanAcc);
        }

    const effectiveAcc =
      cleanAcc ||
      (resolvedUser && isRealIssuedAccountNumber(resolvedUser.linkedAccountNumber)
        ? resolvedUser.linkedAccountNumber!.trim().toUpperCase()
        : '');
    const effectiveEmail = cleanEmail || (resolvedUser?.email || '').trim().toLowerCase();
    const effectiveUid = cleanUid || (resolvedUser?.id || '').trim();

    // 2. Collect candidate Consumer docs from Firestore
    const candidates: Consumer[] = [];

    if (effectiveAcc) {
      const accDoc = await getDoc(doc(db, COLLECTIONS.CONSUMERS, sanitizeDocId(effectiveAcc)));
      if (accDoc.exists()) candidates.push(accDoc.data() as Consumer);
      const qAcc = query(collection(db, COLLECTIONS.CONSUMERS), where('accountNumber', '==', effectiveAcc), limit(3));
      const snapAcc = await getDocs(qAcc);
      snapAcc.forEach((d) => candidates.push(d.data() as Consumer));
    }

    if (!candidates.some(isIssuedActiveConsumer) && effectiveEmail) {
      const emailDoc = await getDoc(doc(db, COLLECTIONS.CONSUMERS, sanitizeEmailDocId(effectiveEmail)));
      if (emailDoc.exists()) candidates.push(emailDoc.data() as Consumer);
      const qEmail = query(collection(db, COLLECTIONS.CONSUMERS), where('email', '==', effectiveEmail), limit(5));
      const snapEmail = await getDocs(qEmail);
      snapEmail.forEach((d) => candidates.push(d.data() as Consumer));
      if (rawEmail && rawEmail !== effectiveEmail) {
        const qRawEmail = query(collection(db, COLLECTIONS.CONSUMERS), where('email', '==', rawEmail), limit(5));
        const snapRawEmail = await getDocs(qRawEmail);
        snapRawEmail.forEach((d) => candidates.push(d.data() as Consumer));
      }
    }

    if (!candidates.some(isIssuedActiveConsumer) && effectiveUid) {
      const uidDoc = await getDoc(doc(db, COLLECTIONS.CONSUMERS, sanitizeDocId(effectiveUid)));
      if (uidDoc.exists()) candidates.push(uidDoc.data() as Consumer);
      const qUid = query(collection(db, COLLECTIONS.CONSUMERS), where('linkedUserId', '==', effectiveUid), limit(5));
      const snapUid = await getDocs(qUid);
      snapUid.forEach((d) => candidates.push(d.data() as Consumer));
    }

    // Case-insensitive scan across consumers if no active issued candidate found yet (handles mixed-case emails & name/phone links)
    const foundIssuedAlready = candidates.some((c) => isIssuedActiveConsumer(c));
    if (!foundIssuedAlready && (effectiveEmail || cleanName || cleanPhone || effectiveUid)) {
      const allSnap = await getDocs(query(collection(db, COLLECTIONS.CONSUMERS), limit(300)));
      allSnap.forEach((d) => {
        const c = d.data() as Consumer;
        const cEmail = (c.email || '').trim().toLowerCase();
        const cPhone = normalizePhone11(c.contactNumber);
        const cName = (c.name || '').trim().toLowerCase();
        if (effectiveEmail && cEmail && effectiveEmail !== cEmail) return;
        if (effectiveUid && c.linkedUserId && effectiveUid !== c.linkedUserId) return;
        if (effectiveEmail && cEmail && cEmail === effectiveEmail) {
          candidates.push(c);
        } else if (effectiveUid && c.linkedUserId && c.linkedUserId === effectiveUid) {
          candidates.push(c);
        } else if (cleanPhone && cPhone && cleanPhone === cPhone) {
          candidates.push(c);
        } else if (cleanName && cName === cleanName && !effectiveEmail && !cEmail) {
          candidates.push(c);
        }
      });
    }

    // Also fetch any referenced issued account doc
    for (const cand of [...candidates]) {
      if (isRealIssuedAccountNumber(cand.accountNumber)) {
        const cAcc = cand.accountNumber.trim().toUpperCase();
        if (cAcc !== effectiveAcc) {
          const extraDoc = await getDoc(doc(db, COLLECTIONS.CONSUMERS, sanitizeDocId(cAcc)));
          if (extraDoc.exists()) candidates.push(extraDoc.data() as Consumer);
        }
      }
    }

    let resolvedConsumer: Consumer | null = null;
    if (candidates.length > 0) {
      candidates.sort((a, b) => (isIssuedActiveConsumer(b) ? 1 : 0) - (isIssuedActiveConsumer(a) ? 1 : 0));
      resolvedConsumer = candidates.reduce((acc, item) => mergeConsumerPair(acc, item));
    }

    // If user already had linkedAccountNumber in Firestore but consumer doc only existed as pending, upgrade it!
    if (resolvedConsumer && !isIssuedActiveConsumer(resolvedConsumer) && effectiveAcc) {
      resolvedConsumer = {
        ...resolvedConsumer,
        accountNumber: effectiveAcc,
        meterNumber:
          resolvedConsumer.meterNumber && !resolvedConsumer.meterNumber.toUpperCase().startsWith('PENDING')
            ? resolvedConsumer.meterNumber
            : `MT-${effectiveAcc}`,
        rfidTag:
          resolvedConsumer.rfidTag && !resolvedConsumer.rfidTag.toUpperCase().startsWith('PENDING')
            ? resolvedConsumer.rfidTag
            : `RFID-MT-${effectiveAcc}`,
        status: 'active',
      };
    }

    const isIssued = isIssuedActiveConsumer(resolvedConsumer);
    const finalAcc = isIssued && resolvedConsumer ? resolvedConsumer.accountNumber.trim().toUpperCase() : effectiveAcc;

    // Synthesize User profile if Consumer exists in Firestore `consumers` while `users` doc was missing
    if (!resolvedUser && resolvedConsumer && (effectiveEmail || resolvedConsumer.email || resolvedConsumer.linkedUserId)) {
      const pendingStatus: User['status'] =
        resolvedConsumer.status === 'pending_installation' || resolvedConsumer.status === 'installation_not_scheduled'
          ? resolvedConsumer.status
          : 'pending_approval';
      resolvedUser = {
        id: resolvedConsumer.linkedUserId || effectiveUid || `user-${Date.now()}`,
        email: (resolvedConsumer.email || effectiveEmail || '').trim().toLowerCase(),
        name: resolvedConsumer.name,
        role: 'consumer',
        status: isIssued ? 'active' : pendingStatus,
        linkedAccountNumber: isIssued ? finalAcc : undefined,
        registrationDate: resolvedConsumer.registrationDate,
      };
    }

    // 3. Fetch Notifications for this consumer from Firestore
    const notifMap = new Map<string, ConsumerNotification>();
    const addNotifSnap = (snap: Awaited<ReturnType<typeof getDocs>>) => {
      snap.forEach((d) => {
        const n = d.data() as ConsumerNotification;
        if (n && n.title) {
          notifMap.set(n.id || d.id, { ...n, id: n.id || d.id });
        }
      });
    };

    if (finalAcc) {
      addNotifSnap(
        await getDocs(query(collection(db, COLLECTIONS.NOTIFICATIONS), where('accountNumber', '==', finalAcc), limit(30)))
      );
    }
    if (effectiveEmail) {
      addNotifSnap(
        await getDocs(
          query(collection(db, COLLECTIONS.NOTIFICATIONS), where('consumerEmail', '==', effectiveEmail), limit(30))
        )
      );
      if (rawEmail && rawEmail !== effectiveEmail) {
        addNotifSnap(
          await getDocs(
            query(collection(db, COLLECTIONS.NOTIFICATIONS), where('consumerEmail', '==', rawEmail), limit(30))
          )
        );
      }
    }
    const targetNotifUid = effectiveUid || resolvedConsumer?.linkedUserId || '';
    if (targetNotifUid) {
      addNotifSnap(
        await getDocs(query(collection(db, COLLECTIONS.NOTIFICATIONS), where('userId', '==', targetNotifUid), limit(30)))
      );
    }
    // Also include district-wide broadcast notifications (ONLY official announcements & tariff advisories)
    const broadcastSnap = await getDocs(
      query(collection(db, COLLECTIONS.NOTIFICATIONS), where('accountNumber', '==', 'ALL'), limit(20))
    );
    broadcastSnap.forEach((d) => {
      const n = d.data() as ConsumerNotification;
      if (!n || !n.title) return;
      const inferred = inferNotificationType(n);
      if (
        isPersonalNotificationType(inferred) ||
        isTransactionalPaymentOrReceiptItem(n as unknown as Record<string, unknown>)
      ) {
        return;
      }
      notifMap.set(n.id || d.id, { ...n, id: n.id || d.id, type: inferred });
    });

    const notifications = dedupeNotifications(Array.from(notifMap.values()));

    // 4. Synthesize issuance notification in-memory if missing (NEVER perform Firestore writes inside a read resolver!)
    if (isIssued && resolvedConsumer) {
      const hasIssuanceNotif = notifications.some(
        (n) =>
          n.type === 'account_issue' &&
          !(n.title || '').toLowerCase().includes('registration application submitted')
      );
      if (!hasIssuanceNotif) {
        const backfilled: ConsumerNotification = {
          id: `notif-issued-${finalAcc.replace(/[^a-zA-Z0-9]/g, '')}`,
          accountNumber: finalAcc,
          consumerId: resolvedConsumer.id,
          userId: targetNotifUid || undefined,
          consumerEmail: (effectiveEmail || resolvedConsumer.email || '').trim().toLowerCase() || undefined,
          title: 'Official Account Number & Meter Issued!',
          message: `Your water service account has been officially activated by Tagoloan Water District Administration. Your permanent Account Number is #${finalAcc} and Meter Tag Number is #${resolvedConsumer.meterNumber}. Smart RFID Tag: ${resolvedConsumer.rfidTag}. Your full dashboard and telemetry are now active.`,
          timestamp: resolvedConsumer.registrationDate
            ? `${resolvedConsumer.registrationDate.split('T')[0]}T00:00:00.000Z`
            : '2026-01-01T00:00:00.000Z',
          type: 'account_issue',
          read: false,
        };
        notifications.unshift(backfilled);
      }

      if (resolvedUser) {
        resolvedUser = {
          ...resolvedUser,
          linkedAccountNumber: finalAcc,
          status: 'active',
        };
      }
    }

        const out: ResolvedConsumerAccountPayload = {
          isIssued,
          user: resolvedUser,
          consumer: resolvedConsumer ? normalizeConsumerRecord(resolvedConsumer) : null,
          notifications,
        };
        resolveAccountCache.set(flightKey, { ts: Date.now(), data: out });
        return out;
      })(),
      6000
    );
  } catch (error) {
    handleTransportOrQuotaFailure(error, 'read');
    if (isPermissionDeniedError(error)) {
      try {
        handleFirestoreError(error, OperationType.GET, COLLECTIONS.CONSUMERS);
      } catch {}
    }
    if (!isReadQuotaOnlyExceeded()) {
      const restRes = await restResolveAccount().catch(() => null);
      resolveAccountCache.set(flightKey, { ts: Date.now(), data: restRes });
      return restRes;
    }
    return null;
  }
  })();

  resolveAccountInFlight.set(flightKey, task);
  try {
    return await task;
  } finally {
    resolveAccountInFlight.delete(flightKey);
  }
}

/**
 * Attaches targeted real-time Cloud Firestore push listeners for a specific logged-in Consumer
 * so that the instant Admin issues IDs on any other device/browser (including Vercel serverless),
 * this Consumer Portal receives sub-second push confirmation without waiting for polling or WebSockets.
 */
export function subscribeToConsumerIdentityInFirestore(
  params: {
    userId?: string;
    email?: string;
    accountNumber?: string;
    name?: string;
    contactNumber?: string;
  },
  onResolved: (data: {
    isIssued: boolean;
    user: User | null;
    consumer: Consumer | null;
    notifications: ConsumerNotification[];
  }) => void,
  onReadingsUpdated?: (readings: MeterReading[]) => void
): () => void {
  if (isFirestoreReadQuotaExceeded() || isFirestoreTransportPaused()) return () => {};

  const cleanEmail = (params.email || '').trim().toLowerCase();
  const cleanUid = (params.userId || '').trim();
  const cleanAcc = isRealIssuedAccountNumber(params.accountNumber)
    ? params.accountNumber!.replace(/^#/, '').trim().toUpperCase()
    : '';
  const unsubs: Unsubscribe[] = [];
  let resolveTimer: ReturnType<typeof setTimeout> | null = null;
  let tornDown = false;

  const teardownListeners = () => {
    if (tornDown) return;
    tornDown = true;
    if (resolveTimer) clearTimeout(resolveTimer);
    unsubs.forEach((u) => {
      try {
        u();
      } catch {}
    });
  };

  const safeSnapError = (err: any) => {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceeded(err, 'read');
      teardownListeners();
      return;
    }
    const msg = String(err?.message || err || '');
    if (
      msg.includes('ERR_BLOCKED_BY_CLIENT') ||
      msg.includes('unavailable') ||
      (err as any)?.code === 'unavailable' ||
      (err as any)?.code === 'failed-precondition'
    ) {
      markFirestoreTransportPaused(180_000);
      teardownListeners();
      try {
        disableNetwork(db).catch(() => {});
      } catch {}
    }
  };

  let lastTriggerMs = 0;
  const triggerResolve = () => {
    if (isFirestoreReadQuotaExceeded() || tornDown) return;
    if (resolveTimer) clearTimeout(resolveTimer);
    resolveTimer = setTimeout(() => {
      if (isFirestoreReadQuotaExceeded() || tornDown) return;
      const now = Date.now();
      if (now - lastTriggerMs < 30_000) return;
      lastTriggerMs = now;
      resolveConsumerAccountInFirestore(params)
        .then((res) => {
          if (res) onResolved(res);
        })
        .catch(() => {});
    }, 900);
  };

  try {
    if (cleanAcc) {
      // Account already issued: listen ONLY to its accountNumber readings and its direct consumer doc (avoid 9 parallel runQuery blasts)
      unsubs.push(
        onSnapshot(
          query(collection(db, COLLECTIONS.READINGS), where('accountNumber', '==', cleanAcc), limit(100)),
          (snap) => {
            if (!snap.empty) {
              const accReadings: MeterReading[] = [];
              snap.forEach((d) => {
                const r = d.data() as MeterReading;
                if (r && (r.id || d.id)) {
                  accReadings.push({ ...r, id: r.id || d.id });
                }
              });
              if (accReadings.length > 0 && onReadingsUpdated) {
                onReadingsUpdated(accReadings);
              }
            }
          },
          safeSnapError
        )
      );
      unsubs.push(
        onSnapshot(
          doc(db, COLLECTIONS.CONSUMERS, sanitizeDocId(cleanAcc)),
          (snap) => {
            if (snap.exists()) {
              const rawC = snap.data() as Consumer;
              const normC = normalizeConsumerRecord(rawC);
              onResolved({
                isIssued: isIssuedActiveConsumer(normC),
                user: null,
                consumer: normC,
                notifications: [],
              });
            }
          },
          safeSnapError
        )
      );
    } else {
      if (cleanUid && !cleanUid.startsWith('email_')) {
        unsubs.push(
          onSnapshot(
            doc(db, COLLECTIONS.USERS, sanitizeDocId(cleanUid)),
            (snap) => {
              if (snap.exists()) triggerResolve();
            },
            safeSnapError
          )
        );
        unsubs.push(
          onSnapshot(
            doc(db, COLLECTIONS.CONSUMERS, sanitizeDocId(cleanUid)),
            (snap) => {
              if (snap.exists()) triggerResolve();
            },
            safeSnapError
          )
        );
      }

      if (cleanEmail) {
        const emailDocId = sanitizeEmailDocId(cleanEmail);
        unsubs.push(
          onSnapshot(
            doc(db, COLLECTIONS.USERS, emailDocId),
            (snap) => {
              if (snap.exists()) triggerResolve();
            },
            safeSnapError
          )
        );
        unsubs.push(
          onSnapshot(
            doc(db, COLLECTIONS.CONSUMERS, emailDocId),
            (snap) => {
              if (snap.exists()) triggerResolve();
            },
            safeSnapError
          )
        );
      }
    }

    if (cleanEmail) {
      unsubs.push(
        onSnapshot(
          query(collection(db, COLLECTIONS.INSTALLATIONS), where('consumerEmail', '==', cleanEmail), limit(10)),
          (snap) => {
            if (!snap.empty) {
              try {
                const localRaw = localStorage.getItem(KEYS.INSTALLATIONS);
                const localList: WaterMeterInstallationRequest[] = localRaw ? JSON.parse(localRaw) : [];
                const map = new Map<string, WaterMeterInstallationRequest>();
                localList.forEach((r) => {
                  if (r && r.id) map.set(r.id, r);
                });
                snap.forEach((d) => {
                  const cr = d.data() as WaterMeterInstallationRequest;
                  if (cr && (cr.id || d.id)) {
                    const k = cr.id || d.id;
                    const prev = map.get(k);
                    map.set(k, prev ? { ...prev, ...cr, id: k } : { ...cr, id: k });
                  }
                });
                const sortedInst = Array.from(map.values()).sort(compareInstallationsCanonical);
                const nextJson = JSON.stringify(sortedInst);
                if (localRaw !== nextJson) {
                  localStorage.setItem(KEYS.INSTALLATIONS, nextJson);
                  triggerLocalUpdateEvent(KEYS.INSTALLATIONS);
                }
              } catch {}
              triggerResolve();
            }
          },
          safeSnapError
        )
      );
    }
  } catch {}

  return () => {
    if (resolveTimer) clearTimeout(resolveTimer);
    unsubs.forEach((u) => {
      try {
        u();
      } catch {}
    });
  };
}

function decodeFirestoreRestValue(v: any): any {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue?.values || []).map(decodeFirestoreRestValue);
  if ('mapValue' in v) {
    const out: Record<string, any> = {};
    const fields = v.mapValue?.fields || {};
    for (const [k, val] of Object.entries(fields)) {
      out[k] = decodeFirestoreRestValue(val);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreRestDocument(docObj: any): Record<string, any> | null {
  if (!docObj?.fields) return null;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(docObj.fields)) {
    const val = decodeFirestoreRestValue(v);
    if (val !== undefined) out[k] = val;
  }
  if (!out.id && typeof docObj.name === 'string') {
    out.id = docObj.name.split('/').pop();
  }
  return out;
}

function isReadQuotaOnlyExceeded(): boolean {
  const now = Date.now();
  if (now < memoryReadQuotaUntil) return true;
  if (typeof window !== 'undefined') {
    try {
      const storedUntil = Math.max(
        Number(sessionStorage.getItem(READ_QUOTA_SESSION_KEY) || '0'),
        Number(localStorage.getItem(READ_QUOTA_SESSION_KEY) || '0')
      );
      if (storedUntil > now) {
        memoryReadQuotaUntil = storedUntil;
        return true;
      }
    } catch {}
  }
  if (memoryReadQuotaUntil !== 0) {
    memoryReadQuotaUntil = 0;
    try {
      sessionStorage.removeItem(READ_QUOTA_SESSION_KEY);
      localStorage.removeItem(READ_QUOTA_SESSION_KEY);
    } catch {}
  }
  return false;
}

const restQueryInFlight = new Map<string, Promise<Record<string, any>[]>>();
const restResultCache = new Map<string, { ts: number; data: Record<string, any>[] }>();

async function runFirestoreRestStructuredQuery(
  cacheKey: string,
  structuredQuery: Record<string, any>,
  timeoutMs = 6000
): Promise<Record<string, any>[]> {
  if (isReadQuotaOnlyExceeded()) return [];

  const cached = restResultCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 30_000) {
    return cached.data;
  }

  const existing = restQueryInFlight.get(cacheKey);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<Record<string, any>[]> => {
    if (isReadQuotaOnlyExceeded() || isSessionQuotaCooldownActive()) return [];
    const controller = new AbortController();
    const abortOnQuota = () => {
      try {
        controller.abort();
      } catch {}
    };
    activeRestAbortCallbacks.add(abortOnQuota);
    const timeoutId = setTimeout(abortOnQuota, timeoutMs);

    try {
      const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
      const url = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${dbId}/documents:runQuery?key=${firebaseConfig.apiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ structuredQuery }),
        signal: controller.signal,
      });
      if (res.status === 429) {
        markFirestoreQuotaExceeded(
          { status: 429, code: 'resource-exhausted', message: 'Free daily read units exceeded (HTTP 429)' },
          'read'
        );
        return [];
      }
      if (!res.ok) return [];
      const rows = await res.json();
      if (!Array.isArray(rows)) return [];
      const docs: Record<string, any>[] = [];
      for (const row of rows) {
        const decoded = decodeFirestoreRestDocument(row?.document);
        if (decoded) docs.push(decoded);
      }
      restResultCache.set(cacheKey, { ts: Date.now(), data: docs });
      return docs;
    } catch {
      return [];
    } finally {
      clearTimeout(timeoutId);
      activeRestAbortCallbacks.delete(abortOnQuota);
    }
  })();

  restQueryInFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    restQueryInFlight.delete(cacheKey);
  }
}

async function queryCollectionViaFirestoreRest(
  collectionId: string,
  fieldPath: string,
  value: string,
  maxDocs = 100
): Promise<Record<string, any>[]> {
  return runFirestoreRestStructuredQuery(
    `q:${collectionId}:${fieldPath}:${value}:${maxDocs}`,
    {
      from: [{ collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath },
          op: 'EQUAL',
          value: { stringValue: value },
        },
      },
      limit: maxDocs,
    },
    5000
  );
}

const consumerReadingsInFlight = new Map<string, Promise<MeterReading[]>>();
const consumerReadingsCache = new Map<string, { ts: number; data: MeterReading[] }>();

/**
 * Fetches all readings belonging specifically to a single Consumer from Cloud Firestore,
 * using the Firestore Web SDK first and falling back cleanly to Firestore REST `:runQuery`
 * ONLY if WebChannel transport is blocked (never when daily read quota is exhausted).
 */
export async function fetchConsumerReadingsFromFirestore(params: {
  accountNumber?: string;
  meterNumber?: string;
}): Promise<MeterReading[]> {
  if (isReadQuotaOnlyExceeded()) return [];
  const cleanAcc = isRealIssuedAccountNumber(params.accountNumber)
    ? params.accountNumber!.replace(/^#/, '').trim().toUpperCase()
    : '';
  const cleanMeter =
    params.meterNumber && !params.meterNumber.toUpperCase().startsWith('PENDING')
      ? params.meterNumber.trim().toUpperCase()
      : '';
  if (!cleanAcc && !cleanMeter) return [];

  const key = `${cleanAcc}|${cleanMeter}`;
  const cached = consumerReadingsCache.get(key);
  if (cached && Date.now() - cached.ts < 20_000) {
    return cached.data;
  }
  const existing = consumerReadingsInFlight.get(key);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<MeterReading[]> => {
    const readingMap = new Map<string, MeterReading>();
    const addReading = (raw: any, docId?: string) => {
      if (!raw) return;
      const id = String(raw.id || docId || '').trim();
      if (!id) return;
      const odo = resolveReadingOdometer(raw);
      const normalized: MeterReading = normalizeReadingToOfficialBaseline({
        ...raw,
        id,
        previousReading: odo.previousReading,
        presentReading: odo.currentReading,
        currentReading: odo.currentReading,
        consumption: odo.consumption,
      });
      const prev = readingMap.get(id);
      readingMap.set(id, prev ? mergeReadingRecordCanonical(prev, normalized) : normalized);
    };

    let sdkSuccess = false;
    if (!isFirestoreReadQuotaExceeded() && !isFirestoreTransportPaused()) {
      try {
        await withReadTimeout(
          (async () => {
            if (cleanAcc) {
              const snapAcc = await getDocs(
                query(collection(db, COLLECTIONS.READINGS), where('accountNumber', '==', cleanAcc), limit(100))
              );
              snapAcc.forEach((d) => addReading(d.data(), d.id));
            }
            if (cleanMeter) {
              const snapMeter = await getDocs(
                query(collection(db, COLLECTIONS.READINGS), where('meterNumber', '==', cleanMeter), limit(100))
              );
              snapMeter.forEach((d) => addReading(d.data(), d.id));
            }
            sdkSuccess = true;
          })(),
          5500
        );
      } catch (error) {
        handleTransportOrQuotaFailure(error, 'read');
      }
    }

    // Fall back to direct HTTPS Firestore REST :runQuery ONLY if WebChannel transport failed (never when quota exceeded)
    if (!sdkSuccess && !isReadQuotaOnlyExceeded()) {
      if (cleanAcc && !isReadQuotaOnlyExceeded()) {
        const restAcc = await queryCollectionViaFirestoreRest(COLLECTIONS.READINGS, 'accountNumber', cleanAcc, 100);
        restAcc.forEach((docObj) => addReading(docObj));
      }
      if (cleanMeter && !isReadQuotaOnlyExceeded()) {
        const restMeter = await queryCollectionViaFirestoreRest(COLLECTIONS.READINGS, 'meterNumber', cleanMeter, 100);
        restMeter.forEach((docObj) => addReading(docObj));
      }
    }

    const out = Array.from(readingMap.values());
    consumerReadingsCache.set(key, { ts: Date.now(), data: out });
    return out;
  })();

  consumerReadingsInFlight.set(key, task);
  try {
    return await task;
  } finally {
    consumerReadingsInFlight.delete(key);
  }
}

/**
 * Fetches all documents from a collection via Firestore REST `:runQuery` without needing WebChannel.
 */
async function listCollectionViaFirestoreRest(collectionId: string, maxDocs = 500): Promise<Record<string, any>[]> {
  return runFirestoreRestStructuredQuery(
    `list:${collectionId}:${maxDocs}`,
    {
      from: [{ collectionId }],
      limit: maxDocs,
    },
    8000
  );
}

let announcementsInFlight: Promise<Announcement[]> | null = null;
let announcementsCache: { ts: number; data: Announcement[] } | null = null;

/**
 * Fetches active announcements from Cloud Firestore (SDK with HTTPS REST fallback ONLY on transport error).
 */
export async function fetchAnnouncementsFromFirestore(): Promise<Announcement[]> {
  if (isReadQuotaOnlyExceeded()) return [];
  if (announcementsCache && Date.now() - announcementsCache.ts < 60_000) {
    return announcementsCache.data;
  }
  if (announcementsInFlight) {
    return announcementsInFlight;
  }

  announcementsInFlight = (async (): Promise<Announcement[]> => {
    let docs: Announcement[] = [];
    let sdkSuccess = false;
    if (!isFirestoreReadQuotaExceeded() && !isFirestoreTransportPaused()) {
      try {
        const snap = await withReadTimeout(getDocs(query(collection(db, COLLECTIONS.ANNOUNCEMENTS), limit(100))), 5500);
        snap.forEach((d) => {
          const item = d.data() as Announcement;
          if (item) docs.push({ ...item, id: item.id || d.id });
        });
        sdkSuccess = true;
      } catch (error) {
        handleTransportOrQuotaFailure(error, 'read');
      }
    }
    if (!sdkSuccess && !isReadQuotaOnlyExceeded()) {
      const restDocs = await listCollectionViaFirestoreRest(COLLECTIONS.ANNOUNCEMENTS, 100);
      docs = restDocs as Announcement[];
    }
    const sorted = sanitizeAnnouncements(docs).sort(compareAnnouncementsCanonical);
    announcementsCache = { ts: Date.now(), data: sorted };
    return sorted;
  })();

  try {
    return await announcementsInFlight;
  } finally {
    announcementsInFlight = null;
  }
}

type AdminFallbackData = {
  consumers: Consumer[];
  readings: MeterReading[];
  readers: MeterReader[];
  meters: WaterMeter[];
  announcements: Announcement[];
  installations: WaterMeterInstallationRequest[];
  reports: ConsumerReport[];
};

let adminFallbackInFlight: Promise<AdminFallbackData> | null = null;
let adminFallbackCache: { ts: number; data: AdminFallbackData } | null = null;

/**
 * Sequential, abort-safe fallback hydration for AdminPortal across core Cloud Firestore collections
 * ONLY when WebChannel is paused or backend sync is unavailable (never fires parallel 429 storms).
 */
export async function fetchAdminCollectionsFallbackFromFirestore(): Promise<AdminFallbackData> {
  const emptyResult: AdminFallbackData = {
    consumers: [],
    readings: [],
    readers: [],
    meters: [],
    announcements: [],
    installations: [],
    reports: [],
  };
  if (isReadQuotaOnlyExceeded()) return emptyResult;
  if (adminFallbackCache && Date.now() - adminFallbackCache.ts < 120_000) {
    return adminFallbackCache.data;
  }
  if (adminFallbackInFlight) {
    return adminFallbackInFlight;
  }

  adminFallbackInFlight = (async (): Promise<AdminFallbackData> => {
    const consumersRaw = !isReadQuotaOnlyExceeded() ? await listCollectionViaFirestoreRest(COLLECTIONS.CONSUMERS, 500) : [];
    const readingsRaw = !isReadQuotaOnlyExceeded() ? await listCollectionViaFirestoreRest(COLLECTIONS.READINGS, 600) : [];
    const readersRaw = !isReadQuotaOnlyExceeded() ? await listCollectionViaFirestoreRest(COLLECTIONS.READERS, 100) : [];
    const metersRaw = !isReadQuotaOnlyExceeded() ? await listCollectionViaFirestoreRest(COLLECTIONS.METERS, 400) : [];
    const annsRaw = !isReadQuotaOnlyExceeded() ? await listCollectionViaFirestoreRest(COLLECTIONS.ANNOUNCEMENTS, 100) : [];
    const instRaw = !isReadQuotaOnlyExceeded() ? await listCollectionViaFirestoreRest(COLLECTIONS.INSTALLATIONS, 200) : [];
    const reportsRaw = !isReadQuotaOnlyExceeded() ? await listCollectionViaFirestoreRest(COLLECTIONS.REPORTS, 200) : [];

    const deletedReads = getDeletedReadingIds();
    const deletedMeters = getDeletedMeterNumbers();

    const out: AdminFallbackData = {
      consumers: (consumersRaw as Consumer[]).filter((c) => !isAccountTerminated(c)).map(normalizeConsumerRecord),
      readings: (readingsRaw as MeterReading[]).filter((r) => r?.id && !deletedReads.has(String(r.id).trim())),
      readers: (readersRaw as MeterReader[]).filter((rd) => !isAccountTerminated(rd)),
      meters: (metersRaw as WaterMeter[]).filter(
        (m) => m?.meterNumber && !deletedMeters.has(String(m.meterNumber).trim().toUpperCase())
      ),
      announcements: sanitizeAnnouncements(annsRaw as Announcement[]),
      installations: instRaw as WaterMeterInstallationRequest[],
      reports: reportsRaw as ConsumerReport[],
    };
    if (!isReadQuotaOnlyExceeded()) {
      adminFallbackCache = { ts: Date.now(), data: out };
    }
    return out;
  })();

  try {
    return await adminFallbackInFlight;
  } finally {
    adminFallbackInFlight = null;
  }
}

let tariffInFlight: Promise<Record<string, any> | null> | null = null;
let tariffCache: { ts: number; data: Record<string, any> | null } | null = null;

/**
 * Fetches the active tariff configuration document (`settings/tariff_config`) from Cloud Firestore
 * (with HTTPS REST fallback ONLY if SDK transport failed) and caches briefly.
 */
export async function fetchTariffConfigFromFirestore(): Promise<Record<string, any> | null> {
  if (isReadQuotaOnlyExceeded() || isSessionQuotaCooldownActive()) return null;
  if (tariffCache && Date.now() - tariffCache.ts < 60_000) {
    return tariffCache.data;
  }
  if (tariffInFlight) {
    return tariffInFlight;
  }

  tariffInFlight = (async (): Promise<Record<string, any> | null> => {
    let cloudCfg: Record<string, any> | null = null;
    let sdkSuccess = false;
    if (!isFirestoreReadQuotaExceeded() && !isSessionQuotaCooldownActive() && !isFirestoreTransportPaused()) {
      try {
        const snap = await withReadTimeout(getDoc(doc(db, COLLECTIONS.SETTINGS, 'tariff_config')), 5500);
        if (snap.exists()) {
          cloudCfg = snap.data() as Record<string, any>;
        }
        sdkSuccess = true;
      } catch (error) {
        handleTransportOrQuotaFailure(error, 'read');
      }
    }

    if (!sdkSuccess && !cloudCfg && !isReadQuotaOnlyExceeded() && !isSessionQuotaCooldownActive()) {
      try {
        const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
        const url = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${dbId}/documents/${COLLECTIONS.SETTINGS}/tariff_config?key=${firebaseConfig.apiKey}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (res.status === 429) {
          markFirestoreQuotaExceeded(
            { status: 429, code: 'resource-exhausted', message: 'Free daily read units exceeded (HTTP 429)' },
            'read'
          );
          return null;
        }
        if (res.ok) {
          const docJson = await res.json();
          cloudCfg = decodeFirestoreRestDocument(docJson);
        }
      } catch {}
    }

    const valid =
      cloudCfg &&
      cloudCfg.baselineSchema === OFFICIAL_TARIFF_BASELINE_SCHEMA &&
      cloudCfg.residential &&
      cloudCfg.commercial
        ? sanitizeWaterTariffConfig(cloudCfg as any)
        : null;
    tariffCache = { ts: Date.now(), data: valid };
    return valid;
  })();

  try {
    return await tariffInFlight;
  } finally {
    tariffInFlight = null;
  }
}

/**
 * Checks if a Firestore collection has documents safely
 */
async function isCollectionEmpty(collectionName: string): Promise<boolean> {
  try {
    const q = query(collection(db, collectionName), limit(1));
    const snap = await getDocs(q);
    return snap.empty;
  } catch (err) {
    handleTransportOrQuotaFailure(err, 'read');
    return false;
  }
}

/**
 * Initializes Firestore with baseline district seed data if not yet seeded
 * (does NOT open global listeners at import time; listeners start only for authenticated Admin/Reader portals).
 */
export async function initializeFirestoreSeed(initialData: {
  users: User[];
  consumers: Consumer[];
  readers: MeterReader[];
  meters: WaterMeter[];
  readings: MeterReading[];
  routes: RouteAssignment[];
  announcements: Announcement[];
  barangays: Barangay[];
}) {
  if (isFirestoreWriteQuotaExceeded() || isFirestoreReadQuotaExceeded()) {
    return;
  }
  try {
    if (typeof window !== 'undefined' && localStorage.getItem(SEEDED_STORAGE_KEY) === '1') {
      return;
    }
  } catch {}

  try {
    setTimeout(async () => {
      if (isFirestoreWriteQuotaExceeded()) {
        return;
      }
      try {
        const usersEmpty = await isCollectionEmpty(COLLECTIONS.USERS);
        if (usersEmpty) {
          const batch = writeBatch(db);

          initialData.users.forEach((u) => {
            batch.set(doc(db, COLLECTIONS.USERS, sanitizeDocId(u.id)), sanitizeForFirestore(u));
          });
          initialData.consumers.forEach((c) => {
            const rawDocId =
              c.accountNumber ||
              c.linkedUserId ||
              (c.email ? sanitizeEmailDocId(c.email) : `consumer-${Date.now()}`);
            batch.set(doc(db, COLLECTIONS.CONSUMERS, sanitizeDocId(rawDocId)), sanitizeForFirestore(c));
          });
          initialData.meters.forEach((m) => {
            batch.set(doc(db, COLLECTIONS.METERS, sanitizeDocId(m.meterNumber)), sanitizeForFirestore(m));
          });
          initialData.readings.forEach((r) => {
            batch.set(doc(db, COLLECTIONS.READINGS, sanitizeDocId(r.id)), sanitizeForFirestore(r));
          });
          initialData.routes.forEach((rt) => {
            batch.set(doc(db, COLLECTIONS.ROUTES, sanitizeDocId(rt.id)), sanitizeForFirestore(rt));
          });
          initialData.announcements.forEach((a) => {
            batch.set(doc(db, COLLECTIONS.ANNOUNCEMENTS, sanitizeDocId(a.id)), sanitizeForFirestore(a));
          });
          initialData.barangays.forEach((b) => {
            batch.set(doc(db, COLLECTIONS.BARANGAYS, sanitizeDocId(b.id)), sanitizeForFirestore(b));
          });

          await withWriteTimeout(batch.commit());
        }
        try {
          localStorage.setItem(SEEDED_STORAGE_KEY, '1');
        } catch {}
      } catch (innerError: any) {
        handleTransportOrQuotaFailure(innerError, 'write');
      }
    }, 300);
  } catch (error: any) {
    handleTransportOrQuotaFailure(error, 'write');
  }
}

/**
 * Asynchronously sync an item to Firestore with payload deduplication
 */
export async function syncDocToFirestore<T extends object>(
  collectionName: string,
  docId: string,
  data: T,
  force: boolean = false
): Promise<void> {
  if (!docId || docId.trim() === '') return;
  if (isFirestoreWriteQuotaExceeded()) return;
  const cleanId = sanitizeDocId(docId);
  const cleanData = sanitizeForFirestore(data);
  if (!force && isPayloadAlreadySynced(collectionName, cleanId, cleanData)) return;

  try {
    await withWriteTimeout(setDoc(doc(db, collectionName, cleanId), cleanData, { merge: true }));
    markPayloadSynced(collectionName, cleanId, cleanData);
  } catch (error: any) {
    handleTransportOrQuotaFailure(error, 'write');
    if (isPermissionDeniedError(error)) {
      try {
        handleFirestoreError(error, OperationType.WRITE, `${collectionName}/${cleanId}`);
      } catch {}
    }
  }
}

/**
 * Asynchronously batch save changed documents to Firestore (marking cache ONLY after commit succeeds)
 */
export async function syncBatchToFirestore<T extends object>(
  collectionName: string,
  items: T[],
  idKey: string = 'id'
): Promise<void> {
  if (!items || items.length === 0) return;
  if (isFirestoreQuotaExceeded()) return;

  const staged: Array<{ cleanId: string; cleanItem: T }> = [];
  items.forEach((item) => {
    if (staged.length >= 400) return;
    const rec = item as Record<string, unknown>;
    const rawId = rec[idKey];
    const validRawId =
      (typeof rawId === 'string' && rawId.trim() !== '') || typeof rawId === 'number' ? String(rawId) : null;
    const validId = typeof rec.id === 'string' && rec.id.trim() !== '' ? rec.id : null;
    const validLinkedUser =
      typeof rec.linkedUserId === 'string' && rec.linkedUserId.trim() !== '' ? rec.linkedUserId : null;
    const validMeter =
      typeof rec.meterNumber === 'string' && rec.meterNumber.trim() !== '' ? rec.meterNumber : null;
    const validEmail =
      typeof rec.email === 'string' && rec.email.trim() !== '' ? sanitizeEmailDocId(rec.email) : null;
    const validAcc =
      typeof rec.accountNumber === 'string' && rec.accountNumber.trim() !== '' ? rec.accountNumber : null;

    const docId = validRawId || validId || validAcc || validLinkedUser || validMeter || validEmail;
    if (docId && String(docId).trim() !== '') {
      const cleanId = sanitizeDocId(String(docId));
      const cleanItem = sanitizeForFirestore(item);
      if (!isPayloadAlreadySynced(collectionName, cleanId, cleanItem)) {
        staged.push({ cleanId, cleanItem });
      }
    }
  });

  if (staged.length === 0) return;

  try {
    const batch = writeBatch(db);
    staged.forEach(({ cleanId, cleanItem }) => {
      batch.set(doc(db, collectionName, cleanId), cleanItem, { merge: true });
    });
    await withWriteTimeout(batch.commit());
    staged.forEach(({ cleanId, cleanItem }) => {
      markPayloadSynced(collectionName, cleanId, cleanItem);
    });
  } catch (error: any) {
    if (isQuotaError(error) || isTransportBlockedError(error)) {
      handleTransportOrQuotaFailure(error, 'write');
      return;
    }
    // Fallback: write changed items individually so one legacy invalid record never blocks new users/IDs
    for (const { cleanId, cleanItem } of staged) {
      if (isFirestoreWriteQuotaExceeded()) break;
      try {
        await withWriteTimeout(setDoc(doc(db, collectionName, cleanId), cleanItem, { merge: true }));
        markPayloadSynced(collectionName, cleanId, cleanItem);
      } catch (innerErr: any) {
        if (isQuotaError(innerErr) || isTransportBlockedError(innerErr)) {
          handleTransportOrQuotaFailure(innerErr, 'write');
          break;
        }
      }
    }
  }
}

/**
 * Asynchronously delete a document from Firestore
 */
export async function deleteDocFromFirestore(collectionName: string, docId: string): Promise<void> {
  if (!docId || docId.trim() === '') return;
  if (isFirestoreQuotaExceeded()) return;
  const cleanId = sanitizeDocId(docId);
  try {
    syncedPayloadCache.delete(`${collectionName}/${cleanId}`);
    await withWriteTimeout(deleteDoc(doc(db, collectionName, cleanId)));
  } catch (error: any) {
    handleTransportOrQuotaFailure(error, 'write');
    if (isPermissionDeniedError(error)) {
      try {
        handleFirestoreError(error, OperationType.DELETE, `${collectionName}/${cleanId}`);
      } catch {}
    }
  }
}

/**
 * Permanently and deeply erase an account across all Firestore collections and blacklist
 */
export async function eraseAccountFromFirestore(identifiers: {
  id?: string;
  accountNumber?: string;
  employeeId?: string;
  username?: string;
  email?: string;
  name?: string;
}): Promise<void> {
  const { id, accountNumber, employeeId, username, email, name } = identifiers;
  const hasUniqueKey = Boolean(id || accountNumber || employeeId || username || email);

  addTerminatedAccountKeys([id, accountNumber, employeeId, username, email]);

  if (isFirestoreQuotaExceeded()) return;

  const docIdsToPurgeFromUsers = new Set<string>();
  const docIdsToPurgeFromReaders = new Set<string>();
  const docIdsToPurgeFromConsumers = new Set<string>();

  if (id) {
    docIdsToPurgeFromUsers.add(sanitizeDocId(id));
    docIdsToPurgeFromReaders.add(sanitizeDocId(id));
    docIdsToPurgeFromConsumers.add(sanitizeDocId(id));
  }
  if (accountNumber) {
    const cleanAcc = accountNumber.replace(/^#/, '').trim().toUpperCase();
    docIdsToPurgeFromConsumers.add(sanitizeDocId(cleanAcc));
  }
  if (employeeId) {
    docIdsToPurgeFromUsers.add(sanitizeDocId(employeeId));
    docIdsToPurgeFromReaders.add(sanitizeDocId(employeeId));
  }
  if (username) {
    docIdsToPurgeFromUsers.add(sanitizeDocId(username));
    docIdsToPurgeFromReaders.add(sanitizeDocId(username));
  }
  if (email) {
    const cleanEmail = email.trim().toLowerCase();
    docIdsToPurgeFromUsers.add(sanitizeDocId(cleanEmail));
    docIdsToPurgeFromUsers.add(sanitizeEmailDocId(cleanEmail));
    docIdsToPurgeFromReaders.add(sanitizeDocId(cleanEmail));
    docIdsToPurgeFromConsumers.add(sanitizeDocId(cleanEmail));
    docIdsToPurgeFromConsumers.add(sanitizeEmailDocId(cleanEmail));
  }

  for (const docId of docIdsToPurgeFromUsers) {
    try {
      await deleteDoc(doc(db, COLLECTIONS.USERS, docId));
    } catch {}
  }
  for (const docId of docIdsToPurgeFromReaders) {
    try {
      await deleteDoc(doc(db, COLLECTIONS.READERS, docId));
    } catch {}
  }
  for (const docId of docIdsToPurgeFromConsumers) {
    try {
      await deleteDoc(doc(db, COLLECTIONS.CONSUMERS, docId));
    } catch {}
  }

  const userQueries = [];
  if (id) userQueries.push(query(collection(db, COLLECTIONS.USERS), where('id', '==', id)));
  if (employeeId) userQueries.push(query(collection(db, COLLECTIONS.USERS), where('employeeId', '==', employeeId)));
  if (email) userQueries.push(query(collection(db, COLLECTIONS.USERS), where('email', '==', email.toLowerCase())));
  if (username) userQueries.push(query(collection(db, COLLECTIONS.USERS), where('username', '==', username)));
  if (!hasUniqueKey && name) userQueries.push(query(collection(db, COLLECTIONS.USERS), where('name', '==', name)));

  for (const q of userQueries) {
    try {
      const snap = await getDocs(q);
      snap.forEach(async (d) => {
        try {
          await deleteDoc(d.ref);
        } catch {}
      });
    } catch {}
  }

  const readerQueries = [];
  if (id) readerQueries.push(query(collection(db, COLLECTIONS.READERS), where('id', '==', id)));
  if (employeeId) readerQueries.push(query(collection(db, COLLECTIONS.READERS), where('employeeId', '==', employeeId)));
  if (email) readerQueries.push(query(collection(db, COLLECTIONS.READERS), where('email', '==', email.toLowerCase())));
  if (username) readerQueries.push(query(collection(db, COLLECTIONS.READERS), where('username', '==', username)));
  if (!hasUniqueKey && name) readerQueries.push(query(collection(db, COLLECTIONS.READERS), where('name', '==', name)));

  for (const q of readerQueries) {
    try {
      const snap = await getDocs(q);
      snap.forEach(async (d) => {
        try {
          await deleteDoc(d.ref);
        } catch {}
      });
    } catch {}
  }

  const consumerQueries = [];
  if (accountNumber) consumerQueries.push(query(collection(db, COLLECTIONS.CONSUMERS), where('accountNumber', '==', accountNumber.replace(/^#/, '').trim().toUpperCase())));
  if (email) consumerQueries.push(query(collection(db, COLLECTIONS.CONSUMERS), where('email', '==', email.toLowerCase())));
  if (id) consumerQueries.push(query(collection(db, COLLECTIONS.CONSUMERS), where('linkedUserId', '==', id)));

  for (const q of consumerQueries) {
    try {
      const snap = await getDocs(q);
      snap.forEach(async (d) => {
        try {
          await deleteDoc(d.ref);
        } catch {}
      });
    } catch {}
  }

  try {
    const routesSnap = await getDocs(collection(db, COLLECTIONS.ROUTES));
    routesSnap.forEach(async (d) => {
      const rData = d.data() as RouteAssignment;
      if (
        (id && rData.assignedReaderId === id) ||
        (employeeId && rData.assignedReaderId === employeeId) ||
        (name && rData.assignedReaderName === name)
      ) {
        try {
          await setDoc(
            d.ref,
            {
              ...rData,
              assignedReaderId: '',
              assignedReaderName: '',
              status: 'pending',
            },
            { merge: true }
          );
        } catch {}
      }
    });
  } catch {}
}
