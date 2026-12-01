'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  FileText,
  Hash,
  Info,
  Loader2,
  Search,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/useTheme';
import { Vehicle } from '@/types';
import { SI_NUMBER_MAX_LENGTH } from '@/lib/sales-invoice-ref';

export interface D365SalesInvoiceClientRecord {
  invoiceId: string;
  invoiceDate: string | null;
  salesId: string | null;
  custAccount: string | null;
  custName: string | null;
  currencyCode: string | null;
  isCreditNote: boolean;
  company: string;
  serialId: string;
  itemId: string | null;
  itemName: string | null;
  model: string | null;
  color: string | null;
  motorNo: string | null;
  warehouseId: string | null;
}

export interface SoldVehicleInput {
  vin: string;
  siNumber: string;
  model?: string;
  color?: string;
  licensePlate?: string;
  existingVehicle?: Vehicle;
  /** ข้อมูลที่ยืนยันจาก D365 getInvoiceBySerial */
  d365SiteId?: string;
  d365WarehouseId?: string;
  d365ItemId?: string;
  salesId?: string;
  custName?: string;
  invoiceDate?: string;
  siVerifiedFromD365?: boolean;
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

type LookupUiState =
  | { kind: 'IDLE' }
  | { kind: 'LOADING' }
  | {
      kind: 'FOUND';
      invoices: D365SalesInvoiceClientRecord[];
      selectedInvoiceId: string;
      message: string;
    }
  | { kind: 'CREDIT_NOTE_ONLY'; message: string }
  | { kind: 'NOT_FOUND'; message: string }
  | { kind: 'UNAVAILABLE'; message: string };

function AddSoldVehicleModalBody({
  onClose,
  mode,
  vehicles,
  selectedBranchId,
  initialSearchTerm = '',
  onAddVehicle,
}: Omit<AddSoldVehicleModalProps, 'isOpen'>) {
  const { currentRole, branches } = useApp();
  const theme = useTheme();
  const initialTrimmed = initialSearchTerm.trim();
  const initialLooksLikeVin = /^[0-9A-HJ-NPR-Z]{6,17}$/i.test(initialTrimmed);

  const canAdminOverride = currentRole === 'MASTER' || currentRole === 'ADMIN';
  const preferredCompanyCode = useMemo(() => {
    if (!selectedBranchId) return undefined;
    return branches.find((b) => b.id === selectedBranchId)?.code?.trim().toUpperCase();
  }, [branches, selectedBranchId]);

  const [vin, setVin] = useState(initialLooksLikeVin ? initialTrimmed.toUpperCase() : '');
  const [siNumber, setSiNumber] = useState('');
  const [model, setModel] = useState('');
  const [color, setColor] = useState('');
  const [licensePlate, setLicensePlate] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [lookupState, setLookupState] = useState<LookupUiState>({ kind: 'IDLE' });
  const [manualOverrideEnabled, setManualOverrideEnabled] = useState(false);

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

  const activeD365Invoice = useMemo(() => {
    if (lookupState.kind !== 'FOUND') return null;
    return (
      lookupState.invoices.find((i) => i.invoiceId === lookupState.selectedInvoiceId) ||
      lookupState.invoices[0] ||
      null
    );
  }, [lookupState]);

  const isEmergencyFallback = lookupState.kind === 'UNAVAILABLE';
  const isManualAllowed = isEmergencyFallback || (canAdminOverride && manualOverrideEnabled);
  const isVerifiedFromD365 = Boolean(activeD365Invoice);

  const applySelectedInvoice = (inv: D365SalesInvoiceClientRecord) => {
    setSiNumber(inv.invoiceId);
    if (inv.model) setModel(inv.model);
    if (inv.color) setColor(inv.color);
    setErrorMsg('');
  };

  const handleLookupD365 = async () => {
    const cleanVin = vin.trim().toUpperCase();
    if (cleanVin.length < 3) {
      setErrorMsg('กรุณากรอกเลขตัวถัง (VIN) อย่างน้อย 3 ตัวอักษรเพื่อค้นหาจาก D365');
      return;
    }

    setErrorMsg('');
    setLookupState({ kind: 'LOADING' });

    try {
      const res = await fetch('/api/integrations/d365/sales-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vin: cleanVin,
          company: preferredCompanyCode,
          searchAllCompanies: true,
        }),
      });
      const data = await res.json();

      if (res.status === 502 || res.status === 503 || data?.d365Unavailable) {
        setLookupState({
          kind: 'UNAVAILABLE',
          message:
            data?.error || 'ไม่สามารถเชื่อมต่อ D365 ได้ชั่วคราว — สามารถกรอกเลข SI สำรองได้',
        });
        return;
      }

      if (!res.ok) {
        setLookupState({
          kind: 'NOT_FOUND',
          message: data?.error || 'ไม่สามารถค้นหาใบขายจาก D365 ได้',
        });
        return;
      }

      if (data.found && data.invoice) {
        const list: D365SalesInvoiceClientRecord[] =
          Array.isArray(data.allInvoices) && data.allInvoices.length > 0
            ? data.allInvoices
            : [data.invoice];
        const primary = data.invoice as D365SalesInvoiceClientRecord;
        setLookupState({
          kind: 'FOUND',
          invoices: list,
          selectedInvoiceId: primary.invoiceId,
          message: data.message || `พบใบขาย ${primary.invoiceId}`,
        });
        setManualOverrideEnabled(false);
        applySelectedInvoice(primary);
        return;
      }

      if (data.status === 'CREDIT_NOTE_ONLY') {
        setSiNumber('');
        setLookupState({
          kind: 'CREDIT_NOTE_ONLY',
          message: data.message || 'พบเฉพาะใบลดหนี้ (Credit Note) — ไม่ใช่ใบขายที่มีผล',
        });
        return;
      }

      setSiNumber('');
      setLookupState({
        kind: 'NOT_FOUND',
        message: data.message || `ไม่พบใบขายใน D365 สำหรับเลขตัวถัง ${cleanVin}`,
      });
    } catch {
      setLookupState({
        kind: 'UNAVAILABLE',
        message: 'เชื่อมต่อเซิร์ฟเวอร์เพื่อตรวจสอบ D365 ไม่สำเร็จ — สามารถกรอกเลข SI สำรองได้',
      });
    }
  };

  const handleVinChange = (raw: string) => {
    setVin(raw.toUpperCase());
    setErrorMsg('');
    if (lookupState.kind !== 'IDLE') {
      setLookupState({ kind: 'IDLE' });
      if (!isManualAllowed) {
        setSiNumber('');
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanVin = vin.trim().toUpperCase();
    const cleanSi = (activeD365Invoice?.invoiceId || siNumber).trim();

    if (cleanVin.length < 3) {
      setErrorMsg('กรุณาระบุเลขตัวถัง (VIN) อย่างน้อย 3 ตัวอักษร');
      return;
    }

    // Option A: บังคับยืนยันจาก D365 เป็นหลัก เว้นแต่ D365 ล่ม (Emergency Fallback) หรือ MASTER/ADMIN เปิดโหมดคีย์มือ
    if (!isVerifiedFromD365 && !isManualAllowed) {
      setErrorMsg(
        'กรุณากด "ตรวจสอบจาก D365" เพื่อยืนยันใบขาย (SI) ก่อนเพิ่มรถลงรายการ'
      );
      return;
    }

    if (cleanSi.length < 2) {
      setErrorMsg('กรุณาระบุเลขที่ใบขาย (SI No.) อย่างน้อย 2 ตัวอักษร');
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
      model: model.trim() || activeD365Invoice?.model || matchedVehicle?.model || 'รถใหม่ (ขายแล้ว)',
      color: color.trim() || activeD365Invoice?.color || matchedVehicle?.color || 'ไม่ระบุสี',
      licensePlate: licensePlate.trim() || matchedVehicle?.licensePlate || undefined,
      existingVehicle: matchedVehicle,
      d365SiteId: activeD365Invoice?.company || matchedVehicle?.d365SiteId || undefined,
      d365WarehouseId: activeD365Invoice?.warehouseId || matchedVehicle?.d365WarehouseId || undefined,
      d365ItemId: activeD365Invoice?.itemId || matchedVehicle?.d365ItemId || undefined,
      salesId: activeD365Invoice?.salesId || undefined,
      custName: activeD365Invoice?.custName || undefined,
      invoiceDate: activeD365Invoice?.invoiceDate || undefined,
      siVerifiedFromD365: isVerifiedFromD365,
    });
    onClose();
  };

  const actionLabel =
    mode === 'CAR_WASH' ? 'เพิ่มลงรายการสั่งล้าง' : 'เพิ่มลงรายการขอรถสไลด์';

  const canSubmit =
    !matchedVehicle?.activeJob &&
    vin.trim().length >= 3 &&
    ((isVerifiedFromD365 && Boolean(activeD365Invoice?.invoiceId)) ||
      (isManualAllowed && siNumber.trim().length >= 2));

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
                เพิ่มรถที่ขายแล้ว (ตรวจสอบ SI จาก D365)
              </h3>
              <p className="text-xs text-gray-500 mt-0.5 truncate">
                {mode === 'CAR_WASH'
                  ? 'กรอก VIN เพื่อดึงใบขายจาก D365 สำหรับสั่งล้างก่อนส่งมอบ'
                  : 'กรอก VIN เพื่อดึงใบขายและชื่อลูกค้าจาก D365 สำหรับสไลด์ส่งมอบ'}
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

          {/* 1. VIN + D365 Lookup */}
          <div>
            <label className="text-xs font-bold text-gray-800 mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1">
                <span>1. เลขตัวถัง (VIN / SerialId)</span>
                <span className="text-red-500">*</span>
              </span>
              {vin.trim().length > 0 && (
                <span className="font-mono text-[10px] font-medium text-gray-400">
                  {vin.trim().length} / 17 ตัวอักษร
                </span>
              )}
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Hash className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={vin}
                  onChange={(e) => handleVinChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isVerifiedFromD365) {
                      e.preventDefault();
                      void handleLookupD365();
                    }
                  }}
                  placeholder="กรอกเลขตัวถัง 17 หลัก เช่น LMGMB..."
                  className="w-full h-11 pl-10 pr-3 rounded-xl border-2 border-emerald-600/70 text-sm font-mono font-bold text-gray-900 focus:outline-none focus:ring-4 focus:ring-emerald-500/15 focus:border-[#0f5238] bg-white transition-all placeholder:font-sans placeholder:font-normal placeholder:text-gray-400"
                  autoFocus
                />
              </div>
              <button
                type="button"
                disabled={lookupState.kind === 'LOADING' || vin.trim().length < 3}
                onClick={() => void handleLookupD365()}
                className="h-11 px-3.5 rounded-xl text-xs font-bold text-white shadow-xs flex items-center gap-1.5 shrink-0 cursor-pointer transition-all hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                style={{ backgroundColor: theme.primary }}
              >
                {lookupState.kind === 'LOADING' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>กำลังค้นหา...</span>
                  </>
                ) : (
                  <>
                    <Search className="w-3.5 h-3.5" />
                    <span>ตรวจสอบ D365</span>
                  </>
                )}
              </button>
            </div>

            {matchedVehicle?.activeJob && (
              <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 flex items-center gap-1.5 text-[11px] text-amber-800">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span className="truncate">
                  รถคันนี้ติดงานอยู่ (ใบงาน {matchedVehicle.activeJob.jobNumber})
                </span>
              </div>
            )}
          </div>

          {/* D365 Verification Result Box */}
          {lookupState.kind === 'FOUND' && activeD365Invoice && (
            <div className="p-3.5 rounded-2xl bg-emerald-50/80 border border-emerald-200 flex flex-col gap-2 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 font-bold text-emerald-900">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>ยืนยันใบขายจาก D365 แล้ว</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-700 text-white font-mono text-[10px] font-bold">
                  <Building2 className="w-3 h-3" />
                  {activeD365Invoice.company}
                </span>
              </div>

              {lookupState.invoices.length > 1 && (
                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                  <span className="text-[10px] font-semibold text-emerald-800">เลือกใบขาย:</span>
                  {lookupState.invoices.map((inv) => {
                    const isPicked = inv.invoiceId === activeD365Invoice.invoiceId;
                    return (
                      <button
                        key={inv.invoiceId}
                        type="button"
                        onClick={() => {
                          setLookupState({
                            ...lookupState,
                            selectedInvoiceId: inv.invoiceId,
                          });
                          applySelectedInvoice(inv);
                        }}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold border transition-colors cursor-pointer ${
                          isPicked
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-white text-emerald-900 border-emerald-200 hover:bg-emerald-100'
                        }`}
                      >
                        {inv.invoiceId} ({inv.invoiceDate || '-'})
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-emerald-950 bg-white/80 rounded-xl p-2.5 border border-emerald-100">
                <div>
                  <span className="text-gray-500">เลขใบขาย (SI):</span>{' '}
                  <strong className="font-mono">{activeD365Invoice.invoiceId}</strong>
                </div>
                <div>
                  <span className="text-gray-500">วันที่ขาย:</span>{' '}
                  <strong className="font-mono">{activeD365Invoice.invoiceDate || '-'}</strong>
                </div>
                {activeD365Invoice.salesId && (
                  <div>
                    <span className="text-gray-500">Sales Order:</span>{' '}
                    <strong className="font-mono">{activeD365Invoice.salesId}</strong>
                  </div>
                )}
                {activeD365Invoice.warehouseId && (
                  <div>
                    <span className="text-gray-500">คลังเดิม:</span>{' '}
                    <strong className="font-mono">{activeD365Invoice.warehouseId}</strong>
                  </div>
                )}
                {activeD365Invoice.custName && (
                  <div className="col-span-2 flex items-start gap-1 pt-0.5 border-t border-emerald-100/80 mt-0.5">
                    <User className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    <span className="min-w-0">
                      <span className="text-gray-500">ลูกค้า:</span>{' '}
                      <strong className="text-gray-900">{activeD365Invoice.custName}</strong>
                      {mode === 'VEHICLE_SLIDE' && (
                        <span className="ml-1 text-[10px] font-semibold text-emerald-700">
                          (เติมชื่อผู้ติดต่ออัตโนมัติ)
                        </span>
                      )}
                    </span>
                  </div>
                )}
                {activeD365Invoice.itemName && (
                  <div className="col-span-2 text-gray-700 truncate">
                    <span className="text-gray-500">รุ่นรถ:</span>{' '}
                    <strong>{activeD365Invoice.itemName}</strong>
                  </div>
                )}
              </div>
            </div>
          )}

          {lookupState.kind === 'CREDIT_NOTE_ONLY' && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">ใบขายถูกยกเลิก / เป็นใบลดหนี้ (Credit Note)</p>
                <p className="text-[11px] leading-relaxed">{lookupState.message}</p>
              </div>
            </div>
          )}

          {lookupState.kind === 'NOT_FOUND' && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1 flex-1">
                <p className="font-bold">ไม่พบข้อมูลใบขายใน D365</p>
                <p className="text-[11px] leading-relaxed">{lookupState.message}</p>
                {!canAdminOverride && (
                  <p className="text-[11px] font-semibold text-amber-800">
                    กรุณาตรวจสอบเลขตัวถังอีกครั้ง หรือติดต่อ Admin / Master หากต้องคีย์เลข SI เอง
                  </p>
                )}
              </div>
            </div>
          )}

          {lookupState.kind === 'UNAVAILABLE' && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">โหมดสำรองฉุกเฉิน (เชื่อมต่อ D365 ไม่ได้ชั่วคราว)</p>
                <p className="text-[11px] leading-relaxed">{lookupState.message}</p>
              </div>
            </div>
          )}

          {/* Admin/Master Override Toggle (Option A) */}
          {canAdminOverride && !isVerifiedFromD365 && !isEmergencyFallback && (
            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 text-[11px]">
              <span className="text-gray-600 font-medium">
                สิทธิ์ {currentRole}: กรอกเลข SI เองโดยไม่รอผลจาก D365
              </span>
              <button
                type="button"
                onClick={() => setManualOverrideEnabled((prev) => !prev)}
                className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                  manualOverrideEnabled
                    ? 'bg-amber-600 text-white'
                    : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-100'
                }`}
              >
                {manualOverrideEnabled ? 'กำลังใช้โหมดกรอกมือ' : 'เปิดกรอกมือ'}
              </button>
            </div>
          )}

          {/* 2. Sales Invoice (SI No.) */}
          <div>
            <label className="text-xs font-bold text-gray-800 mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1">
                <span>2. เลขที่ใบขาย (SI No.)</span>
                <span className="text-red-500">*</span>
              </span>
              {isVerifiedFromD365 ? (
                <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                  ดึงอัตโนมัติจาก D365
                </span>
              ) : isManualAllowed ? (
                <span className="text-[10px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                  โหมดกรอกมือสำรอง
                </span>
              ) : (
                <span className="text-[10px] font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">
                  รอตรวจสอบจาก D365
                </span>
              )}
            </label>
            <div className="relative">
              <FileText className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={siNumber}
                maxLength={SI_NUMBER_MAX_LENGTH}
                readOnly={!isManualAllowed}
                onChange={(e) => {
                  if (!isManualAllowed) return;
                  setSiNumber(e.target.value);
                  setErrorMsg('');
                }}
                placeholder={
                  isManualAllowed
                    ? 'กรอกเลขที่ใบขาย เช่น SI25000014'
                    : 'จะถูกเติมอัตโนมัติหลังกด "ตรวจสอบ D365"'
                }
                className={`w-full h-11 pl-10 pr-3.5 rounded-xl border text-sm font-mono font-bold transition-all placeholder:font-sans placeholder:font-normal placeholder:text-gray-400 ${
                  isVerifiedFromD365
                    ? 'border-emerald-300 bg-emerald-50/40 text-emerald-950'
                    : isManualAllowed
                      ? 'border-amber-400 bg-white text-gray-900 focus:outline-none focus:ring-4 focus:ring-amber-500/15 focus:border-amber-600'
                      : 'border-gray-200 bg-gray-50 text-gray-500 cursor-not-allowed'
                }`}
              />
            </div>

            {matchedVehicle && !matchedVehicle.activeJob && !isVerifiedFromD365 && (
              <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50/80 border border-emerald-200/70 flex items-center gap-1.5 text-[11px] text-emerald-800">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="truncate">
                  พบประวัติรถในระบบ: <strong>{matchedVehicle.model}</strong>
                  {matchedVehicle.color ? ` · ${matchedVehicle.color}` : ''}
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
                <span>
                  ข้อมูลรถเพิ่มเติม (รุ่น / สี / ทะเบียน)
                  {model ? ` · ${model}` : ''}
                </span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-gray-400 transition-transform ${showDetails ? 'rotate-180' : ''}`}
              />
            </button>

            {showDetails && (
              <div className="px-3.5 pb-3.5 pt-2 border-t border-gray-200/80 bg-white flex flex-col gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                    รุ่นรถ (Model)
                  </label>
                  <input
                    type="text"
                    list="sold-vehicle-models"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="เช่น GAC M8 PHEV, AION V"
                    className="w-full h-9 px-3 rounded-lg border border-gray-200 text-xs text-gray-900 focus:outline-none focus:border-[#0f5238]"
                  />
                  <datalist id="sold-vehicle-models">
                    {availableModels.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                      สีรถ (Color)
                    </label>
                    <input
                      type="text"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      placeholder="เช่น Onyx Black"
                      className="w-full h-9 px-3 rounded-lg border border-gray-200 text-xs text-gray-900 focus:outline-none focus:border-[#0f5238]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                      ทะเบียนรถ (ถ้ามี)
                    </label>
                    <input
                      type="text"
                      value={licensePlate}
                      onChange={(e) => setLicensePlate(e.target.value)}
                      placeholder="เช่น 1กข 1234"
                      className="w-full h-9 px-3 rounded-lg border border-gray-200 text-xs text-gray-900 focus:outline-none focus:border-[#0f5238]"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="p-2.5 rounded-xl bg-blue-50/60 border border-blue-100 text-[11px] text-blue-900 flex items-start gap-2">
            <Info className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
            <span>
              รถที่ขายแล้วจะบันทึกสาขาผู้ออกบิลขายจาก D365 เพื่อให้เปิด PO ถูกบริษัท และข้ามการโอนคลัง (Transfer Journal) อัตโนมัติ
            </span>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="px-5 py-2.5 rounded-xl text-xs font-bold text-white shadow-sm flex items-center gap-1.5 transition-all cursor-pointer hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed"
              style={{ backgroundColor: theme.primary }}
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
  return <AddSoldVehicleModalBody {...props} />;
}
