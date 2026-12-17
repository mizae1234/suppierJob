import { describe, it, expect } from 'vitest';
import {
  buildGrPayload,
  extractGrLinesFromPoPayload,
  getGrItemName,
  parseGrResponse,
} from '@/lib/d365/goods-receipt';

const samplePoPayload = JSON.stringify({
  Company: 'GI',
  System: 'Car wash',
  PoGiCore: 'CW-GI-2612-068281',
  VendorAccount: 'V000372',
  Lines: [
    { ItemNumber: 'Car-Wash-Sales', Price: 550, Quantity: 1, Remark: 'VIN1' },
    { ItemNumber: 'Car-Wash-Sales', Price: 550, Quantity: 1, Remark: 'VIN2' },
    { ItemNumber: 'Car-Wash-Sales', Price: 550, Quantity: 1, Remark: 'VIN3' },
  ],
});

describe('d365/goods-receipt (RecieveConfirmation)', () => {
  describe('extractGrLinesFromPoPayload', () => {
    it('keeps PO line order and ItemNumber from the original PO payload', () => {
      expect(extractGrLinesFromPoPayload(samplePoPayload)).toEqual([
        { itemNumber: 'Car-Wash-Sales', quantity: 1 },
        { itemNumber: 'Car-Wash-Sales', quantity: 1 },
        { itemNumber: 'Car-Wash-Sales', quantity: 1 },
      ]);
    });

    it('returns empty array for missing or invalid payload', () => {
      expect(extractGrLinesFromPoPayload(null)).toEqual([]);
      expect(extractGrLinesFromPoPayload('not-json')).toEqual([]);
      expect(extractGrLinesFromPoPayload(JSON.stringify({ Company: 'GI' }))).toEqual([]);
    });
  });

  describe('buildGrPayload', () => {
    it('builds payload matching the format tested on UAT', () => {
      const payload = buildGrPayload({
        company: 'gi',
        poNumber: 'PO126000207',
        receivedNo: 'INV-GI-2612-6726831',
        receivedDate: new Date('2026-12-03T08:30:00.000Z'),
        vendorCode: 'V000372',
        jobType: 'CAR_WASH',
        admin: 'เจ้าหน้าที่สาขากาญจนาภิเษก',
        buyer: 'เจ้าหน้าที่สาขากาญจนาภิเษก',
        inspector: 'กันยา เขียวคำปัน',
        approval: 'กันยา เขียวคำปัน',
        lines: extractGrLinesFromPoPayload(samplePoPayload).slice(0, 1),
      });

      expect(payload).toEqual({
        Company: 'GI',
        ReceivedConfirmation: [
          {
            PoNo: 'PO126000207',
            ReceivedDate: '2026-12-03T08:30:00Z',
            ReceivedNo: 'INV-GI-2612-6726831',
            VendorCode: 'V000372',
            Type: 'Purchase',
            Admin: 'เจ้าหน้าที่สาขากาญจนาภิเษก',
            Buyer: 'เจ้าหน้าที่สาขากาญจนาภิเษก',
            Inspector: 'กันยา เขียวคำปัน',
            Approval: 'กันยา เขียวคำปัน',
            Line: [
              {
                ItemName: 'บริการล้างรถ',
                ItemNo: 'Car-Wash-Sales',
                LineQtyReceived: 1,
                PartNumber: '',
                PoLineNo: '1',
                Serial: [
                  {
                    ExteriorColor: '',
                    InteriorColor: '',
                    Model: '',
                    MotorNo: '',
                    Qty: 1,
                    SerialNo: '',
                    Series: '',
                    Warehouse: '',
                  },
                ],
                Warehouse: '',
              },
            ],
          },
        ],
      });
    });

    it('numbers PoLineNo sequentially for multi-line POs', () => {
      const payload = buildGrPayload({
        company: 'GI',
        poNumber: 'PO1',
        receivedNo: 'INV-1',
        receivedDate: new Date(),
        vendorCode: 'V1',
        jobType: 'VEHICLE_SLIDE',
        lines: extractGrLinesFromPoPayload(samplePoPayload),
      });
      const lines = payload.ReceivedConfirmation[0].Line;
      expect(lines.map((l) => l.PoLineNo)).toEqual(['1', '2', '3']);
      expect(lines[0].ItemName).toBe('บริการรถสไลด์');
    });
  });

  describe('getGrItemName', () => {
    it('maps job types to Thai service names', () => {
      expect(getGrItemName('CAR_WASH')).toBe('บริการล้างรถ');
      expect(getGrItemName('VEHICLE_SLIDE')).toBe('บริการรถสไลด์');
      expect(getGrItemName('WINDOW_FILM')).toBe('บริการติดฟิล์ม');
    });
  });

  describe('parseGrResponse', () => {
    it('treats Waiting (queued) as success', () => {
      const res = parseGrResponse(
        true,
        JSON.stringify([
          {
            $id: '1',
            Status: 'Waiting',
            Message: 'Ref no.INV-GI-2612-6726831 / Purchase order PO126000207 is queued.',
          },
        ])
      );
      expect(res.ok).toBe(true);
      expect(res.d365Status).toBe('Waiting');
      expect(res.message).toContain('INV-GI-2612-6726831');
    });

    it('treats Success as success', () => {
      expect(parseGrResponse(true, JSON.stringify([{ Status: 'Success', Message: 'OK' }])).ok).toBe(true);
    });

    it('fails on other statuses, HTTP errors, empty arrays, or invalid JSON', () => {
      expect(parseGrResponse(true, JSON.stringify([{ Status: 'Failed', Message: 'PO not found' }])).ok).toBe(false);
      expect(parseGrResponse(false, JSON.stringify([{ Status: 'Waiting' }])).ok).toBe(false);
      expect(parseGrResponse(true, JSON.stringify([])).ok).toBe(false);
      expect(parseGrResponse(true, '<html>error</html>').ok).toBe(false);
    });
  });
});
