import React, { useState } from 'react';
import { Droplet } from 'lucide-react';

const OFFICIAL_LOGO_URL = 'https://lh3.googleusercontent.com/d/1R8aOCfamLWF4BN_r3Nk02-6juOR6Zqjg';
const FALLBACK_LOGO_URL = 'https://drive.google.com/thumbnail?id=1R8aOCfamLWF4BN_r3Nk02-6juOR6Zqjg&sz=w500';

// Keep resolved logo URL at module level so the crest stays steady across mounts without blinking
let resolvedCrestUrl = OFFICIAL_LOGO_URL;
let crestFailedPermanently = false;

if (typeof window !== 'undefined') {
  const preloadImg = new Image();
  preloadImg.referrerPolicy = 'no-referrer';
  preloadImg.src = OFFICIAL_LOGO_URL;
  preloadImg.onerror = () => {
    resolvedCrestUrl = FALLBACK_LOGO_URL;
    const fallbackImg = new Image();
    fallbackImg.referrerPolicy = 'no-referrer';
    fallbackImg.src = FALLBACK_LOGO_URL;
  };
}

interface GlobalLoadingSpinnerProps {
  message?: string;
  subtext?: string;
  subMessage?: string;
  fullScreen?: boolean;
  fullscreen?: boolean;
  minimal?: boolean;
  progress?: number;
}

export const GlobalLoadingSpinner: React.FC<GlobalLoadingSpinnerProps> = ({
  message = 'Loading Tagoloan Water District...',
  subtext,
  subMessage,
  fullScreen,
  fullscreen,
  minimal = false,
  progress,
}) => {
  const [logoSrc, setLogoSrc] = useState(resolvedCrestUrl);
  const [logoError, setLogoError] = useState(crestFailedPermanently);

  const isFullScreen = fullScreen ?? fullscreen ?? true;
  const displaySubtext = subtext ?? subMessage ?? 'Preparing your workspace and records...';

  const clampedProgress =
    typeof progress === 'number' ? Math.max(0, Math.min(100, progress)) : undefined;

  const content = (
    <div
      className="flex flex-col items-center justify-center px-4 py-6 sm:p-6 text-center max-w-sm w-full mx-auto"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      {/* Steady Institutional Crest Icon + Smooth Outer Progress Ring */}
      <div className="relative mb-5 sm:mb-6 h-20 w-20 flex items-center justify-center shrink-0">
        <div
          className="absolute inset-0 rounded-full border-2 border-slate-800 border-t-sky-400 animate-spin"
          aria-hidden="true"
        />
        <div className="relative h-16 w-16 rounded-full bg-slate-900 border border-slate-700/80 shadow-lg flex items-center justify-center overflow-hidden p-0.5">
          {!logoError ? (
            <img
              src={logoSrc}
              alt="Tagoloan Water District"
              referrerPolicy="no-referrer"
              loading="eager"
              decoding="sync"
              className="h-full w-full object-cover rounded-full"
              onError={() => {
                if (logoSrc !== FALLBACK_LOGO_URL) {
                  resolvedCrestUrl = FALLBACK_LOGO_URL;
                  setLogoSrc(FALLBACK_LOGO_URL);
                } else {
                  crestFailedPermanently = true;
                  setLogoError(true);
                }
              }}
            />
          ) : (
            <Droplet className="h-6 w-6 text-sky-400" />
          )}
        </div>
      </div>

      {/* Clear Institutional Typography */}
      <div className="space-y-1.5 w-full">
        {!minimal && (
          <p className="text-xs font-semibold text-sky-400 tracking-wide">
            Tagoloan Water District
          </p>
        )}
        <h3 className="text-sm sm:text-base font-semibold text-slate-100 leading-snug">
          {message}
        </h3>
        {!minimal && displaySubtext && (
          <p className="text-xs text-slate-400 leading-relaxed max-w-xs mx-auto">
            {displaySubtext}
          </p>
        )}
      </div>

      {/* Smooth Thin Progress Track */}
      <div className="w-40 sm:w-44 mt-5">
        <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
          {typeof clampedProgress === 'number' ? (
            <div
              className="h-full bg-sky-400 rounded-full transition-all duration-300"
              style={{ width: `${clampedProgress}%` }}
            />
          ) : (
            <div className="h-full w-full bg-sky-400/85 rounded-full animate-indeterminate" />
          )}
        </div>
      </div>

      {!minimal && (
        <p className="mt-5 text-[11px] text-slate-500">
          Misamis Oriental · Official Utility Portal
        </p>
      )}
    </div>
  );

  if (isFullScreen) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/95 backdrop-blur-xs p-4">
        {content}
      </div>
    );
  }

  return (
    <div className="w-full py-10 sm:py-12 px-4 flex items-center justify-center">
      {content}
    </div>
  );
};

export default GlobalLoadingSpinner;
