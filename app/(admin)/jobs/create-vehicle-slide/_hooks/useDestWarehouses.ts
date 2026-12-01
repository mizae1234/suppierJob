'use client';

import { useState, useMemo, useEffect, useCallback } from 'react';
import type { DropdownOption } from '@/components/ui/CustomDropdown';
import type { Branch, Vehicle } from '@/types';
import type { D365WarehouseOption } from '@/lib/d365/warehouses';
import type { OriginWarehouseGroup } from '../_types';

interface UseDestWarehousesParams {
  destBranch?: Branch;
  destBranchId: string;
  originBranchObj?: Branch;
  vehicles: Vehicle[];
  selectedVehicles: Vehicle[];
}

export function useDestWarehouses({
  destBranch,
  destBranchId,
  originBranchObj,
  vehicles,
  selectedVehicles,
}: UseDestWarehousesParams) {
  // ── รหัสคลัง D365 ปลายทาง (สไลด์ระหว่างสาขา) — อ่านจากฐานข้อมูล (`Branch.defaultWarehouseId` & `D365Warehouse`) ──
  const [destWarehouseInput, setDestWarehouseInput] = useState<{ branchId: string; value: string } | null>(null);
  const [d365WarehousesByCompany, setD365WarehousesByCompany] = useState<Record<string, D365WarehouseOption[]>>({});
  const defaultDestWarehouse = destBranch?.defaultWarehouseId?.trim() || '';

  // ดึงรายการคลัง D365 ของสาขาปลายทางและต้นทางจาก API เส้น /api/integrations/d365/warehouses
  useEffect(() => {
    const codesToFetch = [
      destBranch?.code?.trim().toUpperCase(),
      originBranchObj?.code?.trim().toUpperCase(),
    ].filter((c): c is string => Boolean(c) && !d365WarehousesByCompany[c as string]);

    const uniqueCodes = Array.from(new Set(codesToFetch));
    if (uniqueCodes.length === 0) return;

    let cancelled = false;
    Promise.all(
      uniqueCodes.map((code) =>
        fetch(`/api/integrations/d365/warehouses?company=${encodeURIComponent(code)}`)
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => ({
            code,
            warehouses: Array.isArray(data?.warehouses)
              ? (data.warehouses as D365WarehouseOption[])
              : null,
          }))
          .catch(() => ({ code, warehouses: null }))
      )
    ).then((results) => {
      if (cancelled) return;
      const updates: Record<string, D365WarehouseOption[]> = {};
      for (const r of results) {
        if (r.warehouses) updates[r.code] = r.warehouses;
      }
      if (Object.keys(updates).length > 0) {
        setD365WarehousesByCompany((prev) => ({ ...prev, ...updates }));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [destBranch?.code, originBranchObj?.code, d365WarehousesByCompany]);

  // แผนที่ชื่อคลังจาก Master ใน DB ที่โหลดมาแล้ว
  const warehouseNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const list of Object.values(d365WarehousesByCompany)) {
      for (const w of list) {
        if (w.warehouseId && w.warehouseName) {
          map.set(w.warehouseId, w.warehouseName);
        }
      }
    }
    return map;
  }, [d365WarehousesByCompany]);

  const d365WarehouseCatalog = useMemo(() => {
    const code = destBranch?.code?.trim().toUpperCase();
    if (!code) return [] as D365WarehouseOption[];
    const base = d365WarehousesByCompany[code] ?? [];
    const seen = new Set(base.map((w) => w.warehouseId));
    const extra: D365WarehouseOption[] = [];
    for (const v of vehicles) {
      const wh = v.d365WarehouseId?.trim();
      if (wh && v.currentBranchId === destBranchId && !seen.has(wh)) {
        seen.add(wh);
        extra.push({
          warehouseId: wh,
          warehouseName: warehouseNameMap.get(wh) || wh,
          dataAreaId: code,
        });
      }
    }
    return [...base, ...extra];
  }, [destBranch?.code, destBranchId, d365WarehousesByCompany, vehicles, warehouseNameMap]);

  // เลือกได้เฉพาะคลังที่อยู่ในรายการ (dropdown) — ค่าเริ่มต้นว่าง ให้ผู้สั่งงานเลือกเอง
  const destWarehouseId = useMemo(() => {
    const ids = d365WarehouseCatalog.map((w) => w.warehouseId);
    const picked = destWarehouseInput && destWarehouseInput.branchId === destBranchId ? destWarehouseInput.value : '';
    if (picked && ids.includes(picked)) return picked;
    return '';
  }, [d365WarehouseCatalog, destWarehouseInput, destBranchId]);

  const handleSelectDestWarehouse = useCallback(
    (wh: string) => {
      setDestWarehouseInput({ branchId: destBranchId, value: wh });
    },
    [destBranchId]
  );

  const destWarehouseDropdownOptions: DropdownOption[] = useMemo(
    () =>
      d365WarehouseCatalog.map((w) => ({
        value: w.warehouseId,
        label: `${w.warehouseId} · ${w.warehouseName}`,
        ...(w.warehouseId === defaultDestWarehouse || w.isPrimary
          ? { badge: 'คลังหลัก', badgeClass: 'bg-emerald-50 text-emerald-700' }
          : {}),
      })),
    [d365WarehouseCatalog, defaultDestWarehouse]
  );

  const selectedDestWarehouseName = useMemo(() => {
    if (!destWarehouseId) return null;
    const found = d365WarehouseCatalog.find((w) => w.warehouseId === destWarehouseId.trim());
    return found?.warehouseName || warehouseNameMap.get(destWarehouseId.trim()) || null;
  }, [destWarehouseId, d365WarehouseCatalog, warehouseNameMap]);

  const originWarehouseSummary = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const v of selectedVehicles) {
      const wh = v.d365WarehouseId?.trim() || 'ไม่ระบุ';
      counts[wh] = (counts[wh] || 0) + 1;
    }
    return Object.entries(counts);
  }, [selectedVehicles]);

  // คลังต้นทาง (ที่รถจอดอยู่ตาม D365) แยกตามคลัง พร้อมรายการรถในแต่ละคลัง
  const originBranchMainWarehouse = originBranchObj?.defaultWarehouseId?.trim() || '';

  const originWarehouseGroups = useMemo<OriginWarehouseGroup[]>(() => {
    const groups: Record<string, string[]> = {};
    for (const v of selectedVehicles) {
      const wh = v.d365WarehouseId?.trim() || '';
      (groups[wh] ||= []).push(v.licensePlate || v.vin);
    }
    return Object.entries(groups).map(([warehouseId, labels]) => ({
      warehouseId,
      warehouseName: warehouseId ? (warehouseNameMap.get(warehouseId) ?? null) : null,
      labels,
    }));
  }, [selectedVehicles, warehouseNameMap]);

  return {
    defaultDestWarehouse,
    destWarehouseId,
    handleSelectDestWarehouse,
    destWarehouseDropdownOptions,
    selectedDestWarehouseName,
    originWarehouseSummary,
    originBranchMainWarehouse,
    originWarehouseGroups,
  };
}
