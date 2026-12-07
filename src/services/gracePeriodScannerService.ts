/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { mockDb } from '../mockDb';
import { apiClient, safeBackendFetch } from './apiClient';
import { pushIssuedConsumerToFirestore } from './firebaseDb';
import { sendRealtimeMessage } from './realtimeSocket';
import {
  isOfficialBillIssued,
  evaluateCanonicalAccountDelinquency,
  parseLocalDateEndOfDayMs,
  isConsumerExtensionActive,
  normalizeConsumerStatus,
} from '../utils/tariffCalculator';
import { Consumer, MeterReading, AuditLog } from '../types';

export interface GracePeriodEvaluation {
  isExceeded: boolean;
  maxDaysOverdue: number;
  unpaidCycles: number;
  totalOverdueAmount: number;
  oldestDueDate: string | null;
  unpaidBills: MeterReading[];
  overdueBills?: MeterReading[];
}

export interface AccountScanItem {
  accountNumber: string;
  name: string;
  barangay?: string;
  previousStatus: string;
  newStatus: string;
  maxDaysOverdue: number;
  unpaidCycles: number;
  totalOverdueAmount: number;
  actionTaken: 'updated_to_disconnection' | 'restored_to_active' | 'retained_disconnection' | 'retained_active' | 'skipped';
  reason: string;
}

export interface ScanSummary {
  timestamp: string;
  scannedCount: number;
  updatedToDisconnectionCount: number;
  restoredToActiveCount: number;
  activeDisconnectionCount: number;
  items: AccountScanItem[];
}

export interface ScannerStatus {
  isRunning: boolean;
  intervalMs: number;
  lastScanTimestamp: string | null;
  lastScanSummary: ScanSummary | null;
  totalScanCycles: number;
}

/**
 * Evaluates whether a consumer account has exceeded the 2-month (60 days) payment grace period.
 * 
 * Criteria (Standard Tagoloan Water District Policy):
 * 1. An unpaid verified bill has exceeded 60 days past its due date (2 months grace period)
 * 2. Or 2 or more consecutive monthly billing cycles remain unpaid with outstanding balance
 * 3. Or an explicit disconnection notice is already issued on delinquent bill
 */
export function evaluateAccountGracePeriod(
  consumer: Consumer,
  allReadings: MeterReading[]
): GracePeriodEvaluation {
  if (!consumer.accountNumber || consumer.accountNumber.toUpperCase().startsWith('PENDING')) {
    return {
      isExceeded: false,
      maxDaysOverdue: 0,
      unpaidCycles: 0,
      totalOverdueAmount: 0,
      oldestDueDate: null,
      unpaidBills: [],
      overdueBills: [],
    };
  }

  const summary = evaluateCanonicalAccountDelinquency(
    allReadings,
    consumer,
    consumer.consumerType || 'Residential'
  );

  return {
    isExceeded: summary.isGracePeriodNoticeEligible,
    maxDaysOverdue: summary.maxDaysOverdue,
    unpaidCycles: summary.overdueCycles,
    totalOverdueAmount: summary.outstandingBalance,
    oldestDueDate: summary.oldestDueDate,
    unpaidBills: summary.unpaidBills,
    overdueBills: summary.overdueBills,
  };
}

// Background scanner internal state
let scannerIntervalId: any = null;
let totalScanCycles = 0;
let lastScanTimestamp: string | null = null;
let lastScanSummary: ScanSummary | null = null;
const statusListeners = new Set<(status: ScannerStatus) => void>();

function notifyListeners() {
  const currentStatus: ScannerStatus = {
    isRunning: Boolean(scannerIntervalId),
    intervalMs: 60000,
    lastScanTimestamp,
    lastScanSummary,
    totalScanCycles
  };
  statusListeners.forEach(listener => {
    try {
      listener(currentStatus);
    } catch (e) {
      console.error('[GracePeriodScanner] Listener error:', e);
    }
  });
}

/**
 * Scans all consumer accounts and automatically updates delinquent accounts exceeding 
 * the 3-month grace period to 'Disconnection Notice' status.
 */
export function scanAndUpdateAccounts(options?: { forceAllConsumers?: boolean }): ScanSummary {
  const consumers = mockDb.getConsumers();
  const readings = mockDb.getReadings();
  const activeSession = mockDb.getCurrentUser();
  const isConsumerSessionOnly = Boolean(activeSession && activeSession.role === 'consumer' && !options?.forceAllConsumers);
  const now = new Date();
  const nowIso = now.toISOString();
  const timestamp = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  let hasConsumerChanges = false;
  let hasReadingChanges = false;
  const changedIssuedConsumers: Consumer[] = [];
  const items: AccountScanItem[] = [];
  let updatedToDisconnectionCount = 0;
  let restoredToActiveCount = 0;

  const updatedConsumers = consumers.map(consumer => {
    // In Consumer Portal sessions, only evaluate the signed-in consumer's own account
    if (isConsumerSessionOnly) {
      const sAcc = String(activeSession?.linkedAccountNumber || '').replace(/^#/, '').trim().toUpperCase();
      const cAcc = String(consumer.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
      const sameUser =
        (sAcc && cAcc && sAcc === cAcc) ||
        (activeSession?.id && consumer.linkedUserId === activeSession.id) ||
        (activeSession?.email && consumer.email && consumer.email.toLowerCase() === activeSession.email.toLowerCase());
      if (!sameUser) {
        return consumer;
      }
    }

    const normalizedPrevStatus = normalizeConsumerStatus(consumer.status, consumer.isDisconnected);

    // Skip accounts that are pending ID issuance or already blocked/archived manually
    if (
      !consumer.accountNumber ||
      consumer.accountNumber.toUpperCase().startsWith('PENDING') ||
      normalizedPrevStatus === 'pending_approval' ||
      normalizedPrevStatus === 'pending_installation' ||
      normalizedPrevStatus === 'installation_not_scheduled'
    ) {
      items.push({
        accountNumber: consumer.accountNumber || 'PENDING',
        name: consumer.name,
        barangay: consumer.barangay,
        previousStatus: consumer.status,
        newStatus: normalizedPrevStatus,
        maxDaysOverdue: 0,
        unpaidCycles: 0,
        totalOverdueAmount: 0,
        actionTaken: 'skipped',
        reason: 'Pending ID issuance'
      });
      if (normalizedPrevStatus !== consumer.status) {
        hasConsumerChanges = true;
        return { ...consumer, status: normalizedPrevStatus };
      }
      return consumer;
    }

    if (normalizedPrevStatus === 'archived' || normalizedPrevStatus === 'blocked') {
      items.push({
        accountNumber: consumer.accountNumber,
        name: consumer.name,
        barangay: consumer.barangay,
        previousStatus: consumer.status,
        newStatus: normalizedPrevStatus,
        maxDaysOverdue: 0,
        unpaidCycles: 0,
        totalOverdueAmount: 0,
        actionTaken: 'skipped',
        reason: `Account is manually ${normalizedPrevStatus}`
      });
      return consumer;
    }

    const evalResult = evaluateAccountGracePeriod(consumer, readings);
    const prevStatus = normalizedPrevStatus;

    // Check if account is already disconnected (check 6 months inactivity for Account Assumption)
    if (normalizedPrevStatus === 'disconnected') {
      const nowIso = new Date().toISOString();
      const effectiveDiscIso = consumer.disconnectedAt || consumer.statusUpdatedAt || nowIso;
      const parsedDiscMs = new Date(effectiveDiscIso).getTime();
      const discMs = Number.isNaN(parsedDiscMs) ? Date.now() : parsedDiscMs;
      const daysDisconnected = Math.max(0, Math.floor((Date.now() - discMs) / (1000 * 60 * 60 * 24)));
      const isAvailableForAssumption = daysDisconnected >= 180 || Boolean(consumer.isAvailableForAssumption);
      
      if (
        (isAvailableForAssumption && !consumer.isAvailableForAssumption) ||
        !consumer.disconnectedAt ||
        consumer.status !== 'disconnected' ||
        !consumer.isDisconnected
      ) {
        hasConsumerChanges = true;
      }

      items.push({
        accountNumber: consumer.accountNumber,
        name: consumer.name,
        barangay: consumer.barangay,
        previousStatus: 'disconnected',
        newStatus: 'disconnected',
        maxDaysOverdue: evalResult.maxDaysOverdue,
        unpaidCycles: evalResult.unpaidCycles,
        totalOverdueAmount: evalResult.totalOverdueAmount,
        actionTaken: 'skipped',
        reason: isAvailableForAssumption 
          ? `Disconnected for ${daysDisconnected} days — Available for Assumption (Account Transfer)`
          : `Disconnected for ${daysDisconnected} days (Inactive line)`
      });

      return {
        ...consumer,
        status: 'disconnected' as const,
        isDisconnected: true,
        disconnectedAt: consumer.disconnectedAt || effectiveDiscIso,
        isAvailableForAssumption: Boolean(isAvailableForAssumption),
        assumptionEligibleDate: consumer.assumptionEligibleDate || (isAvailableForAssumption ? nowIso : undefined),
        gracePeriodOverdueDays: evalResult.maxDaysOverdue,
        unpaidCyclesCount: evalResult.unpaidCycles
      };
    }

    if (evalResult.isExceeded) {
      const nowMs = Date.now();
      const hasApprovedExtension =
        consumer.extensionStatus === 'approved' && Boolean(consumer.extensionGrantedUntil);
      const extDeadlineMs = hasApprovedExtension
        ? parseLocalDateEndOfDayMs(consumer.extensionGrantedUntil)
        : 0;
      const isExtensionActive = isConsumerExtensionActive(consumer, nowMs);
      const isExtensionExpired = hasApprovedExtension && extDeadlineMs > 0 && extDeadlineMs < nowMs;

      // If consumer had an approved extension and STILL did not pay after extension expired -> DISCONNECT
      if (isExtensionExpired) {
        hasConsumerChanges = true;
        const discDate = new Date().toISOString();
        
        mockDb.addAuditLog(
          'system-background-service',
          'Automated Grace Period Scanner',
          'system',
          'ACCOUNT_DISCONNECTED_EXTENSION_EXPIRED',
          `Background Service: Account #${consumer.accountNumber} (${consumer.name}) failed to settle arrears after extension expired (${consumer.extensionGrantedUntil}). Status updated to Disconnected.`
        );

        items.push({
          accountNumber: consumer.accountNumber,
          name: consumer.name,
          barangay: consumer.barangay,
          previousStatus: prevStatus,
          newStatus: 'disconnected',
          maxDaysOverdue: evalResult.maxDaysOverdue,
          unpaidCycles: evalResult.unpaidCycles,
          totalOverdueAmount: evalResult.totalOverdueAmount,
          actionTaken: 'updated_to_disconnection',
          reason: `Extension expired on ${consumer.extensionGrantedUntil} without payment — Line Disconnected`
        });

        const disconnectedConsumer: Consumer = {
          ...consumer,
          status: 'disconnected' as const,
          statusUpdatedAt: nowIso,
          isDisconnected: true,
          disconnectedAt: discDate,
          extensionStatus: 'expired' as const,
          gracePeriodOverdueDays: evalResult.maxDaysOverdue,
          unpaidCyclesCount: evalResult.unpaidCycles,
          blockReason: `Water service disconnected on ${new Date().toLocaleDateString('en-US')}. Extension expired without full settlement.`
        };
        changedIssuedConsumers.push(disconnectedConsumer);
        return disconnectedConsumer;
      }

      if (isExtensionActive) {
        // Retained under active extension protection
        items.push({
          accountNumber: consumer.accountNumber,
          name: consumer.name,
          barangay: consumer.barangay,
          previousStatus: prevStatus,
          newStatus: prevStatus,
          maxDaysOverdue: evalResult.maxDaysOverdue,
          unpaidCycles: evalResult.unpaidCycles,
          totalOverdueAmount: evalResult.totalOverdueAmount,
          actionTaken: 'retained_disconnection',
          reason: `Extension active until ${consumer.extensionGrantedUntil} (${consumer.extensionDays || 'N/A'} days granted)`
        });

        return consumer;
      }

      const isCurrentlyNotice = normalizedPrevStatus === 'Disconnection Notice';
      if (!isCurrentlyNotice) {
        // AUTOMATICALLY UPDATE STATUS TO 'Disconnection Notice' (2 months unpaid)
        hasConsumerChanges = true;
        updatedToDisconnectionCount++;

        // Flag genuinely overdue unpaid readings as notice issued
        const billsToFlag = evalResult.overdueBills && evalResult.overdueBills.length > 0
          ? evalResult.overdueBills
          : evalResult.unpaidBills;
        billsToFlag.forEach(b => {
          if (!b.isDisconnectionNoticeIssued) {
            b.isDisconnectionNoticeIssued = true;
            b.disconnectionDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
            hasReadingChanges = true;
          }
        });

        // Issue automated consumer notification
        const existingNotifs = mockDb.getNotifications(consumer.accountNumber);
        const hasNoticeNotif = existingNotifs.some(n => 
          n.type === 'disconnection' || (n.title || '').includes('Disconnection Notice')
        );

        if (!hasNoticeNotif) {
          mockDb.addNotification({
            accountNumber: consumer.accountNumber,
            consumerId: consumer.id,
            userId: consumer.linkedUserId,
            consumerEmail: consumer.email,
            title: 'CRITICAL: Water Service Disconnection Notice Issued (2 Months Overdue)',
            message: `Official Notice from Tagoloan Water District: Account #${consumer.accountNumber} has exceeded the 2-month payment grace period (${evalResult.maxDaysOverdue} days overdue, ${evalResult.unpaidCycles} unpaid statements, ₱${evalResult.totalOverdueAmount.toFixed(2)} arrears). A physical curb-stop disconnection order is scheduled within 5 working days unless settled or extension requested.`,
            type: 'disconnection',
            billingPeriod: evalResult.unpaidBills[0]?.billingPeriod || 'Delinquent Arrears',
            remainingBalance: evalResult.totalOverdueAmount
          });
        }

        // Add official system audit log entry
        mockDb.addAuditLog(
          'system-background-service',
          'Automated Grace Period Scanner',
          'system',
          'AUTOMATED_DISCONNECTION_NOTICE_ISSUED',
          `Background Service: Automatically updated account #${consumer.accountNumber} (${consumer.name}) to 'Disconnection Notice' status. Exceeded 2-month payment grace period with ${evalResult.maxDaysOverdue} days overdue (${evalResult.unpaidCycles} cycles, ₱${evalResult.totalOverdueAmount.toFixed(2)} arrears).`
        );

        items.push({
          accountNumber: consumer.accountNumber,
          name: consumer.name,
          barangay: consumer.barangay,
          previousStatus: prevStatus,
          newStatus: 'Disconnection Notice',
          maxDaysOverdue: evalResult.maxDaysOverdue,
          unpaidCycles: evalResult.unpaidCycles,
          totalOverdueAmount: evalResult.totalOverdueAmount,
          actionTaken: 'updated_to_disconnection',
          reason: `Exceeded 2-month grace period (${evalResult.maxDaysOverdue}d overdue, ${evalResult.unpaidCycles} cycles)`
        });

        const updatedNoticeConsumer: Consumer = {
          ...consumer,
          status: 'Disconnection Notice' as const,
          statusUpdatedAt: nowIso,
          disconnectionNoticeDate: nowIso,
          outstandingBalance: evalResult.totalOverdueAmount,
          gracePeriodOverdueDays: evalResult.maxDaysOverdue,
          unpaidCyclesCount: evalResult.unpaidCycles,
          blockReason: `Exceeded 2-month payment grace period (${evalResult.maxDaysOverdue} days overdue, ${evalResult.unpaidCycles} unpaid cycles). Disconnection Notice issued.`
        };
        changedIssuedConsumers.push(updatedNoticeConsumer);
        return updatedNoticeConsumer;
      } else {
        // Retained in Disconnection Notice
        items.push({
          accountNumber: consumer.accountNumber,
          name: consumer.name,
          barangay: consumer.barangay,
          previousStatus: prevStatus,
          newStatus: 'Disconnection Notice',
          maxDaysOverdue: evalResult.maxDaysOverdue,
          unpaidCycles: evalResult.unpaidCycles,
          totalOverdueAmount: evalResult.totalOverdueAmount,
          actionTaken: 'retained_disconnection',
          reason: `Still exceeds 2-month grace period (${evalResult.maxDaysOverdue}d overdue)`
        });

        return {
          ...consumer,
          status: 'Disconnection Notice' as const,
          outstandingBalance: evalResult.totalOverdueAmount,
          gracePeriodOverdueDays: evalResult.maxDaysOverdue,
          unpaidCyclesCount: evalResult.unpaidCycles
        };
      }
    } else {
      // Account is within grace period
      if (normalizedPrevStatus === 'Disconnection Notice') {
        if (consumer.manualDisconnectionNotice) {
          items.push({
            accountNumber: consumer.accountNumber,
            name: consumer.name,
            barangay: consumer.barangay,
            previousStatus: prevStatus,
            newStatus: prevStatus,
            maxDaysOverdue: evalResult.maxDaysOverdue,
            unpaidCycles: evalResult.unpaidCycles,
            totalOverdueAmount: evalResult.totalOverdueAmount,
            actionTaken: 'retained_disconnection',
            reason: 'Manually placed under Disconnection Notice by Administration'
          });
          return consumer;
        }
        const normAcc = String(consumer.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
        const accountIssuedBills = readings.filter(r => {
          if (!r || !isOfficialBillIssued(r)) return false;
          const rAcc = String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
          return rAcc === normAcc;
        });
        const expectedUnpaidCycles = Number(consumer.unpaidCyclesCount || 0);
        const missingFullBillLedger =
          accountIssuedBills.length === 0 ||
          (expectedUnpaidCycles >= 2 && accountIssuedBills.length < expectedUnpaidCycles);
        const hasKnownZeroBalance = Number(consumer.outstandingBalance || 0) <= 0.5 && expectedUnpaidCycles === 0 && !consumer.disconnectionNoticeDate;
        if (missingFullBillLedger && !hasKnownZeroBalance) {
          // Retain Disconnection Notice until full billing ledger is hydrated
          items.push({
            accountNumber: consumer.accountNumber,
            name: consumer.name,
            barangay: consumer.barangay,
            previousStatus: prevStatus,
            newStatus: prevStatus,
            maxDaysOverdue: evalResult.maxDaysOverdue,
            unpaidCycles: evalResult.unpaidCycles || expectedUnpaidCycles,
            totalOverdueAmount: Number(consumer.outstandingBalance || 0),
            actionTaken: 'retained_disconnection',
            reason: 'Awaiting full bill ledger sync before re-evaluating notice'
          });
          return consumer;
        }

        // Arrears settled or within grace period! Restore account to 'active'
        hasConsumerChanges = true;
        restoredToActiveCount++;

        readings.forEach(r => {
          const rAcc = String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
          if (rAcc === normAcc && r.isDisconnectionNoticeIssued) {
            r.isDisconnectionNoticeIssued = false;
            hasReadingChanges = true;
          }
        });

        mockDb.addAuditLog(
          'system-background-service',
          'Automated Grace Period Scanner',
          'system',
          'DISCONNECTION_NOTICE_RESOLVED',
          `Background Service: Account #${consumer.accountNumber} (${consumer.name}) resolved delinquent arrears and was automatically restored from Disconnection Notice to Active status.`
        );

        items.push({
          accountNumber: consumer.accountNumber,
          name: consumer.name,
          barangay: consumer.barangay,
          previousStatus: prevStatus,
          newStatus: 'active',
          maxDaysOverdue: evalResult.maxDaysOverdue,
          unpaidCycles: evalResult.unpaidCycles,
          totalOverdueAmount: evalResult.totalOverdueAmount,
          actionTaken: 'restored_to_active',
          reason: 'Arrears settled, account restored within grace period'
        });

        const restoredConsumer: Consumer = {
          ...consumer,
          status: 'active' as const,
          statusUpdatedAt: nowIso,
          outstandingBalance: evalResult.totalOverdueAmount,
          blockReason: undefined,
          disconnectionNoticeDate: undefined,
          disconnectionCutoffDate: undefined,
          gracePeriodOverdueDays: 0,
          unpaidCyclesCount: 0
        };
        changedIssuedConsumers.push(restoredConsumer);
        return restoredConsumer;
      }

      items.push({
        accountNumber: consumer.accountNumber,
        name: consumer.name,
        barangay: consumer.barangay,
        previousStatus: prevStatus,
        newStatus: normalizedPrevStatus,
        maxDaysOverdue: evalResult.maxDaysOverdue,
        unpaidCycles: evalResult.unpaidCycles,
        totalOverdueAmount: evalResult.totalOverdueAmount,
        actionTaken: 'retained_active',
        reason: 'Within standard payment terms'
      });

      if (normalizedPrevStatus !== consumer.status) {
        hasConsumerChanges = true;
        return { ...consumer, status: normalizedPrevStatus };
      }

      return consumer;
    }
  });

  // Save changes if any status or readings changed
  if (hasConsumerChanges) {
    mockDb.saveConsumers(updatedConsumers);
    if (changedIssuedConsumers.length > 0) {
      apiClient.reconcileConsumers(changedIssuedConsumers).catch(() => {});
      changedIssuedConsumers.forEach((cc) => {
        pushIssuedConsumerToFirestore(cc, undefined, undefined, false).catch(() => {});
        sendRealtimeMessage('CONSUMER_UPDATED', {
          consumer: cc,
          accountNumber: cc.accountNumber,
          consumerEmail: cc.email,
          userId: cc.linkedUserId,
          status: cc.status,
        });
      });
    }
  }
  if (hasReadingChanges) {
    mockDb.saveReadings(readings);
  }

  // Trigger UI database update event if any modifications occurred
  if (hasConsumerChanges || hasReadingChanges) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('twd_database_updated', {
        detail: { key: 'grace_period_scan', timestamp: Date.now() }
      }));
    }
  }

  const activeDisconnectionCount = updatedConsumers.filter(
    (c) => normalizeConsumerStatus(c.status, c.isDisconnected) === 'Disconnection Notice'
  ).length;

  const summary: ScanSummary = {
    timestamp,
    scannedCount: consumers.length,
    updatedToDisconnectionCount,
    restoredToActiveCount,
    activeDisconnectionCount,
    items
  };

  lastScanTimestamp = timestamp;
  lastScanSummary = summary;
  totalScanCycles++;

  notifyListeners();
  return summary;
}

let initialScanTimeoutId: ReturnType<typeof setTimeout> | null = null;

/**
 * Starts the continuous background scanning service (defaults to 60 second intervals)
 */
export function startGracePeriodScanner(intervalMs = 60000): void {
  if (scannerIntervalId) {
    return; // Already running
  }

  // Defer initial scan off critical startup tick to prevent main-thread timer violations
  if (initialScanTimeoutId) clearTimeout(initialScanTimeoutId);
  initialScanTimeoutId = setTimeout(() => {
    initialScanTimeoutId = null;
    try {
      scanAndUpdateAccounts();
    } catch (err) {
      console.error('[GracePeriodScanner] Initial scan error:', err);
    }
  }, 5000);

  // Set periodic background interval
  scannerIntervalId = setInterval(() => {
    try {
      scanAndUpdateAccounts();
    } catch (err) {
      console.error('[GracePeriodScanner] Background interval scan error:', err);
    }
  }, intervalMs);

  notifyListeners();
}

/**
 * Stops the continuous background scanning service
 */
export function stopGracePeriodScanner(): void {
  if (initialScanTimeoutId) {
    clearTimeout(initialScanTimeoutId);
    initialScanTimeoutId = null;
  }
  if (scannerIntervalId) {
    clearInterval(scannerIntervalId);
    scannerIntervalId = null;
    notifyListeners();
  }
}

/**
 * Retrieves the current status of the background scanning service
 */
export function getScannerStatus(): ScannerStatus {
  return {
    isRunning: Boolean(scannerIntervalId),
    intervalMs: 60000,
    lastScanTimestamp,
    lastScanSummary,
    totalScanCycles
  };
}

/**
 * Subscribes a React component or listener to background scanner updates
 */
export function subscribeToScanner(listener: (status: ScannerStatus) => void): () => void {
  statusListeners.add(listener);
  // Send current status immediately
  listener(getScannerStatus());
  return () => {
    statusListeners.delete(listener);
  };
}

/**
 * Admin grants an extension for an account under Disconnection Notice
 */
export function grantAccountExtension(
  accountNumber: string,
  extensionDays: number,
  extensionReason: string,
  adminName: string
): { success: boolean; message: string; updatedConsumer?: Consumer } {
  const consumers = mockDb.getConsumers();
  const normTarget = String(accountNumber || '').replace(/^#/, '').trim().toUpperCase();
  const index = consumers.findIndex(
    c => String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === normTarget
  );
  if (index === -1) {
    return { success: false, message: `Account #${accountNumber} not found.` };
  }
  const consumer = consumers[index];
  const extensionDate = new Date(Date.now() + extensionDays * 24 * 60 * 60 * 1000);
  const extensionDateStr = extensionDate.toISOString().split('T')[0];

  const updated: Consumer = {
    ...consumer,
    extensionDays,
    extensionReason,
    extensionGrantedUntil: extensionDateStr,
    extensionStatus: 'approved',
    disconnectionCutoffDate: extensionDateStr,
    statusUpdatedAt: new Date().toISOString(),
    blockReason: `Extension granted for ${extensionDays} days until ${extensionDateStr}. Reason: ${extensionReason}`
  };

  consumers[index] = updated;
  mockDb.saveConsumers(consumers);
  pushIssuedConsumerToFirestore(updated, undefined, undefined, false).catch(() => {});

  const extNotif = mockDb.addNotification({
    accountNumber: consumer.accountNumber,
    consumerId: consumer.id,
    userId: consumer.linkedUserId,
    consumerEmail: consumer.email,
    title: `Extension Granted: Disconnection Cutoff Extended to ${extensionDateStr}`,
    message: `Your request for a ${extensionDays}-day extension on Account #${consumer.accountNumber} has been approved by Tagoloan Water District Administration. Your disconnection deadline is now deferred until ${extensionDateStr}. Please ensure payment is remitted on or before this date to prevent service disruption.`,
    type: 'disconnection',
    remainingBalance: consumer.outstandingBalance
  });

  safeBackendFetch('/api/consumers/reconcile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-portal': 'admin' },
    body: JSON.stringify({
      consumers: [updated],
      notifications: [extNotif],
    }),
  }).catch(() => {});

  sendRealtimeMessage('CONSUMER_UPDATED', {
    source: 'admin_extension_granted',
    consumer: updated,
    accountNumber: updated.accountNumber,
    consumerEmail: updated.email,
    userId: updated.linkedUserId,
    status: updated.status,
    extensionStatus: 'approved',
    extensionGrantedUntil: extensionDateStr,
    notification: extNotif,
  });
  sendRealtimeMessage('CONSUMER_NOTIFICATION_CREATED', {
    accountNumber: updated.accountNumber,
    consumerEmail: updated.email,
    userId: updated.linkedUserId,
    notification: extNotif,
  });

  mockDb.addAuditLog(
    'admin-operations',
    adminName,
    'admin',
    'DISCONNECTION_EXTENSION_GRANTED',
    `Granted ${extensionDays}-day extension for Account #${accountNumber} (${consumer.name}) until ${extensionDateStr}. Reason: ${extensionReason}`
  );

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('twd_database_updated', {
      detail: { key: 'extension_granted', accountNumber, timestamp: Date.now() }
    }));
  }

  return {
    success: true,
    message: `Extension of ${extensionDays} days granted until ${extensionDateStr}.`,
    updatedConsumer: updated
  };
}

/**
 * Consumer submits an extension request
 */
export function requestAccountExtension(
  accountNumber: string,
  extensionDays: number,
  extensionReason: string
): { success: boolean; message: string; updatedConsumer?: Consumer } {
  const consumers = mockDb.getConsumers();
  const normTarget = String(accountNumber || '').replace(/^#/, '').trim().toUpperCase();
  const index = consumers.findIndex(
    c => String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === normTarget
  );
  if (index === -1) {
    return { success: false, message: `Account #${accountNumber} not found.` };
  }
  const consumer = consumers[index];
  const proposedDate = new Date(Date.now() + extensionDays * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  const updated: Consumer = {
    ...consumer,
    extensionDays,
    extensionReason,
    extensionRequestedAt: new Date().toISOString(),
    extensionStatus: 'pending',
    extensionGrantedUntil: undefined,
    statusUpdatedAt: new Date().toISOString(),
  };

  consumers[index] = updated;
  mockDb.saveConsumers(consumers);
  apiClient.reconcileConsumers([updated]).catch(() => {});
  pushIssuedConsumerToFirestore(updated, undefined, undefined, false).catch(() => {});

  sendRealtimeMessage('CONSUMER_UPDATED', {
    source: 'consumer_extension_requested',
    consumer: updated,
    accountNumber: updated.accountNumber,
    consumerEmail: updated.email,
    userId: updated.linkedUserId,
    status: updated.status,
    extensionStatus: 'pending',
    extensionDays,
    message: `${consumer.name} (#${consumer.accountNumber}) requested a ${extensionDays}-day disconnection extension.`,
  });

  mockDb.addAuditLog(
    'consumer-portal',
    consumer.name,
    'consumer',
    'DISCONNECTION_EXTENSION_REQUESTED',
    `Consumer requested ${extensionDays}-day extension for Account #${accountNumber}. Reason: ${extensionReason}`
  );

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('twd_database_updated', {
      detail: { key: 'extension_requested', accountNumber, timestamp: Date.now() }
    }));
  }

  return {
    success: true,
    message: `Extension request submitted successfully for ${extensionDays} days until ${proposedDate}.`,
    updatedConsumer: updated
  };
}

/**
 * Physically disconnect an account (service suspended; account accessible in inactive state, ledger remains accountable)
 */
export function disconnectAccount(
  accountNumber: string,
  adminName: string,
  reason: string = 'Non-payment of delinquent water bill'
): { success: boolean; message: string; updatedConsumer?: Consumer } {
  const consumers = mockDb.getConsumers();
  const normTarget = String(accountNumber || '').replace(/^#/, '').trim().toUpperCase();
  const index = consumers.findIndex(
    c => String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === normTarget
  );
  if (index === -1) {
    return { success: false, message: `Account #${accountNumber} not found.` };
  }
  const consumer = consumers[index];
  const now = new Date().toISOString();

  const updated: Consumer = {
    ...consumer,
    status: 'disconnected',
    statusUpdatedAt: now,
    isDisconnected: true,
    disconnectedAt: now,
    disconnectionReason: reason,
    manualDisconnectionNotice: undefined,
    extensionStatus: 'expired',
    blockReason: `Water service physically disconnected on ${new Date().toLocaleDateString('en-US')}. ${reason}`
  };

  consumers[index] = updated;
  mockDb.saveConsumers(consumers);
  pushIssuedConsumerToFirestore(updated, undefined, undefined, false).catch(() => {});

  // Update water meter status to inactive
  const updatedMetersList: any[] = [];
  const meters = mockDb.getMeters().map(m => {
    const mAcc = String(m.linkedAccountNumber || '').replace(/^#/, '').trim().toUpperCase();
    const mNum = String(m.meterNumber || '').trim().toUpperCase();
    if ((normTarget && mAcc === normTarget) || (consumer.meterNumber && mNum === String(consumer.meterNumber).trim().toUpperCase())) {
      const nextM = {
        ...m,
        status: 'inactive' as const,
        statusUpdatedAt: now,
        remarks: `Disconnected due to unpaid balance on ${new Date().toLocaleDateString('en-US')}`
      };
      updatedMetersList.push(nextM);
      return nextM;
    }
    return m;
  });
  mockDb.saveMeters(meters);
  if (updatedMetersList.length > 0) {
    apiClient.reconcileMeters(updatedMetersList).catch(() => {});
    updatedMetersList.forEach(um => {
      apiClient.syncMeterStatus(um.meterNumber, {
        status: 'inactive',
        remarks: um.remarks,
        updatedBy: adminName,
        linkedAccountNumber: updated.accountNumber,
      }).catch(() => {});
    });
  }

  const discNotif = mockDb.addNotification({
    accountNumber: consumer.accountNumber,
    consumerId: consumer.id,
    userId: consumer.linkedUserId,
    consumerEmail: consumer.email,
    title: 'NOTICE: Water Service Connection Disconnected',
    message: `Official Notice: Water service connection for Account #${consumer.accountNumber} has been disconnected. All past billing statements and payments remain accountable to your account. To restore service, visit the Tagoloan Water District cashier to settle your balance and request reconnection.`,
    type: 'disconnection',
    remainingBalance: consumer.outstandingBalance
  });

  safeBackendFetch('/api/consumers/reconcile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-portal': 'admin' },
    body: JSON.stringify({
      consumers: [updated],
      notifications: [discNotif],
    }),
  }).catch(() => {});

  sendRealtimeMessage('CONSUMER_UPDATED', {
    source: 'admin_disconnected',
    consumer: updated,
    accountNumber: updated.accountNumber,
    consumerEmail: updated.email,
    userId: updated.linkedUserId,
    status: 'disconnected',
    notification: discNotif,
  });
  sendRealtimeMessage('CONSUMER_NOTIFICATION_CREATED', {
    accountNumber: updated.accountNumber,
    consumerEmail: updated.email,
    userId: updated.linkedUserId,
    notification: discNotif,
  });

  mockDb.addAuditLog(
    'admin-operations',
    adminName,
    'admin',
    'ACCOUNT_DISCONNECTED',
    `Physically disconnected Account #${accountNumber} (${consumer.name}). Reason: ${reason}. Ledger remains accountable.`
  );

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('twd_database_updated', {
      detail: { key: 'account_disconnected', accountNumber, timestamp: Date.now() }
    }));
  }

  return {
    success: true,
    message: `Account #${accountNumber} successfully set to Disconnected. Meter marked inactive.`,
    updatedConsumer: updated
  };
}

/**
 * Reconnect a disconnected account once settled
 */
export function reconnectAccount(
  accountNumber: string,
  adminName: string
): { success: boolean; message: string; updatedConsumer?: Consumer } {
  const consumers = mockDb.getConsumers();
  const normTarget = String(accountNumber || '').replace(/^#/, '').trim().toUpperCase();
  const index = consumers.findIndex(
    c => String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === normTarget
  );
  if (index === -1) {
    return { success: false, message: `Account #${accountNumber} not found.` };
  }
  const consumer = consumers[index];
  const now = new Date().toISOString();

  const updated: Consumer = {
    ...consumer,
    status: 'active',
    statusUpdatedAt: now,
    isDisconnected: false,
    disconnectedAt: undefined,
    disconnectionReason: undefined,
    manualDisconnectionNotice: undefined,
    blockReason: undefined,
    disconnectionNoticeDate: undefined,
    disconnectionCutoffDate: undefined,
    gracePeriodOverdueDays: 0,
    unpaidCyclesCount: 0,
    extensionGrantedUntil: undefined,
    extensionStatus: undefined,
  };

  consumers[index] = updated;
  mockDb.saveConsumers(consumers);
  pushIssuedConsumerToFirestore(updated, undefined, undefined, false).catch(() => {});

  // Update water meter status to active
  const updatedMetersList: any[] = [];
  const meters = mockDb.getMeters().map(m => {
    const mAcc = String(m.linkedAccountNumber || '').replace(/^#/, '').trim().toUpperCase();
    const mNum = String(m.meterNumber || '').trim().toUpperCase();
    if ((normTarget && mAcc === normTarget) || (consumer.meterNumber && mNum === String(consumer.meterNumber).trim().toUpperCase())) {
      const nextM = {
        ...m,
        status: 'active' as const,
        statusUpdatedAt: now,
        remarks: `Reconnected on ${new Date().toLocaleDateString('en-US')}`
      };
      updatedMetersList.push(nextM);
      return nextM;
    }
    return m;
  });
  mockDb.saveMeters(meters);
  if (updatedMetersList.length > 0) {
    apiClient.reconcileMeters(updatedMetersList).catch(() => {});
    updatedMetersList.forEach(um => {
      apiClient.syncMeterStatus(um.meterNumber, {
        status: 'active',
        remarks: um.remarks,
        updatedBy: adminName,
        linkedAccountNumber: updated.accountNumber,
      }).catch(() => {});
    });
  }

  const reconNotif = mockDb.addNotification({
    accountNumber: updated.accountNumber,
    consumerId: updated.id,
    userId: updated.linkedUserId,
    consumerEmail: updated.email,
    title: 'Water Service Reconnected — Account Active',
    message: `Your water service connection for Account #${updated.accountNumber} has been reconnected by Tagoloan Water District Administration. Your water line and meter are now active.`,
    type: 'disconnection',
    remainingBalance: updated.outstandingBalance
  });

  safeBackendFetch('/api/consumers/reconcile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-portal': 'admin' },
    body: JSON.stringify({
      consumers: [updated],
      notifications: [reconNotif],
    }),
  }).catch(() => {});

  sendRealtimeMessage('CONSUMER_UPDATED', {
    source: 'admin_reconnected',
    consumer: updated,
    accountNumber: updated.accountNumber,
    consumerEmail: updated.email,
    userId: updated.linkedUserId,
    status: 'active',
    notification: reconNotif,
  });
  sendRealtimeMessage('CONSUMER_NOTIFICATION_CREATED', {
    accountNumber: updated.accountNumber,
    consumerEmail: updated.email,
    userId: updated.linkedUserId,
    notification: reconNotif,
  });

  mockDb.addAuditLog(
    'admin-operations',
    adminName,
    'admin',
    'ACCOUNT_RECONNECTED',
    `Reconnected water service for Account #${accountNumber} (${consumer.name}). Status restored to Active.`
  );

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('twd_database_updated', {
      detail: { key: 'account_reconnected', accountNumber, timestamp: Date.now() }
    }));
  }

  return {
    success: true,
    message: `Account #${accountNumber} successfully reconnected to Active.`,
    updatedConsumer: updated
  };
}

/**
 * Allows a new applicant to assume an account that has been inactive/disconnected for 6+ months.
 * Changes consumer name, contact, and account details while preserving historical billing & payment accountability.
 */
export function assumeAccount(
  targetAccountNumber: string,
  newOwnerData: {
    name: string;
    contactNumber: string;
    email: string;
    address?: string;
    sitioZone?: string;
    newAccountNumber?: string;
    consumerType?: 'Residential' | 'Commercial';
  },
  adminName: string
): { success: boolean; message: string; updatedConsumer?: Consumer } {
  const consumers = mockDb.getConsumers();
  const normTarget = String(targetAccountNumber || '').replace(/^#/, '').trim().toUpperCase();
  const index = consumers.findIndex(
    c => String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === normTarget
  );
  if (index === -1) {
    return { success: false, message: `Account #${targetAccountNumber} not found.` };
  }
  const original = consumers[index];
  const oldOwnerName = original.name;
  const targetAcc = newOwnerData.newAccountNumber?.trim() || original.accountNumber;
  const now = new Date().toISOString();

  const updated: Consumer = {
    ...original,
    accountNumber: targetAcc,
    name: newOwnerData.name.trim(),
    contactNumber: newOwnerData.contactNumber.trim(),
    email: newOwnerData.email.trim(),
    address: newOwnerData.address?.trim() || original.address,
    sitioZone: newOwnerData.sitioZone?.trim() || original.sitioZone,
    consumerType: newOwnerData.consumerType || original.consumerType,
    status: 'active',
    statusUpdatedAt: now,
    profileUpdatedAt: now,
    isDisconnected: false,
    disconnectedAt: undefined,
    disconnectionReason: undefined,
    manualDisconnectionNotice: undefined,
    isAvailableForAssumption: false,
    previousAccountOwnerName: oldOwnerName,
    assumedByConsumerName: newOwnerData.name.trim(),
    assumedAt: now,
    blockReason: undefined,
    disconnectionNoticeDate: undefined,
    disconnectionCutoffDate: undefined,
    gracePeriodOverdueDays: 0,
    unpaidCyclesCount: 0,
    extensionGrantedUntil: undefined,
    extensionStatus: undefined,
    assumptionNotes: `Account assumed by ${newOwnerData.name.trim()} from ${oldOwnerName} approved by ${adminName} on ${new Date().toLocaleDateString('en-US')}. Previous bills remain accounted in historical records.`
  };

  consumers[index] = updated;
  mockDb.saveConsumers(consumers);
  apiClient.reconcileConsumers([updated]).catch(() => {});
  pushIssuedConsumerToFirestore(updated, undefined, undefined, false).catch(() => {});
  sendRealtimeMessage('CONSUMER_UPDATED', {
    source: 'admin_assumed',
    consumer: updated,
    accountNumber: updated.accountNumber,
    consumerEmail: updated.email,
    userId: updated.linkedUserId,
    status: 'active',
  });

  // If account number changed, update linked readings' accountNumber mapping
  const origNorm = String(original.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
  if (targetAcc !== original.accountNumber) {
    const movedReadings: MeterReading[] = [];
    const readings = mockDb.getReadings().map(r => {
      const rAcc = String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase();
      if (rAcc === origNorm) {
        const nextR = {
          ...r,
          accountNumber: targetAcc,
          notes: (r.notes ? `${r.notes} • ` : '') + `Transferred from Acc #${original.accountNumber} (Prev: ${oldOwnerName})`
        };
        movedReadings.push(nextR);
        return nextR;
      }
      return r;
    });
    mockDb.saveReadings(readings);
    if (movedReadings.length > 0) {
      apiClient.reconcileBillings({ readings: movedReadings, accountNumber: targetAcc }, { skipLogging: true }).catch(() => {});
    }
  }

  // Update meter linked account
  const updatedMetersList: any[] = [];
  const meters = mockDb.getMeters().map(m => {
    const mAcc = String(m.linkedAccountNumber || '').replace(/^#/, '').trim().toUpperCase();
    const mNum = String(m.meterNumber || '').trim().toUpperCase();
    if ((origNorm && mAcc === origNorm) || (original.meterNumber && mNum === String(original.meterNumber).trim().toUpperCase())) {
      const nextM = {
        ...m,
        linkedAccountNumber: targetAcc,
        status: 'active' as const,
        statusUpdatedAt: now,
        remarks: `Assumed by ${newOwnerData.name.trim()} on ${new Date().toLocaleDateString('en-US')}`
      };
      updatedMetersList.push(nextM);
      return nextM;
    }
    return m;
  });
  mockDb.saveMeters(meters);
  if (updatedMetersList.length > 0) {
    apiClient.reconcileMeters(updatedMetersList).catch(() => {});
  }

  mockDb.addAuditLog(
    'admin-operations',
    adminName,
    'admin',
    'ACCOUNT_ASSUMPTION_APPROVED',
    `Account #${original.accountNumber} (6-month inactive line) assumed by ${newOwnerData.name.trim()}. Previous registered owner: ${oldOwnerName}. Updated account #${targetAcc}. Historical payments remain accountable.`
  );

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('twd_database_updated', {
      detail: { key: 'account_assumed', accountNumber: targetAcc, timestamp: Date.now() }
    }));
  }

  return {
    success: true,
    message: `Account successfully assumed by ${newOwnerData.name}. Service restored to Active with updated account details.`,
    updatedConsumer: updated
  };
}
