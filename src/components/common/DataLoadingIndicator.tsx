import React, { useState } from 'react';
import { Droplet } from 'lucide-react';

const OFFICIAL_LOGO_URL = 'https://lh3.googleusercontent.com/d/1R8aOCfamLWF4BN_r3Nk02-6juOR6Zqjg';
const FALLBACK_LOGO_URL = 'https://drive.google.com/thumbnail?id=1R8aOCfamLWF4BN_r3Nk02-6juOR6Zqjg&sz=w500';

let resolvedCrestUrl = OFFICIAL_LOGO_URL;
let crestFailedPermanently = false;

export interface DataLoadingIndicatorProps {
  /** Primary loading title shown in the center card */
  title?: string;
  /** Backwards-compatible alias for title */
  message?: string;
  /** Helpful plain-language status subtitle */
  subtitle?: string;
  /** Backwards-compatible alias for subtitle */
  subMessage?: string;
  /** Optional small context label above the title */
  badgeText?: string;
  /** Optional variant controlling size & spacing */
  variant?: 'section' | 'inline' | 'fullscreen' | 'card';
  /** Optional custom minimum height class for section placeholders */
  minHeightClass?: string;
  /** Optional custom icon (kept for backwards compatibility) */
  icon?: 'waves' | 'database' | 'refresh' | 'droplet';
  /** Optional visual tone */
  tone?: 'blue' | 'cyan' | 'emerald' | 'slate';
}

export const DataLoadingIndicator: React.FC<DataLoadingIndicatorProps> = ({
  title,
  message,
  subtitle,
  subMessage,
  variant = 'section',
  minHeightClass = 'min-h-[260px] sm:min-h-[300px]',
  tone = 'blue',
}) => {
  const resolvedTitle = title || message || 'Loading records...';
  const resolvedSubtitle = subtitle ?? subMessage ?? 'Please wait while we retrieve the latest information.';
  const [logoSrc, setLogoSrc] = useState(resolvedCrestUrl);
  const [logoError, setLogoError] = useState(crestFailedPermanently);

  const handleLogoError = () => {
    if (logoSrc !== FALLBACK_LOGO_URL) {
      resolvedCrestUrl = FALLBACK_LOGO_URL;
      setLogoSrc(FALLBACK_LOGO_URL);
    } else {
      crestFailedPermanently = true;
      setLogoError(true);
    }
  };

  const spinnerAccent =
    tone === 'emerald'
      ? 'border-t-emerald-400'
      : tone === 'cyan'
      ? 'border-t-cyan-400'
      : tone === 'slate'
      ? 'border-t-slate-300'
      : 'border-t-sky-400';

  const barAccent =
    tone === 'emerald'
      ? 'bg-emerald-400/85'
      : tone === 'cyan'
      ? 'bg-cyan-400/85'
      : tone === 'slate'
      ? 'bg-slate-400/85'
      : 'bg-sky-400/85';

  if (variant === 'inline') {
    return (
      <div
        className="w-full flex items-center justify-center py-3.5 px-4 sm:px-5 bg-slate-900 border border-slate-800 rounded-xl"
        role="status"
        aria-live="polite"
      >
        <div className="flex items-center gap-3 min-w-0">
          {/* Compact Steady TWD Icon inside Ring */}
          <div className="relative h-9 w-9 flex items-center justify-center shrink-0">
            <div
              className={`absolute inset-0 rounded-full border-2 border-slate-700 ${spinnerAccent} animate-spin`}
              aria-hidden="true"
            />
            <div className="relative h-7 w-7 rounded-full bg-slate-950 border border-slate-800 flex items-center justify-center overflow-hidden p-0.5">
              {!logoError ? (
                <img
                  src={logoSrc}
                  alt="Tagoloan Water District"
                  referrerPolicy="no-referrer"
                  loading="eager"
                  decoding="sync"
                  className="h-full w-full object-cover rounded-full"
                  onError={handleLogoError}
                />
              ) : (
                <Droplet className="h-3.5 w-3.5 text-sky-400" />
              )}
            </div>
          </div>
          <div className="text-left min-w-0">
            <p className="text-xs font-semibold text-slate-200 leading-tight truncate">{resolvedTitle}</p>
            {resolvedSubtitle && (
              <p className="text-[11px] text-slate-400 mt-0.5 leading-tight break-words">{resolvedSubtitle}</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  const innerContent = (
    <div
      className="flex flex-col items-center justify-center text-center max-w-sm w-full mx-auto px-4 sm:px-6 py-8"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      {/* Steady Institutional Crest Icon + Thin Ring Spinner */}
      <div className="relative mb-5 h-16 w-16 flex items-center justify-center shrink-0">
        <div
          className={`absolute inset-0 rounded-full border-2 border-slate-800 ${spinnerAccent} animate-spin`}
          aria-hidden="true"
        />
        <div className="relative h-12 w-12 rounded-full bg-slate-950 border border-slate-700/80 shadow-md flex items-center justify-center overflow-hidden p-0.5">
          {!logoError ? (
            <img
              src={logoSrc}
              alt="Tagoloan Water District"
              referrerPolicy="no-referrer"
              loading="eager"
              decoding="sync"
              className="h-full w-full object-cover rounded-full"
              onError={handleLogoError}
            />
          ) : (
            <Droplet className="h-5 w-5 text-sky-400" />
          )}
        </div>
      </div>

      {/* Quiet, Clear Typography */}
      <div className="space-y-1 w-full">
        <p className="text-sm font-semibold text-slate-100 leading-snug">{resolvedTitle}</p>
        {resolvedSubtitle && (
          <p className="text-xs text-slate-400 leading-relaxed max-w-xs mx-auto">
            {resolvedSubtitle}
          </p>
        )}
      </div>

      {/* Smooth Hairline Progress Track */}
      <div className="w-36 mt-4">
        <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
          <div className={`h-full w-full ${barAccent} rounded-full animate-indeterminate`} />
        </div>
      </div>
    </div>
  );

  if (variant === 'fullscreen') {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/95 backdrop-blur-xs p-4 animate-fade-in">
        {innerContent}
      </div>
    );
  }

  return (
    <div
      className={`w-full ${minHeightClass} flex items-center justify-center bg-slate-900 border border-slate-800 rounded-2xl animate-fade-in`}
    >
      {innerContent}
    </div>
  );
};

export default DataLoadingIndicator;
