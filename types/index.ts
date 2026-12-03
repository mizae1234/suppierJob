import type { SlidePricingConfigData } from '@/lib/vehicle-slide-rates';

export type CompanyCode = 'EV7' | 'GI';

export type UserRole = 'MASTER' | 'ADMIN' | 'BRANCH' | 'SUPPLIER';

export type JobType = 'CAR_WASH' | 'VEHICLE_SLIDE';

export type JobStatus = 
  | 'PENDING_SUPPLIER'  // มอบหมายงานแล้ว รอ Supplier รับงาน
  | 'IN_PROGRESS'       // Supplier กำลังทำงาน
  | 'WAITING_APPROVAL'  // แนบรูป ส่งงานแล้ว รอสาขาตรวจรับ
  | 'APPROVED'          // สาขาตรวจรับผ่าน พร้อมวางบิล
  | 'REJECTED'          // ไม่ผ่าน ขอให้แก้ไข
  | 'INVOICED'          // วางบิลแล้ว
  | 'CANCELLED';        // ยกเลิก

export type InvoiceStatus = 
  | 'DRAFT'
  | 'SUBMITTED'
  | 'VERIFIED'
  | 'PAID'
  | 'CANCELLED';

export interface Company {
  id: string;
  code: CompanyCode;
  name: string;
  taxId?: string;
  address?: string;
}

export interface Branch {
  id: string;
  companyId: string;
  companyCode?: string;
  companyName?: string;
  code: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  zoneCode?: string | null;
  defaultWarehouseId?: string | null;
  activeJobsCount?: number;
  vehiclesCount?: number;
  usersCount?: number;
  totalJobsCount?: number;
  _count?: {
    vehicles?: number;
    users?: number;
    jobs?: number;
    originJobs?: number;
    destJobs?: number;
  };
}

export interface SupplierRateItem {
  id: string;
  supplierId: string;
  serviceCode: string;
  priceType: 'FIXED' | 'RANGE';
  price: number;
  minPrice?: number | null;
  maxPrice?: number | null;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface Supplier {
  id: string;
  code: string;
  name: string;
  taxId?: string;
  phone: string;
  email: string;
  address?: string;
  services: string[]; // ['CAR_WASH', 'VEHICLE_SLIDE']
  bankName?: string;
  bankAccount?: string;
  isActive: boolean;
  vatType?: 'VAT_7' | 'NO_VAT';
  vatRate?: number;
  showroomLabel?: string;
  rateItems?: SupplierRateItem[];
  d365PartyNumber?: string | null;
  paymentTerms?: string | null;
  paymentMethod?: string | null;
  vendorCodes?: SupplierVendorCodeInfo[]; // รหัส Vendor D365 แยกตามสาขา
  slidePricingConfig?: SlidePricingConfigData | null;
}

/** รหัส Vendor ใน D365 ของ Supplier ต่อสาขา (สาขา = Legal Entity ใน D365) */
export interface SupplierVendorCodeInfo {
  branchId: string;
  branchCode: string;
  branchName?: string;
  vendorCode: string;
  vendorName?: string | null;
  paymentTerms?: string | null;
  paymentMethod?: string | null;
  source?: string | null;
  verifiedAt?: string | null;
}

export interface Vehicle {
  vin: string;
  model: string;
  color: string;
  companyId: string;
  companyCode: CompanyCode;
  currentBranchId: string;
  currentBranchCode: string;
  currentBranchName: string;
  /** สาขาที่เป็นเจ้าของรถ Original (ต้นสังกัดตาม d365SiteId) */
  ownerBranchId?: string;
  ownerBranchCode?: string;
  ownerBranchName?: string;
  ownerBranchAddress?: string | null;
  /** Sedan | SUV | Hatchback | Commercial | MPV หรือ 'ไม่ระบุ' (รถที่ sync จาก D365) */
  vehicleType: string;
  licensePlate?: string;
  mileage?: number;
  status: 'AVAILABLE' | 'IN_TRANSIT' | 'IN_WASH' | 'MAINTENANCE' | 'OUT_OF_STOCK';
  /** แหล่งข้อมูลรถ: MANUAL (สร้าง/นำเข้าเอง) | D365 (sync อัตโนมัติ) */
  source?: 'MANUAL' | 'D365';
  /** รหัสสินค้าใน D365 (เช่น GI-0700028) */
  d365ItemId?: string | null;
  /** รหัสสาขา/บริษัทต้นสังกัดของรถใน D365 (เช่น GI, GI01 - GI12) */
  d365SiteId?: string | null;
  /** รหัสคลังสินค้าที่รถจอดอยู่ใน D365 (InventLocationId เช่น 62900, 62008, 62010) */
  d365WarehouseId?: string | null;
  /** ถูกจองใน D365 (แสดงผลเท่านั้น ยังสั่งงานได้) */
  d365Reserved?: boolean;
  lastSyncedAt?: string | null;
  /** Unfinished job currently holding this car (null = free to order) */
  activeJob?: { 
    jobId: string; 
    jobNumber: string; 
    jobType: string;
    itemId?: string;
    verifiedAt?: string | null;
    canCancel?: boolean;
  } | null;
}

export interface CarWashItem {
  id: string;
  jobId: string;
  vin: string;
  vehicleModel?: string;
  vehicleColor?: string;
  licensePlate?: string;
  vehicleSiteId?: string;
  vehicleWarehouseId?: string;
  vehicleBranchId?: string;
  vehicleBranchCode?: string;
  vehicleBranchName?: string;
  vehicleBranchAddress?: string;
  actualWashDate: string; // YYYY-MM-DD
  washType: 'STANDARD' | 'DEEP_CLEAN' | 'POLISH' | string;
  unitPrice: number;
  status: CarWashItemStatus;
  remarks?: string;
  // ยืนยันตัวรถก่อนเริ่มงาน
  verifiedAt?: string;
  verifiedBy?: string;
  verifyMethod?: 'VIN' | 'PLATE';
  // คลัง D365 ต้นทางที่ snapshot ก่อนย้ายคลัง
  fromWarehouseId?: string | null;
}

// PENDING = รอ Supplier | COMPLETED = Supplier ส่งงานแล้ว (รอตรวจรับ)
// APPROVED = สาขาอนุมัติคันนี้แล้ว | REJECTED = สาขาตีกลับ | CANCELLED = Supplier ปฏิเสธ
export type CarWashItemStatus = 'PENDING' | 'COMPLETED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface CarWashItemProgress {
  completed: number;   // submitted or approved
  approved: number;
  cancelled: number;
  total: number;
  allResolved: boolean;
  allApproved: boolean;
  allCompleted: boolean;
  pending?: boolean;
  error?: string;
  d365Po?: {
    success: boolean;
    purchId?: string;
    message: string;
  };
}

export interface JobEvidence {
  id: string;
  jobId: string;
  vin?: string;
  photoUrl: string;
  caption: string;
  evidenceType: 'BEFORE' | 'AFTER' | 'PICKUP' | 'DROPOFF' | 'GENERAL' | 'VERIFY' | 'ISSUE';
  uploadedAt: string;
}

export type JobCostCenter = 'STORE' | 'SALES' | 'MARKETING' | 'SERVICE';

export interface Job {
  id: string;
  jobNumber: string;
  jobType: JobType;
  costCenter?: JobCostCenter | null;
  status: JobStatus;
  companyId: string;
  companyCode: CompanyCode;
  branchId: string;
  branchCode?: string;
  branchName: string;
  supplierId: string;
  supplierName: string;
  
  // สำหรับ Vehicle Slide
  vin?: string;
  vehicle?: Vehicle;
  pickupBranchId?: string;
  pickupBranchCode?: string;
  pickupBranchName?: string;
  pickupBranchAddress?: string;
  pickupBranchLat?: number;
  pickupBranchLng?: number;
  destBranchId?: string;
  destBranchCode?: string;
  destBranchName?: string;
  destBranchAddress?: string;
  destBranchLat?: number;
  destBranchLng?: number;
  // รหัสคลัง D365 ปลายทาง (สไลด์ระหว่างสาขา)
  destWarehouseId?: string | null;
  customDestAddress?: string;
  customDestLat?: number;
  customDestLng?: number;
  // จุดรับรถแบบปักหมุดเอง (ใช้แทนที่อยู่สาขาต้นทาง)
  customOriginAddress?: string;
  customOriginLat?: number;
  customOriginLng?: number;
  pickupDateTime?: string;
  deliveryDateTime?: string;
  contactPerson?: string;
  contactPhone?: string;
  transferReason?: string;
  distance?: number;

  // สำหรับ Car Wash
  carWashItems?: CarWashItem[];

  // การตรวจรับและส่งมอบ — Snapshot ข้อมูลผู้สั่งงาน
  requestedById?: string;
  requestedBy: string;
  requesterPosition?: string;
  requesterPhone?: string;
  completedAt?: string;
  approvedAt?: string;
  approvedBy?: string;
  rejectReason?: string;
  // ยืนยันตัวรถก่อนเริ่มงาน (Vehicle Slide)
  verifiedAt?: string;
  verifiedBy?: string;
  // ผลการจบงานสไลด์: DELIVERED | FAILED_ATTEMPT (เที่ยวเปล่า)
  completionType?: 'DELIVERED' | 'FAILED_ATTEMPT' | null;
  failReasonCode?: string | null;
  failNote?: string | null;
  // วิธีคิดค่าบริการรถสไลด์: AUTO (ตามสัญญา) | MANUAL (กรอกเอง)
  pricingMode?: 'AUTO' | 'MANUAL' | null;
  contractCost?: number | null;
  manualPriceNote?: string | null;

  // หลักฐานภาพถ่าย
  evidences: JobEvidence[];
  /** จำนวนรูปหลักฐานทั้งหมดของใบงาน (ใช้คู่กับโหมด list ที่ส่งมาเฉพาะรูป thumbnail) */
  evidenceCount?: number;

  // บันทึกกิจกรรม / Timeline
  activities?: JobActivity[];

  // การเงิน & วางบิล
  estimatedCost: number;
  actualCost?: number;
  invoiceId?: string;
  invoiceNumber?: string;
  /** เลข Invoice ชุดแรกที่ระบบออกให้ทันทีเมื่ออนุมัติใบงาน */
  initialInvoiceNumber?: string | null;
  /** เลข Invoice ของ Vendor ที่กรอกอัปเดตก่อนออกบิลเปิด PO */
  vendorInvoiceNumber?: string | null;
  /** สถานะการอัปเดต Invoice: PENDING_UPDATE (รออัปเดต) | UPDATED (อัปเดตแล้ว) */
  invoiceUpdateStatus?: 'PENDING_UPDATE' | 'UPDATED' | string | null;
  invoiceUpdatedAt?: string | null;
  invoiceUpdatedBy?: string | null;

  // D365 Purchase Order
  d365PoNumber?: string | null;
  d365PoStatus?: string | null;
  d365PoMessage?: string | null;
  d365PoSentAt?: string | null;

  // D365 Inventory Transfer Journal
  d365TransferStatus?: 'SUCCESS' | 'FAILED' | 'PENDING' | 'SKIPPED' | string | null;
  d365TransferMessage?: string | null;
  d365TransferSentAt?: string | null;

  // D365 Receive GR (RecieveConfirmation) — ส่งหลังเปิด PO ตอนออกใบวางบิล
  d365GrStatus?: 'PENDING' | 'SENT' | 'FAILED' | 'UNKNOWN' | string | null;
  d365GrRef?: string | null;
  d365GrMessage?: string | null;
  d365GrSentAt?: string | null;

  createdAt: string;
  updatedAt: string;
}

export interface JobActivity {
  id: string;
  jobId: string;
  action: string;
  actor?: string;
  actorRole?: string;
  itemId?: string;
  vin?: string;
  description: string;
  metadata?: string;
  createdAt: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  /** เลข Invoice ของ Vendor ที่กรอกอัปเดต (เก็บคู่กับ invoiceNumber ของระบบ) */
  vendorInvoiceNumber?: string | null;
  supplierId: string;
  supplierName: string;
  companyId: string;
  companyCode: CompanyCode;
  status: InvoiceStatus;
  invoiceDate: string;
  dueDate: string;
  subtotal: number;
  vatAmount: number;
  totalAmount: number;
  jobIds: string[];
  jobs?: Job[];
  notes?: string;
  createdAt: string;
}

export interface VehicleSlideLog {
  id: string;
  vin: string;
  vehicle?: {
    model?: string;
    color?: string;
    licensePlate?: string;
  };
  jobId: string;
  jobNumber: string;
  action: 'CREATED' | 'PICKUP_VERIFIED' | 'IN_TRANSIT' | 'DELIVERED' | 'APPROVED' | 'CANCELLED' | string;
  pickupBranchId?: string;
  originName: string;
  originAddress?: string;
  originLat?: number;
  originLng?: number;
  destBranchId?: string;
  destName: string;
  destAddress?: string;
  destLat?: number;
  destLng?: number;
  distance?: number;
  supplierId?: string;
  supplierName?: string;
  actorId?: string;
  actorName?: string;
  actorRole?: string;
  remarks?: string;
  createdAt: string;
}
