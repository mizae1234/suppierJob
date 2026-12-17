import { beforeEach, describe, expect, it, vi } from 'vitest';

const { findFirstMock, findUniqueMock } = vi.hoisted(() => ({
  findFirstMock: vi.fn(),
  findUniqueMock: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findFirst: findFirstMock,
      findUnique: findUniqueMock,
    },
  },
}));

import {
  D365_PO_FIXED_APPROVAL,
  formatApprovedByBuyerName,
  formatGmInspectorName,
  resolveBranchGmInspector,
  resolvePoAdminName,
} from '@/lib/d365/po';

describe('D365 PO Admin, Approval & GM Inspector fields', () => {
  beforeEach(() => {
    findFirstMock.mockReset();
    findUniqueMock.mockReset();
  });

  it('keeps fixed Approval name for all branches', () => {
    expect(D365_PO_FIXED_APPROVAL).toBe('นายภาณุเดช เอมจันทรา');
  });

  it('formats GM inspector name preferring firstName + lastName over displayName', () => {
    expect(
      formatGmInspectorName({
        firstName: ' กันยา ',
        lastName: ' เขียวคำปัน ',
        displayName: 'GM กาญจนา',
      })
    ).toBe('กันยา เขียวคำปัน');

    expect(
      formatGmInspectorName({
        firstName: null,
        lastName: null,
        displayName: ' ศรุต อนันตสิน ',
      })
    ).toBe('ศรุต อนันตสิน');

    expect(formatGmInspectorName(null)).toBe('');
  });

  it('queries active GM assigned to the PO branch via UserBranch or branchId', async () => {
    findFirstMock.mockResolvedValue({
      firstName: 'กร',
      lastName: 'เอี่ยวกุล',
      displayName: 'กร เอี่ยวกุล',
    });

    const result = await resolveBranchGmInspector('branch-gi02');

    expect(result).toBe('กร เอี่ยวกุล');
    expect(findFirstMock).toHaveBeenCalledWith({
      where: {
        role: 'GM',
        isActive: true,
        OR: [
          { managedBranches: { some: { branchId: 'branch-gi02' } } },
          { branchId: 'branch-gi02' },
        ],
      },
      select: { firstName: true, lastName: true, displayName: true },
      orderBy: { createdAt: 'asc' },
    });
  });

  it('returns empty string when branchId is missing or branch has no assigned GM', async () => {
    expect(await resolveBranchGmInspector(null)).toBe('');
    expect(findFirstMock).not.toHaveBeenCalled();

    findFirstMock.mockResolvedValue(null);
    expect(await resolveBranchGmInspector('branch-gi04')).toBe('');
    expect(findFirstMock).toHaveBeenCalledTimes(1);
  });

  it('resolves PO Admin from requester displayName with fallback to job.requestedBy', async () => {
    findUniqueMock.mockResolvedValue({
      displayName: ' เจ้าหน้าที่สาขาเชียงใหม่ ',
      firstName: null,
      lastName: null,
    });

    expect(
      await resolvePoAdminName({
        requestedById: 'user-chiangmai',
        requestedBy: 'fallback name',
      })
    ).toBe('เจ้าหน้าที่สาขาเชียงใหม่');

    findUniqueMock.mockResolvedValue(null);
    expect(
      await resolvePoAdminName({
        requestedById: 'missing-user',
        requestedBy: ' เจ้าหน้าที่สาขากาญจนาภิเษก ',
      })
    ).toBe('เจ้าหน้าที่สาขากาญจนาภิเษก');

    expect(await resolvePoAdminName({ requestedById: null, requestedBy: null })).toBe('');
  });

  it('extracts clean approver name for Buyer from job.approvedBy', () => {
    expect(
      formatApprovedByBuyerName(
        'GOLD INTEGRATE KANJANAPISEK - BANGKAE CO., LTD. (เจ้าหน้าที่สาขากาญจนาภิเษก)',
        ['GOLD INTEGRATE KANJANAPISEK - BANGKAE CO., LTD.', 'GI01']
      )
    ).toBe('เจ้าหน้าที่สาขากาญจนาภิเษก');

    expect(formatApprovedByBuyerName('ส่วนกลาง (กันยา เขียวคำปัน)')).toBe('กันยา เขียวคำปัน');
    expect(formatApprovedByBuyerName('ส่วนกลาง (ผู้ดูแล GI (Admin GI))')).toBe('ผู้ดูแล GI (Admin GI)');
    expect(formatApprovedByBuyerName('ผู้ดูแลระบบสูงสุด (Master)')).toBe('ผู้ดูแลระบบสูงสุด (Master)');
    expect(
      formatApprovedByBuyerName('GOLD INTEGRATE MINBURI CO., LTD. (เจ้าหน้าที่สาขามีนบุรี)')
    ).toBe('เจ้าหน้าที่สาขามีนบุรี');
    expect(formatApprovedByBuyerName(null)).toBe('');
  });
});
