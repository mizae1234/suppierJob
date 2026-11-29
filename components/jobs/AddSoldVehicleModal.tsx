'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  FileText,
  Hash,
  Info,
  X,
} from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';
import { Vehicle } from '@/types';
import { SI_NUMBER_MAX_LENGTH } from '@/lib/sales-invoice-ref';

export interface SoldVehicleInput {
  vin: string;
  siNumber: string;
  model?: string;
  color?: string;
  licensePlate?: string;
  existingVehicle?: Vehicle;
}

export interface AddSoldVehicleModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: 'CAR_WASH' | 'VEHICLE_SLIDE';
  vehicles: Vehicle[];
  selectedBranchId?: string;
  initialSearchTerm?: string;
  onAddVehicle: (data: SoldVehicleInput) => void;
}

const FALLBACK_MODELS = [
  'AION Y Plus',
  'AION UT',
  'AION ES',
  'AION V',
  'HYPTEC HT',
  'HYPTEC SSR',
  'GAC M8 PHEV',
];

const IGNORED_MODEL_NAMES = new Set([
  '',
  '-',
  'ไม่ระบุ',
  'รถลูกค้า Service',
  'รถใหม่ (ขายแล้ว)',
]);

function AddSoldVehicleModalBody({
  onClose,
  mode,
  vehicles,
  initialSearchTerm = '',
  onAddVehicle,
}: Omit<AddSoldVehicleModalProps, 'isOpen'>) {
  const theme = useTheme();
  const initialTrimmed = initialSearchTerm.trim();
  const initialLooksLikeVin = /^[0-9A-HJ-NPR-Z]{6,17}$/i.test(initialTrimmed);

  const [siNumber, setSiNumber] = useState('');
  const [vin, setVin] = useState(initialLooksLikeVin ? initialTrimmed.toUpperCase() : '');
  const [model, setModel] = useState('');
  const [color, setColor] = useState('');
  const [licensePlate, setLicensePlate] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // ดึงรายชื่อรุ่นรถจริงทั้งหมดที่มีในระบบแบบไม่ซ้ำ (หากยังไม่มีข้อมูลในสต็อกใช้รายการมาตรฐานแทน)
  const availableModels = useMemo(() => {
    const byKey = new Map<string, string>();
    for (const v of vehicles) {
      const clean = (v.model || '').trim();
      if (!clean || IGNORED_MODEL_NAMES.has(clean)) continue;
      const key = clean.toUpperCase();
      if (!byKey.has(key)) byKey.set(key, clean);
    }
    const list = Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
    return list.length > 0 ? list : FALLBACK_MODELS;
  }, [vehicles]);

  // เทียบ VIN แบบเงียบๆ กับข้อมูลในระบบ เพื่อดึงรุ่น/สี/สาขาเจ้าของรถ (d365SiteId) อัตโนมัติหากมีประวัติเดิม
  const matchedVehicle = useMemo(() => {
    const clean = vin.trim().toUpperCase();
    if (clean.length < 6) return undefined;
    return vehicles.find((v) => v.vin.toUpperCase() === clean);
  }, [vehicles, vin]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSi = siNumber.trim();
    const cleanVin = vin.trim().toUpperCase();

    if (cleanSi.length < 2) {
      setErrorMsg('กรุณาระบุเลขที่ใบขาย (SI No.) อย่างน้อย 2 ตัวอักษร');
      return;
    }
    if (cleanVin.length < 3) {
      setErrorMsg('กรุณาระบุเลขตัวถัง (VIN) อย่างน้อย 3 ตัวอักษร');
      return;
    }
    if (matchedVehicle?.activeJob) {
      setErrorMsg(
        `รถคันนี้มีงานค้างอยู่ (ใบงาน ${matchedVehicle.activeJob.jobNumber}) — สั่งงานซ้ำได้เมื่องานเดิมเสร็จสิ้น`
      );
      return;
    }

    onAddVehicle({
      vin: cleanVin,
      siNumber: cleanSi,
      model: model.trim() || matchedVehicle?.model || 'รถใหม่ (ขายแล้ว)',
      color: color.trim() || matchedVehicle?.color || 'ไม่ระบุสี',
      licensePlate: licensePlate.trim() || matchedVehicle?.licensePlate || undefined,
      existingVehicle: matchedVehicle,
    });
    onClose();
  };

  const actionLabel =
    mode === 'CAR_WASH' ? 'เพิ่มลงรายการสั่งล้าง' : 'เพิ่มลงรายการขอรถสไลด์';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-gray-100 overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-gray-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: `${theme.primary}14`, color: theme.primary }}
            >
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-gray-900 leading-snug truncate">
                เพิ่มรถที่ขายแล้ว (อ้างอิงเลข SI)
              </h3>
              <p className="text-xs text-gray-500 mt-0.5 truncate">
                {mode === 'CAR_WASH'
                  ? 'สำหรับรถที่ตัดขายแล้ว แต่ต้องส่งล้างก่อนส่งมอบ'
                  : 'สำหรับรถที่ตัดขายแล้ว แต่ต้องสไลด์ส่งให้ลูกค้า'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer shrink-0"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-4 overflow-y-auto">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* 1. Sales Invoice (SI No.) */}
          <div>
            <label className="text-xs font-bold text-gray-800 mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1">
                <span>เลขที่ใบขาย (SI No.)</span>
                <span className="text-red-500">*</span>
              </span>
              <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200/80">
                อ้างอิงเอกสารขาย
              </span>
            </label>
            <div className="relative">
              <FileText className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={siNumber}
                maxLength={SI_NUMBER_MAX_LENGTH}
                onChange={(e) => {
                  setSiNumber(e.target.value);
                  setErrorMsg('');
                }}
                placeholder="เช่น SI-2611-00123"
                className="w-full h-11 pl-10 pr-3.5 rounded-xl border-2 border-emerald-600/70 text-sm font-bold text-gray-900 focus:outline-none focus:ring-4 focus:ring-emerald-500/15 focus:border-[#0f5238] bg-white transition-all placeholder:font-normal placeholder:text-gray-400"
                autoFocus
              />
            </div>
          </div>

          {/* 2. VIN */}
          <div>
            <label className="text-xs font-bold text-gray-800 mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1">
                <span>เลขตัวถัง (VIN)</span>
                <span className="text-red-500">*</span>
              </span>
              {vin.trim().length > 0 && (
                <span className="font-mono text-[10px] font-medium text-gray-400">
                  {vin.trim().length} / 17 ตัวอักษร
                </span>
              )}
            </label>
            <div className="relative">
              <Hash className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={vin}
                onChange={(e) => {
                  setVin(e.target.value.toUpperCase());
                  setErrorMsg('');
                }}
                placeholder="กรอกเลขตัวถัง 17 หลัก เช่น LDKFI..."
                className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-gray-300 text-sm font-mono font-bold text-gray-900 focus:outline-none focus:ring-4 focus:ring-emerald-500/15 focus:border-[#0f5238] bg-white transition-all placeholder:font-sans placeholder:font-normal placeholder:text-gray-400"
              />
            </div>

            {matchedVehicle && !matchedVehicle.activeJob && (
              <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50/80 border border-emerald-200/70 flex items-center gap-1.5 text-[11px] text-emerald-800">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="truncate">
                  พบข้อมูลรถในระบบ: <strong>{matchedVehicle.model}</strong>
                  {matchedVehicle.color ? ` · ${matchedVehicle.color}` : ''}
                </span>
              </div>
            )}

            {matchedVehicle?.activeJob && (
              <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 flex items-center gap-1.5 text-[11px] text-amber-800">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span className="truncate">
                  รถคันนี้ติดงานอยู่ (ใบงาน {matchedVehicle.activeJob.jobNumber})
                </span>
              </div>
            )}
          </div>

          {/* 3. Optional Vehicle Details (Collapsible) */}
          <div className="border border-gray-200/90 rounded-xl overflow-hidden bg-gray-50/50">
            <button
              type="button"
              onClick={() => setShowDetails((prev) => !prev)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-gray-600 hover:text-gray-900 hover:bg-gray-100/60 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Car className="w-3.5 h-3.5 text-gray-400" />
                <span>ระบุข้อมูลเพิ่ม</span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-gray-400 transition-transform duration-200 ${
                  showDetails ? 'rotate-180' : ''
                }`}
              />
            </button>

            {showDetails && (
              <div className="p-3.5 flex flex-col gap-3 border-t border-gray-100 bg-white">
                {/* Model (เลือกจากรุ่นรถทั้งหมดในระบบ — ไม่มีช่องกรอก) */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold text-gray-700">
                      รุ่นรถ
                    </label>
                    {(model || matchedVehicle?.model) && (
                      <span className="text-[10px] font-semibold text-emerald-700 truncate max-w-[200px]">
                        {model || matchedVehicle?.model}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-0.5">
                    {availableModels.map((m) => {
                      const isSelected = (model || matchedVehicle?.model || '') === m;
                      return (
                        <button
                          type="button"
                          key={m}
                          onClick={() => setModel((prev) => (prev === m ? '' : m))}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all cursor-pointer text-left ${
                            isSelected
                              ? 'bg-[#0f5238] text-white shadow-2xs'
                              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                          }`}
                        >
                          {m}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Color (ช่องกรอกอย่างเดียว) */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    สีรถ
                  </label>
                  <input
                    type="text"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    placeholder={matchedVehicle?.color || 'เช่น ขาว, ดำ, Vitality Green, Rococo White'}
                    className="w-full h-9 px-3 rounded-xl border border-gray-200 text-xs text-gray-900 focus:outline-none focus:border-[#0f5238] bg-white"
                  />
                </div>

                {/* License Plate */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    เลขทะเบียนรถ (ถ้ามี)
                  </label>
                  <input
                    type="text"
                    value={licensePlate}
                    onChange={(e) => setLicensePlate(e.target.value)}
                    placeholder={matchedVehicle?.licensePlate || 'เช่น ป้ายแดง ก-1234 หรือ กข 9988'}
                    className="w-full h-9 px-3 rounded-xl border border-gray-200 text-xs text-gray-900 focus:outline-none focus:border-[#0f5238] bg-white"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Subtle Info Footnote */}
          <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200/70 text-[11px] text-slate-600 leading-relaxed">
            <Info className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
            <span>
              ระบบจะบันทึกเลข SI ไว้ในใบงานและรายงานเพื่อตรวจสอบย้อนหลัง และเปิด PO ให้ Supplier ตามปกติโดยไม่โอนคลัง D365 ซ้ำ
            </span>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50 transition-colors cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-[#0f5238] hover:bg-[#0d452f] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer active:scale-95"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{actionLabel}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AddSoldVehicleModal(props: AddSoldVehicleModalProps) {
  if (!props.isOpen) return null;
  return (
    <AddSoldVehicleModalBody
      key={`${props.mode}-${props.initialSearchTerm || ''}`}
      onClose={props.onClose}
      mode={props.mode}
      vehicles={props.vehicles}
      selectedBranchId={props.selectedBranchId}
      initialSearchTerm={props.initialSearchTerm}
      onAddVehicle={props.onAddVehicle}
    />
  );
}
