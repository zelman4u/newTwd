import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  initializeFirestore,
  getFirestore,
  doc,
  getDocFromServer,
  setLogLevel,
  disableNetwork,
  enableNetwork,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

// Silence internal Firestore WebChannel backoff spam when free-tier daily quota is exhausted
try {
  setLogLevel('silent');
} catch {}

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

const dbId = firebaseConfig.firestoreDatabaseId;

let firestoreInstance;
try {
  firestoreInstance = initializeFirestore(
    app,
    {
      experimentalAutoDetectLongPolling: true,
      ignoreUndefinedProperties: true,
    },
    dbId || undefined
  );
} catch {
  firestoreInstance = dbId ? getFirestore(app, dbId) : getFirestore(app);
}

try {
  setLogLevel('silent');
} catch {}

export const db = firestoreInstance;

export const QUOTA_STORAGE_KEY = 'twd_firestore_quota_v3';
export const WRITE_QUOTA_SESSION_KEY = 'twd_fs_write_quota_until_v5';
export const READ_QUOTA_SESSION_KEY = 'twd_fs_read_quota_until_v5';

let firestoreTransportBlockedUntil = 0;

export function isFirestoreTransportPaused(): boolean {
  return Date.now() < firestoreTransportBlockedUntil;
}

export function markFirestoreTransportPaused(durationMs = 90_000): void {
  firestoreTransportBlockedUntil = Math.max(firestoreTransportBlockedUntil, Date.now() + durationMs);
  disableNetwork(db).catch(() => {});
}

export function getNextPacificMidnightMs(nowMs: number = Date.now()): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(new Date(nowMs));
    const map = Object.fromEntries(parts.map((p) => [p.type, Number(p.value)]));
    const hour = Number.isFinite(map.hour) ? map.hour % 24 : 0;
    const minute = Number.isFinite(map.minute) ? map.minute : 0;
    const second = Number.isFinite(map.second) ? map.second : 0;
    const elapsedTodayMs = ((hour * 60 + minute) * 60 + second) * 1000;
    const msUntilMidnight = 24 * 60 * 60 * 1000 - elapsedTodayMs + 60_000;
    return nowMs + Math.max(5 * 60 * 1000, Math.min(24 * 60 * 60 * 1000 + 60_000, msUntilMidnight));
  } catch {
    return nowMs + 12 * 60 * 60 * 1000;
  }
}

export function isSessionQuotaCooldownActive(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const now = Date.now();
    const wUntil = Math.max(
      Number(sessionStorage.getItem(WRITE_QUOTA_SESSION_KEY) || '0'),
      Number(localStorage.getItem(WRITE_QUOTA_SESSION_KEY) || '0')
    );
    const rUntil = Math.max(
      Number(sessionStorage.getItem(READ_QUOTA_SESSION_KEY) || '0'),
      Number(localStorage.getItem(READ_QUOTA_SESSION_KEY) || '0')
    );
    return wUntil > now || rUntil > now;
  } catch {
    return false;
  }
}

// Purge legacy sticky quota locks (including v4 false-positive write-timeout locks) while respecting active v5 cooldowns
try {
  if (typeof window !== 'undefined') {
    const legacyQuotaKeys = [
      'twd_firestore_quota_exceeded',
      'twd_firestore_quota_exceeded_v1',
      'twd_firestore_quota_v2',
      'twd_fs_write_quota_until_v4',
      'twd_fs_read_quota_until_v4',
      QUOTA_STORAGE_KEY,
    ];
    legacyQuotaKeys.forEach((k) => {
      localStorage.removeItem(k);
      sessionStorage.removeItem(k);
    });
    if (isSessionQuotaCooldownActive()) {
      disableNetwork(db).catch(() => {});
    }
  }
} catch {}

export interface MinimalAuthUser {
  uid?: string | null;
  email?: string | null;
  emailVerified?: boolean | null;
  isAnonymous?: boolean | null;
  tenantId?: string | null;
  providerData?: Array<{ providerId?: string | null; email?: string | null }>;
}

// Portal login uses Tagoloan Water District's custom credential records rather than Firebase OAuth popups.
// Keeping auth lightweight avoids loading Firebase's hidden __/auth/iframe on custom domains.
export const auth: { currentUser: MinimalAuthUser | null } = {
  currentUser: null,
};

// Validate connection to Firestore server on initial application boot (bounded so ad-blockers never stall or spam Write/channel)
export async function validateFirestoreConnection(): Promise<boolean> {
  if (isSessionQuotaCooldownActive() || isFirestoreTransportPaused()) {
    await disableNetwork(db).catch(() => {});
    return false;
  }
  try {
    await enableNetwork(db).catch(() => {});
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        const err = new Error('Firestore connection probe timed out');
        (err as { code?: string }).code = 'unavailable';
        reject(err);
      }, 6500);
      getDocFromServer(doc(db, 'test', 'connection')).then(
        () => {
          clearTimeout(timer);
          resolve();
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        }
      );
    });
    firestoreTransportBlockedUntil = 0;
    return true;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error || '');
    const code = (error as { code?: string })?.code || '';
    if (code === 'permission-denied' || msg.includes('Missing or insufficient permissions')) {
      // Server responded (rules evaluated), so transport is reachable!
      firestoreTransportBlockedUntil = 0;
      return true;
    }
    if (
      code === 'resource-exhausted' ||
      msg.includes('Quota limit exceeded') ||
      msg.includes('Quota exceeded') ||
      msg.includes('resource-exhausted') ||
      msg.includes('RESOURCE_EXHAUSTED') ||
      msg.includes('429') ||
      msg.includes('Too Many Requests')
    ) {
      const until = String(getNextPacificMidnightMs());
      try {
        sessionStorage.setItem(READ_QUOTA_SESSION_KEY, until);
        localStorage.setItem(READ_QUOTA_SESSION_KEY, until);
      } catch {}
      await disableNetwork(db).catch(() => {});
      return false;
    }
    // Client is offline or an ad-blocker/firewall blocked firestore.googleapis.com (ERR_BLOCKED_BY_CLIENT)
    // Pause Firestore WebChannel transport cleanly so Write/channel terminate retries stop immediately.
    markFirestoreTransportPaused(90_000);
    return false;
  }
}

if (typeof window !== 'undefined') {
  validateFirestoreConnection().catch(() => {});
}

export default app;
