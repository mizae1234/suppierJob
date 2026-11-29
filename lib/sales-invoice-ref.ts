/**
 * Helper จัดการเลขที่ใบขาย (Sales Invoice / SI No.)
 * ใช้กรณีรถถูกตัดสต็อก/ขายออกใน D365 แล้ว (OUT_OF_STOCK) แต่ยังต้องสั่งล้างหรือรถสไลด์ส่งมอบลูกค้า
 * ไฟล์นี้ใช้ได้ทั้งฝั่ง Server และ Client (ห้าม import prisma)
 */

export const SI_NUMBER_MAX_LENGTH = 60;

export function normalizeSiNumber(raw?: string | null): string {
  if (!raw) return '';
  return raw.trim().replace(/\s+/g, ' ').slice(0, SI_NUMBER_MAX_LENGTH);
}

export function formatSiTag(siNumber: string): string {
  const clean = normalizeSiNumber(siNumber);
  return clean ? `SI: ${clean}` : '';
}

/**
 * ดึงเลขที่ใบขาย (SI) ออกจากข้อความ remarks หรือ transferReason (รูปแบบ "SI: <เลข>" หรือ "[SI: <เลข>]")
 */
export function extractSiNumber(text?: string | null): string | null {
  if (!text) return null;
  const match = text.match(/\bSI:\s*([^\s•|,()[\]]+)/i);
  return match?.[1]?.trim() || null;
}

/**
 * รวมแท็ก SI เข้าไปในข้อความหมายเหตุโดยไม่ซ้ำซ้อน
 */
export function appendSiToText(existing?: string | null, siNumber?: string | null): string {
  const cleanSi = normalizeSiNumber(siNumber);
  const base = (existing || '').trim();
  if (!cleanSi) return base;
  const tag = formatSiTag(cleanSi);
  if (base.toUpperCase().includes(tag.toUpperCase())) return base;
  return base ? `${tag} • ${base}` : tag;
}
