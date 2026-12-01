'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Car,
  CheckCheck,
  CheckCircle2,
  Clock,
  Copy,
  MapPin,
  Phone,
  Truck,
  XCircle,
} from 'lucide-react';
import { Job, Vehicle } from '@/types';
import { useApp } from '@/context/AppContext';
import { ThemeColors } from '@/hooks/useTheme';
import { formatThaiDateTime } from '@/lib/date-utils';
import { getFailedAttemptFee, isFailedAttemptJob } from '@/lib/slide-failed-attempt';
import type { D365WarehouseOption } from '@/lib/d365/warehouses';
import { extractSiNumber } from '@/lib/sales-invoice-ref';
import { ManualPricingNotice } from '../ManualPricingNotice';

let cachedWarehouseNames: Record<string, string> | null = null;
let warehouseNamesPromise: Promise<Record<string, string>> | null = null;

function loadWarehouseNames(): Promise<Record<string, string>> {
  if (cachedWarehouseNames) return Promise.resolve(cachedWarehouseNames);
  if (!warehouseNamesPromise) {
    warehouseNamesPromise = fetch('/api/integrations/d365/warehouses?scope=all')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const map: Record<string, string> = {};
        if (Array.isArray(data?.warehouses)) {
          for (const w of data.warehouses as D365WarehouseOption[]) {
            if (w.warehouseId && w.warehouseName) {
              map[w.warehouseId] = w.warehouseName;
            }
          }
        }
        cachedWarehouseNames = map;
        return map;
      })
      .catch(() => ({}));
  }
  return warehouseNamesPromise;
}

interface SlideRouteCardProps {
  job: Job;
  vehicles: Vehicle[];
  theme: ThemeColors;
  copiedText: string | null;
  onCopyText: (text: string) => void;
  canEditFailedFee?: boolean;
  failedFeeValue?: string;
  parsedFailedFee?: number | null;
  onFailedFeeChange?: (value: string) => void;
}

export function SlideRouteCard({
  job,
  vehicles,
  theme,
  copiedText,
  onCopyText,
  canEditFailedFee = false,
  failedFeeValue,
  parsedFailedFee,
  onFailedFeeChange,
}: SlideRouteCardProps) {
  const { branches } = useApp();
  const [warehouseNames, setWarehouseNames] = useState<Record<string, string>>(
    () => cachedWarehouseNames ?? {}
  );

  useEffect(() => {
    if (cachedWarehouseNames) return;
    let cancelled = false;
    loadWarehouseNames().then((map) => {
      if (!cancelled) setWarehouseNames(map);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (job.jobType !== 'VEHICLE_SLIDE') return null;

  const findBranchDefaultWarehouse = (branchId?: string | null, branchCode?: string | null) => {
    const match = branches.find(
      (b) =>
        (branchId && b.id === branchId) ||
        (branchCode && b.code.toUpperCase() === branchCode.trim().toUpperCase())
    );
    return match?.defaultWarehouseId?.trim() || null;
  };

  const slideVehicle = vehicles.find((v) => v.vin === job.vin) || job.vehicle;
  const vModel = slideVehicle?.model || job.vehicle?.model || 'ไม่ระบุรุ่น';
  const vColor = slideVehicle?.color || job.vehicle?.color || '';
  const vPlate = slideVehicle?.licensePlate || job.vehicle?.licensePlate || '';
  const vType = slideVehicle?.vehicleType || job.vehicle?.vehicleType || '';
  const isCancelled = job.status === 'CANCELLED';
  const isRejected = job.status === 'REJECTED';
  const isApproved = ['APPROVED', 'INVOICED'].includes(job.status);
  const isWaiting = job.status === 'WAITING_APPROVAL';
  const isInProgress = job.status === 'IN_PROGRESS';
  const isPending = job.status === 'PENDING_SUPPLIER';

  // ค้นหารหัสคลังต้นทาง (Origin Warehouse) และคลังปลายทาง (Destination Warehouse)
  const resolvedDestWarehouseId =
    (job.destBranchId || job.destBranchCode) && !job.customDestAddress
      ? job.destWarehouseId || findBranchDefaultWarehouse(job.destBranchId, job.destBranchCode)
      : null;
  const resolvedDestWarehouseName = resolvedDestWarehouseId
    ? warehouseNames[resolvedDestWarehouseId] || null
    : null;

  const resolvedOriginWarehouseId = (() => {
    // 1) ดึงจากประวัติการโอนคลัง D365 ใน Timeline (กรณีอนุมัติแล้ว)
    for (const act of job.activities || []) {
      if (
        (act.action === 'D365_TRANSFER_SUCCESS' || act.action === 'D365_TRANSFER_FAILED') &&
        act.metadata
      ) {
        try {
          const parsed = JSON.parse(act.metadata) as {
            fromWarehouses?: string[];
            details?: Array<{ fromWarehouse?: string }>;
          };
          const fromWh = parsed.fromWarehouses?.[0] || parsed.details?.[0]?.fromWarehouse;
          if (fromWh?.trim()) return fromWh.trim();
        } catch {
          // ignore malformed metadata
        }
      }
      if (act.action === 'JOB_CREATED' && act.metadata) {
        try {
          const parsed = JSON.parse(act.metadata) as { originWarehouseId?: string };
          if (parsed.originWarehouseId?.trim()) return parsed.originWarehouseId.trim();
        } catch {
          // ignore
        }
      }
    }
    // 2) กรณีใบงานยังไม่อนุมัติ ใช้คลังปัจจุบันของรถในใบงาน
    if (!isApproved) {
      const currentVehWh =
        slideVehicle?.d365WarehouseId ||
        job.vehicle?.d365WarehouseId ||
        job.carWashItems?.[0]?.vehicleWarehouseId;
      if (currentVehWh?.trim()) return currentVehWh.trim();
    }
    // 3) Fallback ใช้คลังหลักของสาขาจุดรับรถต้นทางจาก DB
    return findBranchDefaultWarehouse(
      job.pickupBranchId || job.branchId,
      job.pickupBranchCode || job.branchCode
    );
  })();
  const resolvedOriginWarehouseName = resolvedOriginWarehouseId
    ? warehouseNames[resolvedOriginWarehouseId] || null
    : null;

  return (
    <div className="space-y-4">
      {/* ── เที่ยวเปล่า (สไลด์ไม่สำเร็จ) ── */}
      {isFailedAttemptJob(job) && (() => {
        const savedFee = getFailedAttemptFee(job);
        const activeFee = canEditFailedFee && parsedFailedFee != null ? parsedFailedFee : savedFee;
        const isInvalidInput = canEditFailedFee && parsedFailedFee === null;
        return (
          <div className="p-4 rounded-2xl border border-orange-200 bg-orange-50 text-xs text-orange-950 space-y-2">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 font-bold text-orange-900">
                <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0" />
                <span>เที่ยวเปล่า — Supplier มาถึงหน้างานแต่สไลด์รถไม่สำเร็จ</span>
              </div>
              {canEditFailedFee && onFailedFeeChange ? (
                <div className="flex flex-col items-end gap-1">
                  <label
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border shadow-2xs focus-within:ring-2 ${
                      isInvalidInput
                        ? 'border-red-400 focus-within:ring-red-300'
                        : 'border-orange-300 focus-within:ring-orange-400'
                    }`}
                  >
                    <span className="text-[11px] font-bold text-orange-700">฿</span>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      inputMode="decimal"
                      value={failedFeeValue ?? String(savedFee)}
                      onChange={(e) => onFailedFeeChange(e.target.value)}
                      aria-label="ค่าเที่ยวเปล่า (บาท)"
                      className="w-24 bg-transparent font-mono font-black text-sm text-orange-800 text-right focus:outline-none"
                    />
                    <span className="text-[11px] font-semibold text-orange-700/80 whitespace-nowrap">
                      / ใบงาน
                    </span>
                  </label>
                  {isInvalidInput ? (
                    <span className="text-[10px] font-semibold text-red-600">
                      กรุณาระบุค่าเที่ยวเปล่ามากกว่า 0 บาท
                    </span>
                  ) : (
                    <span className="text-[10px] text-orange-700/75">
                      แก้ไขยอดได้ก่อนอนุมัติ
                    </span>
                  )}
                </div>
              ) : (
                <span className="px-2 py-0.5 rounded-full bg-white border border-orange-300 font-mono font-black text-orange-700">
                  ฿{savedFee.toLocaleString()} / ใบงาน
                </span>
              )}
            </div>
            <p className="whitespace-pre-line">
              <span className="text-orange-700/80 mr-1">หมายเหตุจาก Supplier:</span>
              <b>{job.failNote || '-'}</b>
            </p>
            <p className="text-[11px] text-orange-800/80">
              {isApproved
                ? `อนุมัติแล้ว — เปิด PO ${savedFee.toLocaleString()} บาท โดยรถยังอยู่ที่เดิม (ไม่ย้ายสาขา)`
                : `เมื่ออนุมัติ: เปิด PO ${activeFee.toLocaleString()} บาท • รถยังอยู่ที่เดิม (ไม่ย้ายสาขา / ไม่โอนคลังใน D365)`}
            </p>
          </div>
        );
      })()}

      {/* ── ค่าบริการกรอกเอง ── */}
      <ManualPricingNotice job={job} />

      {/* Vehicle Main Card with Status (Only for single vehicle slide without items) */}
      {(!job.carWashItems || job.carWashItems.length === 0) && (
        <div className="p-4 rounded-2xl border border-gray-100 bg-white shadow-2xs space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-bold text-gray-800 uppercase tracking-wider text-xs flex items-center gap-1.5">
              <Car className="w-4 h-4" style={{ color: theme.iconColor }} />
              <span>ข้อมูลรถยนต์และสถานะงาน (1 คัน)</span>
            </h4>

            {/* Dynamic Status Badge */}
            {isApproved && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                <span>ตรวจรับเรียบร้อย</span>
              </span>
            )}
            {isWaiting && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
                <Clock className="w-3 h-3 text-amber-600" />
                <span>ส่งงานแล้ว • รอตรวจรับ</span>
              </span>
            )}
            {isCancelled && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-50 text-red-700 border border-red-200 shrink-0">
                <XCircle className="w-3 h-3 text-red-600" />
                <span>ปฏิเสธงาน (ยกเลิก)</span>
              </span>
            )}
            {isRejected && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-50 text-red-700 border border-red-200 shrink-0">
                <AlertTriangle className="w-3 h-3 text-red-600" />
                <span>ตีกลับขอแก้ไข</span>
              </span>
            )}
            {isInProgress && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                <Truck className="w-3 h-3 text-blue-600" />
                <span>กำลังขนส่ง</span>
              </span>
            )}
            {isPending && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-gray-100 text-gray-700 border border-gray-200 shrink-0">
                <Clock className="w-3 h-3 text-gray-500" />
                <span>รอ Supplier รับงาน</span>
              </span>
            )}
          </div>

          {/* Vehicle Info Box */}
          <div
            className={`p-3.5 rounded-xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
              isCancelled ? 'bg-red-50/30 border-red-100' : 'bg-gray-50/80 border-gray-100'
            }`}
          >
            <div className="flex items-start sm:items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  isCancelled ? 'bg-red-100 text-red-500' : 'bg-white shadow-2xs'
                }`}
                style={!isCancelled ? { color: theme.iconColor } : undefined}
              >
                <Car className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`font-mono font-bold text-sm ${
                      isCancelled ? 'text-gray-400' : 'text-gray-900'
                    }`}
                  >
                    {job.vin || '-'}
                  </span>
                  {job.vin && (
                    <button
                      type="button"
                      onClick={() => onCopyText(job.vin!)}
                      className="p-1 rounded text-gray-400 hover:text-gray-600 transition-colors"
                      title="คัดลอก VIN"
                    >
                      {copiedText === job.vin ? (
                        <CheckCheck className="w-3.5 h-3.5" style={{ color: theme.iconColor }} />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                  {vPlate ? (
                    <span
                      className={`px-2 py-0.5 rounded-md text-xs font-bold ${
                        isCancelled
                          ? 'bg-gray-100 text-gray-400'
                          : 'bg-white text-gray-800 border border-gray-200 shadow-2xs'
                      }`}
                    >
                      {vPlate}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-md text-[10px] text-gray-400 bg-gray-100">
                      ไม่มีป้ายทะเบียน
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-600 mt-1 flex items-center gap-1.5 flex-wrap">
                  <span className="font-semibold text-gray-800">{vModel}</span>
                  {vColor && <span>• {vColor}</span>}
                  {vType && (
                    <span className="px-1.5 py-0.5 rounded bg-gray-200/70 text-[10px] text-gray-600 font-medium">
                      {vType}
                    </span>
                  )}
                  {slideVehicle?.status && (
                    <span className="text-[10px] text-gray-400">
                      (สถานะรถ:{' '}
                      {slideVehicle.status === 'AVAILABLE'
                        ? 'พร้อมใช้งาน'
                        : slideVehicle.status === 'IN_TRANSIT'
                          ? 'กำลังขนส่ง'
                          : slideVehicle.status}
                      )
                    </span>
                  )}
                </p>
              </div>
            </div>

            {/* Cost on card */}
            <div className="text-right sm:shrink-0 self-end sm:self-center">
              <span className="text-[10px] text-gray-500 block">ค่าบริการ</span>
              <div className="flex items-baseline gap-1.5">
                {isCancelled ? (
                  <>
                    <span className="text-gray-400 text-xs font-mono">
                      ฿{(job.estimatedCost || 0).toLocaleString()}
                    </span>
                    <span className="text-sm font-bold text-red-600 font-mono">฿0</span>
                  </>
                ) : (
                  <span className="text-sm font-bold font-mono" style={{ color: theme.textPrimary }}>
                    ฿{(isFailedAttemptJob(job)
                      ? (canEditFailedFee && parsedFailedFee != null ? parsedFailedFee : getFailedAttemptFee(job))
                      : (job.actualCost ?? job.estimatedCost ?? 0)
                    ).toLocaleString()}
                  </span>
                )}
              </div>
              {isCancelled && (
                <span className="text-[10px] text-red-500 font-medium block">ปฏิเสธงาน</span>
              )}
            </div>
          </div>

          {/* Detailed Status Result / Rejection / Completion Box */}
          {isCancelled && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-red-800">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                <span>ข้อมูลการปฏิเสธงาน:</span>
              </div>
              <div className="pl-5 text-red-700 space-y-1">
                <p>
                  <span className="font-semibold">เหตุผล:</span>{' '}
                  {job.rejectReason || 'ไม่มีการระบุเหตุผล'}
                </p>
                <p className="text-[11px] text-red-500">
                  • สถานะถูกปรับเป็น &quot;ยกเลิก/ปฏิเสธงาน&quot; และไม่มีการคิดค่าบริการรถสไลด์
                </p>
              </div>
            </div>
          )}

          {isRejected && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-amber-800">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>ข้อมูลขอแก้ไขจากสาขา (ตีกลับ):</span>
              </div>
              <div className="pl-5 text-amber-700 space-y-1">
                <p>
                  <span className="font-semibold">ข้อความจากสาขา:</span>{' '}
                  {job.rejectReason || 'โปรดตรวจสอบและแก้ไขงาน'}
                </p>
                <p className="text-[11px] text-amber-600">
                  • Supplier สามารถแก้ไขและกดส่งงานใหม่ได้
                </p>
              </div>
            </div>
          )}

          {isApproved && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-bold text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>ผ่านการตรวจรับมอบรถแล้ว</span>
                </div>
                {job.approvedAt && (
                  <span className="text-[10px] text-emerald-600">
                    อนุมัติเมื่อ: {formatThaiDateTime(job.approvedAt)}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-emerald-700 text-[11px] mt-1">
                <div>
                  <span className="text-emerald-800 font-semibold">ผู้ตรวจรับอนุมัติ: </span>
                  <span>{job.approvedBy || job.branchName || '-'}</span>
                </div>
                {job.completedAt && (
                  <div>
                    <span className="text-emerald-800 font-semibold">เวลาส่งงานเสร็จ: </span>
                    <span>{formatThaiDateTime(job.completedAt)}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {isWaiting && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-bold text-amber-800">
                  <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Supplier ดำเนินการส่งมอบรถแล้ว (รอการตรวจรับ)</span>
                </div>
                {job.completedAt && (
                  <span className="text-[10px] text-amber-600">
                    ส่งงานเมื่อ: {formatThaiDateTime(job.completedAt)}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-amber-700">
                หลักฐานการขนส่งพร้อมให้สาขาตรวจสอบ ({job.evidenceCount ?? job.evidences.length} รูป)
              </p>
            </div>
          )}
        </div>
      )}

      {/* Route & Transport Logistics Details */}
      <div className="p-4 rounded-2xl border border-gray-100 bg-white shadow-2xs space-y-4">
        <h4 className="font-bold text-gray-800 uppercase tracking-wider text-xs flex items-center gap-1.5">
          <Truck className="w-4 h-4" style={{ color: theme.iconColor }} />
          <span>ข้อมูลเส้นทางและการขนส่งรถสไลด์</span>
        </h4>

        {/* Route Visualizer */}
        <div
          className="p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs"
          style={{ backgroundColor: theme.bgSoft, borderColor: theme.borderSoft }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <MapPin className="w-4 h-4 shrink-0" style={{ color: theme.iconColor }} />
            <div className="min-w-0">
              <span className="text-[10px] text-gray-500">ต้นทาง (Origin):</span>
              <p className="font-bold text-gray-900">
                {job.pickupBranchName || job.customOriginAddress || '-'}
              </p>
              {resolvedOriginWarehouseId && (
                <p className="text-[11px] font-semibold text-emerald-800 mt-0.5">
                  คลัง {resolvedOriginWarehouseId}
                  {resolvedOriginWarehouseName ? ` · ${resolvedOriginWarehouseName}` : ''}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col items-center gap-0.5 px-2 shrink-0">
            {job.distance ? (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-gray-200 text-gray-700 shadow-2xs">
                {job.distance} กม.
              </span>
            ) : null}
            <div className="flex items-center gap-1" style={{ color: theme.iconColor }}>
              <span
                className="border-b border-dashed w-8"
                style={{ borderColor: `${theme.primary}88` }}
              />
              <ArrowRight className="w-4 h-4" />
            </div>
          </div>

          <div className="flex items-center gap-2 text-right min-w-0">
            <div className="min-w-0">
              <span className="text-[10px] text-gray-500">ปลายทาง (Destination):</span>
              <p className="font-bold text-gray-900">
                {job.destBranchName || job.customDestAddress || '-'}
              </p>
              {resolvedDestWarehouseId && (
                <p className="text-[11px] font-semibold text-emerald-800 mt-0.5">
                  คลัง {resolvedDestWarehouseId}
                  {resolvedDestWarehouseName ? ` · ${resolvedDestWarehouseName}` : ''}
                </p>
              )}
            </div>
            <MapPin className="w-4 h-4 text-red-500 shrink-0" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
            <span className="text-gray-500">Warehouse ต้นทาง (คลัง D365):</span>
            {resolvedOriginWarehouseId ? (
              <>
                <p className="font-mono font-bold text-gray-900 mt-0.5">
                  {resolvedOriginWarehouseId}
                </p>
                {resolvedOriginWarehouseName && (
                  <p
                    className="text-[11px] text-gray-500 mt-0.5 truncate"
                    title={resolvedOriginWarehouseName}
                  >
                    {resolvedOriginWarehouseName}
                  </p>
                )}
              </>
            ) : (
              <p className="font-bold text-gray-400 mt-0.5">-</p>
            )}
          </div>

          <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
            <span className="text-gray-500">Warehouse ปลายทาง (คลัง D365):</span>
            {resolvedDestWarehouseId ? (
              <>
                <p className="font-mono font-bold text-gray-900 mt-0.5">
                  {resolvedDestWarehouseId}
                </p>
                {resolvedDestWarehouseName && (
                  <p
                    className="text-[11px] text-gray-500 mt-0.5 truncate"
                    title={resolvedDestWarehouseName}
                  >
                    {resolvedDestWarehouseName}
                  </p>
                )}
              </>
            ) : (
              <p className="font-bold text-gray-400 mt-0.5">
                {job.customDestAddress ? 'จุดปักหมุดภายนอก (ไม่โอนคลัง)' : '-'}
              </p>
            )}
          </div>

          <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
            <span className="text-gray-500">ผู้รับมอบปลายทาง:</span>
            <p className="font-bold text-gray-900 mt-0.5">{job.contactPerson || '-'}</p>
            {job.contactPhone && (
              <a
                href={`tel:${job.contactPhone}`}
                className="text-[11px] hover:underline flex items-center gap-1 mt-0.5"
                style={{ color: theme.textMuted }}
              >
                <Phone className="w-3 h-3" />
                <span>{job.contactPhone}</span>
              </a>
            )}
          </div>

          <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
            <span className="text-gray-500">ผู้สั่งงาน (Requester):</span>
            <p className="font-bold text-gray-900 mt-0.5">{job.requestedBy || '-'}</p>
            {job.requesterPhone && (
              <a
                href={`tel:${job.requesterPhone}`}
                className="text-[11px] hover:underline flex items-center gap-1 mt-0.5"
                style={{ color: theme.textMuted }}
              >
                <Phone className="w-3 h-3" />
                <span>{job.requesterPhone}</span>
              </a>
            )}
          </div>

          <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
            <span className="text-gray-500">เวลานัดรับรถ:</span>
            <p className="font-bold text-gray-900 mt-0.5">{formatThaiDateTime(job.pickupDateTime)}</p>
          </div>

          <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
            <span className="text-gray-500">เวลาส่งมอบโดยประมาณ:</span>
            <p className="font-bold text-gray-900 mt-0.5">
              {formatThaiDateTime(job.deliveryDateTime)}
            </p>
          </div>
        </div>

        {job.transferReason && (
          <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-gray-500">เหตุผลในการขนย้าย / หมายเหตุ:</span>
              {extractSiNumber(job.transferReason) && (
                <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200/70 font-mono text-[10px] font-bold">
                  เลขที่ใบขาย SI: {extractSiNumber(job.transferReason)}
                </span>
              )}
            </div>
            <p className="font-medium text-gray-800 mt-0.5">{job.transferReason}</p>
          </div>
        )}
      </div>
    </div>
  );
}
