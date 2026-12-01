'use client';

import React from 'react';
import { Briefcase, Check } from 'lucide-react';
import {
  getCostCenterOptionsForJobType,
  type JobCostCenter,
} from '@/lib/d365/service-items';

interface CostCenterSelectorProps {
  jobType: 'CAR_WASH' | 'VEHICLE_SLIDE';
  value: JobCostCenter;
  suggestedValue?: JobCostCenter;
  onChange: (value: JobCostCenter) => void;
  isLocked?: boolean;
  themeColor?: string;
  compact?: boolean;
}

export function CostCenterSelector({
  jobType,
  value,
  suggestedValue,
  onChange,
  isLocked = false,
  themeColor = '#0f5238',
  compact = false,
}: CostCenterSelectorProps) {
  const options = getCostCenterOptionsForJobType(jobType);
  const selectedOption = options.find((opt) => opt.value === value) || options[0];

  const gridColsClass =
    options.length === 4 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3';

  return (
    <div
      className={`${
        compact
          ? 'p-3.5 rounded-xl bg-gray-50/80 border border-gray-200/90'
          : 'p-3.5 sm:p-4 rounded-2xl bg-white border border-gray-200/90 shadow-xs'
      } flex flex-col gap-2.5 transition-opacity ${
        isLocked ? 'pointer-events-none opacity-45 select-none' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-xs font-bold text-gray-900">
          <Briefcase className="w-3.5 h-3.5 shrink-0" style={{ color: themeColor }} />
          <span>แผนก / หมวดค่าใช้จ่าย (D365 ItemNumber)</span>
        </div>
        {selectedOption && (
          <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200/80">
            {selectedOption.itemNumber}
          </span>
        )}
      </div>

      <div className={`grid ${gridColsClass} gap-2`}>
        {options.map((opt) => {
          const isSelected = opt.value === value;
          const isSuggested = suggestedValue === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              title={opt.description}
              className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col gap-1 ${
                isSelected
                  ? 'border-[#0f5238] bg-emerald-50/80 ring-1 ring-emerald-500/20 shadow-2xs'
                  : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50/80'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-bold text-gray-900 truncate">
                  {opt.shortLabel}
                </span>
                {isSelected ? (
                  <span
                    className="w-3.5 h-3.5 rounded-full text-white flex items-center justify-center shrink-0"
                    style={{ backgroundColor: themeColor }}
                  >
                    <Check className="w-2 h-2 stroke-[3]" />
                  </span>
                ) : isSuggested ? (
                  <span className="text-[9px] font-semibold text-gray-500 bg-gray-100 px-1 py-0.2 rounded shrink-0">
                    แนะนำ
                  </span>
                ) : null}
              </div>
              <span className="font-mono text-[10px] text-gray-500 truncate">
                {opt.itemNumber}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
