import React from 'react';

export interface SkeletonProps {
  className?: string;
  rows?: number;
}

export const Skeleton: React.FC<SkeletonProps> = ({ className = 'h-4 w-full', rows = 1 }) => {
  return (
    <div className="space-y-2" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className={`animate-pulse rounded-btn bg-[#E2E8F0] ${className}`}
        />
      ))}
    </div>
  );
};
