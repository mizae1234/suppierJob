'use client';

import React, { useState } from 'react';
import {
  MapPin,
  Map,
  Building2,
  Navigation,
  Loader2,
  Warehouse,
  Pencil,
  Check,
  X,
} from 'lucide-react';
import BranchSelect from '@/components/ui/BranchSelect';
import type { DropdownOption } from '@/components/ui/CustomDropdown';
import type { Branch, UserRole } from '@/types';
import type {
  CustomDestPoint,
  CustomOriginPoint,
  MapPickerMode,
  OriginWarehouseGroup,
  RouteMode,
} from '../_types';
import DestWarehouseSelect from './DestWarehouseSelect';

interface RouteSelectorProps {
  branches: Branch[];
  currentRole: UserRole;
  selectedVinsCount: number;
  origin: {
    selectedOriginBranchId: string;
    originBranchObj?: Branch;
    originMode: RouteMode;
    customOrigin: CustomOriginPoint | null;
    canEditBranchPin: boolean;
    isSavingBranchPin: boolean;
    originBranchMainWarehouse: string;
    originWarehouseGroups: OriginWarehouseGroup[];
    onOriginBranchChange: (branchId: string) => void;
    onOriginModeChange: (mode: RouteMode) => void;
    onSaveBranchCoords?: (data: { lat: number; lng: number }) => Promise<boolean>;
  };
  destination: {
    destMode: RouteMode;
    destBranchId: string;
    customDest: CustomDestPoint | null;
    onDestModeChange: (mode: RouteMode) => void;
    onDestBranchChange: (branchId: string) => void;
  };
  destWarehouse: {
    destWarehouseId: string;
    defaultDestWarehouse: string;
    options: DropdownOption[];
    selectedDestWarehouseName: string | null;
    originWarehouseSummary: [string, number][];
    onSelectWarehouse: (warehouseId: string) => void;
  };
  pricingPreview: {
    distance: number;
    selectedSupplierId: string;
    previewCost: number;
  };
  onOpenMapPicker: (mode: Exclude<MapPickerMode, null>) => void;
}

export default function RouteSelector({
  branches,
  currentRole,
  selectedVinsCount,
  origin,
  destination,
  destWarehouse,
  pricingPreview,
  onOpenMapPicker,
}: RouteSelectorProps) {
  const {
    selectedOriginBranchId,
    originBranchObj,
    originMode,
    customOrigin,
    canEditBranchPin,
    isSavingBranchPin,
    originBranchMainWarehouse,
    originWarehouseGroups,
    onOriginBranchChange,
    onOriginModeChange,
    onSaveBranchCoords,
  } = origin;

  // Inline Lat/Lng quick editor for origin branch coordinates
  const [editingBranchId, setEditingBranchId] = useState<string | null>(null);
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [coordError, setCoordError] = useState('');

  const isEditingCoords = Boolean(originBranchObj && editingBranchId === originBranchObj.id);

  const openCoordEditor = () => {
    if (!originBranchObj) return;
    setLatInput(
      originBranchObj.latitude != null ? originBranchObj.latitude.toFixed(6) : ''
    );
    setLngInput(
      originBranchObj.longitude != null ? originBranchObj.longitude.toFixed(6) : ''
    );
    setCoordError('');
    setEditingBranchId(originBranchObj.id);
  };

  const handleLatInputChange = (val: string) => {
    setCoordError('');
    // รองรับการวางพิกัดคู่เดียว เช่น "13.54750, 100.27450"
    const pairMatch = val.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
    if (pairMatch) {
      setLatInput(pairMatch[1]);
      setLngInput(pairMatch[2]);
      return;
    }
    setLatInput(val);
  };

  const handleSubmitCoords = async () => {
    if (!onSaveBranchCoords) return;
    const lat = Number(latInput.trim());
    const lng = Number(lngInput.trim());
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setCoordError('ละติจูดต้องเป็นตัวเลขระหว่าง -90 ถึง 90');
      return;
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      setCoordError('ลองติจูดต้องเป็นตัวเลขระหว่าง -180 ถึง 180');
      return;
    }
    const ok = await onSaveBranchCoords({ lat, lng });
    if (ok) {
      setEditingBranchId(null);
      setCoordError('');
    }
  };

  const {
    destMode,
    destBranchId,
    customDest,
    onDestModeChange,
    onDestBranchChange,
  } = destination;

  const { distance, selectedSupplierId, previewCost } = pricingPreview;

  return (
    <>
      {/* Origin Branch + Pickup Point */}
      <div className="md:col-span-2">
        <label className="block text-xs font-semibold text-gray-700 mb-1 flex items-center justify-between">
          <span>สาขาต้นทาง (Origin Branch):</span>
          {selectedVinsCount > 0 && originBranchObj && (
            <span className="text-[10px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
              ตามตำแหน่งรถที่เลือก ({originBranchObj.code ? originBranchObj.code : originBranchObj.name})
            </span>
          )}
        </label>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {currentRole === 'ADMIN' || selectedVinsCount === 0 ? (
            <BranchSelect
              branches={branches}
              value={selectedOriginBranchId}
              onChange={onOriginBranchChange}
            />
          ) : (
            <div
              className="w-full h-10 px-3 rounded-xl border border-emerald-300 bg-emerald-50/70 flex items-center gap-2 text-xs font-bold text-emerald-950 min-w-0"
              title={originBranchObj?.name ? `${originBranchObj.name} (${originBranchObj.code})` : ''}
            >
              <Building2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span className="truncate flex-1">
                {originBranchObj?.name ? `${originBranchObj.name} (${originBranchObj.code})` : 'ไม่พบข้อมูลสาขา'}
              </span>
              <span className="shrink-0 text-[10px] font-semibold text-emerald-800 bg-emerald-100/90 px-2 py-0.5 rounded-md border border-emerald-300">
                ตำแหน่งรถ
              </span>
            </div>
          )}

          {/* Pickup Mode Toggle */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-gray-100 h-10">
            <button
              type="button"
              onClick={() => onOriginModeChange('branch')}
              className={`flex-1 h-full flex items-center justify-center gap-1.5 px-2 rounded-lg text-xs font-semibold transition-all ${
                originMode === 'branch'
                  ? 'bg-white text-[#0f5238] shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>รับที่สาขา</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onOriginModeChange('custom');
                // First time: open the map right away, pre-pinned at the branch location
                if (!customOrigin) onOpenMapPicker('origin');
              }}
              className={`flex-1 h-full flex items-center justify-center gap-1.5 px-2 rounded-lg text-xs font-semibold transition-all ${
                originMode === 'custom'
                  ? 'bg-white text-amber-700 shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              <Map className="w-3.5 h-3.5" />
              <span>ปักหมุดจุดรับรถ</span>
            </button>
          </div>
        </div>

        {/* Branch pickup: show branch address / coordinate status + inline edit lat/lng & map pin */}
        {originMode === 'branch' && (
          <div className="mt-2 flex flex-col gap-2">
            <div className="flex items-start justify-between gap-2.5">
              <div
                className={`min-w-0 flex-1 text-[11px] flex items-start gap-1.5 ${
                  originBranchObj?.latitude && originBranchObj?.longitude
                    ? 'text-gray-600'
                    : 'text-amber-600'
                }`}
              >
                <MapPin
                  className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                    originBranchObj?.latitude && originBranchObj?.longitude
                      ? 'text-emerald-600'
                      : 'text-amber-500'
                  }`}
                />
                <div className="min-w-0 flex-1 leading-relaxed">
                  {originBranchObj?.latitude && originBranchObj?.longitude ? (
                    <span className="text-gray-700 font-medium break-words">
                      {originBranchObj.address || 'ปักหมุดแล้ว'}
                    </span>
                  ) : (
                    <span>สาขานี้ยังไม่มีพิกัด GPS — Supplier จะนำทางได้ไม่แม่น</span>
                  )}
                </div>
              </div>
              {canEditBranchPin && originBranchObj && (
                <div className="shrink-0 flex items-center gap-1.5">
                  {onSaveBranchCoords && (
                    <button
                      type="button"
                      onClick={() =>
                        isEditingCoords ? setEditingBranchId(null) : openCoordEditor()
                      }
                      disabled={isSavingBranchPin}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-all cursor-pointer active:scale-95 disabled:opacity-50 ${
                        isEditingCoords
                          ? 'border-[#0f5238] bg-emerald-50 text-[#0f5238]'
                          : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                      }`}
                      title="กรอกตัวเลขละติจูด / ลองติจูดโดยตรง"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>แก้พิกัด</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenMapPicker('branch')}
                    disabled={isSavingBranchPin}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-all cursor-pointer active:scale-95 disabled:opacity-50 ${
                      originBranchObj.latitude && originBranchObj.longitude
                        ? 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                        : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                    }`}
                    title="เลือกตำแหน่งสาขาบนแผนที่ (มีผลกับทุกงานที่ใช้สาขานี้)"
                  >
                    {isSavingBranchPin ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <MapPin className="w-3 h-3" />
                    )}
                    <span>
                      {originBranchObj.latitude && originBranchObj.longitude
                        ? 'ปักหมุดแผนที่'
                        : 'ปักหมุดสาขา'}
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* Inline Latitude / Longitude Quick Editor */}
            {isEditingCoords && originBranchObj && (
              <div className="p-3 rounded-xl bg-emerald-50/50 border border-emerald-200/80 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-emerald-950">
                    แก้ไขพิกัดสาขา ({originBranchObj.code}) — วางค่า &ldquo;lat, lng&rdquo; ในช่องละติจูดได้ทันที
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingBranchId(null);
                      setCoordError('');
                    }}
                    className="p-0.5 rounded text-gray-400 hover:text-gray-600 cursor-pointer"
                    aria-label="ปิดการแก้ไขพิกัด"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-gray-600 mb-0.5">
                      ละติจูด (Latitude)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={latInput}
                      onChange={(e) => handleLatInputChange(e.target.value)}
                      placeholder="เช่น 13.547500"
                      className="w-full h-8 px-2.5 rounded-lg border border-gray-200 bg-white font-mono text-xs text-gray-900 focus:outline-none focus:border-[#0f5238] focus:ring-2 focus:ring-emerald-500/15"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-gray-600 mb-0.5">
                      ลองติจูด (Longitude)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={lngInput}
                      onChange={(e) => {
                        setCoordError('');
                        setLngInput(e.target.value);
                      }}
                      placeholder="เช่น 100.274500"
                      className="w-full h-8 px-2.5 rounded-lg border border-gray-200 bg-white font-mono text-xs text-gray-900 focus:outline-none focus:border-[#0f5238] focus:ring-2 focus:ring-emerald-500/15"
                    />
                  </div>
                </div>
                {coordError && (
                  <p className="text-[11px] font-medium text-red-600">{coordError}</p>
                )}
                <div className="flex items-center justify-end gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingBranchId(null);
                      setCoordError('');
                    }}
                    disabled={isSavingBranchPin}
                    className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-[11px] font-semibold text-gray-600 hover:bg-gray-50 cursor-pointer disabled:opacity-50"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSubmitCoords()}
                    disabled={isSavingBranchPin}
                    className="px-3.5 py-1.5 rounded-lg bg-[#0f5238] hover:bg-[#0a3d28] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {isSavingBranchPin ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>กำลังบันทึก...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3 h-3" />
                        <span>บันทึกพิกัด</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Origin D365 Warehouse (คลังที่รถจอดอยู่ปัจจุบัน) */}
        <div className="mt-2 p-2.5 rounded-xl border border-gray-200 bg-gray-50/60 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] font-semibold text-gray-700 flex items-center gap-1.5">
              <Warehouse className="w-3.5 h-3.5 text-gray-500" />
              <span>Warehouse ต้นทาง (คลัง D365 ที่รถจอดอยู่):</span>
            </span>
            {originBranchMainWarehouse && (
              <span className="text-[10px] text-gray-500">
                คลังหลักของสาขา: <b className="font-mono text-gray-700">{originBranchMainWarehouse}</b>
              </span>
            )}
          </div>
          {originWarehouseGroups.length === 0 ? (
            <p className="text-[10px] text-gray-400">เลือกรถเพื่อดูคลังที่รถจอดอยู่ปัจจุบัน</p>
          ) : (
            <div className="flex flex-col gap-1">
              {originWarehouseGroups.map((g) => (
                <div
                  key={g.warehouseId || 'none'}
                  className={`flex items-center justify-between gap-2 px-2 py-1 rounded-lg border text-[11px] ${
                    g.warehouseId ? 'bg-white border-gray-200' : 'bg-red-50 border-red-200'
                  }`}
                  title={g.labels.join(', ')}
                >
                  <span className="min-w-0 truncate">
                    {g.warehouseId ? (
                      <>
                        <b className="font-mono text-gray-900">{g.warehouseId}</b>
                        {g.warehouseName && <span className="text-gray-500"> · {g.warehouseName}</span>}
                      </>
                    ) : (
                      <b className="text-red-600">ไม่ระบุคลังใน D365</b>
                    )}
                  </span>
                  <span className={`shrink-0 font-semibold ${g.warehouseId ? 'text-gray-600' : 'text-red-600'}`}>
                    {g.labels.length} คัน
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Custom pickup pin */}
        {originMode === 'custom' && (
          <button
            type="button"
            onClick={() => onOpenMapPicker('origin')}
            className={`mt-3 w-full flex items-center gap-3 p-4 rounded-xl border-2 border-dashed transition-all overflow-hidden ${
              customOrigin
                ? 'border-amber-300 bg-amber-50/50 hover:bg-amber-50'
                : 'border-gray-300 bg-gray-50 hover:bg-white hover:border-amber-500'
            }`}
          >
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
                customOrigin ? 'bg-amber-100 text-amber-700' : 'bg-gray-200 text-gray-500'
              }`}
            >
              <MapPin className="w-5 h-5" />
            </div>
            <div className="flex-1 text-left min-w-0">
              {customOrigin ? (
                <>
                  <p
                    className="text-xs font-bold text-gray-900 line-clamp-2 leading-relaxed break-words"
                    title={customOrigin.address}
                  >
                    {customOrigin.address}
                  </p>
                  <span className="text-[10px] text-gray-500 font-mono">
                    {customOrigin.lat.toFixed(5)}, {customOrigin.lng.toFixed(5)}
                  </span>
                </>
              ) : (
                <>
                  <p className="text-xs font-semibold text-gray-700">คลิกเพื่อปักหมุดจุดรับรถ</p>
                  <p className="text-[10px] text-gray-400 mt-0.5">
                    ใช้เมื่อรถไม่ได้จอดที่สาขา เช่น ลานจอดสำรอง, บ้านลูกค้า
                  </p>
                </>
              )}
            </div>
            <Navigation className={`w-4 h-4 flex-shrink-0 ${customOrigin ? 'text-amber-600' : 'text-gray-400'}`} />
          </button>
        )}
      </div>

      {/* Destination Mode Toggle + Picker */}
      <div className="md:col-span-2">
        <label className="block text-xs font-semibold text-gray-700 mb-2">
          ปลายทาง (Destination): *
        </label>

        {/* Mode Toggle */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-gray-100 mb-3">
          <button
            type="button"
            onClick={() => onDestModeChange('branch')}
            className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-all ${
              destMode === 'branch'
                ? 'bg-white text-[#0f5238] shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>เลือกสาขา</span>
          </button>
          <button
            type="button"
            onClick={() => onDestModeChange('custom')}
            className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-all ${
              destMode === 'custom'
                ? 'bg-white text-[#0f5238] shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <Map className="w-3.5 h-3.5" />
            <span>ปักหมุดบนแผนที่</span>
          </button>
        </div>

        {/* Branch Mode */}
        {destMode === 'branch' && (
          <div className="flex flex-col gap-3">
            <BranchSelect
              branches={branches}
              value={destBranchId}
              onChange={onDestBranchChange}
              disabledIds={selectedOriginBranchId ? { [selectedOriginBranchId]: 'ต้นทาง' } : {}}
              placeholder="เลือกสาขาปลายทาง"
            />

            {/* Destination D365 Warehouse ID (required for branch-to-branch slide) */}
            <DestWarehouseSelect
              destBranchId={destBranchId}
              destWarehouseId={destWarehouse.destWarehouseId}
              defaultDestWarehouse={destWarehouse.defaultDestWarehouse}
              options={destWarehouse.options}
              selectedDestWarehouseName={destWarehouse.selectedDestWarehouseName}
              originWarehouseSummary={destWarehouse.originWarehouseSummary}
              onSelectWarehouse={destWarehouse.onSelectWarehouse}
            />
          </div>
        )}

        {/* Custom Map Mode */}
        {destMode === 'custom' && (
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => onOpenMapPicker('dest')}
              className={`w-full flex items-center gap-3 p-4 rounded-xl border-2 border-dashed transition-all overflow-hidden ${
                customDest
                  ? 'border-emerald-300 bg-emerald-50/50 hover:bg-emerald-50'
                  : 'border-gray-300 bg-gray-50 hover:bg-white hover:border-[#0f5238]'
              }`}
            >
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
                  customDest ? 'bg-emerald-100 text-[#0f5238]' : 'bg-gray-200 text-gray-500'
                }`}
              >
                <MapPin className="w-5 h-5" />
              </div>
              <div className="flex-1 text-left min-w-0">
                {customDest ? (
                  <>
                    <p
                      className="text-xs font-bold text-gray-900 line-clamp-2 leading-relaxed break-words"
                      title={customDest.address}
                    >
                      {customDest.address}
                    </p>
                    <div className="flex items-center gap-3 mt-1">
                      <span className="text-[10px] text-gray-500 font-mono">
                        {customDest.lat.toFixed(4)}, {customDest.lng.toFixed(4)}
                      </span>
                      <span className="text-[10px] font-bold text-emerald-700">
                        ~{distance.toFixed(1)} กม.
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-xs font-semibold text-gray-700">คลิกเพื่อเปิดแผนที่</p>
                    <p className="text-[10px] text-gray-400 mt-0.5">
                      เลือกจุดปลายทาง เช่น บ้านลูกค้า, อู่ซ่อม ฯลฯ
                    </p>
                  </>
                )}
              </div>
              <Navigation
                className={`w-4 h-4 flex-shrink-0 ${customDest ? 'text-emerald-600' : 'text-gray-400'}`}
              />
            </button>

            {/* Distance & Cost Preview */}
            {customDest && (
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl bg-[#f4f9f5] border border-emerald-950/10">
                  <p className="text-[10px] text-gray-500 font-semibold">ระยะทาง</p>
                  <p className="text-sm font-bold text-[#0f5238]">{distance.toFixed(1)} กม.</p>
                </div>
                <div className="p-2.5 rounded-xl bg-[#f4f9f5] border border-emerald-950/10">
                  <p className="text-[10px] text-gray-500 font-semibold">ค่าบริการ (ประมาณ)</p>
                  <p className="text-sm font-bold text-[#0f5238]">
                    {selectedSupplierId ? `฿${previewCost.toLocaleString()}` : 'รอเลือก Supplier'}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
