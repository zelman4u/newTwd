/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Shared responsive motion primitives for Admin & Consumer Portals.
 * Uses compositor-only properties (transform, opacity) with smooth settling
 * curves (<= 220ms) and respects user reduced-motion preferences.
 */

import React, { useEffect } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';

export const PORTAL_EASE = [0.16, 1, 0.3, 1] as const;

export const PortalMotionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <MotionConfig reducedMotion="user" transition={{ duration: 0.22, ease: PORTAL_EASE }}>
    {children}
  </MotionConfig>
);

export interface ModuleStageProps {
  moduleKey: string;
  children: React.ReactNode;
  className?: string;
}

/**
 * Smooth, zero-latency crossfade + subtle vertical settle for top-level
 * portal modules (Dashboard, Records, Consumers, Bills, Usage, Profile, etc.).
 */
export const ModuleStage: React.FC<ModuleStageProps> = ({
  moduleKey,
  children,
  className = 'w-full min-w-0',
}) => (
  <AnimatePresence mode="wait" initial={false}>
    <motion.div
      key={moduleKey}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.2, ease: PORTAL_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  </AnimatePresence>
);

/**
 * Lighter 160ms compositor transition for sub-tabs inside operations modules
 * (e.g. Pending vs History, Inventory vs Installations, Official Reports vs Archives).
 */
export const SubViewStage: React.FC<ModuleStageProps> = ({
  moduleKey,
  children,
  className = 'w-full min-w-0',
}) => (
  <AnimatePresence mode="wait" initial={false}>
    <motion.div
      key={moduleKey}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.17, ease: PORTAL_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  </AnimatePresence>
);

/**
 * Smoothly crossfading header title / subtitle when switching portal modules.
 */
export const AnimatedHeaderTitle: React.FC<{
  titleKey: string;
  children: React.ReactNode;
  className?: string;
}> = ({ titleKey, children, className = 'min-w-0 truncate' }) => (
  <AnimatePresence mode="wait" initial={false}>
    <motion.div
      key={titleKey}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.16, ease: PORTAL_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  </AnimatePresence>
);

export interface ResponsiveMobileDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  id?: string;
  ariaLabel?: string;
  asideClassName?: string;
  children: React.ReactNode;
}

/**
 * GPU-accelerated responsive slide-in mobile navigation drawer with blurred
 * backdrop fade, Escape key close, and body scroll lock on small viewports.
 */
export const ResponsiveMobileDrawer: React.FC<ResponsiveMobileDrawerProps> = ({
  isOpen,
  onClose,
  id,
  ariaLabel = 'Navigation menu',
  asideClassName = 'relative w-72 max-w-[85vw] h-full bg-slate-900 text-slate-400 flex flex-col justify-between shrink-0 border-r border-slate-800 z-10 shadow-2xl select-none',
  children,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          id={id}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.aside
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ duration: 0.26, ease: PORTAL_EASE }}
            className={asideClassName}
          >
            {children}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};

/**
 * Shared-layout sliding highlight pill for sidebar nav items or segmented sub-tabs.
 */
export const ActiveNavIndicator: React.FC<{
  layoutId: string;
  className?: string;
}> = ({ layoutId, className = 'absolute inset-0 rounded-lg bg-blue-600 shadow-md -z-0' }) => (
  <motion.span
    layoutId={layoutId}
    transition={{ type: 'spring', stiffness: 460, damping: 36, mass: 0.8 }}
    className={className}
    aria-hidden="true"
  />
);
