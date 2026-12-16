'use client';

import React, { useState, useMemo, useCallback } from 'react';
import { Job, CompanyCode, Supplier, Invoice } from '@/types';
import { useApp } from '@/context/AppContext';
import { getJobTotalCost, getOwnerBranchCorporateInfo } from '@/lib/job-utils';
import { formatThaiDate } from '@/lib/date-utils';
import { getInvoiceUpdateStatusMeta, isJobInvoiceUpdated } from '@/lib/invoice-workflow';
import { Receipt, AlertCircle, X, Check, Sparkles, Truck, Building2, Lock } from 'lucide-react';
import CustomDropdown, { DropdownOption } from '@/components/ui/CustomDropdown';

export interface CreateInvoiceGrSummary {
  success: boolean;
  status: string;
  message: string;
  receivedNo?: string;
}

export interface CreateInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  jobs: Job[];
  suppliers: Supplier[];
  currentRole?: string;
  currentSupplierId?: string;
  onCreateInvoice: (data: {
    companyCode: CompanyCode;
    supplierId: string;
    jobIds: string[];
    dueDate: string;
    notes?: string;
  }) => Promise<{ success: boolean; invoice?: Invoice; error?: string; grSummary?: CreateInvoiceGrSummary }>;
  onSuccess: (invoice: Invoice, allInvoices?: Invoice[], grSummary?: CreateInvoiceGrSummary) => void;
}

export function CreateInvoiceModal({
  isOpen,
  onClose,
  jobs,
  suppliers,
  currentRole,
  currentSupplierId,
  onCreateInvoice,
  onSuccess,
}: CreateInvoiceModalProps) {
  const { vehicles, branches, companies, updateJobInvoiceNumber } = useApp();

  const [invoiceCompany, setInvoiceCompany] = useState<CompanyCode>('EV7');
  const [invoiceSupplierId, setInvoiceSupplierId] = useState<string>(
    currentRole === 'SUPPLIER' && currentSupplierId ? currentSupplierId : suppliers[0]?.id || ''
  );
  const [selectedJobIds, setSelectedJobIds] = useState<string[]>([]);
  const [vendorInvoiceDrafts, setVendorInvoiceDrafts] = useState<Record<string, string>>({});
  const [updatingJobId, setUpdatingJobId] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState<string>(() =>
    new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().slice(0, 10)
  );
  const [invoiceNotes, setInvoiceNotes] = useState<string>('วางบิลรอบงวดประจำเดือน');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(null);

  const invoiceSupplierOptions: DropdownOption[] = useMemo(() => [
    ...suppliers.map(s => ({
      value: s.id,
      label: s.name,
      sublabel: `รหัส: ${s.code}`,
      dot: '#10b981',
      icon: Building2,
    })),
  ], [suppliers]);

  // Eligible jobs for invoice creation:
  // Must be APPROVED, matching company, matching supplier, and NOT yet invoiced
  const eligibleJobs = useMemo(() => {
    return jobs.filter(
      j =>
        j.status === 'APPROVED' &&
        !j.invoiceId &&
        j.companyCode === invoiceCompany &&
        j.supplierId === invoiceSupplierId
    );
  }, [jobs, invoiceCompany, invoiceSupplierId]);

  const groupJobsByOwnerBranch = useCallback(
    (list: Job[]) => {
      const map = new Map<string, { branchCode: string; nameTh: string; jobs: Job[] }>();
      for (const job of list) {
        const owner = getOwnerBranchCorporateInfo({
          job,
          vehicles,
          branches,
          companies,
          companyCode: job.companyCode,
        });
        const branchCode = owner.branchCode || job.companyCode || 'GI';
        const existing = map.get(branchCode);
        if (existing) {
          existing.jobs.push(job);
        } else {
          map.set(branchCode, { branchCode, nameTh: owner.nameTh, jobs: [job] });
        }
      }
      return Array.from(map.values()).sort((a, b) =>
        a.branchCode.localeCompare(b.branchCode, 'en', { numeric: true })
      );
    },
    [vehicles, branches, companies]
  );

  const eligibleGroups = useMemo(
    () => groupJobsByOwnerBranch(eligibleJobs),
    [groupJobsByOwnerBranch, eligibleJobs]
  );

  const billableEligibleJobs = useMemo(
    () => eligibleJobs.filter((j) => isJobInvoiceUpdated(j)),
    [eligibleJobs]
  );

  // Calculate selected jobs total
  const selectedSupplier = suppliers.find(s => s.id === invoiceSupplierId);
  const hasVat = selectedSupplier?.vatType === 'VAT_7';
  const selectedJobs = useMemo(
    () => billableEligibleJobs.filter(j => selectedJobIds.includes(j.id)),
    [billableEligibleJobs, selectedJobIds]
  );
  const subtotal = selectedJobs.reduce((sum, j) => sum + getJobTotalCost(j), 0);
  const vat = hasVat ? Number((subtotal * 0.07).toFixed(2)) : 0;
  const total = Number((subtotal + vat).toFixed(2));

  if (!isOpen) return null;

  // ติ๊กเลือกได้หลายใบงาน — ตอนยืนยันระบบจะวนเปิด PO + ออกใบวางบิล + ส่ง GR แยกทีละใบงานอัตโนมัติ (1 ใบงาน = 1 PO = 1 INV = 1 GR)
  const handleToggleJob = (job: Job) => {
    if (!isJobInvoiceUpdated(job)) {
      setErrorMessage(`กรุณาอัปเดตเลข Invoice ของใบงาน ${job.jobNumber} ก่อนเลือกออกใบวางบิล`);
      return;
    }
    setErrorMessage(null);
    setSelectedJobIds(prev =>
      prev.includes(job.id) ? prev.filter(id => id !== job.id) : [...prev, job.id]
    );
  };

  const handleToggleGroupJobs = (groupJobs: Job[]) => {
    const billableIds = groupJobs.filter((j) => isJobInvoiceUpdated(j)).map((j) => j.id);
    if (billableIds.length === 0) return;
    setErrorMessage(null);
    const allSelected = billableIds.every((id) => selectedJobIds.includes(id));
    if (allSelected) {
      setSelectedJobIds((prev) => prev.filter((id) => !billableIds.includes(id)));
    } else {
      setSelectedJobIds((prev) => Array.from(new Set([...prev, ...billableIds])));
    }
  };

  const handleSaveJobInvoice = async (job: Job) => {
    const draft = (vendorInvoiceDrafts[job.id] ?? job.vendorInvoiceNumber ?? '').trim();
    if (!draft) {
      setErrorMessage(`กรุณากรอกเลข Invoice สำหรับใบงาน ${job.jobNumber}`);
      return;
    }
    setErrorMessage(null);
    setUpdatingJobId(job.id);
    try {
      const res = await updateJobInvoiceNumber(job.id, draft);
      if (!res.success) {
        setErrorMessage(res.error || 'ไม่สามารถอัปเดตเลข Invoice ได้');
      } else {
        setVendorInvoiceDrafts(prev => ({ ...prev, [job.id]: draft }));
      }
    } finally {
      setUpdatingJobId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (selectedJobs.length === 0) {
      setErrorMessage('กรุณาเลือกงานที่ Approved และอัปเดตเลข Invoice แล้วอย่างน้อย 1 รายการ');
      return;
    }

    setIsSubmitting(true);
    const createdInvoices: Invoice[] = [];
    const grFailedMessages: string[] = [];
    const failedJobs: Array<{ id: string; jobNumber: string; error: string }> = [];

    try {
      for (let idx = 0; idx < selectedJobs.length; idx++) {
        const job = selectedJobs[idx];
        setBatchProgress({ current: idx + 1, total: selectedJobs.length });

        const res = await onCreateInvoice({
          companyCode: invoiceCompany,
          supplierId: invoiceSupplierId,
          jobIds: [job.id],
          dueDate,
          notes: invoiceNotes,
        });

        if (res.success && res.invoice) {
          createdInvoices.push(res.invoice);
          if (res.grSummary && !res.grSummary.success) {
            grFailedMessages.push(`${job.jobNumber}: ${res.grSummary.message}`);
          }
        } else {
          failedJobs.push({
            id: job.id,
            jobNumber: job.jobNumber,
            error: res.error || 'สร้างใบวางบิลไม่สำเร็จ',
          });
        }
      }

      if (failedJobs.length > 0) {
        setSelectedJobIds(failedJobs.map((f) => f.id));
        const summaryPrefix =
          createdInvoices.length > 0
            ? `ออกใบวางบิลสำเร็จ ${createdInvoices.length}/${selectedJobs.length} ใบงาน แต่ไม่สำเร็จ ${failedJobs.length} ใบงาน: `
            : '';
        setErrorMessage(`${summaryPrefix}${failedJobs[0].jobNumber}: ${failedJobs[0].error}`);
        if (createdInvoices.length > 0) {
          const combinedGrSummary: CreateInvoiceGrSummary =
            grFailedMessages.length === 0
              ? { success: true, status: 'SENT', message: 'ส่งรับสินค้า (GR) สำเร็จ' }
              : { success: false, status: 'FAILED', message: grFailedMessages.join(' | ') };
          onSuccess(createdInvoices[0], createdInvoices, combinedGrSummary);
        }
        return;
      }

      setSelectedJobIds([]);
      const combinedGrSummary: CreateInvoiceGrSummary =
        grFailedMessages.length === 0
          ? { success: true, status: 'SENT', message: 'ส่งรับสินค้า (GR) สำเร็จ' }
          : { success: false, status: 'FAILED', message: grFailedMessages.join(' | ') };
      onSuccess(createdInvoices[0], createdInvoices, combinedGrSummary);
      onClose();
    } finally {
      setBatchProgress(null);
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl sm:rounded-3xl max-w-2xl w-full p-4 sm:p-6 max-h-[92vh] overflow-y-auto shadow-2xl flex flex-col gap-4 sm:gap-5">
        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
          <div className="flex items-center gap-2">
            <Receipt className="w-5 h-5 text-emerald-600" />
            <h3 className="text-base font-bold text-gray-900">
              สร้างใบวางบิลใหม่ (Create Supplier Invoice)
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMessage && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 text-xs">
          {/* Strict Company Selection Rule */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                1. บริษัทที่เรียกเก็บเงิน (แยกบิลเด็ดขาด): *
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setInvoiceCompany('EV7');
                    setSelectedJobIds([]);
                  }}
                  className={`p-2.5 rounded-xl border text-center font-bold transition-all ${
                    invoiceCompany === 'EV7'
                      ? 'border-[#0f5238] bg-[#f4f9f5] text-[#0f5238] ring-2 ring-[#0f5238]/20'
                      : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  บริษัท EV7 จำกัด
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInvoiceCompany('GI');
                    setSelectedJobIds([]);
                  }}
                  className={`p-2.5 rounded-xl border text-center font-bold transition-all ${
                    invoiceCompany === 'GI'
                      ? 'border-[#0f5238] bg-[#f4f9f5] text-[#0f5238] ring-2 ring-[#0f5238]/20'
                      : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  บริษัท GI (Gold Integrate)
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                2. Supplier ผู้ออกใบแจ้งหนี้:
              </label>
              <CustomDropdown
                value={invoiceSupplierId}
                onChange={(val) => {
                  setInvoiceSupplierId(val);
                  setSelectedJobIds([]);
                }}
                options={invoiceSupplierOptions}
                icon={Building2}
                dropdownWidth="w-full"
                placeholder="เลือก Supplier"
                disabled={currentRole === 'SUPPLIER'}
                buttonClassName="bg-white font-semibold"
              />
            </div>
          </div>

          {/* Eligible Approved Jobs List */}
          <div className="flex flex-col gap-2 mt-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-gray-800">
                3. เลือกงานที่สาขา Approve แล้ว (เลือกได้หลายใบงาน — แยกเปิด PO &amp; ใบวางบิลทีละใบอัตโนมัติ):
              </span>
            </div>

            <div className="border border-gray-200 rounded-2xl max-h-72 overflow-y-auto p-1.5 space-y-2">
              {eligibleJobs.length === 0 ? (
                <div className="p-8 text-center text-gray-400">
                  ไม่มีงานที่ได้รับการ Approve สำหรับ {invoiceCompany} ที่พร้อมวางบิลในขณะนี้
                </div>
              ) : (
                eligibleGroups.map(group => {
                  const groupBillable = group.jobs.filter((j) => isJobInvoiceUpdated(j));
                  const allGroupSelected =
                    groupBillable.length > 0 &&
                    groupBillable.every((j) => selectedJobIds.includes(j.id));
                  return (
                    <div key={group.branchCode} className="rounded-xl border border-gray-100 overflow-hidden">
                      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#f4f9f5] border-b border-gray-100">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="px-1.5 py-0.5 rounded bg-[#0f5238] text-white font-mono font-bold text-[10px] shrink-0">
                            {group.branchCode}
                          </span>
                          <span className="text-[11px] font-bold text-gray-800 truncate">
                            {group.nameTh}
                          </span>
                        </div>
                        {groupBillable.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleToggleGroupJobs(group.jobs)}
                            className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-[#0f5238] hover:bg-emerald-50 shrink-0 cursor-pointer"
                          >
                            {allGroupSelected
                              ? 'ยกเลิกทั้งหมด'
                              : `เลือกทั้งหมด (${groupBillable.length})`}
                          </button>
                        )}
                      </div>
                      <div className="divide-y divide-gray-100">
                        {group.jobs.map(job => {
                          const updated = isJobInvoiceUpdated(job);
                          const statusMeta = getInvoiceUpdateStatusMeta(
                            job.invoiceUpdateStatus,
                            job.vendorInvoiceNumber
                          );
                          const isChecked = updated && selectedJobIds.includes(job.id);
                          const draftValue = vendorInvoiceDrafts[job.id] ?? job.vendorInvoiceNumber ?? '';
                          const isSavingThis = updatingJobId === job.id;
                          return (
                            <div
                              key={job.id}
                              className={`p-3 flex flex-col gap-2 transition-colors ${
                                isChecked ? 'bg-[#f4f9f5]' : updated ? 'hover:bg-gray-50' : 'bg-amber-50/20'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <button
                                    type="button"
                                    disabled={!updated}
                                    onClick={() => handleToggleJob(job)}
                                    title={updated ? 'เลือกใบงานเพื่อออกบิล' : 'กรุณาอัปเดตเลข Invoice ก่อนเลือกออกบิล'}
                                    className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                      !updated
                                        ? 'border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed'
                                        : isChecked
                                          ? 'bg-[#0f5238] border-[#0f5238] text-white cursor-pointer'
                                          : 'border-gray-300 bg-white hover:border-[#0f5238] cursor-pointer'
                                    }`}
                                  >
                                    {!updated ? (
                                      <Lock className="w-2.5 h-2.5" />
                                    ) : isChecked ? (
                                      <Check className="w-3 h-3" />
                                    ) : null}
                                  </button>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-mono font-bold text-gray-900">{job.jobNumber}</span>
                                      {job.initialInvoiceNumber && (
                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-mono font-semibold text-slate-700">
                                          {job.initialInvoiceNumber}
                                        </span>
                                      )}
                                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${statusMeta.badgeClass}`}>
                                        {statusMeta.label}
                                      </span>
                                      {job.d365PoNumber ? (
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-mono font-bold text-[#0f5238]">
                                          PO: {job.d365PoNumber}
                                        </span>
                                      ) : job.d365PoStatus === 'FAILED' ? (
                                        <span
                                          title={job.d365PoMessage || 'เปิด PO ใน D365 ไม่สำเร็จ'}
                                          className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-800"
                                        >
                                          เปิด PO ครั้งก่อนไม่สำเร็จ
                                        </span>
                                      ) : null}
                                      <span className="inline-flex items-center gap-1 text-[11px] text-gray-500">
                                        {job.jobType === 'CAR_WASH' ? <Sparkles className="w-3 h-3 text-emerald-500" /> : <Truck className="w-3 h-3 text-blue-500" />}
                                        {job.jobType === 'CAR_WASH' ? 'ล้างรถ' : 'รถสไลด์'}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-gray-400 mt-0.5">
                                      สาขา {job.branchName} • {formatThaiDate(job.createdAt)}
                                    </p>
                                  </div>
                                </div>
                                <div className="text-right shrink-0">
                                  <span className="font-mono font-bold text-gray-900">
                                    ฿{getJobTotalCost(job).toLocaleString()}
                                  </span>
                                  <p className="text-[10px] text-gray-400">
                                    {job.carWashItems?.filter(i => i.status !== 'CANCELLED').length || 1} คัน
                                  </p>
                                </div>
                              </div>

                              {/* Inline Vendor Invoice Update Input */}
                              <div className="flex items-center gap-2 pl-6">
                                <input
                                  type="text"
                                  value={draftValue}
                                  onChange={(e) =>
                                    setVendorInvoiceDrafts(prev => ({ ...prev, [job.id]: e.target.value }))
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void handleSaveJobInvoice(job);
                                    }
                                  }}
                                  placeholder="กรอกเลข Invoice (Vendor) เพื่ออัปเดต..."
                                  className="flex-1 h-8 px-2.5 rounded-lg border border-gray-200 bg-white text-[11px] font-mono text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-[#0f5238] focus:ring-2 focus:ring-[#0f5238]/15"
                                />
                                <button
                                  type="button"
                                  disabled={isSavingThis || !draftValue.trim() || (updated && draftValue.trim() === (job.vendorInvoiceNumber || '').trim())}
                                  onClick={() => void handleSaveJobInvoice(job)}
                                  className="h-8 px-3 rounded-lg bg-[#0f5238] hover:bg-[#0a3d28] text-white text-[11px] font-bold disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer"
                                >
                                  {isSavingThis ? 'กำลังบันทึก...' : updated ? 'บันทึกแก้ไข' : 'อัปเดต Invoice'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Pricing Preview Summary */}
          <div className="p-4 bg-gray-50 rounded-2xl flex flex-col gap-2">
            <div className="flex justify-between text-gray-600">
              <span>ใบงานที่เลือก:</span>
              <span className="font-bold font-mono">
                {selectedJobs.length === 0
                  ? '-'
                  : selectedJobs.length === 1
                    ? selectedJobs[0].jobNumber
                    : `${selectedJobs.length} ใบงาน (แยก ${selectedJobs.length} ใบวางบิล / ${selectedJobs.length} PO)`}
              </span>
            </div>
            <div className="flex justify-between text-gray-600">
              <span>ยอดรวมก่อนภาษี (Subtotal):</span>
              <span className="font-mono font-bold">฿{subtotal.toLocaleString()}</span>
            </div>
            <div className="flex justify-between text-gray-600">
              <span>{hasVat ? 'ภาษีมูลค่าเพิ่ม 7% (VAT):' : 'ภาษีมูลค่าเพิ่ม (VAT):'}</span>
              <span className="font-mono font-bold">
                {hasVat ? `฿${vat.toLocaleString()}` : '฿0.00 (ไม่มี VAT)'}
              </span>
            </div>
            <div className="flex justify-between text-base font-bold text-[#0f5238] pt-2 border-t border-gray-200">
              <span>ยอดรวมสุทธิทั้งสิ้น (Total):</span>
              <span className="font-mono">฿{total.toLocaleString()}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                กำหนดชำระเงิน (Due Date):
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                required
                className="w-full h-9 px-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-[#0f5238] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                หมายเหตุในใบแจ้งหนี้:
              </label>
              <input
                type="text"
                value={invoiceNotes}
                onChange={(e) => setInvoiceNotes(e.target.value)}
                placeholder="เช่น วางบิลประจำปักษ์แรก..."
                className="w-full h-9 px-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-[#0f5238] outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-600 hover:bg-gray-100 cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={selectedJobs.length === 0 || isSubmitting}
              className="px-6 py-2 rounded-xl text-xs font-bold bg-[#0f5238] text-white hover:bg-[#0a3d28] disabled:opacity-50 disabled:cursor-not-allowed shadow-xs cursor-pointer"
            >
              {isSubmitting
                ? batchProgress && batchProgress.total > 1
                  ? `กำลังเปิด PO & สร้างบิล (${batchProgress.current}/${batchProgress.total})...`
                  : 'กำลังเปิด PO, สร้างใบวางบิล และส่ง GR ไป D365...'
                : selectedJobs.length > 1
                  ? `ยืนยันสร้างใบวางบิล & เปิด PO (${selectedJobs.length} ใบ)`
                  : 'ยืนยันการสร้างใบวางบิล'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
