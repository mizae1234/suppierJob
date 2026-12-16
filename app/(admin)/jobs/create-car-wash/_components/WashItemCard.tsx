'use client';

import React, { useState } from 'react';
import { Check, ChevronDown, Pencil, Trash2, X } from 'lucide-react';
import { CarCategory, SelectedWashItem, SupplierServiceOption } from '../_types';
import { CAR_WASH_REASONS, getBranchShortLabel } from '../_utils';

interface WashItemCardProps {
  item: SelectedWashItem;
  index: number;
  carCategory: CarCategory;
  supplierServices: SupplierServiceOption[];
  themePrimary: string;
  isWashTypeOpen: boolean;
  onToggleWashType: () => void;
  onCloseWashType: () => void;
  onUpdateField: <K extends keyof SelectedWashItem>(
    vin: string,
    field: K,
    value: SelectedWashItem[K]
  ) => void;
  onRemove: (vin: string) => void;
}

const PRESET_VALUES = new Set(CAR_WASH_REASONS.map((r) => r.value));

export function WashItemCard({
  item,
  index,
  carCategory,
  supplierServices,
  themePrimary,
  isWashTypeOpen,
  onToggleWashType,
  onCloseWashType,
  onUpdateField,
  onRemove,
}: WashItemCardProps) {
  const [isEditingCustomReason, setIsEditingCustomReason] = useState(false);
  const [customReasonDraft, setCustomReasonDraft] = useState('');

  const selectedSvc = supplierServices.find((s) => s.code === item.washType);
  const matchingServices = supplierServices.filter((s) => s.category === carCategory);
  const otherServices = supplierServices.filter((s) => s.category !== carCategory);

  const currentReason = (item.washReason || '').trim();
  const isCustomReason = Boolean(currentReason && !PRESET_VALUES.has(currentReason));

  const handleSelectPresetReason = (reasonValue: string) => {
    setIsEditingCustomReason(false);
    onUpdateField(item.vin, 'washReason', reasonValue);
  };

  const handleToggleCustomReason = () => {
    setCustomReasonDraft(isCustomReason ? currentReason : '');
    setIsEditingCustomReason((prev) => !prev);
  };

  const handleSaveCustomReason = () => {
    const trimmed = customReasonDraft.trim();
    if (!trimmed) return;
    onUpdateField(item.vin, 'washReason', trimmed);
    setIsEditingCustomReason(false);
  };

  const renderServiceBtn = (svc: SupplierServiceOption) => {
    const isSelected = item.washType === svc.code;
    return (
      <button
        type="button"
        key={svc.code}
        onMouseDown={(e) => {
          e.preventDefault();
          onUpdateField(item.vin, 'washType', svc.code);
          onCloseWashType();
        }}
        className={`w-full flex items-center justify-between px-3 py-2 text-xs transition-colors cursor-pointer text-left ${
          isSelected
            ? 'bg-emerald-50 text-emerald-950 font-semibold border-l-2 border-l-[#0f5238]'
            : 'text-gray-700 hover:bg-gray-50'
        }`}
      >
        <div className="min-w-0 pr-3">
          <p className="truncate font-medium">{svc.name}</p>
          <span className="text-[10px] text-gray-400 block">{svc.categoryName}</span>
        </div>
        <span className="text-xs font-mono tabular-nums font-semibold text-[#0f5238] shrink-0">
          {svc.priceType === 'RANGE' ? `฿${svc.minPrice}-${svc.maxPrice}` : `฿${svc.price}`}
        </span>
      </button>
    );
  };

  return (
    <div
      className={`rounded-xl border border-gray-200/90 bg-white hover:border-gray-300 transition-colors ${
        isWashTypeOpen ? 'relative z-20' : 'relative z-0'
      }`}
    >
      {/* 1. Compact Header Bar */}
      <div className="px-3.5 py-2.5 bg-slate-50/70 rounded-t-xl border-b border-gray-100 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-5 h-5 rounded-md bg-emerald-100/90 text-[#0f5238] text-[11px] font-bold flex items-center justify-center shrink-0">
            {index + 1}
          </span>

          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <span className="font-mono font-bold text-gray-900 text-xs sm:text-[13px] tracking-tight">
              {item.vin}
            </span>

            {item.licensePlate && (
              <span className="px-2 py-0.5 rounded-md bg-white border border-gray-200 text-gray-700 font-semibold text-[11px]">
                {item.licensePlate}
              </span>
            )}

            {item.ownerBranchCode && (
              <span
                className="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200/80 text-indigo-700 font-semibold text-[10px]"
                title={`สาขาเจ้าของรถต้นสังกัดที่จะใช้เปิด PO ใน D365: ${item.ownerBranchCode}`}
              >
                PO: {getBranchShortLabel(item.ownerBranchCode)}
              </span>
            )}

            {item.isCustomServiceVehicle && (
              <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200/80 text-amber-800 font-semibold text-[10px]">
                รถ Service
              </span>
            )}

            {item.roNumber && (
              <span className="px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200/80 text-blue-700 font-semibold text-[10px]">
                RO: {item.roNumber}
              </span>
            )}

            {item.isSoldVehicle && (
              <span className="px-1.5 py-0.5 rounded bg-purple-50 border border-purple-200/80 text-purple-700 font-semibold text-[10px]">
                ขายแล้ว
              </span>
            )}

            {item.siNumber && (
              <span className="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200/80 text-indigo-700 font-mono font-semibold text-[10px]">
                SI: {item.siNumber}
              </span>
            )}

            <span className="text-gray-500 text-xs truncate">
              · {item.model}
              {item.color && <span className="text-gray-400"> ({item.color})</span>}
            </span>
          </div>
        </div>

        {/* Right: Price & Delete */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-sm font-bold font-mono tabular-nums text-[#0f5238]">
            ฿{(item.unitPrice || 0).toLocaleString()}
          </span>
          <button
            type="button"
            onClick={() => onRemove(item.vin)}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-gray-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
            title="ลบรถคันนี้ออกจากรายการ"
            aria-label="ลบรถคันนี้ออกจากรายการ"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 2. Compact 2-Row Controls */}
      <div className="p-3.5 sm:p-4 flex flex-col gap-3">
        {/* Row 1: Service, Price, Date */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
          {/* Service Selector */}
          <div className="sm:col-span-12 md:col-span-5">
            <label className="block text-[11px] font-semibold text-gray-500 mb-1">
              ประเภทบริการ
            </label>
            <div className="relative">
              <button
                type="button"
                onClick={onToggleWashType}
                className={`w-full h-9 px-3 rounded-lg border text-xs font-semibold text-left flex items-center justify-between gap-2 cursor-pointer transition-colors bg-white hover:border-gray-300 ${
                  isWashTypeOpen
                    ? 'border-[#0f5238] ring-2 ring-emerald-500/20'
                    : 'border-gray-200'
                }`}
                style={{ color: themePrimary }}
              >
                <span className="truncate">{selectedSvc?.name || item.washType}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-gray-400 shrink-0 transition-transform duration-150 ${
                    isWashTypeOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isWashTypeOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={onCloseWashType} />
                  <div className="absolute top-full left-0 right-0 mt-1 rounded-xl bg-white border border-gray-200 shadow-lg overflow-hidden z-50 py-1 max-h-64 overflow-y-auto">
                    <div className="px-3 py-1.5 bg-slate-50 border-b border-gray-100 text-[10px] font-semibold text-gray-500 flex items-center justify-between">
                      <span>
                        {carCategory === 'NEW_CAR' ? 'บริการรถใหม่' : 'บริการรถ Service'}
                      </span>
                      <span>
                        {matchingServices.length > 0
                          ? matchingServices.length
                          : supplierServices.length}{' '}
                        รายการ
                      </span>
                    </div>
                    {(matchingServices.length > 0 ? matchingServices : supplierServices).map(
                      renderServiceBtn
                    )}

                    {matchingServices.length > 0 && otherServices.length > 0 && (
                      <>
                        <div className="px-3 py-1.5 bg-slate-50 border-y border-gray-100 text-[10px] font-semibold text-gray-400 flex items-center justify-between mt-1">
                          <span>บริการอื่นๆ ของ Supplier</span>
                          <span>{otherServices.length}</span>
                        </div>
                        {otherServices.map(renderServiceBtn)}
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Unit Price */}
          <div className="sm:col-span-6 md:col-span-3">
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-semibold text-gray-500">ราคาต่อคัน (บาท)</label>
              {item.priceType === 'RANGE' &&
                item.minPrice !== undefined &&
                item.maxPrice !== undefined && (
                  <span className="text-[10px] font-mono text-amber-700 font-medium">
                    ฿{item.minPrice}-{item.maxPrice}
                  </span>
                )}
            </div>
            <div className="relative">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-medium">
                ฿
              </span>
              <input
                type="number"
                min={0}
                step="any"
                value={item.unitPrice}
                onChange={(e) =>
                  onUpdateField(item.vin, 'unitPrice', parseFloat(e.target.value) || 0)
                }
                className="w-full h-9 pl-6 pr-2.5 rounded-lg border border-gray-200 text-xs font-mono tabular-nums font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-[#0f5238] bg-white transition-colors"
              />
            </div>
          </div>

          {/* Actual Wash Date */}
          <div className="sm:col-span-6 md:col-span-4">
            <label className="block text-[11px] font-semibold text-gray-500 mb-1">
              วันปฏิบัติงานจริง
            </label>
            <input
              type="date"
              value={item.actualWashDate}
              onChange={(e) => onUpdateField(item.vin, 'actualWashDate', e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-gray-200 text-xs font-medium text-gray-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-[#0f5238] bg-white transition-colors"
            />
          </div>
        </div>

        {/* Row 2: Wash Reason Pills + Remarks side-by-side */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start">
          {/* Wash Reason Pills */}
          <div className="md:col-span-7">
            <label className="block text-[11px] font-semibold text-gray-500 mb-1">
              เหตุผลการล้าง
            </label>
            <div className="flex items-center gap-1.5 flex-wrap">
              {CAR_WASH_REASONS.map((r) => {
                const isActive = currentReason === r.value && !isEditingCustomReason;
                return (
                  <button
                    key={r.value}
                    type="button"
                    onClick={() => handleSelectPresetReason(r.value)}
                    className={`h-9 px-2.5 rounded-lg border text-xs transition-all inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98] ${
                      isActive
                        ? 'bg-emerald-50 border-emerald-300 text-[#0f5238] font-semibold'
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
                onClick={handleToggleCustomReason}
                className={`h-9 px-2.5 rounded-lg border text-xs transition-all inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98] max-w-[160px] ${
                  isEditingCustomReason || isCustomReason
                    ? 'bg-emerald-50 border-emerald-300 text-[#0f5238] font-semibold'
                    : 'bg-white border-dashed border-gray-300 text-gray-600 font-medium hover:border-gray-400 hover:text-gray-900'
                }`}
                title={isCustomReason ? currentReason : 'ระบุเหตุผลอื่นๆ เอง'}
              >
                <Pencil className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  {isCustomReason && !isEditingCustomReason ? currentReason : 'อื่นๆ'}
                </span>
              </button>
            </div>

            {isEditingCustomReason && (
              <div className="flex items-center gap-1.5 mt-2">
                <input
                  type="text"
                  value={customReasonDraft}
                  onChange={(e) => setCustomReasonDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveCustomReason();
                    } else if (e.key === 'Escape') {
                      setIsEditingCustomReason(false);
                    }
                  }}
                  placeholder="พิมพ์เหตุผลการล้าง..."
                  autoFocus
                  maxLength={120}
                  className="flex-1 h-8 px-2.5 rounded-lg bg-white border border-gray-300 text-xs text-gray-800 placeholder:text-gray-400 focus:outline-none focus:border-[#0f5238] focus:ring-2 focus:ring-emerald-500/20"
                />
                <button
                  type="button"
                  onClick={handleSaveCustomReason}
                  disabled={!customReasonDraft.trim()}
                  className="h-8 px-2.5 rounded-lg bg-[#0f5238] hover:bg-[#0d452f] text-white text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                >
                  ตกลง
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditingCustomReason(false)}
                  className="h-8 w-8 rounded-lg bg-white border border-gray-200 text-gray-400 hover:text-gray-600 flex items-center justify-center cursor-pointer shrink-0"
                  title="ยกเลิก"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Remarks */}
          <div className="md:col-span-5">
            <label className="block text-[11px] font-semibold text-gray-500 mb-1">
              หมายเหตุเฉพาะคัน
            </label>
            <input
              type="text"
              value={item.remarks}
              onChange={(e) => onUpdateField(item.vin, 'remarks', e.target.value)}
              placeholder={
                item.washType === 'POLISH_STAINS'
                  ? 'ตำแหน่งรอย เช่น กันชนหน้า...'
                  : 'จุดระวัง / รายละเอียดเพิ่มเติม (ถ้ามี)'
              }
              className="w-full h-9 px-3 rounded-lg border border-gray-200 text-xs text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-[#0f5238] bg-white transition-colors"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
