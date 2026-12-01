'use client';

import React, { useMemo } from 'react';
import { Briefcase } from 'lucide-react';
import CustomDropdown, { type DropdownOption } from '@/components/ui/CustomDropdown';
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
  const options = useMemo(() => getCostCenterOptionsForJobType(jobType), [jobType]);
  const selectedOption = options.find((opt) => opt.value === value) || options[0];

  const dropdownOptions = useMemo<DropdownOption[]>(
    () =>
      options.map((opt) => ({
        value: opt.value,
        label: opt.itemNumber,
        sublabel: opt.description,
        ...(suggestedValue === opt.value
          ? { badge: 'แนะนำ', badgeClass: 'bg-emerald-50 text-emerald-700' }
          : {}),
      })),
    [options, suggestedValue]
  );

  return (
    <div
      className={`${
        compact
          ? 'p-3 rounded-xl bg-gray-50/80 border border-gray-200/90'
          : 'p-3.5 sm:p-4 rounded-2xl bg-white border border-gray-200/90 shadow-xs'
      } flex flex-col gap-2 transition-opacity ${
        isLocked ? 'pointer-events-none opacity-45 select-none' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label className="flex items-center gap-1.5 text-xs font-bold text-gray-900">
          <Briefcase className="w-3.5 h-3.5 shrink-0" style={{ color: themeColor }} />
          <span>D365 ItemNumber (หมวดค่าใช้จ่าย)</span>
        </label>
        {selectedOption && (
          <span className="text-[10px] font-medium text-gray-500">
            {selectedOption.label}
          </span>
        )}
      </div>

      <CustomDropdown
        value={value}
        onChange={(next) => onChange(next as JobCostCenter)}
        options={dropdownOptions}
        placeholder="เลือก D365 ItemNumber"
        icon={Briefcase}
        disabled={isLocked}
        className="w-full"
        buttonClassName="bg-white font-mono"
        dropdownWidth="w-full min-w-[260px]"
      />

      {selectedOption && (
        <p className="text-[11px] text-gray-500 leading-snug">
          {selectedOption.description}
        </p>
      )}
    </div>
  );
}
