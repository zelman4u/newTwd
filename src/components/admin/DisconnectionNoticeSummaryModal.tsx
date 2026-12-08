/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Printer,
  AlertOctagon,
  Calendar,
  Clock,
  ShieldAlert,
  CheckCircle2,
  UserCheck,
  FileText,
  Building2,
  Filter
} from 'lucide-react';
import { Consumer, MeterReading } from '../../types';
import { Modal, NotificationModalHeader } from '../ui/Modal';
import {
  computeAccountOutstandingBalance,
  evaluateCanonicalAccountDelinquency,
  isConsumerExtensionActive,
  normalizeConsumerStatus,
  parseLocalDateEndOfDayMs,
} from '../../utils/tariffCalculator';
import {
  OFFICIAL_GENERAL_MANAGER_NAME,
  OFFICIAL_GENERAL_MANAGER_TITLE,
  printOfficialReportElement,
} from '../../utils/receiptPdfGenerator';

interface DisconnectionNoticeSummaryModalProps {
  isOpen: boolean;
  onClose: () => void;
  consumers: Consumer[];
  readings: MeterReading[];
  onGrantExtension?: (consumer: Consumer) => void;
  onDisconnectAccount?: (consumer: Consumer) => void;
  onReconnectAccount?: (consumer: Consumer) => void;
  onAssumeAccount?: (consumer: Consumer) => void;
}

export const DisconnectionNoticeSummaryModal: React.FC<DisconnectionNoticeSummaryModalProps> = ({
  isOpen,
  onClose,
  consumers,
  readings,
  onGrantExtension,
  onDisconnectAccount,
  onReconnectAccount,
  onAssumeAccount
}) => {
  const [selectedBarangay, setSelectedBarangay] = useState<string>('all');
  const [activeView, setActiveView] = useState<'summary' | 'single_notice'>('summary');
  const [selectedConsumerForNotice, setSelectedConsumerForNotice] = useState<Consumer | null>(null);

  if (!isOpen) return null;

  // Filter accounts under notice or disconnected using canonical status normalization
  const noticeConsumers = consumers.filter(c => {
    const norm = normalizeConsumerStatus(c.status, Boolean(c.isDisconnected));
    return norm === 'Disconnection Notice' || norm === 'disconnected';
  });

  const getLiveMetrics = (c: Consumer) => {
    const normStatus = normalizeConsumerStatus(c.status, Boolean(c.isDisconnected));
    const delinq = evaluateCanonicalAccountDelinquency(readings, c, c.consumerType || 'Residential');
    const liveBalance =
      delinq.issuedBills.length > 0
        ? computeAccountOutstandingBalance(readings, c.accountNumber, c.consumerType)
        : Number(c.outstandingBalance || 0);
    const liveOverdueDays =
      delinq.maxDaysOverdue > 0
        ? delinq.maxDaysOverdue
        : Number(c.gracePeriodOverdueDays || 0);
    const liveOverdueCycles =
      delinq.overdueCycles > 0
        ? delinq.overdueCycles
        : Number(c.unpaidCyclesCount || 0);
    return { normStatus, liveBalance, liveOverdueDays, liveOverdueCycles };
  };

  const filteredConsumers = selectedBarangay === 'all'
    ? noticeConsumers
    : noticeConsumers.filter(c => c.barangay === selectedBarangay);

  const barangaysList = Array.from(new Set(noticeConsumers.map(c => c.barangay).filter(Boolean))) as string[];

  const totalArrearsSum = Math.round(
    filteredConsumers.reduce((sum, c) => sum + getLiveMetrics(c).liveBalance, 0) * 100
  ) / 100;

  const handlePrint = () => {
    const isSingle = activeView === 'single_notice' && Boolean(selectedConsumerForNotice);
    printOfficialReportElement(
      isSingle ? 'single-notice-letter' : 'disconnection-summary-print-doc',
      {
        orientation: isSingle ? 'portrait' : 'landscape',
        title: isSingle
          ? `Tagoloan Water District - Disconnection Notice (${selectedConsumerForNotice?.accountNumber || ''})`
          : 'Tagoloan Water District - Disconnection Notice Summary & Cutoff Roster',
      }
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="xl"
      zIndexClass="z-[130]"
      backdropClassName="fixed inset-0 z-[130] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4 animate-fade-in print:p-0 print:bg-white"
      dialogClassName="bg-slate-900 border border-slate-800 text-slate-100 rounded-2xl w-full max-w-[calc(100vw-1.5rem)] sm:max-w-2xl lg:max-w-4xl max-h-[88vh] h-auto flex flex-col shadow-2xl overflow-hidden print:border-none print:shadow-none print:bg-white print:text-black print:max-h-none print:rounded-none"
      ariaLabel="Official Disconnection Notice Summary and Cutoff Roster"
    >
        {/* Compact Unified Modal Header (Hidden on print) */}
        <NotificationModalHeader
          className="print:hidden"
          icon={<AlertOctagon className="h-4 w-4" />}
          tone="danger"
          title="Official Disconnection Notice Summary & Cutoff Roster"
          status={{ label: 'Cutoff Roster', tone: 'danger' }}
          category="Tagoloan Water District · 2-Month Delinquent Accounts"
          actions={
            <>
              {activeView === 'single_notice' && (
                <button
                  type="button"
                  onClick={() => setActiveView('summary')}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 rounded-md transition cursor-pointer whitespace-nowrap"
                >
                  Back to Summary
                </button>
              )}
              <button
                type="button"
                onClick={handlePrint}
                className="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs rounded-md transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print Report</span>
              </button>
            </>
          }
          onClose={onClose}
        />

        {/* Slim Filter Toolbar (Hidden on print) */}
        <div className="px-5 py-2.5 border-b border-slate-800/80 bg-slate-900/60 flex flex-wrap items-center justify-between gap-2.5 text-xs print:hidden">
          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-semibold flex items-center gap-1">
              <Filter className="h-3.5 w-3.5" />
              <span>Barangay:</span>
            </span>
            <select
              value={selectedBarangay}
              onChange={(e) => setSelectedBarangay(e.target.value)}
              className="bg-slate-950 border border-slate-700 text-white rounded-lg px-2.5 py-1 text-xs font-semibold focus:outline-hidden"
            >
              <option value="all">All Barangays ({noticeConsumers.length})</option>
              {barangaysList.map(b => (
                <option key={b} value={b}>
                  {b} ({noticeConsumers.filter(c => c.barangay === b).length})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2.5 text-xs font-mono tabular-nums font-bold">
            <span className="text-rose-400">
              {filteredConsumers.length} Accounts on Notice
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="text-emerald-400">
              Total Delinquent: ₱{totalArrearsSum.toFixed(2)}
            </span>
          </div>
        </div>

        {/* Modal Printable Content Area */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4 print:p-0 print:overflow-visible text-slate-200 print:text-black">
          
          {activeView === 'summary' ? (
            /* Printable Summary Table */
            <div id="disconnection-summary-print-doc" className="space-y-5">
              {/* Official Header */}
              <div className="text-center space-y-1 pb-4 border-b-2 border-slate-800 print:border-black">
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 print:text-slate-600">
                  Republic of the Philippines • Province of Misamis Oriental
                </p>
                <h2 className="text-lg font-black uppercase tracking-tight text-white print:text-black">
                  TAGOLOAN WATER DISTRICT
                </h2>
                <p className="text-xs text-slate-300 print:text-slate-700 font-medium">
                  Guani Building, National Highway, Tagoloan, Misamis Oriental
                </p>
                <div className="inline-block px-3 py-1 bg-rose-950/80 text-rose-300 border border-rose-800 print:bg-slate-100 print:text-black print:border-black rounded-lg text-xs font-black uppercase tracking-wider mt-2">
                  Official Disconnection Notice Summary Report &amp; Cutting Orders Roster
                </div>
                <p className="text-[10px] text-slate-400 print:text-slate-600 font-mono pt-1">
                  Generated: {new Date().toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' })}
                </p>
              </div>

              {/* Metrics Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center print:border print:border-black print:p-2">
                <div className="p-3 bg-slate-950 border border-slate-800 print:border-none rounded-xl">
                  <span className="text-[10px] uppercase font-bold text-slate-400 print:text-slate-600 block">Total Delinquent</span>
                  <span className="text-lg font-black font-mono text-white print:text-black">{filteredConsumers.length}</span>
                </div>
                <div className="p-3 bg-slate-950 border border-slate-800 print:border-none rounded-xl">
                  <span className="text-[10px] uppercase font-bold text-slate-400 print:text-slate-600 block">Under Notice (2 Mo.)</span>
                  <span className="text-lg font-black font-mono text-rose-400 print:text-black">
                    {filteredConsumers.filter(c => normalizeConsumerStatus(c.status, Boolean(c.isDisconnected)) === 'Disconnection Notice').length}
                  </span>
                </div>
                <div className="p-3 bg-slate-950 border border-slate-800 print:border-none rounded-xl">
                  <span className="text-[10px] uppercase font-bold text-slate-400 print:text-slate-600 block">Disconnected (Inactive)</span>
                  <span className="text-lg font-black font-mono text-amber-400 print:text-black">
                    {filteredConsumers.filter(c => normalizeConsumerStatus(c.status, Boolean(c.isDisconnected)) === 'disconnected').length}
                  </span>
                </div>
                <div className="p-3 bg-slate-950 border border-slate-800 print:border-none rounded-xl">
                  <span className="text-[10px] uppercase font-bold text-slate-400 print:text-slate-600 block">Accumulated Arrears</span>
                  <span className="text-lg font-black font-mono text-emerald-400 print:text-black">
                    ₱{totalArrearsSum.toFixed(2)}
                  </span>
                </div>
              </div>

              {/* Roster Table */}
              <div className="overflow-x-auto rounded-2xl border border-slate-800 print:border-black">
                <table className="w-full text-left text-xs font-sans">
                  <thead className="bg-slate-950 text-slate-400 print:bg-slate-100 print:text-black font-bold uppercase tracking-wider text-[10px] border-b border-slate-800 print:border-black">
                    <tr>
                      <th className="px-3 py-2.5">Acc #</th>
                      <th className="px-3 py-2.5">Consumer Name</th>
                      <th className="px-3 py-2.5">Barangay / Address</th>
                      <th className="px-3 py-2.5">Meter #</th>
                      <th className="px-3 py-2.5 text-right">Overdue</th>
                      <th className="px-3 py-2.5 text-right">Balance Due</th>
                      <th className="px-3 py-2.5">Extension / Cutoff Status</th>
                      <th className="px-3 py-2.5 text-right print:hidden">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 print:divide-black text-slate-200 print:text-black font-medium">
                    {filteredConsumers.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                          No accounts currently on Disconnection Notice for the selected filter.
                        </td>
                      </tr>
                    ) : (
                      filteredConsumers.map((c, idx) => {
                        const metrics = getLiveMetrics(c);
                        const hasApprovedExt = c.extensionStatus === 'approved' && Boolean(c.extensionGrantedUntil);
                        const hasActiveExt = isConsumerExtensionActive(c);
                        const hasPendingExt = c.extensionStatus === 'pending';
                        const extDeadlineMs = hasApprovedExt ? parseLocalDateEndOfDayMs(c.extensionGrantedUntil) : 0;
                        const isExpiredExt = hasApprovedExt && extDeadlineMs > 0 && extDeadlineMs < Date.now();
                        const isDisc = metrics.normStatus === 'disconnected';

                        return (
                          <tr key={c.accountNumber || idx} className="hover:bg-slate-800/40 print:hover:bg-transparent">
                            <td className="px-3 py-2.5 font-mono font-bold text-white print:text-black whitespace-nowrap">
                              {c.accountNumber}
                            </td>
                            <td className="px-3 py-2.5 font-bold text-white print:text-black">
                              <div>{c.name}</div>
                              {c.previousAccountOwnerName && (
                                <span className="text-[10px] text-slate-400 print:text-slate-600 block">
                                  Assumed from: {c.previousAccountOwnerName}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-slate-300 print:text-slate-800 text-[11px]">
                              {c.barangay || 'Tagoloan'}, {c.sitioZone || c.address}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px] text-sky-300 print:text-black whitespace-nowrap">
                              {c.meterNumber || 'Unassigned'}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-300 print:text-black whitespace-nowrap">
                              {metrics.liveOverdueDays > 0
                                ? `${metrics.liveOverdueDays}d (${Math.max(1, metrics.liveOverdueCycles)} cycle${metrics.liveOverdueCycles === 1 ? '' : 's'})`
                                : c.manualDisconnectionNotice
                                  ? 'Admin Notice'
                                  : '60d+ (2+ cycles)'}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-black text-rose-400 print:text-black whitespace-nowrap">
                              ₱{metrics.liveBalance.toFixed(2)}
                            </td>
                            <td className="px-3 py-2.5 text-[11px]">
                              {isDisc ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase bg-slate-800 text-slate-300 border border-slate-700 print:border-black">
                                  Disconnected {c.isAvailableForAssumption ? '• 6 Mo. (Assume Ready)' : ''}
                                </span>
                              ) : hasActiveExt ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase bg-emerald-950 text-emerald-300 border border-emerald-800 print:border-black">
                                  Extension: Until {c.extensionGrantedUntil}
                                </span>
                              ) : hasPendingExt ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase bg-amber-950 text-amber-300 border border-amber-800 print:border-black">
                                  Extension Requested ({c.extensionDays || 5}d)
                                </span>
                              ) : isExpiredExt ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase bg-rose-950 text-rose-300 border border-rose-800 print:border-black">
                                  Extension Expired
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase bg-rose-950/80 text-rose-300 border border-rose-800 print:border-black">
                                  Cutoff Scheduled
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right print:hidden whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedConsumerForNotice(c);
                                    setActiveView('single_notice');
                                  }}
                                  className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-bold rounded-lg border border-slate-700 cursor-pointer"
                                  title="View and print individual notice letter"
                                >
                                  Notice Slip
                                </button>
                                {!isDisc && onGrantExtension && (
                                  <button
                                    type="button"
                                    onClick={() => onGrantExtension(c)}
                                    className="px-2 py-1 bg-amber-600/20 hover:bg-amber-600 text-amber-300 hover:text-white text-[10px] font-bold rounded-lg border border-amber-600/40 cursor-pointer"
                                    title="Grant days extension"
                                  >
                                    Extend
                                  </button>
                                )}
                                {!isDisc && onDisconnectAccount && (
                                  <button
                                    type="button"
                                    onClick={() => onDisconnectAccount(c)}
                                    className="px-2 py-1 bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white text-[10px] font-bold rounded-lg border border-rose-600/40 cursor-pointer"
                                    title="Physically disconnect account"
                                  >
                                    Disconnect
                                  </button>
                                )}
                                {isDisc && onReconnectAccount && (
                                  <button
                                    type="button"
                                    onClick={() => onReconnectAccount(c)}
                                    className="px-2 py-1 bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white text-[10px] font-bold rounded-lg border border-emerald-600/40 cursor-pointer"
                                    title="Reconnect water service and reactivate meter"
                                  >
                                    Reconnect
                                  </button>
                                )}
                                {isDisc && c.isAvailableForAssumption && onAssumeAccount && (
                                  <button
                                    type="button"
                                    onClick={() => onAssumeAccount(c)}
                                    className="px-2 py-1 bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-bold rounded-lg cursor-pointer"
                                    title="Assume / Transfer Account (6+ months inactive)"
                                  >
                                    Assume
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Signatures for Official Report */}
              <div className="print-avoid-break pt-8 grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-6 text-center text-xs print:grid">
                <div className="space-y-8">
                  <p className="text-[11px] text-slate-400 print:text-slate-600">Prepared by:</p>
                  <div className="border-t border-slate-700 print:border-black pt-1.5">
                    <p className="text-[10px] text-slate-400 print:text-slate-600">Signature over Printed Name</p>
                  </div>
                </div>
                <div className="space-y-8">
                  <p className="text-[11px] text-slate-400 print:text-slate-600">Inspected by:</p>
                  <div className="border-t border-slate-700 print:border-black pt-1.5">
                    <p className="text-[10px] text-slate-400 print:text-slate-600">Signature over Printed Name</p>
                  </div>
                </div>
                <div className="space-y-8">
                  <p className="text-[11px] text-slate-400 print:text-slate-600">Approved by:</p>
                  <div className="border-t border-slate-700 print:border-black pt-1.5">
                    <p className="font-bold text-white print:text-black">{OFFICIAL_GENERAL_MANAGER_NAME}</p>
                    <p className="text-[10px] text-slate-400 print:text-slate-600">{OFFICIAL_GENERAL_MANAGER_TITLE}, Tagoloan Water District</p>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Printable Individual Notice Letter */
            selectedConsumerForNotice && (
              <div id="single-notice-letter" className="max-w-2xl mx-auto space-y-6 p-6 bg-slate-950 border border-slate-800 rounded-2xl print:border-none print:bg-white print:p-0">
                <div className="text-center space-y-1 pb-4 border-b border-slate-800 print:border-black">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 print:text-slate-600">
                    Republic of the Philippines
                  </p>
                  <h3 className="text-lg font-bold uppercase text-white print:text-black">
                    TAGOLOAN WATER DISTRICT
                  </h3>
                  <p className="text-xs text-slate-400 print:text-slate-600">
                    Guani Building, National Highway, Tagoloan, Misamis Oriental
                  </p>
                  <p className="text-xs font-bold uppercase tracking-wider text-rose-400 print:text-black pt-2">
                    Official Notice of Water Service Disconnection
                  </p>
                </div>

                <div className="space-y-4 text-sm print:text-xs leading-[1.6] text-slate-200 print:text-black">
                  <div className="flex flex-wrap justify-between gap-2 text-xs font-mono tabular-nums text-slate-300 print:text-black">
                    <span>Date: <strong>{new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</strong></span>
                    <span>Notice #: <strong>DISC-{selectedConsumerForNotice.accountNumber}-{Date.now().toString().slice(-4)}</strong></span>
                  </div>

                  <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl print:bg-slate-50 print:border-black space-y-1 text-xs sm:text-sm print:text-xs">
                    <p><strong>To:</strong> {selectedConsumerForNotice.name}</p>
                    <p><strong>Account Number:</strong> <span className="font-mono tabular-nums">{selectedConsumerForNotice.accountNumber}</span></p>
                    <p><strong>Meter Tag Number:</strong> <span className="font-mono tabular-nums">{selectedConsumerForNotice.meterNumber}</span></p>
                    <p><strong>Service Address:</strong> {selectedConsumerForNotice.address}, {selectedConsumerForNotice.barangay}</p>
                  </div>

                  <p>
                    Dear Consumer,
                  </p>
                  <p>
                    Our administrative billing records indicate that your water utility account has exceeded <strong>two (2) months of unpaid billing cycles</strong> with an accumulated outstanding arrears balance of <strong className="text-rose-400 print:text-black font-mono tabular-nums">₱{getLiveMetrics(selectedConsumerForNotice).liveBalance.toFixed(2)}</strong>.
                  </p>
                  <p>
                    In accordance with Tagoloan Water District operational regulations, please be advised that our field disconnection team is scheduled to <strong>physically disconnect your water service connection</strong> within <strong>five (5) working days</strong> from the receipt of this notice, unless full payment or an approved extension agreement is executed.
                  </p>
                  <p>
                    If you require an extension of days to settle this balance, please visit the Tagoloan Water District office or submit a request through the consumer portal immediately.
                  </p>
                  <p>
                    Please note: Disconnected accounts remain accessible in inactive mode, and all prior billing liabilities remain fully accountable to this account. Lines remaining inactive for six (6) months become eligible for assumption transfer.
                  </p>

                  <div className="print-avoid-break pt-6 grid grid-cols-2 gap-6 text-center text-xs">
                    <div className="space-y-8">
                      <p className="text-slate-400 print:text-slate-600">Issued by:</p>
                      <div className="border-t border-slate-700 print:border-black pt-1.5">
                        <p className="text-[10px] text-slate-400 print:text-slate-600">Signature over Printed Name</p>
                      </div>
                    </div>
                    <div className="space-y-8">
                      <p className="text-slate-400 print:text-slate-600">Approved by:</p>
                      <div className="border-t border-slate-700 print:border-black pt-1.5">
                        <p className="font-bold text-white print:text-black">{OFFICIAL_GENERAL_MANAGER_NAME}</p>
                        <p className="text-[10px] text-slate-400 print:text-slate-600">{OFFICIAL_GENERAL_MANAGER_TITLE}, Tagoloan Water District</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )
          )}

        </div>
    </Modal>
  );
};

export default DisconnectionNoticeSummaryModal;
