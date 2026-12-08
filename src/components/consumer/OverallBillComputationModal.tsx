/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Tagoloan Water District — Overall Bill Computation & Disconnection Notice Breakdown Modal
 * Gives consumers a transparent, plain-language breakdown of how their total water bill
 * is computed cycle-by-cycle, what every charge stands for, and how Disconnection Notices apply.
 */

import React, { useMemo, useState, useEffect } from 'react';
import {
  Calculator,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  AlertTriangle,
  AlertOctagon,
  CheckCircle2,
  ShieldAlert,
  BookOpen,
  Printer,
  FileText,
  Droplet,
} from 'lucide-react';
import { Consumer, MeterReading } from '../../types';
import {
  Modal,
  ModalHeader,
  ModalBody,
  ModalFooter,
  ModalButton,
  ModalTone,
} from '../ui/Modal';
import {
  WaterTariffConfig,
  AccountBillIncrementalBreakdown,
  CanonicalAccountDelinquencySummary,
  getCanonicalBillSettlement,
  getTariffBreakdown,
} from '../../utils/tariffCalculator';
import { formatOdometerReading, resolveReadingOdometer } from '../../utils/odometer';
import { printCleanElement } from '../../utils/receiptPdfGenerator';

export type ComputationModalTab = 'computation' | 'glossary' | 'disconnection';

export interface OverallBillComputationModalProps {
  isOpen: boolean;
  onClose: () => void;
  consumer: Consumer;
  billedReadings: MeterReading[];
  activeTariff: WaterTariffConfig;
  delinquencySummary: CanonicalAccountDelinquencySummary<MeterReading>;
  accountBillIncMap: Map<string, AccountBillIncrementalBreakdown>;
  liveDisplayBalance: number;
  hasActiveDisconnectionNotice: boolean;
  hasApprovedExtensionUnderNotice: boolean;
  normalizedConsumerStatus: string;
  initialTab?: ComputationModalTab;
  onSettleBalance?: () => void;
  onRequestExtension?: () => void;
  onViewBillDetails?: (reading: MeterReading) => void;
}

interface ComputedCycleRow {
  reading: MeterReading;
  idKey: string;
  billingPeriod: string;
  previousReading: number;
  presentReading: number;
  consumption: number;
  rolledOver: boolean;
  basicCharge: number;
  franchiseTax: number;
  openingArrears: number;
  carriedDuplicateArrears: number;
  ownCycleGross: number;
  paidCredited: number;
  incrementalRemaining: number;
  penaltyAmount: number;
  isOverdue: boolean;
  daysOverdue: number;
  isCleared: boolean;
  isPartial: boolean;
  isZeroUsage: boolean;
  dueDateLabel: string;
  tiers: ReturnType<typeof getTariffBreakdown>['tiers'];
}

const formatPeso = (val: number): string =>
  `₱${(Number.isFinite(val) ? val : 0).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export const OverallBillComputationModal: React.FC<OverallBillComputationModalProps> = ({
  isOpen,
  onClose,
  consumer,
  billedReadings,
  activeTariff,
  delinquencySummary,
  accountBillIncMap,
  liveDisplayBalance,
  hasActiveDisconnectionNotice,
  hasApprovedExtensionUnderNotice,
  normalizedConsumerStatus,
  initialTab = 'computation',
  onSettleBalance,
  onRequestExtension,
  onViewBillDetails,
}) => {
  const [activeSection, setActiveSection] = useState<ComputationModalTab>(initialTab);
  const [cycleScope, setCycleScope] = useState<'unsettled' | 'all'>('unsettled');
  const [expandedCycleId, setExpandedCycleId] = useState<string | null>(null);

  const classification: 'Residential' | 'Commercial' =
    consumer.consumerType === 'Commercial' ? 'Commercial' : 'Residential';
  const blockCfg =
    classification === 'Commercial' ? activeTariff.commercial : activeTariff.residential;
  const taxPct = Math.round((activeTariff.franchiseTaxRate || 0.02) * 100);
  const penaltyPct = Math.round((activeTariff.latePaymentSurchargeRate || 0.1) * 100);

  // Compute canonical per-cycle breakdown matching the billing engine to the exact centavo
  const cycleRows = useMemo<ComputedCycleRow[]>(() => {
    return (billedReadings || []).map((reading, idx) => {
      const idKey = String(reading.id || `cycle-${idx}`);
      const st = getCanonicalBillSettlement(reading, classification);
      const inc = accountBillIncMap.get(idKey);

      const odo = resolveReadingOdometer(reading);

      const tariffBreakdown = getTariffBreakdown(odo.consumption, classification, activeTariff);
      const ownCycleBase = Math.round((st.basicCharge + st.franchiseTax) * 100) / 100;
      const ownCycleGross = inc ? inc.ownCycleGross : ownCycleBase;
      const openingArrears = Math.max(0, Math.round((ownCycleGross - ownCycleBase) * 100) / 100);
      const carriedDuplicateArrears = Math.max(
        0,
        Math.round((st.arrears - openingArrears) * 100) / 100
      );
      const paidCredited = inc ? inc.paidCredited : st.paidAmount;
      const incrementalRemaining = inc ? inc.incrementalRemaining : st.remainingBalance;
      const isCleared = incrementalRemaining <= 0.01;
      const isPartial = !isCleared && paidCredited > 0.01;
      const isZeroUsage = odo.consumption <= 0 && st.basicCharge <= 0.01;

      const dueDateLabel =
        reading.dueDate ||
        (st.dueDateObj
          ? st.dueDateObj.toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })
          : 'Not set');

      return {
        reading,
        idKey,
        billingPeriod: reading.billingPeriod || 'Issued Cycle',
        previousReading: odo.previousReading,
        presentReading: odo.currentReading,
        consumption: odo.consumption,
        rolledOver: odo.rolledOver,
        basicCharge: st.basicCharge,
        franchiseTax: st.franchiseTax,
        openingArrears,
        carriedDuplicateArrears,
        ownCycleGross,
        paidCredited,
        incrementalRemaining,
        penaltyAmount: st.penaltyAmount,
        isOverdue: !isCleared && st.isOverdue,
        daysOverdue: !isCleared ? st.daysOverdue : 0,
        isCleared,
        isPartial,
        isZeroUsage,
        dueDateLabel,
        tiers: tariffBreakdown.tiers,
      };
    });
  }, [billedReadings, classification, accountBillIncMap, activeTariff]);

  const unsettledRows = useMemo(
    () => cycleRows.filter((row) => !row.isCleared),
    [cycleRows]
  );

  // Reset active tab and default expanded cycle whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setActiveSection(initialTab);
    if (unsettledRows.length > 0) {
      setCycleScope('unsettled');
      setExpandedCycleId(unsettledRows[0].idKey);
    } else if (cycleRows.length > 0) {
      setCycleScope('all');
      setExpandedCycleId(cycleRows[0].idKey);
    } else {
      setExpandedCycleId(null);
    }
  }, [isOpen, initialTab, unsettledRows.length, cycleRows.length]);

  // Grand Totals across Unsettled Cycles (mirrors liveDisplayBalance exactly)
  const totals = useMemo(() => {
    const basicSum =
      Math.round(unsettledRows.reduce((s, r) => s + r.basicCharge, 0) * 100) / 100;
    const taxSum =
      Math.round(unsettledRows.reduce((s, r) => s + r.franchiseTax, 0) * 100) / 100;
    const openingArrearsSum =
      Math.round(unsettledRows.reduce((s, r) => s + r.openingArrears, 0) * 100) / 100;
    const creditsSum =
      Math.round(unsettledRows.reduce((s, r) => s + r.paidCredited, 0) * 100) / 100;
    const computedRemainingSum =
      Math.round(unsettledRows.reduce((s, r) => s + r.incrementalRemaining, 0) * 100) / 100;
    const balanceDue = billedReadings.length > 0 ? computedRemainingSum : 0;
    const legacyOpeningOnly = 0;
    const overduePenaltySum =
      Math.round(
        unsettledRows
          .filter((r) => r.isOverdue)
          .reduce((s, r) => s + r.penaltyAmount, 0) * 100
      ) / 100;
    const potentialPenaltySum =
      Math.round(unsettledRows.reduce((s, r) => s + r.penaltyAmount, 0) * 100) / 100;
    const totalConsumptionUnsettled = unsettledRows.reduce((s, r) => s + r.consumption, 0);
    const totalAfterDue = Math.round((balanceDue + overduePenaltySum) * 100) / 100;
    const excludedCarriedDuplicates = unsettledRows.some(
      (r) => r.carriedDuplicateArrears > 0.01
    );

    return {
      basicSum,
      taxSum,
      openingArrearsSum: Math.round((openingArrearsSum + legacyOpeningOnly) * 100) / 100,
      creditsSum,
      balanceDue,
      overduePenaltySum,
      potentialPenaltySum,
      totalAfterDue,
      totalConsumptionUnsettled,
      excludedCarriedDuplicates,
    };
  }, [unsettledRows, billedReadings.length, liveDisplayBalance]);

  // Disconnection Notice standing details
  const isDisconnected = normalizedConsumerStatus === 'disconnected';
  const isManualOnlyNotice =
    Boolean(consumer.manualDisconnectionNotice) &&
    delinquencySummary.overdueCycles < 2 &&
    delinquencySummary.maxDaysOverdue < 60;
  const effectiveOverdueCycles = isManualOnlyNotice
    ? delinquencySummary.overdueCycles
    : hasActiveDisconnectionNotice || hasApprovedExtensionUnderNotice
      ? Math.max(2, delinquencySummary.overdueCycles || Number(consumer.unpaidCyclesCount || 2))
      : delinquencySummary.overdueCycles;
  const effectiveMaxDaysOverdue = isManualOnlyNotice
    ? delinquencySummary.maxDaysOverdue
    : hasActiveDisconnectionNotice || hasApprovedExtensionUnderNotice
      ? Math.max(60, delinquencySummary.maxDaysOverdue || Number(consumer.gracePeriodOverdueDays || 60))
      : delinquencySummary.maxDaysOverdue;
  const isFinalDisconnection =
    !isDisconnected &&
    !hasApprovedExtensionUnderNotice &&
    hasActiveDisconnectionNotice &&
    !isManualOnlyNotice &&
    (delinquencySummary.isCriticalDisconnectionEligible ||
      effectiveOverdueCycles >= 3 ||
      effectiveMaxDaysOverdue >= 90);

  const headerTone: ModalTone = isDisconnected || isFinalDisconnection
    ? 'danger'
    : hasActiveDisconnectionNotice
      ? 'warning'
      : hasApprovedExtensionUnderNotice
        ? 'success'
        : totals.balanceDue > 0.01
          ? 'info'
          : 'success';

  const headerStatusLabel = isDisconnected
    ? 'Disconnected'
    : hasApprovedExtensionUnderNotice
      ? 'Extension Active'
      : isFinalDisconnection
        ? 'Final Disconnection Notice'
        : hasActiveDisconnectionNotice
          ? 'Disconnection Notice'
          : totals.balanceDue > 0.01
            ? `${unsettledRows.length} Cycle(s) Unpaid`
            : 'Account Settled';

  const visibleCycleRows = cycleScope === 'unsettled' ? unsettledRows : cycleRows;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="xl"
      maxHeightClass="max-h-[90vh]"
      id="consumer-overall-computation-modal"
      ariaLabel="Overall Water Bill Computation Breakdown"
    >
      <ModalHeader
        icon={<Calculator className="h-4 w-4" />}
        tone={headerTone}
        code={consumer.accountNumber}
        eyebrow={`${classification} · Meter ${consumer.meterNumber || 'Unassigned'} · ${activeTariff.resolutionNumber}`}
        title="Overall Bill Computation & Disconnection Notice Breakdown"
        status={{ label: headerStatusLabel, tone: headerTone }}
        subtitle={`Account Holder: ${consumer.name} — See exactly how your total amount due is calculated and what each line item stands for.`}
        onClose={onClose}
      />

      <ModalBody className="space-y-4">
        {/* Section Navigation Tabs */}
        <div
          className="grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl print:hidden"
          role="tablist"
          aria-label="Computation Breakdown Sections"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'computation'}
            onClick={() => setActiveSection('computation')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeSection === 'computation'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-300 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Calculator className="h-3.5 w-3.5 shrink-0" />
            <span>Total Computation</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'glossary'}
            onClick={() => setActiveSection('glossary')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeSection === 'glossary'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-300 hover:text-white hover:bg-slate-900'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5 shrink-0" />
            <span>What Charges Mean</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'disconnection'}
            onClick={() => setActiveSection('disconnection')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeSection === 'disconnection'
                ? hasActiveDisconnectionNotice || isDisconnected
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'bg-blue-600 text-white shadow-sm'
                : hasActiveDisconnectionNotice || isDisconnected
                  ? 'text-rose-300 hover:text-white hover:bg-slate-900'
                  : 'text-slate-300 hover:text-white hover:bg-slate-900'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>Disconnection Notice</span>
          </button>
        </div>

        {/* Printable Wrapper */}
        <div id="consumer-overall-computation-print-area" className="space-y-4">
          {/* ============================================================== */}
          {/* TAB 1: OVERALL LIVE COMPUTATION + CYCLE-BY-CYCLE BREAKDOWN     */}
          {/* ============================================================== */}
          {activeSection === 'computation' && (
            <div className="space-y-4">
              {/* Grand Equation Summary */}
              <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-white">
                      Overall Account Computation Summary
                    </h4>
                    <p className="text-xs text-slate-400">
                      {unsettledRows.length > 0
                        ? `Calculated across ${unsettledRows.length} unsettled billing cycle${unsettledRows.length === 1 ? '' : 's'} (${totals.totalConsumptionUnsettled} m³ total usage)`
                        : 'All issued water statements are currently settled in full'}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-slate-400 font-medium">
                      Total Current Balance Due
                    </div>
                    <div
                      className={`text-xl font-bold font-mono tabular-nums ${
                        totals.balanceDue > 0.01 ? 'text-white' : 'text-emerald-400'
                      }`}
                    >
                      {formatPeso(totals.balanceDue)}
                    </div>
                  </div>
                </div>

                {/* Line-by-line Grand Formula */}
                <div className="divide-y divide-slate-800/80 text-xs">
                  <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-200">
                        Basic Water Charges (LWUA Progressive Tiers)
                      </div>
                      <div className="text-[11px] text-slate-400">
                        0 m³ = ₱0.00 · 1–10 m³ flat minimum ({formatPeso(blockCfg.baseMinCharge)}) + excess tiers
                      </div>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-slate-100 whitespace-nowrap">
                      {formatPeso(totals.basicSum)}
                    </span>
                  </div>

                  <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-200">
                        Local Franchise Tax ({taxPct}%)
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Statutory {taxPct}% government levy computed strictly on Basic Water Charges
                      </div>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-slate-100 whitespace-nowrap">
                      + {formatPeso(totals.taxSum)}
                    </span>
                  </div>

                  {totals.openingArrearsSum > 0.01 && (
                    <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="font-medium text-amber-300">
                          Prior / Opening Arrears
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Unpaid prior balance before listed cycles (carried balances are never double-counted)
                        </div>
                      </div>
                      <span className="font-mono tabular-nums font-semibold text-amber-300 whitespace-nowrap">
                        + {formatPeso(totals.openingArrearsSum)}
                      </span>
                    </div>
                  )}

                  <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="font-medium text-emerald-300">
                        Payments &amp; Credits Already Applied
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Verified online or office payments deducted automatically (oldest bill first)
                      </div>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-emerald-400 whitespace-nowrap">
                      − {formatPeso(totals.creditsSum)}
                    </span>
                  </div>

                  <div className="px-4 py-3 bg-slate-900/90 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white">
                        Total Amount Due (On / Before Due Date)
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Basic + {taxPct}% Tax
                        {totals.openingArrearsSum > 0.01 ? ' + Prior Arrears' : ''} − Payments Credited
                      </div>
                    </div>
                    <span
                      className={`text-base font-bold font-mono tabular-nums whitespace-nowrap ${
                        totals.balanceDue > 0.01 ? 'text-sky-300' : 'text-emerald-400'
                      }`}
                    >
                      {formatPeso(totals.balanceDue)}
                    </span>
                  </div>

                  {totals.balanceDue > 0.01 && (
                    <div className="px-4 py-2.5 bg-slate-950/60 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="font-medium text-amber-300">
                          {penaltyPct}% Late Payment Penalty (Past-Due Cycles Only)
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {totals.overduePenaltySum > 0.01
                            ? `Applies to ${unsettledRows.filter((r) => r.isOverdue).length} overdue cycle(s) past due date · Projected After-Due Total: ${formatPeso(totals.totalAfterDue)}`
                            : `No overdue penalty active right now. If unpaid after due date, ${penaltyPct}% of Basic Water Charge (${formatPeso(totals.potentialPenaltySum)}) applies.`}
                        </div>
                      </div>
                      <span className="font-mono tabular-nums font-semibold text-amber-300 whitespace-nowrap">
                        {totals.overduePenaltySum > 0.01
                          ? `+ ${formatPeso(totals.overduePenaltySum)}`
                          : '₱0.00'}
                      </span>
                    </div>
                  )}
                </div>

                {totals.excludedCarriedDuplicates && (
                  <div className="px-4 py-2 bg-slate-900/60 border-t border-slate-800 text-[11px] text-slate-400">
                    Note: Newer monthly notices show prior unpaid balances as a reference reminder. The total above sums each cycle&apos;s own charge once so you are never double-charged.
                  </div>
                )}
              </div>

              {/* Live Disconnection Notice Status Strip (Always visible right on main Computation tab) */}
              <div
                className={`rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isDisconnected || isFinalDisconnection
                    ? 'bg-rose-950/25 border-rose-500/35'
                    : hasActiveDisconnectionNotice
                      ? 'bg-amber-950/25 border-amber-500/35'
                      : hasApprovedExtensionUnderNotice
                        ? 'bg-emerald-950/25 border-emerald-500/35'
                        : 'bg-slate-950/75 border-slate-800'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className={`shrink-0 mt-0.5 ${
                      isDisconnected || isFinalDisconnection
                        ? 'text-rose-400'
                        : hasActiveDisconnectionNotice
                          ? 'text-amber-300'
                          : hasApprovedExtensionUnderNotice
                            ? 'text-emerald-400'
                            : 'text-sky-400'
                    }`}
                  >
                    {isDisconnected || isFinalDisconnection ? (
                      <AlertOctagon className="h-4 w-4" />
                    ) : hasActiveDisconnectionNotice ? (
                      <AlertTriangle className="h-4 w-4" />
                    ) : hasApprovedExtensionUnderNotice ? (
                      <Clock className="h-4 w-4" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-semibold text-white">
                      {isDisconnected
                        ? 'Disconnection Status: Service Disconnected'
                        : hasApprovedExtensionUnderNotice
                          ? `Disconnection Notice Deferred — Extension Active Until ${consumer.extensionGrantedUntil}`
                          : isFinalDisconnection
                            ? `Final Disconnection Notice Active (${effectiveOverdueCycles} Cycles / ${effectiveMaxDaysOverdue} Days Overdue)`
                            : hasActiveDisconnectionNotice
                              ? isManualOnlyNotice
                                ? 'Administration Disconnection Notice Active'
                                : `Disconnection Notice Active (${effectiveOverdueCycles} Cycles / ${effectiveMaxDaysOverdue} Days Overdue)`
                              : 'Disconnection Notice Standing: No Active Disconnection Notice'}
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {isDisconnected ? (
                        <>
                          Full settlement of{' '}
                          <span className="font-mono tabular-nums font-semibold text-white">
                            {formatPeso(totals.balanceDue)}
                          </span>{' '}
                          is required to clear your balance and process meter reconnection. Accounts disconnected for 6 months (180 days) become eligible for Account Assumption.
                        </>
                      ) : hasApprovedExtensionUnderNotice ? (
                        <>
                          Settle the full{' '}
                          <span className="font-mono tabular-nums font-semibold text-white">
                            {formatPeso(totals.balanceDue)}
                          </span>{' '}
                          balance on or before{' '}
                          <span className="font-mono tabular-nums font-semibold text-emerald-300">
                            {consumer.extensionGrantedUntil}
                          </span>{' '}
                          to lift the notice and avoid physical disconnection.
                        </>
                      ) : hasActiveDisconnectionNotice ? (
                        <>
                          Under Disconnection Notice, partial payments are locked. Settling the full{' '}
                          <span className="font-mono tabular-nums font-semibold text-white">
                            {formatPeso(totals.balanceDue)}
                          </span>{' '}
                          (or receiving an approved Extension of Days) clears the notice and prevents physical cutting.
                        </>
                      ) : (
                        <>
                          Disconnection Notice triggers only when an account reaches{' '}
                          <span className="font-semibold text-slate-100">
                            2+ unpaid overdue cycles (or 60+ days past due)
                          </span>{' '}
                          or receives a manual Administration order. You currently have{' '}
                          <span className="font-mono tabular-nums font-semibold text-white">
                            {delinquencySummary.overdueCycles}
                          </span>{' '}
                          overdue cycle(s).
                        </>
                      )}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSection('disconnection')}
                  className="text-xs font-semibold text-sky-400 hover:text-sky-300 transition whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer print:hidden"
                >
                  Full Policy →
                </button>
              </div>

              {/* Cycle-by-Cycle Itemized Ledger */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-white">
                      Cycle-by-Cycle Calculation Breakdown
                    </h4>
                    <p className="text-xs text-slate-400">
                      Select any billing cycle below to inspect the exact meter reading math and LWUA tier rates.
                    </p>
                  </div>
                  <div className="inline-flex items-center p-0.5 bg-slate-950 border border-slate-800 rounded-lg text-xs print:hidden">
                    <button
                      type="button"
                      onClick={() => setCycleScope('unsettled')}
                      className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer whitespace-nowrap ${
                        cycleScope === 'unsettled'
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Unsettled ({unsettledRows.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setCycleScope('all')}
                      className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer whitespace-nowrap ${
                        cycleScope === 'all'
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      All Issued ({cycleRows.length})
                    </button>
                  </div>
                </div>

                {visibleCycleRows.length === 0 ? (
                  <div className="rounded-xl bg-slate-950/60 border border-slate-800 px-4 py-6 text-center space-y-1">
                    <p className="text-sm font-semibold text-emerald-400">
                      {cycleScope === 'unsettled'
                        ? 'No Unsettled Billing Cycles'
                        : 'No Official Billing Statements Issued Yet'}
                    </p>
                    <p className="text-xs text-slate-400">
                      {cycleScope === 'unsettled' && cycleRows.length > 0
                        ? 'Switch to "All Issued" above to review how your previously paid bills were computed.'
                        : 'Once Tagoloan Water District issues a monthly statement for your meter, its full step-by-step math will appear here.'}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 divide-y divide-slate-800 overflow-hidden">
                    {visibleCycleRows.map((row) => {
                      const isExpanded = expandedCycleId === row.idKey;
                      return (
                        <div key={row.idKey}>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCycleId(isExpanded ? null : row.idKey)
                            }
                            className="w-full px-4 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 text-left hover:bg-slate-900/70 transition cursor-pointer"
                            aria-expanded={isExpanded}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="text-xs font-semibold text-white">
                                  {row.billingPeriod}
                                </span>
                                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                                  {formatOdometerReading(row.previousReading)} →{' '}
                                  {formatOdometerReading(row.presentReading)} ({row.consumption} m³)
                                </span>
                                <span
                                  className={`text-[11px] font-semibold ${
                                    row.isCleared
                                      ? 'text-emerald-400'
                                      : row.isOverdue
                                        ? 'text-rose-400'
                                        : row.isPartial
                                          ? 'text-amber-300'
                                          : 'text-sky-300'
                                  }`}
                                >
                                  ·{' '}
                                  {row.isCleared
                                    ? 'Cleared'
                                    : row.isOverdue
                                      ? `Overdue (${row.daysOverdue}d)`
                                      : row.isPartial
                                        ? 'Partial'
                                        : `Due ${row.dueDateLabel}`}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                                Basic {formatPeso(row.basicCharge)} + Tax{' '}
                                {formatPeso(row.franchiseTax)}
                                {row.openingArrears > 0.01
                                  ? ` + Opening Arrears ${formatPeso(row.openingArrears)}`
                                  : ''}
                                {row.paidCredited > 0.01
                                  ? ` − Paid ${formatPeso(row.paidCredited)}`
                                  : ''}
                              </div>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              <div className="text-right">
                                <div className="text-[10px] text-slate-400">
                                  {row.isCleared ? 'Cycle Total' : 'Balance Due'}
                                </div>
                                <div
                                  className={`text-sm font-bold font-mono tabular-nums ${
                                    row.isCleared ? 'text-emerald-400' : 'text-white'
                                  }`}
                                >
                                  {formatPeso(
                                    row.isCleared ? row.ownCycleGross : row.incrementalRemaining
                                  )}
                                </div>
                              </div>
                              <span className="text-slate-400">
                                {isExpanded ? (
                                  <ChevronUp className="h-4 w-4" />
                                ) : (
                                  <ChevronDown className="h-4 w-4" />
                                )}
                              </span>
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="px-4 pb-3.5 pt-2 bg-slate-900/60 border-t border-slate-800/80 space-y-2.5 text-xs">
                              {/* Step 1: Meter Usage Calculation */}
                              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-slate-800/70">
                                <div className="text-slate-300">
                                  <span className="font-semibold text-white">1. Net Water Usage:</span>{' '}
                                  Present{' '}
                                  <span className="font-mono tabular-nums text-sky-300">
                                    {formatOdometerReading(row.presentReading)}
                                  </span>{' '}
                                  − Previous{' '}
                                  <span className="font-mono tabular-nums text-slate-200">
                                    {formatOdometerReading(row.previousReading)}
                                  </span>
                                  {row.rolledOver ? ' (+ 100,000 dial rollover)' : ''}
                                </div>
                                <span className="font-mono tabular-nums font-bold text-sky-300">
                                  = {row.consumption} m³
                                </span>
                              </div>

                              {/* Step 2: LWUA Tier Breakdown */}
                              <div className="space-y-1">
                                <div className="font-semibold text-white">
                                  2. Basic Water Charge ({classification})
                                </div>
                                {row.isZeroUsage ? (
                                  <div className="flex items-center justify-between gap-2 text-emerald-300 py-0.5">
                                    <span>
                                      0 m³ logged — No minimum baseline charge, tax, or calculations applied
                                    </span>
                                    <span className="font-mono tabular-nums font-semibold">
                                      ₱0.00
                                    </span>
                                  </div>
                                ) : (
                                  <div className="space-y-1">
                                    {row.tiers.map((tier) => (
                                      <div
                                        key={`${row.idKey}-tier-${tier.tierNumber}`}
                                        className="flex items-center justify-between gap-2 text-slate-300"
                                      >
                                        <span>
                                          {tier.name}:{' '}
                                          {tier.isFixed ? (
                                            <span className="text-slate-400">
                                              Flat minimum for {tier.volumeUsed} m³ used
                                            </span>
                                          ) : (
                                            <span className="font-mono tabular-nums text-slate-400">
                                              {tier.volumeUsed} m³ × {formatPeso(tier.ratePerM3)}/m³
                                            </span>
                                          )}
                                        </span>
                                        <span className="font-mono tabular-nums font-medium text-slate-100">
                                          {formatPeso(tier.subtotal)}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>

                              {/* Step 3: Tax, Credits & Late Penalty */}
                              <div className="pt-2 border-t border-slate-800/70 space-y-1">
                                <div className="flex items-center justify-between gap-2 text-slate-300">
                                  <span>
                                    3. Local Franchise Tax ({taxPct}% ×{' '}
                                    <span className="font-mono tabular-nums">
                                      {formatPeso(row.basicCharge)}
                                    </span>
                                    )
                                  </span>
                                  <span className="font-mono tabular-nums font-medium text-slate-100">
                                    + {formatPeso(row.franchiseTax)}
                                  </span>
                                </div>
                                {row.openingArrears > 0.01 && (
                                  <div className="flex items-center justify-between gap-2 text-amber-300">
                                    <span>Opening Prior Arrears included in this cycle</span>
                                    <span className="font-mono tabular-nums font-medium">
                                      + {formatPeso(row.openingArrears)}
                                    </span>
                                  </div>
                                )}
                                {row.paidCredited > 0.01 && (
                                  <div className="flex items-center justify-between gap-2 text-emerald-400">
                                    <span>Payments / Credits applied to this cycle</span>
                                    <span className="font-mono tabular-nums font-medium">
                                      − {formatPeso(row.paidCredited)}
                                    </span>
                                  </div>
                                )}
                                <div className="flex items-center justify-between gap-2 pt-1 font-semibold text-white">
                                  <span>
                                    {row.isCleared
                                      ? 'Net Cycle Balance (Fully Settled)'
                                      : `Remaining Due (Due Date: ${row.dueDateLabel})`}
                                  </span>
                                  <span className="font-mono tabular-nums text-sky-300">
                                    {formatPeso(row.incrementalRemaining)}
                                  </span>
                                </div>
                                {!row.isCleared && row.penaltyAmount > 0.01 && (
                                  <div className="flex items-center justify-between gap-2 text-amber-300/90 text-[11px]">
                                    <span>
                                      After Due Date ({penaltyPct}% Late Penalty ={' '}
                                      {formatPeso(row.penaltyAmount)})
                                    </span>
                                    <span className="font-mono tabular-nums font-semibold">
                                      {formatPeso(
                                        Math.round(
                                          (row.incrementalRemaining + row.penaltyAmount) * 100
                                        ) / 100
                                      )}
                                    </span>
                                  </div>
                                )}
                                {row.carriedDuplicateArrears > 0.01 && (
                                  <p className="text-[11px] text-slate-400 pt-1">
                                    Notice reminder of {formatPeso(row.carriedDuplicateArrears)} carried arrears from earlier cycle(s) is already counted in those earlier rows above — excluded here to avoid double billing.
                                  </p>
                                )}
                              </div>

                              {onViewBillDetails && (
                                <div className="pt-1 flex justify-end print:hidden">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onClose();
                                      onViewBillDetails(row.reading);
                                    }}
                                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-400 hover:text-sky-300 transition cursor-pointer"
                                  >
                                    <FileText className="h-3.5 w-3.5" />
                                    <span>Open Full Statement Notice</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 2: PLAIN-LANGUAGE GLOSSARY + OFFICIAL LWUA RATE TABLE      */}
          {/* ============================================================== */}
          {activeSection === 'glossary' && (
            <div className="space-y-4">
              {/* Plain-language Glossary */}
              <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800">
                  <h4 className="text-sm font-semibold text-white">
                    What Every Line on Your Water Bill Stands For
                  </h4>
                  <p className="text-xs text-slate-400">
                    Official Tagoloan Water District computation rules under {activeTariff.resolutionNumber}
                  </p>
                </div>

                <div className="divide-y divide-slate-800/80 text-xs">
                  <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
                    <div className="font-semibold text-white flex items-center gap-1.5">
                      <Droplet className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                      <span>Net Usage (m³)</span>
                    </div>
                    <div className="sm:col-span-2 text-slate-300 leading-relaxed">
                      Computed as <span className="font-mono text-white">Present Dial − Previous Dial</span> on your 5-digit water meter (1 m³ = 1,000 liters). If the dial wraps past 99999 back to 00000, the system automatically adjusts for odometer rollover.
                    </div>
                  </div>

                  <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
                    <div className="font-semibold text-emerald-300">
                      Zero Consumption (0 m³ = ₱0.00)
                    </div>
                    <div className="sm:col-span-2 text-slate-300 leading-relaxed">
                      If your meter records <span className="font-mono text-white">0 m³</span> for a billing cycle, your bill for that cycle is strictly <span className="font-mono font-semibold text-emerald-300">₱0.00</span> — no minimum baseline charge, no franchise tax, and no late penalty are calculated.
                    </div>
                  </div>

                  <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
                    <div className="font-semibold text-white">
                      Minimum Charge (1 – 10 m³)
                    </div>
                    <div className="sm:col-span-2 text-slate-300 leading-relaxed">
                      Whenever consumption is between <span className="font-mono text-white">1 m³ and 10 m³</span>, a flat LWUA base fee of{' '}
                      <span className="font-mono font-semibold text-white">
                        {formatPeso(blockCfg.baseMinCharge)}
                      </span>{' '}
                      ({classification}) applies to cover water supply operations and the first 10 cubic meters.
                    </div>
                  </div>

                  <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
                    <div className="font-semibold text-white">
                      Progressive Excess Tiers (11+ m³)
                    </div>
                    <div className="sm:col-span-2 text-slate-300 leading-relaxed">
                      Only the cubic meters <em>above 10 m³</em> are billed per bracket (11–20, 21–30, 31–40, 41–50, and 51+ m³). Moving into a higher bracket never increases the price of your earlier cubic meters.
                    </div>
                  </div>

                  <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
                    <div className="font-semibold text-white">
                      {taxPct}% Local Franchise Tax
                    </div>
                    <div className="sm:col-span-2 text-slate-300 leading-relaxed">
                      Mandatory government franchise tax computed strictly on your Basic Water Charge (<span className="font-mono text-white">Basic Charge × {(activeTariff.franchiseTaxRate || 0.02).toFixed(2)}</span>). Not charged on 0 m³ bills or prior arrears.
                    </div>
                  </div>

                  <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
                    <div className="font-semibold text-amber-300">
                      Prior Arrears (No Double-Counting)
                    </div>
                    <div className="sm:col-span-2 text-slate-300 leading-relaxed">
                      Unpaid balances from earlier billing periods. While a new monthly statement displays prior arrears as a reminder, your Overall Account Total adds each cycle&apos;s charge only once.
                    </div>
                  </div>

                  <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
                    <div className="font-semibold text-emerald-300">
                      Payments &amp; Credits Applied
                    </div>
                    <div className="sm:col-span-2 text-slate-300 leading-relaxed">
                      Every verified payment (online gateway or TWD Cashier) is deducted automatically starting from your oldest unpaid billing statement first, clearing overdue cycles as fast as possible.
                    </div>
                  </div>

                  <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
                    <div className="font-semibold text-amber-300">
                      {penaltyPct}% Late Payment Penalty
                    </div>
                    <div className="sm:col-span-2 text-slate-300 leading-relaxed">
                      Applied only if a statement is paid <em>after</em> its printed Due Date (<span className="font-mono text-white">Basic Charge × {(activeTariff.latePaymentSurchargeRate || 0.1).toFixed(2)}</span>). Paying on or before the due date keeps this at ₱0.00.
                    </div>
                  </div>
                </div>
              </div>

              {/* Official LWUA Rate Table for Consumer's Classification */}
              <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-white">
                      Your Active {classification} Tariff Brackets
                    </h4>
                    <p className="text-xs text-slate-400">
                      Effective {activeTariff.effectiveDate} · Resolution {activeTariff.resolutionNumber}
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-sky-300 font-semibold">
                    {classification}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-900/90 text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="px-4 py-2 font-medium">Consumption Bracket</th>
                        <th className="px-4 py-2 font-medium">Charge Type</th>
                        <th className="px-4 py-2 font-medium text-right">Official Rate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      <tr>
                        <td className="px-4 py-2 font-mono tabular-nums text-emerald-300 font-semibold">0 m³</td>
                        <td className="px-4 py-2 text-slate-300">Zero consumption (No baseline charge)</td>
                        <td className="px-4 py-2 font-mono tabular-nums text-right font-semibold text-emerald-400">₱0.00</td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2 font-mono tabular-nums text-white font-semibold">1 – 10 m³</td>
                        <td className="px-4 py-2 text-slate-300">Flat Minimum Charge</td>
                        <td className="px-4 py-2 font-mono tabular-nums text-right font-semibold text-white">{formatPeso(blockCfg.baseMinCharge)} flat</td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2 font-mono tabular-nums text-slate-200">11 – 20 m³</td>
                        <td className="px-4 py-2 text-slate-400">Excess Tier 2 (per m³)</td>
                        <td className="px-4 py-2 font-mono tabular-nums text-right text-slate-100">{formatPeso(blockCfg.tier1_rate)} / m³</td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2 font-mono tabular-nums text-slate-200">21 – 30 m³</td>
                        <td className="px-4 py-2 text-slate-400">Excess Tier 3 (per m³)</td>
                        <td className="px-4 py-2 font-mono tabular-nums text-right text-slate-100">{formatPeso(blockCfg.tier2_rate)} / m³</td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2 font-mono tabular-nums text-slate-200">31 – 40 m³</td>
                        <td className="px-4 py-2 text-slate-400">Excess Tier 4 (per m³)</td>
                        <td className="px-4 py-2 font-mono tabular-nums text-right text-slate-100">{formatPeso(blockCfg.tier3_rate)} / m³</td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2 font-mono tabular-nums text-slate-200">41 – 50 m³</td>
                        <td className="px-4 py-2 text-slate-400">Excess Tier 5 (per m³)</td>
                        <td className="px-4 py-2 font-mono tabular-nums text-right text-slate-100">{formatPeso(blockCfg.tier4_rate)} / m³</td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2 font-mono tabular-nums text-slate-200">51+ m³</td>
                        <td className="px-4 py-2 text-slate-400">Excess Tier 6 (per m³)</td>
                        <td className="px-4 py-2 font-mono tabular-nums text-right text-slate-100">{formatPeso(blockCfg.tier5_rate)} / m³</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 3: DISCONNECTION NOTICE STANDING & FULL POLICY GUIDE       */}
          {/* ============================================================== */}
          {activeSection === 'disconnection' && (
            <div className="space-y-4">
              {/* Live Account Disconnection Standing Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-xl bg-slate-950 border border-slate-800 p-3.5">
                <div>
                  <div className="text-[11px] text-slate-400 font-medium">Current Standing</div>
                  <div
                    className={`text-xs font-bold mt-0.5 ${
                      isDisconnected || isFinalDisconnection
                        ? 'text-rose-400'
                        : hasActiveDisconnectionNotice
                          ? 'text-amber-300'
                          : hasApprovedExtensionUnderNotice
                            ? 'text-emerald-400'
                            : 'text-emerald-400'
                    }`}
                  >
                    {headerStatusLabel}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400 font-medium">Overdue Cycles</div>
                  <div className="text-xs font-bold font-mono tabular-nums text-white mt-0.5">
                    {effectiveOverdueCycles} cycle(s)
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400 font-medium">Max Days Overdue</div>
                  <div className="text-xs font-bold font-mono tabular-nums text-white mt-0.5">
                    {effectiveMaxDaysOverdue} day(s)
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400 font-medium">
                    Full Settlement Required
                  </div>
                  <div
                    className={`text-xs font-bold font-mono tabular-nums mt-0.5 ${
                      totals.balanceDue > 0.01 ? 'text-sky-300' : 'text-emerald-400'
                    }`}
                  >
                    {formatPeso(totals.balanceDue)}
                  </div>
                </div>
              </div>

              {/* Active Notice / Extension Details when applicable */}
              {(hasActiveDisconnectionNotice ||
                hasApprovedExtensionUnderNotice ||
                isDisconnected) && (
                <div
                  className={`rounded-xl border px-4 py-3 space-y-1.5 text-xs ${
                    isDisconnected || isFinalDisconnection
                      ? 'bg-rose-950/25 border-rose-500/35'
                      : hasApprovedExtensionUnderNotice
                        ? 'bg-emerald-950/25 border-emerald-500/35'
                        : 'bg-amber-950/25 border-amber-500/35'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold text-white">
                    <ShieldAlert className="h-4 w-4 text-amber-300 shrink-0" />
                    <span>
                      {isDisconnected
                        ? 'Your Account Is Currently Disconnected'
                        : hasApprovedExtensionUnderNotice
                          ? `Approved Payment Extension Active Until ${consumer.extensionGrantedUntil}`
                          : isFinalDisconnection
                            ? 'Final Disconnection Notice — Immediate Full Settlement Required'
                            : 'Active Disconnection Notice on Your Account'}
                    </span>
                  </div>
                  <p className="text-slate-200 leading-relaxed">
                    {isDisconnected
                      ? `Your water meter service has been disconnected. Full settlement of ${formatPeso(totals.balanceDue)} is required to clear your obligations and apply for reconnection at the Tagoloan Water District Office.`
                      : hasApprovedExtensionUnderNotice
                        ? `Physical disconnection is temporarily deferred until ${consumer.extensionGrantedUntil}. Please pay the full balance of ${formatPeso(totals.balanceDue)} on or before this deadline to restore normal active standing.`
                        : `Because your account is under Disconnection Notice${consumer.disconnectionCutoffDate ? ` (Cutoff: ${consumer.disconnectionCutoffDate})` : ''}, partial payments are disabled. Pay the full ${formatPeso(totals.balanceDue)} balance — or request an Extension of Days for Administration review — to clear this notice.`}
                  </p>
                </div>
              )}

              {/* 4-Stage Official Tagoloan Water District Disconnection Progression */}
              <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800">
                  <h4 className="text-sm font-semibold text-white">
                    How Tagoloan Water District Disconnection Notices Work
                  </h4>
                  <p className="text-xs text-slate-400">
                    Exact thresholds, payment rules, and how to lift a Disconnection Notice
                  </p>
                </div>

                <div className="divide-y divide-slate-800/80 text-xs">
                  <div className="px-4 py-3 flex items-start gap-3">
                    <span className="font-mono tabular-nums font-bold text-emerald-400 shrink-0 w-5">
                      01
                    </span>
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-white">
                        Standard Billing &amp; 1st Unpaid Cycle (Good Standing)
                      </div>
                      <p className="text-slate-300 leading-relaxed">
                        Accounts with 0 or 1 unpaid cycle remain in active standing. Both full and partial payments are permitted. Statements paid after their due date incur the {penaltyPct}% late penalty on the Basic Water Charge.
                      </p>
                    </div>
                  </div>

                  <div className="px-4 py-3 flex items-start gap-3">
                    <span className="font-mono tabular-nums font-bold text-amber-300 shrink-0 w-5">
                      02
                    </span>
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-amber-300">
                        Disconnection Notice (2+ Overdue Cycles or 60+ Days Past Due)
                      </div>
                      <p className="text-slate-300 leading-relaxed">
                        Triggered automatically once an account has 2 overdue billing cycles (or 60+ days past due), or upon a manual notice issued by Administration.{' '}
                        <strong className="text-white">Partial payments are not accepted</strong> — 100% full balance settlement is required to lift the notice, or you may submit an{' '}
                        <strong className="text-white">Extension of Days</strong> request for Administration approval.
                      </p>
                    </div>
                  </div>

                  <div className="px-4 py-3 flex items-start gap-3">
                    <span className="font-mono tabular-nums font-bold text-rose-400 shrink-0 w-5">
                      03
                    </span>
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-rose-400">
                        Final Disconnection Notice (3+ Overdue Cycles or 90+ Days Past Due)
                      </div>
                      <p className="text-slate-300 leading-relaxed">
                        Accounts reaching 3 unpaid overdue cycles (or 90+ days overdue) are prioritized for physical curb-stop locking / meter cutting by Field Operations unless the full balance is settled or an approved extension is active.
                      </p>
                    </div>
                  </div>

                  <div className="px-4 py-3 flex items-start gap-3">
                    <span className="font-mono tabular-nums font-bold text-rose-300 shrink-0 w-5">
                      04
                    </span>
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-white">
                        Disconnected Service &amp; 6-Month Account Assumption Policy
                      </div>
                      <p className="text-slate-300 leading-relaxed">
                        Once disconnected, your portal stays readable for all billing history and official receipts. Settling 100% of your unpaid balance is required for reconnection. Accounts that remain disconnected and inactive for{' '}
                        <strong className="text-white">6 months (180 days)</strong> become eligible for{' '}
                        <strong className="text-white">Account Assumption</strong> (transfer of account &amp; name) at the TWD Office.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </ModalBody>

      <ModalFooter align="between">
        <ModalButton
          variant="ghost"
          onClick={() => printCleanElement('consumer-overall-computation-print-area')}
          id="consumer-print-overall-computation-btn"
        >
          <Printer className="h-3.5 w-3.5" />
          <span>Print Breakdown</span>
        </ModalButton>

        <div className="flex flex-wrap items-center gap-2">
          {hasActiveDisconnectionNotice &&
            !hasApprovedExtensionUnderNotice &&
            !isDisconnected &&
            onRequestExtension && (
              <ModalButton
                variant="warning"
                onClick={() => {
                  onClose();
                  onRequestExtension();
                }}
              >
                <Clock className="h-3.5 w-3.5" />
                <span>Request Extension</span>
              </ModalButton>
            )}

          {totals.balanceDue > 0.01 && onSettleBalance && (
            <ModalButton
              variant="primary"
              onClick={() => {
                onClose();
                onSettleBalance();
              }}
            >
              <CreditCard className="h-3.5 w-3.5" />
              <span>Settle Balance ({formatPeso(totals.balanceDue)})</span>
            </ModalButton>
          )}

          <ModalButton variant="secondary" onClick={onClose}>
            Close
          </ModalButton>
        </div>
      </ModalFooter>
    </Modal>
  );
};
