import { VatType, WashCategory } from '@/lib/car-wash-rates';

export type CarCategory = WashCategory; // 'NEW_CAR' | 'SERVICE'

export interface WashReasonOption {
  value: string;
  label: string;
  icon: string;
}

export interface SupplierServiceOption {
  code: string;
  name: string;
  category: CarCategory;
  categoryName: string;
  priceType: 'FIXED' | 'RANGE';
  price: number;
  minPrice?: number;
  maxPrice?: number;
  defaultRemarks?: string;
}

export interface SelectedWashItem {
  vin: string;
  model: string;
  color: string;
  licensePlate?: string;
  actualWashDate: string;
  washType: string;
  unitPrice: number;
  priceType?: 'FIXED' | 'RANGE';
  minPrice?: number;
  maxPrice?: number;
  washReason: string;
  remarks: string;
  isCustomServiceVehicle?: boolean;
  isSoldVehicle?: boolean;
  roNumber?: string;
  siNumber?: string;
  d365SiteId?: string;
  d365WarehouseId?: string;
  d365ItemId?: string;
  /** รหัสสาขาที่รถจอดอยู่ (Branch.id) */
  currentBranchId?: string;
  /** รหัสสาขาเจ้าของรถต้นสังกัดที่ใช้เปิด PO ใน D365 (เช่น GI01) */
  ownerBranchCode?: string;
}

export interface CustomServiceVehicleInput {
  licensePlate: string;
  model?: string;
  color?: string;
  vin?: string;
  roNumber?: string;
  siNumber?: string;
}

export interface WashOrderFinancials {
  subtotal: number;
  vatAmount: number;
  grandTotal: number;
  vatType?: VatType;
}
