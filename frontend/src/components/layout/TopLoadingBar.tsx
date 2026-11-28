import React from 'react';
import { useLoadingStore } from '../../store/loadingStore';

export const TopLoadingBar: React.FC = () => {
  const { isLoading, progress } = useLoadingStore();

  if (!isLoading && progress === 0) return null;

  const displayPercent = Math.min(100, Math.max(10, Math.round(progress)));

  // SVG circular ring calculations (radius 30, circumference ~ 188.5)
  const radius = 30;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (displayPercent / 100) * circumference;

  return (
    <div className="fixed inset-0 z-[9999] pointer-events-none select-none flex items-center justify-center">
      {/* 1. Slim glowing ambient line at top edge */}
      <div className="fixed top-0 left-0 right-0 w-full bg-slate-200/20 dark:bg-slate-800/20 h-1 overflow-hidden pointer-events-none">
        <div
          className="h-full bg-gradient-to-r from-pink-500 via-purple-500 to-indigo-600 shadow-md shadow-pink-500/40 transition-all duration-200 ease-out"
          style={{ width: `${displayPercent}%` }}
        />
      </div>

      {/* 2. Centered Circular Progress Glassmorphic Card */}
      <div className="bg-slate-900/90 dark:bg-slate-950/90 backdrop-blur-md text-white p-5 rounded-2xl shadow-2xl border border-slate-700/60 flex flex-col items-center justify-center space-y-3 min-w-[200px] animate-in fade-in zoom-in-95 duration-150">
        {/* SVG Circular Ring with Live % */}
        <div className="relative w-20 h-20 flex items-center justify-center">
          <svg className="w-full h-full -rotate-90 transform" viewBox="0 0 72 72">
            <defs>
              <linearGradient id="circleProgressGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ec4899" />
                <stop offset="100%" stopColor="#6366f1" />
              </linearGradient>
            </defs>
            {/* Background Track Circle */}
            <circle
              cx="36"
              cy="36"
              r={radius}
              stroke="currentColor"
              strokeWidth="5"
              fill="transparent"
              className="text-slate-800"
            />
            {/* Animated Progress Ring */}
            <circle
              cx="36"
              cy="36"
              r={radius}
              stroke="url(#circleProgressGradient)"
              strokeWidth="5"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              strokeLinecap="round"
              fill="transparent"
              className="transition-all duration-200 ease-out"
            />
          </svg>

          {/* Centered Percentage */}
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-sm font-black font-mono tracking-tight text-white">
              {displayPercent}%
            </span>
          </div>
        </div>

        {/* Text Caption */}
        <div className="text-center space-y-0.5">
          <div className="flex items-center justify-center space-x-1.5 text-xs font-bold text-slate-200">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-pink-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-pink-500" />
            </span>
            <span>Loading Store Data...</span>
          </div>
          <p className="text-[10px] text-slate-400 font-medium">
            You can freely navigate pages
          </p>
        </div>
      </div>
    </div>
  );
};
