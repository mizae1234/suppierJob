'use client';

import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { VatType } from '@/lib/car-wash-rates';
import { WashOrderFinancials } from '../_types';

interface WashOrderSummaryBarProps {
  financials: WashOrderFinancials;
  vatType: VatType;
  themePrimary: string;
}

export function WashOrderSummaryBar({
  financials,
  vatType,
  themePrimary,
}: WashOrderSummaryBarProps) {
  return (
    <div className="px-4 py-3.5 sm:px-5 sm:py-4 rounded-xl border border-gray-200/90 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4 mt-1">
      <div className="flex flex-col gap-1 min-w-0">
        {/* Breakdown line */}
        <div className="flex items-center gap-2 flex-wrap text-xs text-gray-500">
          <span>
            ค่าบริการ{' '}
            <strong className="font-mono tabular-nums font-semibold text-gray-700">
              ฿{financials.subtotal.toLocaleString()}
            </strong>
          </span>
          <span className="text-gray-300">·</span>
          {vatType === 'VAT_7' ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200/80 font-semibold leading-none">
                VAT 7%
              </span>
              <strong className="font-mono tabular-nums font-semibold text-gray-700">
                +฿{financials.vatAmount.toLocaleString()}
              </strong>
            </span>
          ) : (
            <span className="text-[11px] text-gray-400">ไม่มี VAT</span>
          )}
        </div>

        {/* Hero Grand Total */}
        <div className="flex items-baseline gap-2">
          <span className="text-xs font-semibold text-gray-600">ยอดสุทธิรวมทั้งสิ้น</span>
          <span
            className="text-2xl font-extrabold font-mono tabular-nums tracking-tight"
            style={{ color: themePrimary }}
          >
            ฿{financials.grandTotal.toLocaleString()}
          </span>
        </div>
      </div>

      <button
        type="submit"
        className="h-10 px-5 rounded-xl text-white text-xs font-bold shadow-xs transition-all hover:opacity-90 active:scale-[0.98] cursor-pointer inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 w-full sm:w-auto"
        style={{ backgroundColor: themePrimary }}
      >
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>บันทึก Order &amp; ออกใบสั่งงาน</span>
      </button>
    </div>
  );
}
