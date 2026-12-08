import React from 'react';

interface SkeletonProps {
  className?: string;
}

const KPI_GRID_MAP: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
  4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
  5: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-5',
};

const CARDS_GRID_MAP: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 md:grid-cols-2',
  3: 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3',
  4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
};

const COL_SPAN_MAP: Record<number, string> = {
  1: 'col-span-12',
  2: 'col-span-6',
  3: 'col-span-4',
  4: 'col-span-3',
  5: 'col-span-2',
  6: 'col-span-2',
};

export const SkeletonBox: React.FC<SkeletonProps> = ({ className = '' }) => (
  <div className={`animate-pulse bg-slate-800/70 rounded-lg ${className}`} />
);

export const SkeletonCircle: React.FC<SkeletonProps> = ({ className = '' }) => (
  <div className={`animate-pulse bg-slate-800/70 rounded-full ${className}`} />
);

export const SkeletonText: React.FC<SkeletonProps & { width?: string }> = ({
  className = '',
  width = 'w-full',
}) => (
  <div className={`animate-pulse bg-slate-800/70 rounded-md h-3.5 ${width} ${className}`} />
);

/**
 * Clean Responsive Table Skeleton for Admin / Consumer / Reader tabular modules
 */
export const TableSkeleton: React.FC<{ rows?: number; cols?: number; showHeader?: boolean }> = ({
  rows = 6,
  cols = 5,
  showHeader = true,
}) => {
  const safeCols = Math.max(1, Math.min(6, cols));
  const colSpanClass = COL_SPAN_MAP[safeCols] || 'col-span-2';

  return (
    <div className="w-full bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
      {showHeader && (
        <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <SkeletonBox className="h-8 w-8 rounded-lg shrink-0" />
            <div className="space-y-1.5">
              <SkeletonText width="w-36 sm:w-40" className="h-4" />
              <SkeletonText width="w-24 sm:w-28" className="h-2.5" />
            </div>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <SkeletonBox className="h-9 flex-1 sm:w-48 rounded-lg" />
            <SkeletonBox className="h-9 w-24 rounded-lg shrink-0" />
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <div className="min-w-[540px]">
          <div className="px-4 sm:px-5 py-3 bg-slate-950/60 border-b border-slate-800 grid grid-cols-12 gap-3 sm:gap-4">
            {Array.from({ length: safeCols }).map((_, i) => (
              <div key={i} className={colSpanClass}>
                <SkeletonText width="w-20" className="h-2.5" />
              </div>
            ))}
          </div>

          <div className="divide-y divide-slate-800/70">
            {Array.from({ length: rows }).map((_, rIdx) => (
              <div key={rIdx} className="px-4 sm:px-5 py-3.5 grid grid-cols-12 gap-3 sm:gap-4 items-center">
                {Array.from({ length: safeCols }).map((_, cIdx) => (
                  <div key={cIdx} className={`${colSpanClass} space-y-1.5`}>
                    {cIdx === 0 ? (
                      <div className="flex items-center gap-2.5">
                        <SkeletonCircle className="h-8 w-8 shrink-0" />
                        <div className="space-y-1.5 flex-1">
                          <SkeletonText width="w-24" className="h-3.5" />
                          <SkeletonText width="w-16" className="h-2.5" />
                        </div>
                      </div>
                    ) : (
                      <SkeletonText width={cIdx % 2 === 0 ? 'w-20' : 'w-16'} className="h-3.5" />
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * Clean Responsive KPI Stat Cards Skeleton
 */
export const KpiCardsSkeleton: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <div className={`grid ${KPI_GRID_MAP[count] || 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'} gap-4`}>
    {Array.from({ length: count }).map((_, i) => (
      <div
        key={i}
        className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3"
      >
        <div className="space-y-2.5 flex-1 min-w-0">
          <SkeletonText width="w-24" className="h-3" />
          <SkeletonBox className="h-7 w-28" />
          <SkeletonText width="w-20" className="h-2.5" />
        </div>
        <SkeletonBox className="h-10 w-10 rounded-xl shrink-0" />
      </div>
    ))}
  </div>
);

/**
 * Clean Dashboard / Overview Skeleton
 */
export const DashboardSkeleton: React.FC = () => (
  <div className="space-y-5 sm:space-y-6 w-full">
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="space-y-2 min-w-0">
        <SkeletonText width="w-32" className="h-3" />
        <SkeletonBox className="h-7 w-48 sm:w-64" />
        <SkeletonText width="w-56 sm:w-72" className="h-3" />
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <SkeletonBox className="h-10 w-28 rounded-xl" />
        <SkeletonBox className="h-10 w-32 rounded-xl" />
      </div>
    </div>

    <KpiCardsSkeleton count={4} />

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <SkeletonText width="w-36 sm:w-40" className="h-4" />
          <SkeletonBox className="h-8 w-24 rounded-lg" />
        </div>
        <SkeletonBox className="h-52 w-full rounded-xl" />
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <SkeletonText width="w-36" className="h-4" />
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <SkeletonBox className="h-8 w-8 rounded-lg shrink-0" />
              <div className="flex-1 space-y-1.5">
                <SkeletonText width="w-3/4" className="h-3" />
                <SkeletonText width="w-1/2" className="h-2.5" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  </div>
);

/**
 * Clean Responsive Cards Grid Skeleton
 */
export const CardsGridSkeleton: React.FC<{ count?: number; columns?: number }> = ({
  count = 6,
  columns = 3,
}) => (
  <div className={`grid ${CARDS_GRID_MAP[columns] || 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'} gap-4`}>
    {Array.from({ length: count }).map((_, i) => (
      <div
        key={i}
        className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <SkeletonText width="w-24" className="h-3" />
          <SkeletonText width="w-16" className="h-3" />
        </div>
        <div className="space-y-2">
          <SkeletonText width="w-3/4" className="h-4" />
          <SkeletonText width="w-full" className="h-3" />
          <SkeletonText width="w-5/6" className="h-3" />
        </div>
        <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
          <SkeletonText width="w-28" className="h-3" />
          <SkeletonBox className="h-7 w-16 rounded-lg" />
        </div>
      </div>
    ))}
  </div>
);

/**
 * Clean Form / Profile Skeleton
 */
export const FormSkeleton: React.FC = () => (
  <div className="max-w-3xl mx-auto bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-6">
    <div className="flex items-center gap-4 pb-5 border-b border-slate-800">
      <SkeletonCircle className="h-12 w-12 sm:h-14 sm:w-14 shrink-0" />
      <div className="space-y-2 flex-1 min-w-0">
        <SkeletonText width="w-40 sm:w-48" className="h-4" />
        <SkeletonText width="w-52 sm:w-64" className="h-3" />
      </div>
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="space-y-2">
          <SkeletonText width="w-24" className="h-3" />
          <SkeletonBox className="h-10 w-full rounded-xl" />
        </div>
      ))}
    </div>
    <div className="pt-4 border-t border-slate-800 flex flex-wrap justify-end gap-3">
      <SkeletonBox className="h-10 w-24 rounded-xl" />
      <SkeletonBox className="h-10 w-36 rounded-xl" />
    </div>
  </div>
);

/**
 * Clean Meter Reader Mobile Skeleton
 */
export const ReaderMobileSkeleton: React.FC = () => (
  <div className="max-w-md mx-auto space-y-4">
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <SkeletonText width="w-32" className="h-4" />
        <SkeletonText width="w-16" className="h-3" />
      </div>
      <SkeletonBox className="h-10 w-full rounded-xl" />
    </div>
    {Array.from({ length: 4 }).map((_, i) => (
      <div key={i} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <SkeletonCircle className="h-9 w-9 shrink-0" />
            <div className="space-y-1.5">
              <SkeletonText width="w-28 sm:w-32" className="h-3.5" />
              <SkeletonText width="w-20 sm:w-24" className="h-2.5" />
            </div>
          </div>
          <SkeletonBox className="h-8 w-20 rounded-lg shrink-0" />
        </div>
      </div>
    ))}
  </div>
);

/**
 * Clean Consumer Portal Workspace Skeleton
 */
export const ConsumerPortalSkeleton: React.FC = () => (
  <div className="space-y-5 sm:space-y-6 w-full">
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="space-y-2 min-w-0">
        <SkeletonText width="w-32 sm:w-36" className="h-3" />
        <SkeletonBox className="h-7 w-48 sm:w-56" />
        <SkeletonText width="w-56 sm:w-64" className="h-3" />
      </div>
      <div className="flex items-center gap-2.5">
        <SkeletonBox className="h-10 w-32 rounded-xl" />
      </div>
    </div>
    <KpiCardsSkeleton count={3} />
    <TableSkeleton rows={5} cols={5} />
  </div>
);
