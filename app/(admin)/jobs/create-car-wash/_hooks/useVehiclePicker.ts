'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { Building2 } from 'lucide-react';
import type { DropdownOption } from '@/components/ui/CustomDropdown';
import { useToast } from '@/components/ui/Toast';
import { resolveEffectiveOwnerBranchCode } from '@/lib/job-owner-branch';
import { Branch, Vehicle } from '@/types';
import { CarCategory, SelectedWashItem, SupplierServiceOption } from '../_types';
import { createWashItemFromVehicle, getBranchShortLabel } from '../_utils';

interface UseVehiclePickerParams {
  vehicles: Vehicle[];
  branches: Branch[];
  availableBranches: Branch[];
  selectedBranchId: string;
  selectedBranchCode?: string;
  selectedBranchFilter: string;
  lockedOwnerBranchCode: string | null;
  carCategory: CarCategory;
  selectedItems: SelectedWashItem[];
  setSelectedItems: React.Dispatch<React.SetStateAction<SelectedWashItem[]>>;
  categoryServices: SupplierServiceOption[];
  supplierServices: SupplierServiceOption[];
}

export function useVehiclePicker({
  vehicles,
  branches,
  availableBranches,
  selectedBranchId,
  selectedBranchCode,
  selectedBranchFilter,
  lockedOwnerBranchCode,
  carCategory,
  selectedItems,
  setSelectedItems,
  categoryServices,
  supplierServices,
}: UseVehiclePickerParams) {
  const { showToast } = useToast();
  // VIN & License Plate search tags
  const [searchTags, setSearchTags] = useState<string[]>([]);

  // Global vehicles search from server across all branches (when carCategory === 'SERVICE')
  const [globalServerVehicles, setGlobalServerVehicles] = useState<Vehicle[]>([]);
  const [allSystemVehicles, setAllSystemVehicles] = useState<Vehicle[]>([]);
  const [isPreloadingGlobal, setIsPreloadingGlobal] = useState(false);
  const [isQuerySearchingGlobal, setIsQuerySearchingGlobal] = useState(false);

  // Add Custom Service Vehicle Modal state
  const [showAddServiceModal, setShowAddServiceModal] = useState(false);
  const [addServiceInitialTerm, setAddServiceInitialTerm] = useState('');

  // Scoped stock vehicles across all accessible branches (excluding OUT_OF_STOCK)
  const scopedStockVehicles = useMemo(() => {
    const allowedIds =
      availableBranches.length > 0
        ? new Set(availableBranches.map(b => b.id))
        : selectedBranchId
        ? new Set([selectedBranchId])
        : null;
    return vehicles.filter(
      v => v.status !== 'OUT_OF_STOCK' && (!allowedIds || allowedIds.has(v.currentBranchId))
    );
  }, [vehicles, availableBranches, selectedBranchId]);

  // Branch vehicles prioritized for SERVICE mode
  const branchStockVehicles = useMemo(() => {
    if (selectedBranchFilter !== 'ALL') {
      return scopedStockVehicles.filter(v => v.currentBranchId === selectedBranchFilter);
    }
    return scopedStockVehicles;
  }, [scopedStockVehicles, selectedBranchFilter]);

  // Preload all vehicles across all branches when carCategory === 'SERVICE'
  useEffect(() => {
    if (carCategory !== 'SERVICE') return;
    let isCurrent = true;

    Promise.resolve()
      .then(() => {
        if (!isCurrent) return null;
        setIsPreloadingGlobal(true);
        return fetch('/api/vehicles?scope=all&limit=200');
      })
      .then(res => (res ? res.json() : null))
      .then(data => {
        if (isCurrent && data?.vehicles) {
          setAllSystemVehicles(data.vehicles);
        }
      })
      .catch(err => console.error('Error fetching all vehicles:', err))
      .finally(() => {
        if (isCurrent) setIsPreloadingGlobal(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [carCategory]);

  // Debounced global search when typing tags in SERVICE mode
  useEffect(() => {
    if (carCategory !== 'SERVICE' || searchTags.length === 0) return;

    let isCurrent = true;
    const latestTerm = searchTags[searchTags.length - 1]?.trim();
    if (!latestTerm) return;

    const timer = setTimeout(async () => {
      if (!isCurrent) return;
      setIsQuerySearchingGlobal(true);
      try {
        const res = await fetch(`/api/vehicles?q=${encodeURIComponent(latestTerm)}&scope=all`);
        const data = await res.json();
        if (isCurrent && data.vehicles) {
          setGlobalServerVehicles(data.vehicles);
        }
      } catch (err) {
        console.error('Error fetching global vehicles:', err);
      } finally {
        if (isCurrent) setIsQuerySearchingGlobal(false);
      }
    }, 200);

    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [carCategory, searchTags]);

  const isSearchingGlobal = carCategory === 'SERVICE' && (isPreloadingGlobal || (searchTags.length > 0 && isQuerySearchingGlobal));

  // Available vehicles based on carCategory:
  // - NEW_CAR: only vehicles currently in stock at selected branch
  // - SERVICE: prioritize branch vehicles, then all branch vehicles across entire system, plus global search results
  const availableVehicles = useMemo(() => {
    if (carCategory === 'NEW_CAR') {
      return branchStockVehicles;
    }
    const seenVins = new Set<string>();
    const combined: Vehicle[] = [];

    // 1. Branch vehicles first
    for (const v of branchStockVehicles) {
      seenVins.add(v.vin);
      combined.push(v);
    }
    // 2. All system vehicles across branches
    for (const v of allSystemVehicles) {
      if (!seenVins.has(v.vin)) {
        seenVins.add(v.vin);
        combined.push(v);
      }
    }
    // 3. Global server search results (only active when searching by tags)
    if (searchTags.length > 0) {
      for (const v of globalServerVehicles) {
        if (!seenVins.has(v.vin)) {
          seenVins.add(v.vin);
          combined.push(v);
        }
      }
    }
    // 4. Other vehicles preloaded in context
    for (const v of vehicles) {
      if (!seenVins.has(v.vin)) {
        seenVins.add(v.vin);
        combined.push(v);
      }
    }
    return combined;
  }, [carCategory, branchStockVehicles, allSystemVehicles, globalServerVehicles, searchTags.length, vehicles]);

  // Base vehicle pool before branch dropdown & tag search (used to compute branch counts)
  const baseVehiclesPool = useMemo(() => {
    return carCategory === 'NEW_CAR' ? scopedStockVehicles : availableVehicles;
  }, [carCategory, scopedStockVehicles, availableVehicles]);

  // Dropdown options for branch filter (matching Vehicle Slide picker)
  const branchFilterOptions: DropdownOption[] = useMemo(() => {
    const totalCount = baseVehiclesPool.length;
    const targetBranches = carCategory === 'SERVICE' ? branches : availableBranches;
    const allOption: DropdownOption = {
      value: 'ALL',
      label: 'ทุกสาขา (All Branches)',
      badge: `${totalCount} คัน`,
      badgeClass: 'bg-emerald-100 text-emerald-800 font-bold',
      icon: Building2,
    };

    const list: DropdownOption[] = targetBranches.map(b => {
      const count = baseVehiclesPool.filter(v => v.currentBranchId === b.id).length;
      return {
        value: b.id,
        label: b.name,
        sublabel: b.code ? `รหัส: ${b.code}` : undefined,
        badge: `${count} คัน`,
        badgeClass:
          count > 0 ? 'bg-gray-100 text-gray-800 font-semibold' : 'bg-gray-50 text-gray-400',
        dot: b.code.startsWith('EV7') || b.code === 'GI06' ? '#0f5238' : '#3b82f6',
      };
    });

    return [allOption, ...list];
  }, [baseVehiclesPool, carCategory, branches, availableBranches]);

  // Filtered available vehicles by branch filter + search tags
  const filteredVehicles = useMemo(() => {
    const listToFilter =
      selectedBranchFilter !== 'ALL'
        ? baseVehiclesPool.filter(v => v.currentBranchId === selectedBranchFilter)
        : baseVehiclesPool;
    if (searchTags.length === 0) return listToFilter;

    return listToFilter.filter(v => {
      return searchTags.some(q => {
        const term = q.toLowerCase().replace(/[\s\-.]/g, '');
        const vinClean = v.vin.toLowerCase().replace(/[\s\-.]/g, '');
        const plateClean = (v.licensePlate || '').toLowerCase().replace(/[\s\-.]/g, '');
        const modelClean = v.model.toLowerCase().replace(/[\s\-.]/g, '');
        const branchCodeClean = (v.currentBranchCode || '').toLowerCase().replace(/[\s\-.]/g, '');
        const branchNameClean = (v.currentBranchName || '').toLowerCase().replace(/[\s\-.]/g, '');
        return (
          vinClean.includes(term) ||
          plateClean.includes(term) ||
          modelClean.includes(term) ||
          branchCodeClean.includes(term) ||
          branchNameClean.includes(term)
        );
      });
    });
  }, [baseVehiclesPool, selectedBranchFilter, searchTags]);

  // Cars with unfinished work can't be picked (select-all skips them)
  const selectableVehicles = useMemo(
    () => filteredVehicles.filter(v => !v.activeJob),
    [filteredVehicles]
  );

  // เฉพาะรถที่มีสาขาเจ้าของรถตรงกับที่ล็อกไว้ (ถ้ามีการเลือกคันแรกแล้ว)
  const compatibleSelectableVehicles = useMemo(() => {
    if (!lockedOwnerBranchCode) return selectableVehicles;
    return selectableVehicles.filter(v => {
      const ownerCode = resolveEffectiveOwnerBranchCode({
        d365SiteId: v.d365SiteId,
        ownerBranchCode: v.ownerBranchCode,
        currentBranchCode: v.currentBranchCode,
        fallbackBranchCode: selectedBranchCode,
      });
      return !ownerCode || ownerCode === lockedOwnerBranchCode;
    });
  }, [selectableVehicles, lockedOwnerBranchCode, selectedBranchCode]);

  // Select all filtered vehicles state and handlers
  const isAllFilteredSelected =
    compatibleSelectableVehicles.length > 0 &&
    compatibleSelectableVehicles.every(v => selectedItems.some(it => it.vin === v.vin));
  const someFilteredSelected = filteredVehicles.some(v =>
    selectedItems.some(it => it.vin === v.vin)
  );

  const handleToggleSelectAllFiltered = () => {
    if (isAllFilteredSelected) {
      // Deselect all filtered vehicles
      const filteredVins = new Set(filteredVehicles.map(v => v.vin));
      setSelectedItems(prev => prev.filter(it => !filteredVins.has(it.vin)));
    } else {
      const anchorVehicle = selectableVehicles[0];
      const anchorOwnerCode =
        lockedOwnerBranchCode ||
        (anchorVehicle
          ? resolveEffectiveOwnerBranchCode({
              d365SiteId: anchorVehicle.d365SiteId,
              ownerBranchCode: anchorVehicle.ownerBranchCode,
              currentBranchCode: anchorVehicle.currentBranchCode,
              fallbackBranchCode: selectedBranchCode,
            })
          : null);

      const targetVehicles = selectableVehicles.filter(v => {
        if (!anchorOwnerCode) return true;
        const ownerCode = resolveEffectiveOwnerBranchCode({
          d365SiteId: v.d365SiteId,
          ownerBranchCode: v.ownerBranchCode,
          currentBranchCode: v.currentBranchCode,
          fallbackBranchCode: selectedBranchCode,
        });
        return !ownerCode || ownerCode === anchorOwnerCode;
      });

      const existingVins = new Set(selectedItems.map(it => it.vin));
      const toAdd: SelectedWashItem[] = targetVehicles
        .filter(v => !existingVins.has(v.vin))
        .map(v =>
          createWashItemFromVehicle(
            v,
            categoryServices,
            supplierServices,
            carCategory,
            selectedBranchCode
          )
        );
      setSelectedItems(prev => [...prev, ...toAdd]);

      if (anchorOwnerCode && targetVehicles.length < selectableVehicles.length) {
        showToast(
          `เลือกเฉพาะรถที่มีสาขาเจ้าของรถ ${getBranchShortLabel(anchorOwnerCode)} (${targetVehicles.length} คัน) เพื่อให้เปิด PO ใน D365 ได้ถูกต้อง`,
          'info'
        );
      }
    }
  };

  const openAddServiceModal = (initialTerm: string) => {
    setAddServiceInitialTerm(initialTerm);
    setShowAddServiceModal(true);
  };

  return {
    searchTags,
    setSearchTags,
    branchFilterOptions,
    availableStockCount: baseVehiclesPool.length,
    isSearchingGlobal,
    filteredVehicles,
    selectableVehicles: compatibleSelectableVehicles,
    isAllFilteredSelected,
    someFilteredSelected,
    handleToggleSelectAllFiltered,
    showAddServiceModal,
    setShowAddServiceModal,
    addServiceInitialTerm,
    openAddServiceModal,
  };
}
