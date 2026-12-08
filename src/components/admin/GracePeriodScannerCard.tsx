import React from 'react';
import { RefreshCw, Printer, AlertCircle, CheckCircle2 } from 'lucide-react';
import { ScannerStatus } from '../../services/gracePeriodScannerService';

interface GracePeriodScannerCardProps {
  scannerStatus: ScannerStatus;
  disconnectionCount: number;
  activeCount: number;
  isManualScanning: boolean;
  onRunScanNow: () => void;
  onPrintNoticeSummary: () => void;
}

export const GracePeriodScannerCard: React.FC<GracePeriodScannerCardProps> = ({
  scannerStatus,
  disconnectionCount,
  activeCount,
  isManualScanning,
  onRunScanNow,
  onPrintNoticeSummary,
}) => {
  const hasNotices = disconnectionCount > 0;
  const lastCheckedLabel = scannerStatus.lastScanTimestamp
    ? new Date(scannerStatus.lastScanTimestamp).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Just now';

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
      <div className="flex items-start gap-3.5 min-w-0">
        <div
          className={`p-2.5 rounded-xl border shrink-0 mt-0.5 ${
            hasNotices
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
          }`}
        >
          {hasNotices ? (
            <AlertCircle className="h-5 w-5" />
          ) : (
            <CheckCircle2 className="h-5 w-5" />
          )}
        </div>

        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h4 className="text-sm font-semibold text-white">
              Overdue &amp; Disconnection Check
            </h4>
            <span className="text-xs text-slate-400">
              Last checked at <span className="font-mono tabular-nums text-slate-300">{lastCheckedLabel}</span>
            </span>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            {hasNotices ? (
              <>
                <strong className="text-rose-300 font-semibold font-mono tabular-nums">
                  {disconnectionCount}
                </strong>{' '}
                {disconnectionCount === 1 ? 'account currently has' : 'accounts currently have'} a
                Disconnection Notice (2 or more unpaid months) out of{' '}
                <span className="text-slate-200 font-mono tabular-nums">{activeCount}</span> active
                accounts.
              </>
            ) : (
              <>
                All{' '}
                <span className="text-slate-200 font-mono tabular-nums">{activeCount}</span> active
                accounts are within the normal payment period. No overdue notices right now.
              </>
            )}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onRunScanNow}
          disabled={isManualScanning}
          className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-60 border border-slate-700 text-slate-100 text-xs font-semibold rounded-xl transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-sky-400 ${isManualScanning ? 'animate-spin' : ''}`} />
          <span>{isManualScanning ? 'Checking...' : 'Check Overdue Now'}</span>
        </button>

        <button
          type="button"
          onClick={onPrintNoticeSummary}
          className="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-xl transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Printer className="h-3.5 w-3.5" />
          <span>Print Notice List</span>
        </button>
      </div>
    </div>
  );
};

export default GracePeriodScannerCard;
