'use client';

import React from 'react';
import { AlertCircle, Check } from 'lucide-react';
import type { PasswordEvaluation } from '@/lib/password-policy';

export interface PasswordExtraCheck {
  id: string;
  label: string;
  ok: boolean;
}

interface PasswordStrengthChecklistProps {
  evaluation: PasswordEvaluation;
  extraChecks?: PasswordExtraCheck[];
  compact?: boolean;
}

const SCORE_COLORS: Record<1 | 2 | 3 | 4, { bar: string; text: string }> = {
  1: { bar: 'bg-red-500', text: 'text-red-600' },
  2: { bar: 'bg-amber-500', text: 'text-amber-600' },
  3: { bar: 'bg-emerald-500', text: 'text-emerald-700' },
  4: { bar: 'bg-[#0f5238]', text: 'text-[#0f5238]' },
};

export function PasswordStrengthChecklist({
  evaluation,
  extraChecks = [],
  compact = false,
}: PasswordStrengthChecklistProps) {
  const { score, strengthLabel, checks } = evaluation;
  const visibleCoreChecks = checks.filter((c) => c.alwaysShow);
  const failedSecurityChecks = checks.filter((c) => !c.alwaysShow && !c.ok);

  const activeStyle = score > 0 ? SCORE_COLORS[score as 1 | 2 | 3 | 4] : null;

  return (
    <div className={compact ? 'space-y-2' : 'space-y-2.5'}>
      {/* Strength Meter Bar */}
      {score > 0 && activeStyle && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-gray-500 font-medium">ความแข็งแรงของรหัสผ่าน</span>
            <span className={`font-bold ${activeStyle.text}`}>{strengthLabel}</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {[1, 2, 3, 4].map((level) => (
              <div
                key={level}
                className={`h-1.5 rounded-full transition-all duration-200 ${
                  level <= score ? activeStyle.bar : 'bg-gray-200'
                }`}
              />
            ))}
          </div>
        </div>
      )}

      {/* Core Policy Checklist */}
      <ul
        className={
          compact
            ? 'grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1'
            : 'space-y-1.5'
        }
      >
        {visibleCoreChecks.map((rule) => (
          <li
            key={rule.id}
            className={`flex items-center gap-2 transition-colors ${
              compact ? 'text-[11px]' : 'text-xs'
            } ${rule.ok ? 'text-emerald-700 font-medium' : 'text-gray-400'}`}
          >
            <span
              className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 transition-all ${
                rule.ok ? 'bg-emerald-500 scale-100' : 'bg-gray-200 scale-90'
              }`}
            >
              <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
            </span>
            <span className="leading-snug">{rule.label}</span>
          </li>
        ))}

        {extraChecks.map((rule) => (
          <li
            key={rule.id}
            className={`flex items-center gap-2 transition-colors ${
              compact ? 'text-[11px]' : 'text-xs'
            } ${rule.ok ? 'text-emerald-700 font-medium' : 'text-gray-400'}`}
          >
            <span
              className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 transition-all ${
                rule.ok ? 'bg-emerald-500 scale-100' : 'bg-gray-200 scale-90'
              }`}
            >
              <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
            </span>
            <span className="leading-snug">{rule.label}</span>
          </li>
        ))}
      </ul>

      {/* Contextual Security Warnings (only shown when violated) */}
      {failedSecurityChecks.length > 0 && (
        <div className="p-2.5 rounded-xl bg-red-50/90 border border-red-200/80 space-y-1">
          {failedSecurityChecks.map((warn) => (
            <p
              key={warn.id}
              className="flex items-center gap-1.5 text-[11px] text-red-700 font-medium"
            >
              <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
              <span>{warn.label}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
