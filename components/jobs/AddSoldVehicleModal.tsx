'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Car,
  Check,
  CheckCircle2,
  FileText,
  Globe,
  Hash,
  Info,
  KeyRound,
  Loader2,
  Search,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import CustomDropdown, { type DropdownOption } from '@/components/ui/CustomDropdown';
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

type LookupUiState =
  | { kind: 'IDLE' }
  | { kind: 'LOADING' }
  | {
      kind: 'FOUND';
      invoices: D365SalesInvoiceClientRecord[];
      selectedInvoiceId: string;
      message: string;
    }
  | { kind: 'CREDIT_NOTE_ONLY'; message: string; searchedAll: boolean }
  | { kind: 'NOT_FOUND'; message: string; searchedAll: boolean }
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

  const sortedBranches = useMemo(
    () =>
      [...branches].sort((a, b) =>
        a.code.localeCompare(b.code, 'en', { numeric: true })
      ),
    [branches]
  );

  const companyOptions: DropdownOption[] = useMemo(() => {
    const allOption: DropdownOption = {
      value: 'ALL',
      label: 'ทุกสาขา (ค้นหาอัตโนมัติ)',
      sublabel: 'ค้นหาข้ามทุกบริษัทในเครือ',
      icon: Globe,
    };
    const branchOpts: DropdownOption[] = sortedBranches.map((b) => ({
      value: b.code.trim().toUpperCase(),
      label: `${b.code} · ${b.name}`,
      dot: b.code === 'GI06' || b.code.startsWith('EV7') ? '#0f5238' : '#2563eb',
      ...(preferredCompanyCode && b.code.trim().toUpperCase() === preferredCompanyCode
        ? { badge: 'สาขาปัจจุบัน', badgeClass: 'bg-emerald-50 text-emerald-700' }
        : {}),
    }));
    return [allOption, ...branchOpts];
  }, [sortedBranches, preferredCompanyCode]);

  const [selectedCompany, setSelectedCompany] = useState<string>(preferredCompanyCode || 'ALL');
  const [vin, setVin] = useState(initialLooksLikeVin ? initialTrimmed.toUpperCase() : '');
  const [siNumber, setSiNumber] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [lookupState, setLookupState] = useState<LookupUiState>({ kind: 'IDLE' });
  const [manualOverrideEnabled, setManualOverrideEnabled] = useState(false);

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
    setErrorMsg('');
  };

  const handleLookupD365 = async (options?: { forceSearchAll?: boolean }) => {
    const cleanVin = vin.trim().toUpperCase();
    if (cleanVin.length < 3) {
      setErrorMsg('กรุณากรอกเลขตัวถัง (VIN) อย่างน้อย 3 ตัวอักษรเพื่อค้นหาจาก D365');
      return;
    }

    const searchAll = Boolean(options?.forceSearchAll) || selectedCompany === 'ALL';
    const companyToSend =
      selectedCompany !== 'ALL' ? selectedCompany : preferredCompanyCode;

    setErrorMsg('');
    setLookupState({ kind: 'LOADING' });

    try {
      const res = await fetch('/api/integrations/d365/sales-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vin: cleanVin,
          company: companyToSend,
          searchAllCompanies: searchAll,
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
          searchedAll: searchAll,
        });
        return;
      }

      if (data.found && data.invoice) {
        const list: D365SalesInvoiceClientRecord[] =
          Array.isArray(data.allInvoices) && data.allInvoices.length > 0
            ? data.allInvoices
            : [data.invoice];
        const primary = data.invoice as D365SalesInvoiceClientRecord;
        if (primary.company) {
          setSelectedCompany(primary.company.trim().toUpperCase());
        }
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
          searchedAll: searchAll,
        });
        return;
      }

      setSiNumber('');
      setLookupState({
        kind: 'NOT_FOUND',
        message:
          !searchAll && companyToSend
            ? `ไม่พบใบขายในบริษัท ${companyToSend} สำหรับเลขตัวถัง ${cleanVin}`
            : data.message || `ไม่พบใบขายใน D365 สำหรับเลขตัวถัง ${cleanVin}`,
        searchedAll: searchAll,
      });
    } catch {
      setLookupState({
        kind: 'UNAVAILABLE',
        message: 'เชื่อมต่อเซิร์ฟเวอร์เพื่อตรวจสอบ D365 ไม่สำเร็จ — สามารถกรอกเลข SI สำรองได้',
      });
    }
  };

  const handleCompanyChange = (nextCompany: string) => {
    setSelectedCompany(nextCompany);
    setErrorMsg('');
    if (lookupState.kind !== 'IDLE') {
      setLookupState({ kind: 'IDLE' });
      if (!isManualAllowed) {
        setSiNumber('');
      }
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

    // บังคับยืนยันจาก D365 เป็นหลัก เว้นแต่ D365 ล่ม (Emergency Fallback) หรือ MASTER/ADMIN เปิดโหมดคีย์มือ
    if (!isVerifiedFromD365 && !isManualAllowed) {
      setErrorMsg(
        'กรุณากด "ตรวจสอบ D365" เพื่อยืนยันใบขาย (SI) ก่อนเพิ่มรถลงรายการ'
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
      model: activeD365Invoice?.model || matchedVehicle?.model || 'รถใหม่ (ขายแล้ว)',
      color: activeD365Invoice?.color || matchedVehicle?.color || 'ไม่ระบุสี',
      licensePlate: matchedVehicle?.licensePlate || undefined,
      existingVehicle: matchedVehicle,
      d365SiteId:
        activeD365Invoice?.company ||
        matchedVehicle?.d365SiteId ||
        (selectedCompany !== 'ALL' ? selectedCompany : undefined),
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
        className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-gray-100 overflow-hidden max-h-[92vh] flex flex-col animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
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
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-gray-900 leading-snug">
                เพิ่มรถที่ขายแล้ว (ตรวจสอบ SI จาก D365)
              </h3>
              <p className="text-xs text-gray-500 mt-0.5 leading-snug">
                {mode === 'CAR_WASH'
                  ? 'ค้นหาเลขตัวถังจาก D365 เพื่อยืนยันใบขายสำหรับสั่งล้างก่อนส่งมอบ'
                  : 'ค้นหาเลขตัวถังจาก D365 เพื่อยืนยันใบขายและชื่อลูกค้าสำหรับสไลด์ส่งมอบ'}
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

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          {/* Scrollable Body */}
          <div className="p-5 flex flex-col gap-3.5 overflow-y-auto">
            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* 1. Unified D365 Lookup Card (Company + VIN) */}
            <div className="p-4 rounded-2xl bg-gray-50/90 border border-gray-200/80 flex flex-col gap-3.5">
              {/* Step 1: Company */}
              <div>
                <label className="text-xs font-bold text-gray-800 mb-1.5 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <span
                      className="w-4 h-4 rounded-full text-white text-[10px] font-bold flex items-center justify-center shrink-0"
                      style={{ backgroundColor: theme.primary }}
                    >
                      1
                    </span>
                    <span>บริษัท / สาขาที่ออกใบขาย (Company)</span>
                    <span className="text-red-500">*</span>
                  </span>
                  <span className="text-[10px] font-semibold text-gray-500 bg-white px-2 py-0.5 rounded-md border border-gray-200/80 shrink-0">
                    {selectedCompany === 'ALL' ? 'ค้นหาทุกสาขา' : `ค้นหาตรง ${selectedCompany}`}
                  </span>
                </label>
                <CustomDropdown
                  value={selectedCompany}
                  onChange={handleCompanyChange}
                  options={companyOptions}
                  icon={Building2}
                  dropdownWidth="w-full"
                  placeholder="เลือกบริษัท / สาขา"
                  buttonClassName="bg-white font-semibold"
                />
              </div>

              {/* Step 2: VIN + Lookup Button */}
              <div>
                <label className="text-xs font-bold text-gray-800 mb-1.5 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <span
                      className="w-4 h-4 rounded-full text-white text-[10px] font-bold flex items-center justify-center shrink-0"
                      style={{ backgroundColor: theme.primary }}
                    >
                      2
                    </span>
                    <span>เลขตัวถัง (VIN / SerialId)</span>
                    <span className="text-red-500">*</span>
                  </span>
                  {vin.trim().length > 0 && (
                    <span className="font-mono text-[10px] font-semibold text-gray-500 tabular-nums">
                      {vin.trim().length} / 17 ตัวอักษร
                    </span>
                  )}
                </label>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Hash className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                      className="w-full h-10 pl-9 pr-3 rounded-xl border border-gray-300 text-xs sm:text-sm font-mono font-bold text-gray-900 focus:outline-none focus:ring-3 focus:ring-emerald-500/15 focus:border-[#0f5238] bg-white transition-all placeholder:font-sans placeholder:font-normal placeholder:text-gray-400"
                      autoFocus
                    />
                  </div>
                  <button
                    type="button"
                    disabled={lookupState.kind === 'LOADING' || vin.trim().length < 3}
                    onClick={() => void handleLookupD365()}
                    className="h-10 px-4 rounded-xl text-xs font-bold text-white shadow-xs flex items-center gap-1.5 shrink-0 cursor-pointer transition-all hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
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
            </div>

            {/* 2. D365 Verification Result Card (FOUND) */}
            {lookupState.kind === 'FOUND' && activeD365Invoice && (
              <div className="p-4 rounded-2xl bg-[#f4f9f5] border border-emerald-900/15 flex flex-col gap-3 text-xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 font-bold text-emerald-900">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>ยืนยันใบขายจาก D365 แล้ว</span>
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0f5238] text-white font-mono text-[10px] font-bold">
                    <Building2 className="w-3 h-3" />
                    {activeD365Invoice.company}
                  </span>
                </div>

                {lookupState.invoices.length > 1 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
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
                              ? 'bg-[#0f5238] text-white border-[#0f5238]'
                              : 'bg-white text-emerald-900 border-emerald-200 hover:bg-emerald-100'
                          }`}
                        >
                          {inv.invoiceId} ({inv.invoiceDate || '-'})
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 text-[11px] bg-white rounded-xl p-3 border border-emerald-900/10">
                  <div>
                    <span className="block text-[10px] font-semibold text-gray-400">
                      เลขที่ใบขาย (SI No.)
                    </span>
                    <strong className="font-mono text-xs text-[#0f5238]">
                      {activeD365Invoice.invoiceId}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold text-gray-400">
                      วันที่ออกใบขาย
                    </span>
                    <strong className="font-mono text-xs text-gray-900">
                      {activeD365Invoice.invoiceDate || '-'}
                    </strong>
                  </div>
                  {activeD365Invoice.salesId && (
                    <div>
                      <span className="block text-[10px] font-semibold text-gray-400">
                        Sales Order
                      </span>
                      <strong className="font-mono text-xs text-gray-800">
                        {activeD365Invoice.salesId}
                      </strong>
                    </div>
                  )}
                  {activeD365Invoice.warehouseId && (
                    <div>
                      <span className="block text-[10px] font-semibold text-gray-400">
                        คลังเดิมใน D365
                      </span>
                      <strong className="font-mono text-xs text-gray-800">
                        {activeD365Invoice.warehouseId}
                      </strong>
                    </div>
                  )}
                  {activeD365Invoice.custName && (
                    <div className="col-span-2 pt-2 border-t border-gray-100 flex items-start gap-2">
                      <User className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <span className="block text-[10px] font-semibold text-gray-400 leading-none mb-0.5">
                          ชื่อลูกค้า
                          {mode === 'VEHICLE_SLIDE' ? ' (เติมชื่อผู้ติดต่ออัตโนมัติ)' : ''}
                        </span>
                        <strong className="text-xs text-gray-900 break-words">
                          {activeD365Invoice.custName}
                        </strong>
                      </div>
                    </div>
                  )}
                  {(activeD365Invoice.itemName || activeD365Invoice.model) && (
                    <div className="col-span-2 pt-2 border-t border-gray-100 flex items-start gap-2">
                      <Car className="w-3.5 h-3.5 text-gray-400 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <span className="block text-[10px] font-semibold text-gray-400 leading-none mb-0.5">
                          รุ่นรถ / สี
                        </span>
                        <strong className="text-xs text-gray-800 break-words">
                          {activeD365Invoice.itemName || activeD365Invoice.model}
                          {activeD365Invoice.color && !activeD365Invoice.itemName
                            ? ` · ${activeD365Invoice.color}`
                            : ''}
                        </strong>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Status Alerts (CREDIT_NOTE / NOT_FOUND / UNAVAILABLE) */}
            {lookupState.kind === 'CREDIT_NOTE_ONLY' && (
              <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div className="space-y-1.5 flex-1">
                  <p className="font-bold">ใบขายถูกยกเลิก / เป็นใบลดหนี้ (Credit Note)</p>
                  <p className="text-[11px] leading-relaxed">{lookupState.message}</p>
                  {!lookupState.searchedAll && (
                    <button
                      type="button"
                      onClick={() => void handleLookupD365({ forceSearchAll: true })}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-red-100/70 border border-red-300 text-[11px] font-bold text-red-800 transition-colors cursor-pointer"
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>ลองค้นหาข้ามทุกสาขา</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {lookupState.kind === 'NOT_FOUND' && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1.5 flex-1">
                  <p className="font-bold">ไม่พบข้อมูลใบขายใน D365</p>
                  <p className="text-[11px] leading-relaxed">{lookupState.message}</p>
                  {!lookupState.searchedAll && (
                    <button
                      type="button"
                      onClick={() => void handleLookupD365({ forceSearchAll: true })}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100/70 border border-amber-300 text-[11px] font-bold text-amber-900 transition-colors cursor-pointer"
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>ลองค้นหาข้ามทุกสาขา</span>
                    </button>
                  )}
                  {!canAdminOverride && lookupState.searchedAll && (
                    <p className="text-[11px] font-semibold text-amber-800">
                      กรุณาตรวจสอบเลขตัวถังอีกครั้ง หรือติดต่อ Admin / Master หากต้องคีย์เลข SI เอง
                    </p>
                  )}
                </div>
              </div>
            )}

            {lookupState.kind === 'UNAVAILABLE' && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">โหมดสำรองฉุกเฉิน (เชื่อมต่อ D365 ไม่ได้ชั่วคราว)</p>
                  <p className="text-[11px] leading-relaxed">{lookupState.message}</p>
                </div>
              </div>
            )}

            {/* 3. Sales Invoice (SI No.) — shown when not yet verified from D365 */}
            {!isVerifiedFromD365 && (
              <div className="p-4 rounded-2xl bg-white border border-gray-200/80 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                    <span
                      className="w-4 h-4 rounded-full text-white text-[10px] font-bold flex items-center justify-center shrink-0"
                      style={{ backgroundColor: isManualAllowed ? '#d97706' : '#9ca3af' }}
                    >
                      3
                    </span>
                    <span>เลขที่ใบขาย (SI No.)</span>
                    <span className="text-red-500">*</span>
                  </label>

                  <div className="flex items-center gap-1.5">
                    {isEmergencyFallback ? (
                      <span className="text-[10px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                        โหมดสำรองฉุกเฉิน
                      </span>
                    ) : canAdminOverride ? (
                      <button
                        type="button"
                        onClick={() => setManualOverrideEnabled((prev) => !prev)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                          manualOverrideEnabled
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                        }`}
                        title={`สิทธิ์ ${currentRole}: เปิดกรอกเลข SI เองโดยไม่รอผลจาก D365`}
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>{manualOverrideEnabled ? 'กำลังกรอกมือ (ปิด)' : 'กรอก SI เอง'}</span>
                      </button>
                    ) : (
                      <span className="text-[10px] font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">
                        รอตรวจสอบจาก D365
                      </span>
                    )}
                  </div>
                </div>

                <div className="relative">
                  <FileText className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                    className={`w-full h-10 pl-9 pr-3 rounded-xl border text-xs sm:text-sm font-mono font-bold transition-all placeholder:font-sans placeholder:font-normal placeholder:text-gray-400 ${
                      isManualAllowed
                        ? 'border-amber-400 bg-white text-gray-900 focus:outline-none focus:ring-3 focus:ring-amber-500/15 focus:border-amber-600'
                        : 'border-gray-200 bg-gray-50 text-gray-500 cursor-not-allowed'
                    }`}
                  />
                </div>

                {matchedVehicle && !matchedVehicle.activeJob && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50/80 border border-emerald-200/70 flex items-center gap-1.5 text-[11px] text-emerald-800">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="truncate">
                      พบประวัติรถในระบบ: <strong>{matchedVehicle.model}</strong>
                      {matchedVehicle.color ? ` · ${matchedVehicle.color}` : ''}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Compact Subtle Note */}
            <div className="px-1 flex items-start gap-2 text-[11px] text-gray-500 leading-relaxed">
              <Info className="w-3.5 h-3.5 text-gray-400 shrink-0 mt-0.5" />
              <span>
                ระบบจะบันทึกสาขาผู้ออกบิลขายจาก D365 เพื่อให้เปิด PO ถูกบริษัท และข้ามการโอนคลัง (Transfer Journal) อัตโนมัติ
              </span>
            </div>
          </div>

          {/* Sticky Footer Actions */}
          <div className="px-5 py-4 border-t border-gray-100 bg-gray-50/60 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="px-6 py-2.5 rounded-xl text-xs font-bold text-white shadow-sm flex items-center gap-1.5 transition-all cursor-pointer hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed"
              style={{ backgroundColor: theme.primary }}
            >
              <Check className="w-4 h-4" />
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
