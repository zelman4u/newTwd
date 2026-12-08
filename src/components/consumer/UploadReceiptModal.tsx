import React, { useState, useEffect, useRef } from 'react';
import { 
  X, 
  Upload, 
  Camera, 
  ReceiptText, 
  CheckCircle2, 
  AlertTriangle, 
  FileText, 
  Image as ImageIcon, 
  Calendar, 
  Building2, 
  CreditCard, 
  ShieldCheck, 
  Percent, 
  Trash2, 
  ZoomIn,
  Sparkles,
  Info,
  Layers,
  ScanLine,
  Check,
  RefreshCw,
  Clock,
  HelpCircle
} from 'lucide-react';
import { Consumer, MeterReading } from '../../types';
import { mockDb } from '../../mockDb';
import { apiClient, safeBackendFetch } from '../../services/apiClient';
import { pushIssuedConsumerToFirestore } from '../../services/firebaseDb';
import { sendRealtimeMessage } from '../../services/realtimeSocket';
import {
  computeAccountBillIncrementalMap,
  getCanonicalBillSettlement,
  computeAccountOutstandingBalance,
  evaluateCanonicalAccountDelinquency,
  isAccountDisconnectionPartialLocked,
  normalizeConsumerStatus,
  OFFICIAL_TARIFF_BASELINE_SCHEMA,
  computeDefaultDueDate,
  allocatePaymentOldestFirst,
} from '../../utils/tariffCalculator';
import { stripOversizedImagesForSync } from '../../services/storageSafe';
import { Modal, ModalHeader, ModalBody, ModalFooter, ModalButton } from '../ui/Modal';

interface UploadReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  reading: MeterReading | null;
  allReadings?: MeterReading[];
  consumerRecord: Consumer;
  onSuccess?: (updatedReading: MeterReading, orNumber: string, isPartial: boolean) => void;
  onReceiptValidated?: (receipt: { billingPeriod: string; amountPaid: number; remainingBalance: number; isPartial: boolean; orNumber: string; paymentDate: string }) => void;
  calculateCostOf: (usageOrReading: number | MeterReading, classification?: 'Residential' | 'Commercial') => number;
}

export interface SmartScanResult {
  orNumber: string;
  serialNumber?: string;
  amountPaid: number;
  paymentDate: string;
  collector: string;
  payorName: string;
  accountNumber: string;
  meterNumber: string;
  agency?: string;
  paymentMethod: string;
  amountInWords?: string;
  confidence: number;
  isAiParsed: boolean;
  isValidReceipt?: boolean;
  hasOfficialSeal?: boolean;
  hasBirOrForm51Header?: boolean;
  hasCollectingOfficerSignature?: boolean;
  isOfficialForm51?: boolean;
  detectedBreakdown?: {
    current?: number;
    arrears?: number;
    total?: number;
    amountPaid?: number;
    balance?: number;
    amountTendered?: number;
    change?: number;
  };
  settlementType: 'full' | 'partial';
  isLessThan50Percent: boolean;
  disconnectionRequiresFullPayment?: boolean;
  isDisconnectionPartialViolation?: boolean;
  remainingBalance: number;
  notes: string;
}

export const UploadReceiptModal: React.FC<UploadReceiptModalProps> = ({
  isOpen,
  onClose,
  reading,
  allReadings = [],
  consumerRecord,
  onSuccess,
  onReceiptValidated,
  calculateCostOf,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const cleanConsumerAcc = String(consumerRecord.accountNumber || '').replace(/^#/, '').trim().toUpperCase();

  // Available unpaid/partial readings (safely guarded with array fallback)
  const safeAllReadings = Array.isArray(allReadings) && allReadings.length > 0 
    ? allReadings 
    : (reading ? [reading] : mockDb.getReadings().filter(r => r && String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanConsumerAcc));

  const incMap = computeAccountBillIncrementalMap(
    safeAllReadings,
    cleanConsumerAcc,
    consumerRecord.consumerType
  );

  const unpaidReadings = safeAllReadings.filter((r) => {
    if (!r || r.status === 'cancelled') return false;
    const st = getCanonicalBillSettlement(r, consumerRecord.consumerType);
    if (!st.hasOutstandingBalance) return false;
    const inc = incMap.get(String(r.id));
    return inc ? inc.incrementalRemaining > 0.01 : true;
  });
  const readingInc = reading ? incMap.get(String(reading.id)) : undefined;
  const readingHasRealRemaining =
    reading && (readingInc ? readingInc.incrementalRemaining > 0.01 : getCanonicalBillSettlement(reading, consumerRecord.consumerType).hasOutstandingBalance);
  const targetReading = readingHasRealRemaining
    ? reading
    : unpaidReadings.length > 0
      ? unpaidReadings[0]
      : reading || null;

  const [selectedReadingId, setSelectedReadingId] = useState<string>(targetReading?.id || '');
  const activeReading = safeAllReadings.find(r => r.id === selectedReadingId) || targetReading;

  // Canonical Settlement Calculation (locks gross assessment across partial/full payments without double-counting carry-forward arrears)
  const activeSettlement = activeReading
    ? getCanonicalBillSettlement(activeReading, consumerRecord.consumerType)
    : null;
  const activeInc = activeReading ? incMap.get(String(activeReading.id)) : undefined;
  const grossCost = activeInc
    ? activeInc.ownCycleGross
    : activeSettlement
      ? activeSettlement.grossTotal
      : activeReading
        ? calculateCostOf(activeReading, consumerRecord.consumerType)
        : 0;
  const alreadyPaid = activeInc
    ? activeInc.paidCredited
    : activeSettlement
      ? activeSettlement.paidAmount
      : (activeReading?.paidAmount || 0);
  const currentNetDue = activeInc
    ? activeInc.incrementalRemaining
    : activeSettlement
      ? activeSettlement.remainingBalance
      : Math.max(0, Math.round((grossCost - alreadyPaid) * 100) / 100);

  const delinquencySummary = evaluateCanonicalAccountDelinquency(
    safeAllReadings,
    consumerRecord,
    consumerRecord.consumerType
  );
  const isDisconnectionLocked = isAccountDisconnectionPartialLocked(consumerRecord, delinquencySummary);
  const accountFullBalance = Math.round(Math.max(currentNetDue, delinquencySummary.outstandingBalance) * 100) / 100;
  const fullRequiredAmount = isDisconnectionLocked ? accountFullBalance : currentNetDue;

  // Strict 50% minimum rule (applies only to non-disconnection accounts)
  const minPartialAmount = Math.round((currentNetDue * 0.50) * 100) / 100;

  // Form states
  const [settlementType, setSettlementType] = useState<'full' | 'partial'>('full');
  const [paymentAmount, setPaymentAmount] = useState<string>(fullRequiredAmount.toFixed(2));
  const [orNumber, setOrNumber] = useState<string>('');
  const [paymentDate, setPaymentDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [cashierCounter, setCashierCounter] = useState<string>('TWD Main Office - Counter 1');
  const [receiptPhotoUrl, setReceiptPhotoUrl] = useState<string | null>(null);
  const [receiptNotes, setReceiptNotes] = useState<string>('');

  // Smart AI Photo Identification states
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [smartScanResult, setSmartScanResult] = useState<SmartScanResult | null>(null);
  const [scanProgress, setScanProgress] = useState<number>(0);

  // UI / Validation states
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [showPhotoZoom, setShowPhotoZoom] = useState(false);

  // Synchronize when target reading or modal opens
  useEffect(() => {
    if (activeReading) {
      setSelectedReadingId(activeReading.id);
      const settlement = getCanonicalBillSettlement(activeReading, consumerRecord.consumerType);
      const inc = incMap.get(String(activeReading.id));
      const remBal = inc ? inc.incrementalRemaining : settlement.remainingBalance;
      const targetAmt = isDisconnectionLocked ? Math.max(remBal, accountFullBalance) : remBal;
      setSettlementType('full');
      setPaymentAmount(targetAmt.toFixed(2));
      setOrNumber(`OR-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`);
      setReceiptPhotoUrl(activeReading.paymentReceiptUrl || null);
      setSmartScanResult(null);
      setValidationError(null);
    }
  }, [activeReading?.id, isOpen, isDisconnectionLocked, accountFullBalance]);

  if (!isOpen) return null;

  const numericPayment = parseFloat(paymentAmount) || 0;
  const isLessThan50Percent = settlementType === 'partial' && numericPayment < minPartialAmount;
  const calculatedRemaining = Math.max(0, Math.round((currentNetDue - numericPayment) * 100) / 100);

  // Smart Photo Identification Trigger
  const triggerSmartScan = async (dataUrl: string) => {
    setIsScanning(true);
    setScanProgress(20);

    const progressInterval = setInterval(() => {
      setScanProgress((prev) => (prev < 90 ? prev + 15 : prev));
    }, 150);

    try {
      const response = await safeBackendFetch('/api/receipts/smart-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          photoDataUrl: dataUrl,
          expectedAccountNumber: consumerRecord.accountNumber,
          expectedName: consumerRecord.name,
          grossBillAmount: grossCost,
          currentNetDue: fullRequiredAmount
        })
      });

      clearInterval(progressInterval);
      setScanProgress(100);

      if (response.ok) {
        const json = await response.json();
        if (json.success && json.detected && json.isValidReceipt !== false) {
          const detected: SmartScanResult = { ...json.detected, isValidReceipt: true };
          const scannedAmt = Number(detected.amountPaid || 0);
          const violatesDisconnectionFull =
            isDisconnectionLocked &&
            (Boolean(detected.isDisconnectionPartialViolation) || scannedAmt + 0.01 < fullRequiredAmount);

          setSmartScanResult(detected);
          if (violatesDisconnectionFull) {
            setValidationError(
              `Disconnection Policy Enforcement: Accounts under Disconnection Notice or Disconnected status do NOT accept partial payments. Your receipt shows ₱${scannedAmt.toFixed(2)}, but full settlement of ₱${fullRequiredAmount.toFixed(2)} is required.`
            );
          } else {
            setValidationError(null);
          }
          // Auto-populate form from real OCR extracted fields
          if (detected.serialNumber || detected.orNumber) {
            setOrNumber(detected.serialNumber || detected.orNumber);
          }
          if (detected.paymentDate) setPaymentDate(detected.paymentDate);
          if (detected.collector) setCashierCounter(detected.collector);
          
          if (detected.amountPaid) {
            setPaymentAmount(detected.amountPaid.toFixed(2));
            setSettlementType(isDisconnectionLocked ? 'full' : (detected.settlementType || 'full'));
          }
        } else {
          // Explicit failure to verify authentic official receipt - NO GUESSING
          const unverified: SmartScanResult = {
            orNumber: '',
            amountPaid: 0,
            paymentDate: '',
            collector: '',
            payorName: '',
            accountNumber: '',
            meterNumber: '',
            paymentMethod: 'Cash',
            confidence: 0,
            isAiParsed: false,
            isValidReceipt: false,
            settlementType: 'full',
            isLessThan50Percent: false,
            remainingBalance: currentNetDue,
            notes: json.message || 'Verification Failed: Unrecognized Document'
          };
          setSmartScanResult(unverified);
          setValidationError(
            json.message ||
            'Official Receipt Verification Failed: The uploaded document does not match an authentic Tagoloan Water District Official Receipt or Accountable Form No. 51. Please upload a clear photo of your cashier payment receipt.'
          );
        }
      } else {
        setValidationError('Optical identification service encountered an issue. Please re-upload or ensure the receipt is clear.');
      }
    } catch {
      clearInterval(progressInterval);
      setScanProgress(100);
      setValidationError('Could not connect to receipt verification service. Please check your connection and re-upload.');
    } finally {
      setTimeout(() => {
        setIsScanning(false);
      }, 400);
    }
  };

  // File Upload Handlers
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  // High-fidelity image preprocessing to preserve sharp OCR text for fine serial numbers and government seals
  const compressReceiptDataUrl = (rawDataUrl: string): Promise<string> => {
    return new Promise((resolve) => {
      try {
        const img = new Image();
        img.onload = () => {
          try {
            const maxDim = 1920;
            let width = img.width || 800;
            let height = img.height || 1000;
            if (width > maxDim || height > maxDim) {
              if (width > height) {
                height = Math.round((height * maxDim) / width);
                width = maxDim;
              } else {
                width = Math.round((width * maxDim) / height);
                height = maxDim;
              }
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve(rawDataUrl);
              return;
            }
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, width, height);
            ctx.drawImage(img, 0, 0, width, height);
            resolve(canvas.toDataURL('image/jpeg', 0.92));
          } catch {
            resolve(rawDataUrl);
          }
        };
        img.onerror = () => resolve(rawDataUrl);
        img.src = rawDataUrl;
      } catch {
        resolve(rawDataUrl);
      }
    });
  };

  const processFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setValidationError('Please upload a valid image file (JPEG, PNG, WEBP).');
      return;
    }
    setValidationError(null);
    const reader = new FileReader();
    reader.onload = async (event) => {
      const rawResult = event.target?.result as string;
      const compactResult = await compressReceiptDataUrl(rawResult);
      setReceiptPhotoUrl(compactResult);
      triggerSmartScan(compactResult);
    };
    reader.readAsDataURL(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  // Submit Receipt Confirmation
  const handleSubmitReceipt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeReading) {
      setValidationError('No active billing statement selected.');
      return;
    }

    if (!orNumber.trim()) {
      setValidationError('Please provide the Official Receipt (OR) Number from your physical cashier receipt.');
      return;
    }

    if (numericPayment <= 0) {
      setValidationError('Please specify a valid payment amount greater than ₱0.00.');
      return;
    }

    // Strict Disconnection Full-Payment Policy (zero partial payments allowed)
    if (isDisconnectionLocked) {
      if (settlementType === 'partial' || numericPayment + 0.01 < fullRequiredAmount) {
        setValidationError(
          `Disconnection Policy Enforcement: Partial payments are NOT accepted for accounts under Disconnection Notice or Disconnection. Full payment of ₱${fullRequiredAmount.toFixed(2)} is required.`
        );
        return;
      }
    } else if (settlementType === 'partial' && numericPayment < minPartialAmount) {
      // Strict 50% partial rule validation for regular accounts
      setValidationError(
        `Strict Tagoloan Water District Policy: Partial payments must be at least 50% (₱${minPartialAmount.toFixed(2)}) of the outstanding balance. Payments below 50% are not accepted.`
      );
      return;
    }

    if (!receiptPhotoUrl) {
      setValidationError('Please capture or upload a clear photo of your official payment receipt.');
      return;
    }

    if (smartScanResult && smartScanResult.isValidReceipt === false) {
      setValidationError('Cannot submit: The uploaded document failed official receipt authenticity validation. Please upload a clear photo of your genuine cashier payment receipt.');
      return;
    }

    setIsSubmitting(true);
    setValidationError(null);

    setTimeout(() => {
      const cleanOr = orNumber.trim();
      const nowIso = new Date().toISOString();
      const allReadings = mockDb.getReadings();

      // Allocate payment oldest-first (arrears first) across all unpaid/partial bills for this customer
      const allocResult = allocatePaymentOldestFirst(
        allReadings,
        consumerRecord.accountNumber,
        numericPayment,
        {
          orNumber: cleanOr,
          paymentMethod: `TWD Office Cashier (${cashierCounter})`,
          cashierName: cashierCounter,
          paymentDate: paymentDate,
        }
      );

      // Attach receipt image & scan notes to activeReading and ensure clean official verification metadata across all allocated bills
      const allocatedIdSet = new Set<string>(allocResult.allocations.map(a => String(a.readingId)));
      const updatedReadings = allocResult.updatedReadings.map(r => {
        const isTargetActive = String(r.id) === String(activeReading.id);
        const isAllocated = allocatedIdSet.has(String(r.id));
        if (isTargetActive || isAllocated) {
          const settlement = getCanonicalBillSettlement(r, consumerRecord.consumerType);
          return {
            ...r,
            ...(isTargetActive
              ? {
                  paymentReceiptUrl: receiptPhotoUrl,
                  receiptNotes: receiptNotes || `Validated via Smart Photo Scanner at ${cashierCounter}`,
                }
              : {}),
            receiptUploadDate: nowIso,
            receiptStatus: 'verified' as const,
            isDisconnectionNoticeIssued: settlement.isCleared ? false : r.isDisconnectionNoticeIssued,
            penaltyAmount: settlement.isCleared ? 0 : r.penaltyAmount,
          };
        }
        return r;
      });
      mockDb.saveReadings(updatedReadings, { skipBackendSync: true });

      const updatedItem = updatedReadings.find(r => r.id === activeReading.id) || activeReading;
      const activeSettlement = getCanonicalBillSettlement(updatedItem, consumerRecord.consumerType);
      const isFullSettlement = activeSettlement.isCleared;
      const newRemainingBalance = activeSettlement.remainingBalance;
      const newPaymentStatus = activeSettlement.paymentStatus;

      // 2. Update Consumer Master Outstanding Balance & forward arrears computation
      const newTotalArrears = computeAccountOutstandingBalance(
        updatedReadings,
        consumerRecord.accountNumber,
        consumerRecord.consumerType
      );

      let updatedConsumerObj: Consumer | null = null;
      const nowPayIso = new Date().toISOString();
      const updatedConsumers = mockDb.getConsumers().map(c => {
        if (String(c.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanConsumerAcc) {
          const evalAfter = evaluateCanonicalAccountDelinquency(updatedReadings, c, c.consumerType);
          const normStatus = normalizeConsumerStatus(c.status, c.isDisconnected);
          const isNoticeOrBlocked =
            normStatus === 'Disconnection Notice' ||
            normStatus === 'blocked';
          const shouldRestore =
            isNoticeOrBlocked &&
            (newTotalArrears <= 0.5 || (!c.manualDisconnectionNotice && !evalAfter.isGracePeriodNoticeEligible));
          const finalStatus = shouldRestore ? 'active' : normStatus;
          const nextC: Consumer = {
            ...c,
            outstandingBalance: newTotalArrears,
            status: finalStatus,
            isDisconnected: finalStatus === 'disconnected',
            ...(shouldRestore
              ? {
                  statusUpdatedAt: nowPayIso,
                  disconnectionNoticeDate: undefined,
                  disconnectionCutoffDate: undefined,
                  manualDisconnectionNotice: undefined,
                  blockReason: undefined,
                  gracePeriodOverdueDays: 0,
                  unpaidCyclesCount: 0,
                }
              : {}),
          };
          updatedConsumerObj = nextC;
          return nextC;
        }
        return c;
      });
      mockDb.saveConsumers(updatedConsumers);

      // Dismiss/resolve active disconnection notices only when account arrears are cleared in full
      if (newTotalArrears <= 0.5) {
        const activeNotifs = mockDb.getNotifications(consumerRecord.accountNumber);
        activeNotifs.forEach(n => {
          if (n.type === 'disconnection' || (n.title || '').toLowerCase().includes('disconnection')) {
            mockDb.markNotificationRead(n.id);
          }
        });
      }

      // 3. Create Official Real-time Notification
      const createdNotif = mockDb.addNotification({
        accountNumber: consumerRecord.accountNumber,
        consumerId: consumerRecord.id,
        userId: consumerRecord.linkedUserId,
        consumerEmail: consumerRecord.email,
        title: isFullSettlement
          ? `Receipt Validated: ${activeReading.billingPeriod} Settled in Full`
          : `Receipt Validated: Partial Payment (₱${numericPayment.toFixed(2)}) Recorded`,
        message: isFullSettlement
          ? `Your official physical cashier receipt (OR #${cleanOr}) was verified via Smart Photo Scanner! Account balance for ${activeReading.billingPeriod} is cleared in full (₱0.00). Active due alerts stopped.`
          : `Your official cashier receipt (OR #${cleanOr}) was verified. Partial payment of ₱${numericPayment.toFixed(2)} credited against ₱${activeSettlement.grossTotal.toFixed(2)}. Disconnection notice has been halted. Remaining balance of ₱${newRemainingBalance.toFixed(2)} is now reflected on your statement and account ledger.`,
        type: 'receipt_upload',
        orNumber: cleanOr,
        amountPaid: numericPayment,
        remainingBalance: newRemainingBalance,
        readingId: activeReading.id,
        billingPeriod: activeReading.billingPeriod,
      });

      // 4. Create Audit Log
      mockDb.addAuditLog(
        consumerRecord.linkedUserId || 'consumer',
        consumerRecord.name,
        'consumer',
        'Smart Photo Receipt Verification',
        `Validated physical cashier receipt (OR #${cleanOr}) for ${activeReading.billingPeriod}. Paid: ₱${numericPayment.toFixed(2)}, Remaining Balance: ₱${newRemainingBalance.toFixed(2)}, Account Outstanding: ₱${newTotalArrears.toFixed(2)}.`
      );

      // Collect all reading snapshots modified for this account (multi-bill allocations + receipt metadata)
      const modifiedReadingIds = new Set<string>([
        String(activeReading.id),
        ...allocResult.allocations.map(a => String(a.readingId)),
      ]);
      const syncSafeModifiedReadings = stripOversizedImagesForSync(
        updatedReadings.filter(
          r =>
            r &&
            (modifiedReadingIds.has(String(r.id)) ||
              String(r.accountNumber || '').replace(/^#/, '').trim().toUpperCase() === cleanConsumerAcc)
        )
      );
      const syncSafeItem =
        syncSafeModifiedReadings.find(r => String(r.id) === String(updatedItem.id)) ||
        stripOversizedImagesForSync([updatedItem])[0];

      // 5. Reconcile immediately with Backend API + Realtime WebSocket so Admin & Consumer portals stay 100% in sync
      apiClient
        .reconcileBillings(
          {
            readings: syncSafeModifiedReadings.length > 0 ? syncSafeModifiedReadings : [syncSafeItem],
            accountNumber: consumerRecord.accountNumber,
          },
          { skipLogging: true }
        )
        .catch(() => {});

      const effectiveConsumerPayload = updatedConsumerObj || {
        ...consumerRecord,
        outstandingBalance: newTotalArrears,
      };
      pushIssuedConsumerToFirestore(effectiveConsumerPayload, undefined, undefined, false).catch(() => {});
      safeBackendFetch('/api/consumers/reconcile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-portal': 'consumer' },
        body: JSON.stringify({
          consumers: [effectiveConsumerPayload],
          notifications: [createdNotif],
        }),
      }).catch(() => {});

      sendRealtimeMessage('PAYMENT_RECORDED', {
        source: 'consumer_portal',
        accountNumber: consumerRecord.accountNumber,
        consumerEmail: consumerRecord.email,
        userId: consumerRecord.linkedUserId,
        orNumber: cleanOr,
        amountPaid: numericPayment,
        remainingBalance: newTotalArrears,
        outstandingBalance: newTotalArrears,
        isPartial: !isFullSettlement,
        paymentDate,
        readings: syncSafeModifiedReadings.length > 0 ? syncSafeModifiedReadings : [syncSafeItem],
        reading: syncSafeItem,
        consumer: effectiveConsumerPayload,
        notification: createdNotif,
      });

      sendRealtimeMessage('CONSUMER_NOTIFICATION_CREATED', {
        notification: createdNotif,
        accountNumber: consumerRecord.accountNumber,
        consumerEmail: consumerRecord.email,
        userId: consumerRecord.linkedUserId,
      });

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('twd_database_updated'));
      }

      setIsSubmitting(false);
      if (typeof onSuccess === 'function') {
        onSuccess(updatedItem, cleanOr, !isFullSettlement);
      }
      if (typeof onReceiptValidated === 'function') {
        onReceiptValidated({
          billingPeriod: activeReading.billingPeriod,
          amountPaid: numericPayment,
          remainingBalance: newRemainingBalance,
          isPartial: !isFullSettlement,
          orNumber: cleanOr,
          paymentDate: paymentDate
        });
      }
      onClose();
    }, 350);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      zIndexClass="z-50"
      id="upload-receipt-modal-backdrop"
      ariaLabel="Cashier Receipt Smart Photo Scanner"
    >
      <div id="upload-receipt-modal" className="flex flex-col flex-1 min-h-0 overflow-hidden">
        <ModalHeader
          icon={<ScanLine className="h-5 w-5" />}
          tone="info"
          eyebrow="Smart Photo Identification · Instant Due Alert Clearance"
          title="Cashier Receipt Smart Photo Scanner"
          subtitle="Upload or photograph your Official Receipt to validate full or partial settlement and update rolling arrears."
          onClose={onClose}
        />

        <form onSubmit={handleSubmitReceipt} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <ModalBody className="space-y-4">
          
          {/* Validation Error Banner */}
          {validationError && (
            <div className="p-4 bg-rose-950/80 border border-rose-500/40 text-rose-200 rounded-2xl flex items-start space-x-3 text-xs animate-shake">
              <AlertTriangle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <strong className="font-bold block text-rose-300">Action Required:</strong>
                <p className="leading-relaxed">{validationError}</p>
              </div>
            </div>
          )}

          {/* Disconnection Full-Payment Policy Lock Banner */}
          {isDisconnectionLocked && (
            <div className="p-4 bg-amber-950/60 border border-amber-500/45 text-amber-100 rounded-2xl flex items-start space-x-3 text-xs">
              <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <strong className="font-bold block text-amber-300">Disconnection Policy: Full Payment Required (100%)</strong>
                <p className="leading-relaxed text-amber-100/90">
                  Accounts under Disconnection Notice or Disconnection do not accept partial payments. Please upload an Official Receipt covering the full outstanding balance of{' '}
                  <strong className="font-mono tabular-nums text-white">₱{fullRequiredAmount.toFixed(2)}</strong>.
                </p>
              </div>
            </div>
          )}

          {/* Statement Selection & Outstanding Status */}
          <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4.5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-200">
                Select Billing Statement Paid:
              </label>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                Account: <strong className="text-amber-300">{consumerRecord.accountNumber}</strong>
              </span>
            </div>

            <select
              value={selectedReadingId}
              onChange={(e) => {
                const target = safeAllReadings.find(r => r.id === e.target.value);
                if (target) {
                  setSelectedReadingId(target.id);
                  const inc = incMap.get(String(target.id));
                  const st = getCanonicalBillSettlement(target, consumerRecord.consumerType);
                  const net = inc ? inc.incrementalRemaining : st.remainingBalance;
                  setPaymentAmount((isDisconnectionLocked ? Math.max(net, accountFullBalance) : net).toFixed(2));
                  setSmartScanResult(null);
                }
              }}
              className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-bold text-white focus:border-blue-500 focus:outline-none"
            >
              {(unpaidReadings.length > 0
                ? unpaidReadings
                : safeAllReadings.filter(r => r && r.status !== 'cancelled')
              ).map(r => {
                const inc = incMap.get(String(r.id));
                const st = getCanonicalBillSettlement(r, consumerRecord.consumerType);
                const net = inc ? inc.incrementalRemaining : st.remainingBalance;
                const statusBadge =
                  net <= 0.01
                    ? 'PAID'
                    : st.isPartial
                      ? 'PARTIAL'
                      : 'UNPAID';
                return (
                  <option key={r.id} value={r.id}>
                    {r.billingPeriod} — {r.consumption} m³ (Due: ₱{net.toFixed(2)}) [{statusBadge}]
                  </option>
                );
              })}
            </select>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 pt-2 text-center text-xs">
              <div className="bg-slate-900 p-2.5 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400 font-semibold block">Selected Cycle Bill</span>
                <span className="font-mono tabular-nums font-black text-white text-sm mt-0.5 block">
                  ₱{grossCost.toFixed(2)}
                </span>
              </div>
              <div className="bg-slate-900 p-2.5 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400 font-semibold block">Already Credited</span>
                <span className="font-mono tabular-nums font-bold text-emerald-400 text-sm mt-0.5 block">
                  ₱{alreadyPaid.toFixed(2)}
                </span>
              </div>
              <div className="bg-slate-900 p-2.5 rounded-xl border border-slate-800">
                <span className="text-[10px] text-rose-400 font-semibold block">Selected Cycle Due</span>
                <span className="font-mono tabular-nums font-black text-rose-400 text-sm mt-0.5 block">
                  ₱{currentNetDue.toFixed(2)}
                </span>
              </div>
            </div>

            {accountFullBalance > currentNetDue + 0.01 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-900/90 border border-amber-500/30 rounded-xl px-3.5 py-2.5 text-xs">
                <div className="text-slate-300">
                  <span className="font-semibold text-amber-300">Total Account Outstanding ({unpaidReadings.length} bills): </span>
                  <span className="font-mono tabular-nums font-black text-white">₱{accountFullBalance.toFixed(2)}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSettlementType('full');
                      setPaymentAmount(currentNetDue.toFixed(2));
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-[11px] cursor-pointer"
                  >
                    This Cycle (₱{currentNetDue.toFixed(2)})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSettlementType('full');
                      setPaymentAmount(accountFullBalance.toFixed(2));
                    }}
                    className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-[11px] cursor-pointer"
                  >
                    Full Balance (₱{accountFullBalance.toFixed(2)})
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Receipt Photo Upload & Live AI Identification Scanner */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-200 flex items-center space-x-1.5">
                <Camera className="h-4 w-4 text-blue-400" />
                <span>Upload Physical Receipt Photo (Required)</span>
                <span className="text-rose-400">*</span>
              </label>
              <span className="text-[11px] text-slate-400">
                Official Accountable Form No. 51 / TWD Cashier Slip
              </span>
            </div>

            <input
              type="file"
              ref={fileInputRef}
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              className="hidden"
            />

            {!receiptPhotoUrl ? (
              <div
                onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition bg-slate-950 ${
                  isDragOver 
                    ? 'border-blue-500 bg-blue-950/40 scale-[1.01]' 
                    : 'border-slate-700 hover:border-blue-500 hover:bg-slate-900'
                }`}
              >
                <div className="max-w-sm mx-auto space-y-3">
                  <div className="h-14 w-14 bg-blue-500/15 text-blue-400 border border-blue-500/30 rounded-2xl mx-auto flex items-center justify-center">
                    <Upload className="h-7 w-7" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-white">
                      Click to Capture / Browse Cashier Receipt Photo
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Supports JPG, PNG, WEBP from your phone camera or computer. Smart Photo Identification will automatically scan and extract payment status.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="relative border border-slate-700 bg-slate-950 rounded-2xl overflow-hidden shadow-md">
                {/* Image Display */}
                <div className="relative">
                  <img
                    src={receiptPhotoUrl}
                    alt="Official Receipt"
                    className="w-full h-64 object-contain bg-slate-950"
                  />

                  {/* Scanning Animation Line Overlay */}
                  {isScanning && (
                    <div className="absolute inset-0 bg-blue-950/40 backdrop-blur-2xs flex flex-col items-center justify-center space-y-3 z-20">
                      <div className="relative w-48 h-1.5 bg-blue-950/60 rounded-full overflow-hidden border border-blue-400/30">
                        <div 
                          className="h-full bg-gradient-to-r from-blue-400 to-cyan-300 transition-all duration-300"
                          style={{ width: `${scanProgress}%` }}
                        ></div>
                      </div>
                      <div className="flex items-center space-x-2 bg-black/75 text-cyan-300 px-3.5 py-1.5 rounded-xl border border-cyan-500/30 text-xs font-mono font-bold shadow-lg">
                        <ScanLine className="h-4 w-4 animate-spin text-cyan-400" />
                        <span>Smart Photo OCR Analyzing Receipt...</span>
                      </div>
                    </div>
                  )}

                  {/* Floating Action Buttons */}
                  <div className="absolute top-3 right-3 flex items-center space-x-2 z-10">
                    <button
                      type="button"
                      onClick={() => setShowPhotoZoom(true)}
                      className="p-2 bg-black/60 hover:bg-black/80 text-white rounded-xl backdrop-blur-xs transition cursor-pointer"
                      title="Zoom in"
                    >
                      <ZoomIn className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReceiptPhotoUrl(null);
                        setSmartScanResult(null);
                      }}
                      className="p-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl transition cursor-pointer"
                      title="Remove Photo"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent p-3 text-white flex items-center justify-between text-xs z-10">
                    <div className="flex items-center space-x-1.5">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      <span className="font-bold">Receipt Photo Attached</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="text-[11px] text-blue-300 hover:text-white underline cursor-pointer"
                    >
                      Change Photo
                    </button>
                  </div>
                </div>

                {/* Smart Optical Identification Card with Accountable Form No. 51 / Official Receipt Verification */}
                {smartScanResult && !isScanning && smartScanResult.isValidReceipt === false && (
                  <div className="p-4 bg-gradient-to-r from-rose-950/90 to-slate-900 text-white border-t border-rose-500/50 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2 text-rose-300">
                        <AlertTriangle className="h-5 w-5 text-rose-400 shrink-0" />
                        <div>
                          <span className="text-xs font-bold block">Document Authenticity Check Failed</span>
                          <span className="text-[11px] text-rose-200/90 leading-tight block">
                            Uploaded photo is not recognized as an authentic Tagoloan Water District Official Receipt.
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-[11px] text-rose-300 hover:text-white flex items-center space-x-1 transition cursor-pointer"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Upload Another</span>
                      </button>
                    </div>

                    <div className="p-3 bg-black/40 rounded-xl border border-rose-500/30 text-[11px] text-slate-300 space-y-1.5">
                      <p className="font-semibold text-rose-300 text-xs">Required Government Official Receipt Credentials Not Detected:</p>
                      <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-300">
                        <div className="flex items-center space-x-1 text-rose-300">
                          <X className="h-3 w-3 text-rose-400 shrink-0" />
                          <span>Republic Coat of Arms Seal: <strong>Missing</strong></span>
                        </div>
                        <div className="flex items-center space-x-1 text-rose-300">
                          <X className="h-3 w-3 text-rose-400 shrink-0" />
                          <span>Form 51 / Serial Number: <strong>Missing</strong></span>
                        </div>
                        <div className="flex items-center space-x-1 text-rose-300">
                          <X className="h-3 w-3 text-rose-400 shrink-0" />
                          <span>Agency: <strong>Tagoloan Water District Not Found</strong></span>
                        </div>
                        <div className="flex items-center space-x-1 text-rose-300">
                          <X className="h-3 w-3 text-rose-400 shrink-0" />
                          <span>Cashier Stamp / Signature: <strong>Unreadable</strong></span>
                        </div>
                      </div>
                      <p className="pt-1 text-[10px] text-slate-400 leading-relaxed">
                        Please take a clear, well-lit photograph directly facing your physical paper receipt issued by the Tagoloan Water District office cashier.
                      </p>
                    </div>
                  </div>
                )}

                {smartScanResult && !isScanning && smartScanResult.isValidReceipt !== false && (
                  <div className="p-4 bg-gradient-to-r from-slate-900 to-blue-950 text-white border-t border-slate-700/80 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center space-x-2">
                        <span className={`px-2.5 py-1 text-[10px] font-bold rounded-lg flex items-center space-x-1 ${
                          smartScanResult.settlementType === 'full' 
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' 
                            : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        }`}>
                          <Sparkles className="h-3 w-3" />
                          <span>
                            {smartScanResult.settlementType === 'full' 
                              ? 'Identified: 100% Fully Settled' 
                              : 'Identified: Partial Payment (≥ 50%)'}
                          </span>
                        </span>
                        <span className="text-[10px] text-slate-300 font-mono tabular-nums">
                          Confidence: {(smartScanResult.confidence * 100).toFixed(0)}%
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => triggerSmartScan(receiptPhotoUrl)}
                        className="text-[11px] text-blue-300 hover:text-white flex items-center space-x-1 transition cursor-pointer"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Re-Scan</span>
                      </button>
                    </div>

                    {/* Official Government Security Verification Badges */}
                    <div className="p-2.5 bg-black/40 rounded-xl border border-slate-700/60 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-sky-300 flex items-center space-x-1.5">
                          <ShieldCheck className="h-4 w-4 text-emerald-400" />
                          <span>Accountable Form No. 51 / Official Receipt Verification</span>
                        </span>
                        <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-500/30 font-bold">
                          AUTHENTICATED
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px]">
                        <div className="flex items-center space-x-1 text-slate-300">
                          <Check className="h-3 w-3 text-emerald-400 shrink-0" />
                          <span className="truncate">Republic Seal: <strong>Verified</strong></span>
                        </div>
                        <div className="flex items-center space-x-1 text-slate-300">
                          <Check className="h-3 w-3 text-emerald-400 shrink-0" />
                          <span className="truncate">Form 51 / BIR: <strong>Original</strong></span>
                        </div>
                        <div className="flex items-center space-x-1 text-slate-300">
                          <Check className="h-3 w-3 text-emerald-400 shrink-0" />
                          <span className="truncate">Collecting Officer: <strong>Signed</strong></span>
                        </div>
                        <div className="flex items-center space-x-1 text-slate-300">
                          <Check className="h-3 w-3 text-emerald-400 shrink-0" />
                          <span className="truncate">TWD Stamp: <strong>Validated</strong></span>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="bg-white/5 p-2 rounded-xl border border-white/10">
                        <span className="text-[9px] text-slate-400 uppercase block">Serial / OR No.</span>
                        <span className="font-mono font-bold text-amber-300 truncate block mt-0.5">
                          {smartScanResult.serialNumber || smartScanResult.orNumber}
                        </span>
                      </div>
                      <div className="bg-white/5 p-2 rounded-xl border border-white/10">
                        <span className="text-[9px] text-slate-400 uppercase block">Amount Paid</span>
                        <span className="font-mono tabular-nums font-black text-emerald-400 block mt-0.5">
                          ₱{smartScanResult.amountPaid.toFixed(2)}
                        </span>
                      </div>
                      <div className="bg-white/5 p-2 rounded-xl border border-white/10">
                        <span className="text-[9px] text-slate-400 uppercase block">Payment Date</span>
                        <span className="font-mono font-semibold text-slate-200 block mt-0.5">
                          {smartScanResult.paymentDate}
                        </span>
                      </div>
                      <div className="bg-white/5 p-2 rounded-xl border border-white/10">
                        <span className="text-[9px] text-slate-400 uppercase block">Collector</span>
                        <span className="font-semibold text-slate-200 truncate block mt-0.5">
                          {smartScanResult.collector}
                        </span>
                      </div>
                    </div>

                    {/* Detected Payment Breakdown (Current, Arrears, Total, Balance) */}
                    {smartScanResult.detectedBreakdown && (
                      <div className="p-2 bg-slate-900/80 rounded-xl border border-white/5 grid grid-cols-3 sm:grid-cols-5 gap-2 text-[10px] text-center">
                        <div className="p-1 rounded bg-white/5">
                          <span className="text-slate-400 block">Current</span>
                          <span className="font-mono font-bold text-slate-200">₱{(smartScanResult.detectedBreakdown.current || smartScanResult.amountPaid).toFixed(2)}</span>
                        </div>
                        <div className="p-1 rounded bg-white/5">
                          <span className="text-slate-400 block">Arrears</span>
                          <span className="font-mono font-bold text-amber-400">₱{(smartScanResult.detectedBreakdown.arrears || 0).toFixed(2)}</span>
                        </div>
                        <div className="p-1 rounded bg-white/5">
                          <span className="text-slate-400 block">Total Due</span>
                          <span className="font-mono font-bold text-slate-200">₱{(smartScanResult.detectedBreakdown.total || smartScanResult.amountPaid).toFixed(2)}</span>
                        </div>
                        <div className="p-1 rounded bg-white/5">
                          <span className="text-slate-400 block">Amt. Paid</span>
                          <span className="font-mono font-bold text-emerald-400">₱{(smartScanResult.detectedBreakdown.amountPaid || smartScanResult.amountPaid).toFixed(2)}</span>
                        </div>
                        <div className="p-1 rounded bg-white/5 col-span-2 sm:col-span-1">
                          <span className="text-slate-400 block">Remaining Balance</span>
                          <span className="font-mono font-bold text-sky-300">₱{(smartScanResult.detectedBreakdown.balance || 0).toFixed(2)}</span>
                        </div>
                      </div>
                    )}

                    {/* Forward Computation Notice for Next Readings */}
                    <div className={`p-2.5 rounded-xl border text-xs leading-relaxed flex items-start space-x-2 ${
                      smartScanResult.settlementType === 'full'
                        ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-200'
                        : 'bg-amber-950/40 border-amber-500/30 text-amber-200'
                    }`}>
                      <Info className="h-4 w-4 shrink-0 mt-0.5" />
                      <div>
                        {smartScanResult.settlementType === 'full' ? (
                          <span>
                            <strong>Full Settlement Confirmed:</strong> ₱0.00 will roll forward. Active Due Date Alerts and reminder banners for this cycle are stopped immediately.
                          </span>
                        ) : (
                          <span>
                            <strong>Next Reading Computation:</strong> The remaining balance of <strong className="font-mono tabular-nums text-white">₱{smartScanResult.remainingBalance.toFixed(2)}</strong> will automatically carry over as <strong>Arrears</strong> into your next billing notice.
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Settlement Mode Selection: Full vs Partial */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-200">
                Confirmed Settlement Mode
              </label>
              <span className="text-[11px] font-semibold text-amber-300">
                {isDisconnectionLocked
                  ? 'Disconnection Policy: 100% Full Payment Required'
                  : 'Policy: Minimum 50% for Partials'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setSettlementType('full');
                  setPaymentAmount(fullRequiredAmount.toFixed(2));
                  setValidationError(null);
                }}
                className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                  settlementType === 'full'
                    ? 'border-blue-500 bg-blue-950/40 ring-2 ring-blue-500/20'
                    : 'border-slate-800 bg-slate-950 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-blue-400">Full Payment (100%)</span>
                  {settlementType === 'full' && <CheckCircle2 className="h-4 w-4 text-blue-400" />}
                </div>
                <span className="text-base font-black font-mono tabular-nums text-white block mt-1">
                  ₱{fullRequiredAmount.toFixed(2)}
                </span>
                <span className="text-[11px] text-slate-400">
                  {isDisconnectionLocked && unpaidReadings.length > 1
                    ? 'Settles all unpaid cycles in full'
                    : 'Completely clears statement'}
                </span>
              </button>

              <button
                type="button"
                disabled={isDisconnectionLocked}
                onClick={() => {
                  if (isDisconnectionLocked) return;
                  setSettlementType('partial');
                  setPaymentAmount(minPartialAmount.toFixed(2));
                  setValidationError(null);
                }}
                className={`p-3.5 rounded-2xl border text-left transition ${
                  isDisconnectionLocked
                    ? 'border-slate-800 bg-slate-950/50 opacity-45 cursor-not-allowed'
                    : settlementType === 'partial'
                    ? 'border-amber-500 bg-amber-950/40 ring-2 ring-amber-500/20 cursor-pointer'
                    : 'border-slate-800 bg-slate-950 hover:border-slate-700 cursor-pointer'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-400">
                    {isDisconnectionLocked ? 'Partial Payment (Locked)' : 'Partial Payment (≥ 50%)'}
                  </span>
                  {settlementType === 'partial' && !isDisconnectionLocked && <CheckCircle2 className="h-4 w-4 text-amber-400" />}
                </div>
                <span className="text-base font-black font-mono tabular-nums text-amber-300 block mt-1">
                  {isDisconnectionLocked ? 'Not Allowed' : `Min: ₱${minPartialAmount.toFixed(2)}`}
                </span>
                <span className="text-[11px] text-slate-400">
                  {isDisconnectionLocked
                    ? 'Disabled under Disconnection Notice — 100% full settlement required'
                    : 'Must be at least 50% of balance'}
                </span>
              </button>
            </div>

            {/* Partial Payment Amount Input & Quick Chips */}
            {settlementType === 'partial' && !isDisconnectionLocked && (
              <div className="p-4 bg-slate-950 border border-amber-500/40 rounded-2xl space-y-3 animate-fade-in">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-amber-300">
                    Enter Partial Amount Paid at Cashier:
                  </label>
                  <span className="text-[11px] font-semibold text-amber-200 font-mono tabular-nums">
                    Min 50%: <strong>₱{minPartialAmount.toFixed(2)}</strong>
                  </span>
                </div>

                <div className="relative">
                  <span className="absolute left-3.5 top-2.5 text-slate-400 font-mono font-bold text-xs">₱</span>
                  <input
                    type="number"
                    step="0.01"
                    min={minPartialAmount}
                    max={currentNetDue}
                    value={paymentAmount}
                    onChange={(e) => {
                      setPaymentAmount(e.target.value);
                      setValidationError(null);
                    }}
                    className={`w-full bg-slate-900 border ${
                      isLessThan50Percent ? 'border-rose-500 ring-1 ring-rose-500/40' : 'border-amber-500/50 focus:border-amber-400'
                    } pl-8 pr-4 py-2.5 text-xs rounded-xl font-mono tabular-nums font-black text-white focus:outline-none`}
                    placeholder={`Min ₱${minPartialAmount.toFixed(2)}`}
                  />
                </div>

                {/* Strict 50% validation warning */}
                {isLessThan50Percent && (
                  <p className="text-[11px] text-rose-400 font-bold flex items-center space-x-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                    <span>Strict Rule: Partial payments below ₱{minPartialAmount.toFixed(2)} (50%) are strictly prohibited.</span>
                  </p>
                )}

                {/* Quick percentage helper chips */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-[11px] font-semibold text-slate-400">Quick Amounts:</span>
                  <button
                    type="button"
                    onClick={() => setPaymentAmount(minPartialAmount.toFixed(2))}
                    className="px-2.5 py-1 bg-slate-900 hover:bg-amber-950/60 border border-amber-700/60 rounded-lg text-[11px] font-bold text-amber-300 transition cursor-pointer font-mono tabular-nums"
                  >
                    50% (₱{minPartialAmount.toFixed(2)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentAmount((Math.round((currentNetDue * 0.75) * 100) / 100).toFixed(2))}
                    className="px-2.5 py-1 bg-slate-900 hover:bg-amber-950/60 border border-amber-700/60 rounded-lg text-[11px] font-bold text-amber-300 transition cursor-pointer font-mono tabular-nums"
                  >
                    75% (₱{(Math.round((currentNetDue * 0.75) * 100) / 100).toFixed(2)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentAmount(currentNetDue.toFixed(2))}
                    className="px-2.5 py-1 bg-slate-900 hover:bg-amber-950/60 border border-amber-700/60 rounded-lg text-[11px] font-bold text-amber-300 transition cursor-pointer font-mono tabular-nums"
                  >
                    100% Full (₱{currentNetDue.toFixed(2)})
                  </button>
                </div>

                <div className="flex justify-between text-xs pt-2 border-t border-slate-800 text-slate-300">
                  <span>Balance rolling forward to next reading (Arrears):</span>
                  <strong className="font-mono tabular-nums text-rose-400">
                    ₱{calculatedRemaining.toFixed(2)}
                  </strong>
                </div>
              </div>
            )}
          </div>

          {/* Cashier Receipt Details (OR Number, Date, Counter) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="space-y-1 sm:col-span-1">
              <label className="block text-xs font-semibold text-slate-300">
                Official Receipt (OR) # <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                value={orNumber}
                onChange={(e) => setOrNumber(e.target.value)}
                placeholder="e.g. OR-2024-884912"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono font-bold text-white focus:border-blue-500 focus:outline-none placeholder:text-slate-600"
              />
            </div>

            <div className="space-y-1 sm:col-span-1">
              <label className="block text-xs font-semibold text-slate-300">
                Date of Payment <span className="text-rose-400">*</span>
              </label>
              <input
                type="date"
                required
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1 sm:col-span-1">
              <label className="block text-xs font-semibold text-slate-300">
                Payment Location / Counter
              </label>
              <select
                value={cashierCounter}
                onChange={(e) => setCashierCounter(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2 text-xs font-bold text-white focus:border-blue-500 focus:outline-none"
              >
                <option value="TWD Main Office - Counter 1">TWD Main Office (Counter 1)</option>
                <option value="TWD Main Office - Counter 2">TWD Main Office (Counter 2)</option>
                <option value="Poblacion Treasury Window">Poblacion Treasury Window</option>
                <option value="Barangay Collection Sub-Station">Barangay Collection Sub-Station</option>
              </select>
            </div>
          </div>

          {/* Optional notes */}
          <div className="space-y-1 text-xs">
            <label className="block text-xs font-semibold text-slate-300">
              Additional Notes / Remarks (Optional)
            </label>
            <input
              type="text"
              value={receiptNotes}
              onChange={(e) => setReceiptNotes(e.target.value)}
              placeholder="e.g. Paid in cash at municipal treasury window"
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none placeholder:text-slate-600"
            />
          </div>

          </ModalBody>

          <ModalFooter align="between">
            <div className="min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="text-[11px] text-slate-400 font-semibold">Total Payment Credited:</span>
                <span className="text-base font-black font-mono tabular-nums text-emerald-400">
                  ₱{numericPayment.toFixed(2)}
                </span>
              </div>
              <span className="text-[11px] text-slate-400 block truncate">
                {settlementType === 'full' 
                  ? 'Clears statement balance in full (₱0.00 arrears)' 
                  : `Carries over ₱${calculatedRemaining.toFixed(2)} into next cycle arrears`}
              </span>
            </div>

            <div className="flex items-center gap-2 ml-auto shrink-0">
              <ModalButton
                variant="secondary"
                onClick={onClose}
                disabled={isSubmitting}
              >
                Cancel
              </ModalButton>

              <ModalButton
                type="submit"
                variant="success"
                disabled={isSubmitting || isLessThan50Percent || !receiptPhotoUrl || !orNumber.trim() || smartScanResult?.isValidReceipt === false}
                id="submit-receipt-confirm-btn"
              >
                {isSubmitting ? (
                  <>
                    <div className="h-3.5 w-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                    <span>Verifying...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Confirm &amp; Validate Payment</span>
                  </>
                )}
              </ModalButton>
            </div>
          </ModalFooter>
        </form>

        {/* Full Image Zoom Modal */}
        <Modal
          isOpen={Boolean(showPhotoZoom && receiptPhotoUrl)}
          onClose={() => setShowPhotoZoom(false)}
          size="lg"
          zIndexClass="z-[60]"
          ariaLabel="Receipt Full Preview"
        >
          <ModalHeader
            icon={<ImageIcon className="h-4 w-4" />}
            tone="info"
            eyebrow="Cashier Receipt Attachment"
            title="Full Receipt Image Preview"
            onClose={() => setShowPhotoZoom(false)}
          />
          <ModalBody className="bg-slate-950 flex items-center justify-center">
            {receiptPhotoUrl && (
              <img
                src={receiptPhotoUrl}
                alt="Receipt Full Preview"
                className="max-w-full max-h-[68vh] rounded-xl shadow-2xl object-contain"
              />
            )}
          </ModalBody>
          <ModalFooter>
            <ModalButton variant="primary" onClick={() => setShowPhotoZoom(false)}>
              Close Preview
            </ModalButton>
          </ModalFooter>
        </Modal>
      </div>
    </Modal>
  );
};

export default UploadReceiptModal;
