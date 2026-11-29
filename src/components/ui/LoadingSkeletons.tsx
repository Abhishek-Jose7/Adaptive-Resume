"use client";

import React from "react";

interface ShimmerBarProps {
  className?: string;
  dark?: boolean;
}

export function ShimmerBar({ className = "h-4 w-full", dark = false }: ShimmerBarProps) {
  return <div aria-hidden="true" className={`${dark ? "ar-skeleton-dark" : "ar-skeleton"} ${className}`} />;
}

export function InlineSpinner({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 rounded-full border-2 border-current border-t-transparent animate-spin ${className}`}
    />
  );
}

export function DashboardPageSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading page">
      <div className="flex flex-col gap-3 border-b border-rule pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2.5">
          <ShimmerBar className="h-3 w-28" />
          <ShimmerBar className="h-8 w-56 sm:w-72" />
          <ShimmerBar className="h-4 w-80 max-w-full" />
        </div>
        <ShimmerBar className="h-10 w-36" />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="panel p-5 space-y-4 lg:col-span-7">
          <div className="flex items-center justify-between">
            <ShimmerBar className="h-5 w-44" />
            <ShimmerBar className="h-5 w-20" />
          </div>
          <ShimmerBar className="h-32 w-full" />
          <div className="flex justify-between pt-2">
            <ShimmerBar className="h-4 w-28" />
            <ShimmerBar className="h-9 w-36" />
          </div>
        </div>

        <div className="panel p-5 space-y-3.5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <ShimmerBar className="h-5 w-36" />
            <ShimmerBar className="h-5 w-16" />
          </div>
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="flex items-center gap-3 border-t border-rule pt-3">
              <ShimmerBar className="h-9 w-9 shrink-0 rounded" />
              <div className="flex-1 space-y-1.5">
                <ShimmerBar className="h-4 w-3/5" />
                <ShimmerBar className="h-3 w-2/5" />
              </div>
              <ShimmerBar className="h-5 w-16 shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function VaultListSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading Career Vault">
      <div className="flex flex-wrap items-center gap-2">
        {[64, 96, 88, 78, 68, 102, 74].map((w, idx) => (
          <div
            key={idx}
            aria-hidden="true"
            className="ar-skeleton h-8 rounded-full"
            style={{ width: `${w}px` }}
          />
        ))}
      </div>

      <div className="space-y-3">
        {[0, 1, 2, 3].map((card) => (
          <div key={card} className="panel px-5 py-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-2 flex-1 min-w-[220px]">
                <div className="flex items-center gap-2">
                  <ShimmerBar className="h-5 w-20" />
                  <ShimmerBar className="h-5 w-48" />
                </div>
                <ShimmerBar className="h-3.5 w-60 max-w-full" />
              </div>
              <div className="flex items-center gap-2">
                <ShimmerBar className="h-7 w-16" />
                <ShimmerBar className="h-7 w-7" />
              </div>
            </div>
            <div className="space-y-2 border-t border-rule pt-3">
              <ShimmerBar className="h-3.5 w-11/12" />
              <ShimmerBar className="h-3.5 w-4/5" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ResumeListSkeleton() {
  return (
    <div className="panel" role="status" aria-label="Loading resumes">
      <div className="plate-caption">
        <ShimmerBar className="h-3.5 w-24" />
        <ShimmerBar className="h-3.5 w-28" />
      </div>
      <ul className="divide-y divide-rule">
        {[0, 1, 2, 3].map((item) => (
          <li key={item} className="flex items-center gap-4 px-4 py-4 sm:px-5">
            <ShimmerBar className="h-10 w-8 shrink-0 rounded-sm" />
            <div className="flex-1 space-y-2 min-w-0">
              <ShimmerBar className="h-4 w-56 max-w-[85%]" />
              <ShimmerBar className="h-3 w-32" />
            </div>
            <div className="hidden sm:flex items-center gap-2">
              <ShimmerBar className="h-8 w-8" />
              <ShimmerBar className="h-8 w-8" />
              <ShimmerBar className="h-8 w-14" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function CoverLetterListSkeleton() {
  return (
    <div className="panel" role="status" aria-label="Loading cover letters">
      <div className="plate-caption">
        <ShimmerBar className="h-3.5 w-20" />
        <ShimmerBar className="h-3.5 w-24" />
      </div>
      <ul className="divide-y divide-rule">
        {[0, 1, 2, 3].map((row) => (
          <li key={row} className="flex items-center gap-3 px-4 py-4 sm:px-5">
            <div className="flex-1 space-y-2 min-w-0">
              <ShimmerBar className="h-4 w-64 max-w-[85%]" />
              <ShimmerBar className="h-3 w-40" />
            </div>
            <ShimmerBar className="h-7 w-20 shrink-0" />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function KanbanBoardSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3 xl:grid-cols-5" role="status" aria-label="Loading applications">
      {[0, 1, 2, 3, 4].map((col) => (
        <div key={col} className="panel p-3.5 space-y-3">
          <div className="flex items-center justify-between border-b border-rule pb-2.5">
            <ShimmerBar className="h-4 w-20" />
            <ShimmerBar className="h-5 w-6 rounded-full" />
          </div>
          {[0, 1].map((card) => (
            <div key={card} className="border border-rule bg-paper-alt/60 p-3 space-y-2">
              <ShimmerBar className="h-4 w-4/5" />
              <ShimmerBar className="h-3 w-3/5" />
              <div className="flex items-center justify-between pt-1">
                <ShimmerBar className="h-5 w-14" />
                <ShimmerBar className="h-5 w-16" />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function SettingsFormSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading settings">
      <div className="panel p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-rule pb-3">
          <ShimmerBar className="h-5 w-48" />
          <ShimmerBar className="h-4 w-16" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {[0, 1, 2, 3].map((field) => (
            <div key={field} className="space-y-2">
              <ShimmerBar className="h-3 w-28" />
              <ShimmerBar className="h-10 w-full" />
              <ShimmerBar className="h-3 w-4/5" />
            </div>
          ))}
        </div>
      </div>
      <div className="panel p-5 space-y-3">
        <ShimmerBar className="h-5 w-40" />
        <ShimmerBar className="h-16 w-full" />
      </div>
    </div>
  );
}

export function DetailDocumentSkeleton() {
  return (
    <div className="space-y-5" role="status" aria-label="Loading document">
      <div className="border-b border-rule pb-5 space-y-3">
        <ShimmerBar className="h-3.5 w-24" />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <ShimmerBar className="h-7 w-72 max-w-full" />
            <ShimmerBar className="h-4 w-48" />
          </div>
          <div className="flex gap-2">
            <ShimmerBar className="h-9 w-32" />
            <ShimmerBar className="h-9 w-36" />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((stat) => (
          <div key={stat} className="panel px-4 py-3 space-y-2">
            <ShimmerBar className="h-3 w-16" />
            <ShimmerBar className="h-4 w-24" />
          </div>
        ))}
      </div>

      <div className="panel p-5 space-y-3">
        <ShimmerBar className="h-5 w-44" />
        <ShimmerBar className="h-4 w-full" />
        <ShimmerBar className="h-4 w-11/12" />
        <ShimmerBar className="h-4 w-4/5" />
        <ShimmerBar className="h-32 w-full" />
      </div>
    </div>
  );
}

export function WorkspaceSplitSkeleton() {
  return (
    <div className="space-y-5" role="status" aria-label="Loading workspace">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-4">
        <div className="space-y-2">
          <ShimmerBar className="h-8 w-56" />
          <ShimmerBar className="h-4 w-80 max-w-full" />
        </div>
        <div className="flex gap-2">
          <ShimmerBar className="h-9 w-28" />
          <ShimmerBar className="h-9 w-32" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="panel p-5 space-y-4">
          <ShimmerBar className="h-5 w-40" />
          <div className="grid grid-cols-2 gap-3">
            <ShimmerBar className="h-10 w-full" />
            <ShimmerBar className="h-10 w-full" />
          </div>
          <ShimmerBar className="h-56 w-full" />
          <ShimmerBar className="h-10 w-40 ml-auto" />
        </div>
        <div className="panel p-5 space-y-4">
          <ShimmerBar className="h-5 w-44" />
          <ShimmerBar className="h-64 w-full" />
        </div>
      </div>
    </div>
  );
}
