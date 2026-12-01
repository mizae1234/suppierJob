import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  clearSalesInvoiceLookupCache,
  lookupD365SalesInvoiceBySerial,
  parseInvoiceVehicleDetails,
  selectActiveSalesInvoice,
  type RawD365SalesInvoice,
  type RawD365SalesInvoiceResponse,
} from '@/lib/d365/sales-invoice';
import { D365Error } from '@/lib/d365/client';

function makeRawInvoice(overrides: Partial<RawD365SalesInvoice> = {}): RawD365SalesInvoice {
  return {
    InvoiceId: 'SI25000014',
    InvoiceDate: '2025-12-10',
    SalesId: 'SO25000004',
    CustAccount: 'C000285',
    CustName: 'บริษัท ลีสซิ่งกสิกรไทย จำกัด สาขาราชบุรี',
    CurrencyCode: 'THB',
    IsCreditNote: false,
    Lines: [
      {
        LineNum: 1,
        ItemId: 'GI-0700382',
        ItemName: 'GAC M8 PHEV PREMIUM - Onyx Black-Darknight Wine',
        Qty: 1,
        Unit: 'Unit',
        SerialId: 'LMGMB1S8XS1085358',
        MotorNo: '4B20J2K600043',
        Warehouse: '62007',
      },
    ],
    ...overrides,
  };
}

describe('d365/sales-invoice (getInvoiceBySerial)', () => {
  beforeEach(() => {
    clearSalesInvoiceLookupCache();
  });

  describe('parseInvoiceVehicleDetails', () => {
    it('parses hyphen-formatted ItemName into model & color and extracts CustName/Warehouse', () => {
      const rec = parseInvoiceVehicleDetails(makeRawInvoice(), 'gi04', 'lmgmb1s8xs1085358');
      expect(rec).toEqual({
        invoiceId: 'SI25000014',
        invoiceDate: '2025-12-10',
        salesId: 'SO25000004',
        custAccount: 'C000285',
        custName: 'บริษัท ลีสซิ่งกสิกรไทย จำกัด สาขาราชบุรี',
        currencyCode: 'THB',
        isCreditNote: false,
        company: 'GI04',
        serialId: 'LMGMB1S8XS1085358',
        itemId: 'GI-0700382',
        itemName: 'GAC M8 PHEV PREMIUM - Onyx Black-Darknight Wine',
        model: 'GAC M8 PHEV PREMIUM',
        color: 'Onyx Black',
        motorNo: '4B20J2K600043',
        warehouseId: '62007',
      });
    });

    it('parses comma-formatted ItemName (AION V 602 LUXURY,Space Black,Olympus Brown)', () => {
      const rec = parseInvoiceVehicleDetails(
        makeRawInvoice({
          InvoiceId: 'SI25000002',
          CustName: 'คุณวิทสา จิตกฤตธรรม',
          Lines: [
            {
              ItemId: 'GI-0700320',
              ItemName: 'AION V 602 LUXURY,Space Black,Olympus Brown',
              SerialId: 'MRVAALB37S6001216',
              Warehouse: '62007',
            },
          ],
        }),
        'GI04',
        'MRVAALB37S6001216'
      );
      expect(rec?.model).toBe('AION V 602 LUXURY');
      expect(rec?.color).toBe('Space Black');
      expect(rec?.custName).toBe('คุณวิทสา จิตกฤตธรรม');
    });
  });

  describe('selectActiveSalesInvoice', () => {
    it('picks the latest active sales invoice when multiple sales invoices exist', () => {
      const result = selectActiveSalesInvoice(
        [
          makeRawInvoice({ InvoiceId: 'SI25000001', InvoiceDate: '2025-11-01', IsCreditNote: false }),
          makeRawInvoice({ InvoiceId: 'SI25000099', InvoiceDate: '2025-12-20', IsCreditNote: false }),
        ],
        'GI04',
        'LMGMB1S8XS1085358'
      );
      expect(result.status).toBe('FOUND');
      expect(result.primaryInvoice?.invoiceId).toBe('SI25000099');
      expect(result.allSalesInvoices.map((i) => i.invoiceId)).toEqual(['SI25000099', 'SI25000001']);
    });

    it('returns CREDIT_NOTE_ONLY when sale is cancelled by an equal number of credit notes', () => {
      const result = selectActiveSalesInvoice(
        [
          makeRawInvoice({ InvoiceId: 'SI25000014', InvoiceDate: '2025-12-10', IsCreditNote: false }),
          makeRawInvoice({ InvoiceId: 'CN25000001', InvoiceDate: '2025-12-12', IsCreditNote: true }),
        ],
        'GI04',
        'LMGMB1S8XS1085358'
      );
      expect(result.status).toBe('CREDIT_NOTE_ONLY');
      expect(result.primaryInvoice).toBeNull();
    });

    it('returns FOUND when resold after a credit note (2 sales, 1 credit note)', () => {
      const result = selectActiveSalesInvoice(
        [
          makeRawInvoice({ InvoiceId: 'SI25000014', InvoiceDate: '2025-12-10', IsCreditNote: false }),
          makeRawInvoice({ InvoiceId: 'CN25000001', InvoiceDate: '2025-12-12', IsCreditNote: true }),
          makeRawInvoice({ InvoiceId: 'SI25000030', InvoiceDate: '2025-12-15', IsCreditNote: false }),
        ],
        'GI04',
        'LMGMB1S8XS1085358'
      );
      expect(result.status).toBe('FOUND');
      expect(result.primaryInvoice?.invoiceId).toBe('SI25000030');
    });

    it('returns NOT_FOUND when Invoices array is empty', () => {
      const result = selectActiveSalesInvoice([], 'GI', 'MISSINGVIN');
      expect(result.status).toBe('NOT_FOUND');
      expect(result.primaryInvoice).toBeNull();
    });
  });

  describe('lookupD365SalesInvoiceBySerial', () => {
    it('stops after 1 call when found in preferredCompany and caches subsequent calls', async () => {
      const fetcher = vi.fn(async (company: string, serialId: string): Promise<RawD365SalesInvoiceResponse> => ({
        Status: true,
        Company: company,
        SerialId: serialId,
        Invoices: [makeRawInvoice()],
      }));

      const first = await lookupD365SalesInvoiceBySerial({
        serialId: 'LMGMB1S8XS1085358',
        preferredCompany: 'GI04',
        companies: ['GI', 'GI01', 'GI04', 'GI06'],
        fetcher,
      });

      expect(first.found).toBe(true);
      expect(first.primaryInvoice?.company).toBe('GI04');
      expect(first.searchedCompanies).toEqual(['GI04']);
      expect(fetcher).toHaveBeenCalledTimes(1);

      const second = await lookupD365SalesInvoiceBySerial({
        serialId: 'lmgmb1s8xs1085358',
        preferredCompany: 'GI04',
        companies: ['GI', 'GI01', 'GI04', 'GI06'],
        fetcher,
      });
      expect(second.cached).toBe(true);
      expect(fetcher).toHaveBeenCalledTimes(1);
    });

    it('falls back across other companies when preferredCompany has no invoice', async () => {
      const fetcher = vi.fn(async (company: string, serialId: string): Promise<RawD365SalesInvoiceResponse> => {
        if (company === 'GI04') {
          return { Status: true, Company: 'GI04', SerialId: serialId, Invoices: [makeRawInvoice()] };
        }
        return { Status: false, Company: company, SerialId: serialId, Invoices: [] };
      });

      const res = await lookupD365SalesInvoiceBySerial({
        serialId: 'LMGMB1S8XS1085358',
        preferredCompany: 'GI01',
        companies: ['GI', 'GI01', 'GI02', 'GI04'],
        fetcher,
      });

      expect(res.found).toBe(true);
      expect(res.primaryInvoice?.company).toBe('GI04');
      expect(res.searchedCompanies).toContain('GI01');
      expect(res.searchedCompanies).toContain('GI04');
    });

    it('throws D365Error when all company lookups fail (triggers Option A emergency fallback)', async () => {
      const fetcher = vi.fn(async () => {
        throw new D365Error('D365 ไม่ตอบกลับภายใน 25 วินาที', undefined, true);
      });

      await expect(
        lookupD365SalesInvoiceBySerial({
          serialId: 'LMGMB1S8XS1085358',
          preferredCompany: 'GI04',
          companies: ['GI04'],
          fetcher,
        })
      ).rejects.toThrow(D365Error);
    });
  });
});
