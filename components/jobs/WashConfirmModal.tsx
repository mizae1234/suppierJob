'use client';

import React from 'react';
import {
  Briefcase,
  Building2,
  Car,
  CheckCircle2,
  Loader2,
  Sparkles,
  Store,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';

export interface WashConfirmItem {
  vin: string;
  model?: string;
  licensePlate?: string;
  unitPrice?: number;
}

export interface WashConfirmModalProps {
  isOpen: boolean;
  isSubmitting: boolean;
  branchName: string;
  supplierName: string;
  requestedBy: string;
  requesterPosition?: string;
  totalItems: number;
  items?: WashConfirmItem[];
  totalEstimatedCost: number;
  subtotal?: number;
  vatType?: 'VAT_7' | 'NO_VAT';
  vatAmount?: number;
  carCategory?: 'NEW_CAR' | 'SERVICE';
  d365ItemNumber?: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function WashConfirmModal({
  isOpen,
  isSubmitting,
  branchName,
  supplierName,
  requestedBy,
  requesterPosition,
  totalItems,
  items = [],
  totalEstimatedCost,
  subtotal,
  vatType = 'NO_VAT',
  vatAmount = 0,
  carCategory = 'NEW_CAR',
  d365ItemNumber,
  onClose,
  onConfirm,
}: WashConfirmModalProps) {
  const theme = useTheme();

  if (!isOpen) return null;

  const isServiceCar = carCategory === 'SERVICE';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-gray-100 overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-gray-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor: `${theme.primary}12`,
                borderColor: `${theme.primary}30`,
                color: theme.primary,
              }}
            >
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-gray-900 leading-snug">
                ยืนยันการสั่งงานล้างรถ
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                ตรวจสอบรายละเอียดสาขา คู่ค้า และยอดค่าบริการก่อนออกใบสั่งงาน
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="w-8 h-8 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer shrink-0 disabled:opacity-40"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 flex flex-col gap-3.5 overflow-y-auto">
          {/* 1. Branch & Supplier Card */}
          <div className="p-4 rounded-2xl bg-gray-50/90 border border-gray-200/80 flex flex-col gap-3">
            <div className="flex items-start gap-2.5">
              <Building2 className="w-4 h-4 text-gray-400 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <span className="block text-[10px] font-semibold text-gray-400 leading-none mb-1">
                  สาขาผู้สั่งงาน
                </span>
                <p className="text-xs font-bold text-gray-900 leading-snug break-words">
                  {branchName || '-'}
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-gray-200/70 flex items-start gap-2.5">
              <Store className="w-4 h-4 shrink-0 mt-0.5" style={{ color: theme.primary }} />
              <div className="min-w-0 flex-1">
                <span className="block text-[10px] font-semibold text-gray-400 leading-none mb-1">
                  Supplier ผู้ให้บริการ
                </span>
                <p className="text-xs font-bold text-gray-900 leading-snug break-words">
                  {supplierName || '-'}
                </p>
              </div>
            </div>
          </div>

          {/* 2. Vehicles List Card (VIN) */}
          {items.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-white border border-gray-200/80 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-gray-600 flex items-center gap-1.5">
                  <Car className="w-3.5 h-3.5" style={{ color: theme.primary }} />
                  <span>รายการรถที่สั่งล้าง (VIN)</span>
                </span>
                <span
                  className="px-2 py-0.5 rounded-full text-[11px] font-bold border"
                  style={{
                    backgroundColor: `${theme.primary}10`,
                    borderColor: `${theme.primary}28`,
                    color: theme.primary,
                  }}
                >
                  {totalItems} คัน
                </span>
              </div>
              <div className="max-h-36 overflow-y-auto divide-y divide-gray-100 pr-0.5">
                {items.map((item) => (
                  <div
                    key={item.vin}
                    className="py-1.5 first:pt-0.5 last:pb-0.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-bold text-gray-900 tracking-wide">
                          {item.vin}
                        </span>
                        {item.licensePlate && (
                          <span className="px-1.5 py-0.2 rounded bg-gray-100 border border-gray-200 text-[10px] font-semibold text-gray-700">
                            {item.licensePlate}
                          </span>
                        )}
                      </div>
                      {item.model && (
                        <p className="text-[11px] text-gray-500 truncate mt-0.5">
                          {item.model}
                        </p>
                      )}
                    </div>
                    {typeof item.unitPrice === 'number' && (
                      <span className="font-mono font-bold text-gray-800 shrink-0 tabular-nums">
                        ฿{item.unitPrice.toLocaleString()}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 3. Order Metadata Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-gray-50/80 border border-gray-200/70 flex flex-col gap-1">
              <span className="text-[10px] font-semibold text-gray-400 flex items-center gap-1">
                {isServiceCar ? (
                  <Wrench className="w-3 h-3 text-amber-600" />
                ) : (
                  <Car className="w-3 h-3 text-emerald-600" />
                )}
                <span>ประเภทรถ</span>
              </span>
              <span className="font-bold text-gray-900 text-xs">
                {isServiceCar ? 'รถ Service (ศูนย์บริการ)' : 'รถใหม่ (Stock / PDI)'}
              </span>
            </div>

            {d365ItemNumber && (
              <div className="p-3 rounded-xl bg-gray-50/80 border border-gray-200/70 flex flex-col gap-1">
                <span className="text-[10px] font-semibold text-gray-400 flex items-center gap-1">
                  <Briefcase className="w-3 h-3" />
                  <span>D365 ItemNumber</span>
                </span>
                <span
                  className="font-mono font-bold text-xs"
                  style={{ color: theme.primary }}
                >
                  {d365ItemNumber}
                </span>
              </div>
            )}

            <div className="sm:col-span-2 p-3 rounded-xl bg-gray-50/80 border border-gray-200/70 flex items-center justify-between gap-3">
              <span className="text-gray-500 flex items-center gap-1.5 shrink-0">
                <User className="w-3.5 h-3.5 text-gray-400" />
                <span>ผู้สั่งงาน</span>
              </span>
              <span className="font-bold text-gray-900 text-xs text-right leading-snug">
                {requestedBy}
                {requesterPosition && (
                  <span className="font-normal text-gray-500"> ({requesterPosition})</span>
                )}
              </span>
            </div>
          </div>

          {/* 3. Cost Summary Card */}
          <div className="p-4 rounded-2xl bg-[#f4f9f5] border border-emerald-900/15 flex flex-col gap-2.5">
            {subtotal !== undefined && vatType === 'VAT_7' && (
              <div className="flex flex-col gap-1.5 pb-2.5 border-b border-emerald-900/10 text-xs">
                <div className="flex items-center justify-between text-gray-600">
                  <span>ยอดรวมค่าบริการ (ก่อนภาษี)</span>
                  <span className="font-semibold text-gray-800 tabular-nums">
                    ฿{subtotal.toLocaleString()}
                  </span>
                </div>
                <div className="flex items-center justify-between text-gray-600">
                  <span className="flex items-center gap-1.5">
                    <span>ภาษีมูลค่าเพิ่ม</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 font-semibold">
                      VAT 7%
                    </span>
                  </span>
                  <span className="font-semibold text-purple-700 tabular-nums">
                    +฿{vatAmount.toLocaleString()}
                  </span>
                </div>
              </div>
            )}

            <div className="flex items-end justify-between gap-3">
              <div>
                <span className="block text-[11px] font-semibold text-emerald-900/70">
                  ยอดสุทธิรวมทั้งสิ้น
                </span>
                <span className="block text-[11px] text-gray-500 mt-0.5">
                  {vatType === 'VAT_7'
                    ? `รวมภาษีมูลค่าเพิ่ม 7% (${totalItems} คัน)`
                    : `ไม่มี VAT (${totalItems} คัน)`}
                </span>
              </div>
              <span
                className="text-2xl font-black tracking-tight tabular-nums leading-none"
                style={{ color: theme.primary }}
              >
                ฿{totalEstimatedCost.toLocaleString()}
              </span>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-gray-100 bg-gray-50/60 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="px-5 py-2.5 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer disabled:opacity-50"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSubmitting}
            className="px-6 py-2.5 rounded-xl text-xs font-bold text-white shadow-sm hover:opacity-95 transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: theme.primary }}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>กำลังบันทึก...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>ยืนยันสั่งงาน</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export default WashConfirmModal;
