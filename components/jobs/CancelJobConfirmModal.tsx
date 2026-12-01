'use client';

import React, { useEffect } from 'react';
import {
  AlertTriangle,
  Car,
  FileText,
  Loader2,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';

export interface CancelJobConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  isLoading?: boolean;
  title?: string;
  subtitle?: string;
  jobNumber?: string;
  vin?: string;
  vehicleModel?: string;
  vehicleColor?: string;
  licensePlate?: string;
  details?: { label: string; value: React.ReactNode }[];
  warningMessage?: string;
  confirmButtonText?: string;
  cancelButtonText?: string;
}

export function CancelJobConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  isLoading = false,
  title = 'ยืนยันการยกเลิกคำสั่งงาน',
  subtitle = 'กรุณาตรวจสอบข้อมูลก่อนดำเนินการยกเลิกงาน',
  jobNumber,
  vin,
  vehicleModel,
  vehicleColor,
  licensePlate,
  details,
  warningMessage = 'เมื่อยกเลิกแล้ว รถจะถูกปลดล็อคให้สั่งงานใหม่ได้ทันที',
  confirmButtonText = 'ยืนยันยกเลิกคำสั่งงาน',
  cancelButtonText = 'ย้อนกลับ',
}: CancelJobConfirmModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isLoading, onClose]);

  if (!isOpen) return null;

  const hasVehicleInfo = Boolean(vin || vehicleModel || vehicleColor || licensePlate);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs animate-in fade-in duration-200 select-none"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isLoading) {
          onClose();
        }
      }}
    >
      <div
        className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-gray-100 overflow-hidden max-h-[92vh] flex flex-col animate-in zoom-in-95 duration-200"
        role="dialog"
        aria-modal="true"
      >
        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-gray-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-red-50 border border-red-200/80 text-red-600 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-gray-900 leading-snug">
                {title}
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                {subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="w-8 h-8 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer shrink-0 disabled:opacity-40"
            aria-label="ปิด"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 flex flex-col gap-3.5 overflow-y-auto">
          {/* 1. Job & Vehicle Card */}
          {(jobNumber || hasVehicleInfo) && (
            <div className="p-4 rounded-2xl bg-gray-50/90 border border-gray-200/80 flex flex-col gap-3">
              {jobNumber && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-gray-500 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-gray-400" />
                    <span>หมายเลขคำสั่งงาน</span>
                  </span>
                  <span className="font-mono font-bold bg-red-50 text-red-800 border border-red-200/90 px-2.5 py-0.5 rounded-lg text-xs">
                    {jobNumber}
                  </span>
                </div>
              )}

              {hasVehicleInfo && (
                <div
                  className={`${
                    jobNumber ? 'pt-3 border-t border-gray-200/80' : ''
                  } flex items-start gap-2.5`}
                >
                  <div className="w-8 h-8 rounded-xl bg-white border border-gray-200/80 text-gray-600 flex items-center justify-center shrink-0 mt-0.5">
                    <Car className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    {vin && (
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-bold text-gray-900 tracking-wide">
                          {vin}
                        </span>
                        {licensePlate && (
                          <span className="px-2 py-0.5 rounded-md bg-white border border-gray-200 text-[10px] font-bold text-gray-700">
                            {licensePlate}
                          </span>
                        )}
                      </div>
                    )}
                    {!vin && licensePlate && (
                      <span className="text-xs font-bold text-gray-900">
                        ทะเบียน {licensePlate}
                      </span>
                    )}
                    {(vehicleModel || vehicleColor) && (
                      <p className="text-xs text-gray-600 mt-1 leading-snug break-words">
                        <span className="font-semibold text-gray-800">
                          {vehicleModel || '-'}
                        </span>
                        {vehicleColor && (
                          <span className="text-gray-500"> · {vehicleColor}</span>
                        )}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. Extra Custom Details (if any) */}
          {details && details.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-white border border-gray-200/80 flex flex-col gap-2 text-xs">
              {details.map((d, idx) => (
                <div
                  key={idx}
                  className={`flex items-start justify-between gap-3 ${
                    idx !== details.length - 1 ? 'pb-2 border-b border-gray-100' : ''
                  }`}
                >
                  <span className="text-gray-500 font-medium shrink-0">{d.label}</span>
                  <span className="font-semibold text-gray-900 text-right break-words">
                    {d.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* 3. Warning Callout */}
          {warningMessage && (
            <div className="p-3.5 rounded-2xl bg-amber-50/80 border border-amber-200/80 flex items-start gap-2.5 text-xs text-amber-900">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <p className="font-bold text-amber-950">คำชี้แจง</p>
                <p className="mt-0.5 text-amber-800">{warningMessage}</p>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-gray-100 bg-gray-50/60 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="px-5 py-2.5 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer disabled:opacity-50"
          >
            {cancelButtonText}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isLoading}
            className="px-6 py-2.5 rounded-xl text-xs font-bold text-white bg-red-600 hover:bg-red-700 shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>กำลังดำเนินการ...</span>
              </>
            ) : (
              <>
                <XCircle className="w-4 h-4" />
                <span>{confirmButtonText}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
