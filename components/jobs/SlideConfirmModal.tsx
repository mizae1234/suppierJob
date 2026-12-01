'use client';

import React from 'react';
import {
  Briefcase,
  Building2,
  CalendarClock,
  Car,
  CheckCircle2,
  Loader2,
  MapPin,
  Navigation,
  Truck,
  X,
} from 'lucide-react';
import { formatThaiDateTime } from '@/lib/date-utils';

export interface SlideConfirmModalProps {
  isOpen: boolean;
  isSubmitting: boolean;
  selectedVins: string[];
  originLabel: string;
  destLabel: string;
  distance: number | null;
  supplierName: string;
  pickupDateTime: string;
  estimatedCost: number;
  d365ItemNumber?: string;
  formulaBadge?: string;
  formulaDetail?: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function SlideConfirmModal({
  isOpen,
  isSubmitting,
  selectedVins,
  originLabel,
  destLabel,
  distance,
  supplierName,
  pickupDateTime,
  estimatedCost,
  d365ItemNumber,
  formulaBadge,
  formulaDetail,
  onClose,
  onConfirm,
}: SlideConfirmModalProps) {
  if (!isOpen) return null;

  const carCount = Math.max(1, selectedVins.length);
  const totalCost = estimatedCost * carCount;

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
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-200/80 text-[#0f5238] flex items-center justify-center shrink-0">
              <Truck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-gray-900 leading-snug">
                ยืนยันการมอบหมายงานรถสไลด์
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                ตรวจสอบเส้นทาง รายการรถ และค่าบริการก่อนส่งให้ Supplier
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
          {/* 1. Route Timeline Card (Origin -> Destination) */}
          <div className="p-4 rounded-2xl bg-gray-50/90 border border-gray-200/80 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wide flex items-center gap-1.5">
                <Navigation className="w-3.5 h-3.5 text-[#0f5238]" />
                <span>เส้นทางขนส่ง</span>
              </span>
              {distance != null && distance > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-gray-200 text-[11px] font-bold text-gray-800 shadow-2xs tabular-nums">
                  {distance.toLocaleString()} กม.
                </span>
              )}
            </div>

            <div className="flex gap-3">
              {/* Vertical Route Indicator */}
              <div className="flex flex-col items-center pt-1 pb-1 shrink-0">
                <span className="w-2.5 h-2.5 rounded-full bg-[#0f5238] ring-4 ring-emerald-100" />
                <span className="w-px flex-1 border-l-2 border-dashed border-gray-300 my-1 min-h-[20px]" />
                <MapPin className="w-3.5 h-3.5 text-red-500 shrink-0" />
              </div>

              {/* Origin & Destination Labels (No Truncation) */}
              <div className="flex-1 min-w-0 flex flex-col gap-2.5">
                <div>
                  <span className="block text-[10px] font-semibold text-gray-400 leading-none mb-1">
                    ต้นทาง (จุดรับรถ)
                  </span>
                  <p className="text-xs font-bold text-gray-900 leading-snug break-words">
                    {originLabel || '-'}
                  </p>
                </div>
                <div>
                  <span className="block text-[10px] font-semibold text-gray-400 leading-none mb-1">
                    ปลายทาง (จุดส่งมอบ)
                  </span>
                  <p className="text-xs font-bold text-gray-900 leading-snug break-words">
                    {destLabel || '-'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* 2. Vehicles Card */}
          <div className="p-3.5 rounded-2xl bg-white border border-gray-200/80 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-gray-600 flex items-center gap-1.5">
                <Car className="w-3.5 h-3.5 text-[#0f5238]" />
                <span>รายการรถที่ขอสไลด์ (VIN)</span>
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-[11px] font-bold text-[#0f5238]">
                {selectedVins.length} คัน
              </span>
            </div>
            <div className="max-h-24 overflow-y-auto flex flex-wrap gap-1.5">
              {selectedVins.map((vin) => (
                <span
                  key={vin}
                  className="font-mono text-xs font-bold bg-gray-50 px-2.5 py-1 rounded-lg border border-gray-200 text-gray-900 tracking-wide"
                >
                  {vin}
                </span>
              ))}
            </div>
          </div>

          {/* 3. Assignment Metadata Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="sm:col-span-2 p-3 rounded-xl bg-gray-50/80 border border-gray-200/70 flex items-center justify-between gap-3">
              <span className="text-gray-500 flex items-center gap-1.5 shrink-0">
                <Building2 className="w-3.5 h-3.5 text-gray-400" />
                <span>Supplier ผู้รับงาน</span>
              </span>
              <span className="font-bold text-gray-900 text-right truncate">
                {supplierName || '-'}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-gray-50/80 border border-gray-200/70 flex flex-col gap-1">
              <span className="text-[10px] font-semibold text-gray-400 flex items-center gap-1">
                <CalendarClock className="w-3 h-3" />
                <span>กำหนดรับรถ</span>
              </span>
              <span className="font-bold text-gray-900 text-xs">
                {formatThaiDateTime(pickupDateTime)}
              </span>
            </div>

            {d365ItemNumber && (
              <div className="p-3 rounded-xl bg-gray-50/80 border border-gray-200/70 flex flex-col gap-1">
                <span className="text-[10px] font-semibold text-gray-400 flex items-center gap-1">
                  <Briefcase className="w-3 h-3" />
                  <span>D365 ItemNumber</span>
                </span>
                <span className="font-mono font-bold text-[#0f5238] text-xs">
                  {d365ItemNumber}
                </span>
              </div>
            )}
          </div>

          {/* 4. Cost Summary Card */}
          <div className="p-4 rounded-2xl bg-[#f4f9f5] border border-emerald-900/15 flex flex-col gap-2.5">
            <div className="flex items-end justify-between gap-3">
              <div>
                <span className="block text-[11px] font-semibold text-emerald-900/70">
                  {selectedVins.length > 1
                    ? `ประมาณการค่าบริการรวม (${selectedVins.length} คัน)`
                    : 'ประมาณการค่าบริการ'}
                </span>
                {selectedVins.length > 1 && (
                  <span className="block text-[11px] text-gray-500 mt-0.5 tabular-nums">
                    ฿{estimatedCost.toLocaleString()} / คัน × {selectedVins.length} คัน
                  </span>
                )}
              </div>
              <span className="text-2xl font-black text-[#0f5238] tracking-tight tabular-nums leading-none">
                ฿{totalCost.toLocaleString()}
              </span>
            </div>

            {(formulaBadge || formulaDetail) && (
              <div className="pt-2.5 border-t border-emerald-900/10 flex flex-col gap-1">
                {formulaBadge && (
                  <div>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-[11px] font-bold text-[#0f5238]">
                      {formulaBadge}
                    </span>
                  </div>
                )}
                {formulaDetail && (
                  <p className="text-[11px] text-gray-600 leading-relaxed">
                    {formulaDetail}
                  </p>
                )}
              </div>
            )}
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
            className="px-6 py-2.5 rounded-xl text-xs font-bold text-white shadow-sm bg-[#0f5238] hover:bg-[#0a3d28] transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>กำลังบันทึก...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>ยืนยันมอบหมายงาน</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export default SlideConfirmModal;
