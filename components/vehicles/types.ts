export interface VehicleRecord {
  id: string;
  vin: string;
  vehicleModel: string;
  vehicleColor: string;
  licensePlate: string;
  vehicleType: string;
  jobId: string;
  jobNumber: string;
  jobType: 'CAR_WASH' | 'VEHICLE_SLIDE';
  serviceType: string;
  serviceDate: string;
  unitPrice: number;
  itemStatus: string;
  jobStatus: string;
  companyCode: string;
  branchName: string;
  supplierName: string;
  d365PoNumber?: string | null;
  invoiceNumber: string | null;
  siNumber?: string | null;
  remarks: string | null;
  // วิธีคิดค่าบริการรถสไลด์ (AUTO = ตามสัญญา / MANUAL = กรอกเอง)
  pricingMode?: 'AUTO' | 'MANUAL' | null;
  contractCost?: number | null;
  manualPriceNote?: string | null;
}
