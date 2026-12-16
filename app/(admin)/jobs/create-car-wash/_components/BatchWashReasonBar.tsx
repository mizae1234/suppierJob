'use client';

import React, { useState } from 'react';
import { Check, CheckCheck, Pencil, X } from 'lucide-react';
import { CAR_WASH_REASONS } from '../_utils';

interface BatchWashReasonBarProps {
  selectedCount: number;
  batchReason: string;
  /** เหตุผลร่วมปัจจุบันกรณีรถทุกคันที่เลือกใช้เหตุผลเดียวกัน (null = หลายเหตุผลคละกัน) */
  sharedReason?: string | null;
  onBatchReasonChange: (reason: string) => void;
  onApplyToAll: (customReasonValue?: string) => void;
}

const PRESET_VALUES = new Set(CAR_WASH_REASONS.map((r) => r.value));

export function BatchWashReasonBar({
  selectedCount,
  batchReason,
  sharedReason,
  onBatchReasonChange,
  onApplyToAll,
}: BatchWashReasonBarProps) {
  const [isEditingCustom, setIsEditingCustom] = useState(false);
  const [customText, setCustomText] = useState('');

  const activeValue =
    sharedReason !== undefined
      ? sharedReason?.trim() || null
      : batchReason.trim() || null;

  const isCustomActive = Boolean(activeValue && !PRESET_VALUES.has(activeValue));

  const handleSelectPreset = (reasonValue: string) => {
    setIsEditingCustom(false);
    onBatchReasonChange(reasonValue);
    onApplyToAll(reasonValue);
  };

  const handleOpenCustom = () => {
    setCustomText(isCustomActive && activeValue ? activeValue : '');
    setIsEditingCustom((prev) => !prev);
  };

  const handleApplyCustom = () => {
    const trimmed = customText.trim();
    if (!trimmed) return;
    onBatchReasonChange(trimmed);
    onApplyToAll(trimmed);
    setIsEditingCustom(false);
  };

  return (
    <div className="px-3.5 py-2.5 rounded-xl bg-gray-50/80 border border-gray-200/80 flex flex-col gap-2">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-xs text-gray-600 shrink-0">
          <CheckCheck className="w-3.5 h-3.5 text-gray-400 shrink-0" />
          <span className="font-semibold text-gray-700">กำหนดเหตุผลทุกคัน</span>
          <span className="text-[11px] text-gray-400">({selectedCount} คัน)</span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {CAR_WASH_REASONS.map((r) => {
            const isActive = activeValue === r.value && !isEditingCustom;
            return (
              <button
                key={r.value}
                type="button"
                onClick={() => handleSelectPreset(r.value)}
                className={`h-7 px-2.5 rounded-lg border text-xs transition-all inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98] ${
                  isActive
                    ? 'bg-emerald-50 border-emerald-300 text-[#0f5238] font-semibold shadow-2xs'
                    : 'bg-white border-gray-200 text-gray-600 font-medium hover:border-gray-300 hover:text-gray-900'
                }`}
              >
                {isActive && <Check className="w-3 h-3 stroke-[2.5] shrink-0" />}
                <span>{r.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={handleOpenCustom}
            className={`h-7 px-2.5 rounded-lg border text-xs transition-all inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98] max-w-[180px] ${
              isEditingCustom || isCustomActive
                ? 'bg-emerald-50 border-emerald-300 text-[#0f5238] font-semibold shadow-2xs'
                : 'bg-white border-dashed border-gray-300 text-gray-600 font-medium hover:border-gray-400 hover:text-gray-900'
            }`}
            title={isCustomActive && activeValue ? activeValue : 'ระบุเหตุผลอื่นๆ เอง'}
          >
            <Pencil className="w-3 h-3 shrink-0" />
            <span className="truncate">
              {isCustomActive && activeValue && !isEditingCustom
                ? `อื่นๆ: ${activeValue}`
                : 'อื่นๆ'}
            </span>
          </button>
        </div>
      </div>

      {isEditingCustom && (
        <div className="flex items-center gap-1.5 pt-1 border-t border-gray-200/70">
          <input
            type="text"
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleApplyCustom();
              } else if (e.key === 'Escape') {
                setIsEditingCustom(false);
              }
            }}
            placeholder="พิมพ์เหตุผลการล้างสำหรับรถทุกคัน..."
            autoFocus
            maxLength={120}
            className="flex-1 h-8 px-2.5 rounded-lg bg-white border border-gray-300 text-xs text-gray-800 placeholder:text-gray-400 focus:outline-none focus:border-[#0f5238] focus:ring-2 focus:ring-emerald-500/20"
          />
          <button
            type="button"
            onClick={handleApplyCustom}
            disabled={!customText.trim()}
            className="h-8 px-3 rounded-lg bg-[#0f5238] hover:bg-[#0d452f] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            ใช้กับทุกคัน
          </button>
          <button
            type="button"
            onClick={() => setIsEditingCustom(false)}
            className="h-8 w-8 rounded-lg bg-white border border-gray-200 text-gray-400 hover:text-gray-600 hover:bg-gray-100 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            title="ยกเลิก"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
