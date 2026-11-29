import bcrypt from 'bcryptjs';
export {
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_SPECIAL_CHARS,
  evaluatePasswordPolicy,
  validatePasswordStrength,
  generateSecurePassword,
  type PasswordPolicyContext,
  type PasswordRuleCheck,
  type PasswordStrengthLevel,
  type PasswordEvaluation,
} from './password-policy';

/**
 * bcrypt cost factor สำหรับ hash ใหม่
 * hash เดิมที่ cost 10 ยังตรวจด้วย bcrypt.compare ได้ตามปกติ (cost ถูกเก็บไว้ใน hash)
 */
export const BCRYPT_ROUNDS = 12;

/**
 * bcrypt hash (cost 12) ของสตริงสุ่มที่ไม่มีใครรู้ — ใช้ compare แทนเมื่อไม่พบ user / user ถูกปิดใช้งาน
 * เพื่อให้เวลาตอบสนองของ login ใกล้เคียงกับกรณี user มีอยู่จริง (กัน user enumeration ด้วย timing)
 */
export const DUMMY_PASSWORD_HASH = '$2b$12$jY32oOi0.LMFBL0TB/Rw1.Pr2X0PFxrf7wpDbRkdiifVFKZBih8Ni';

export function hashPassword(pw: string): Promise<string> {
  return bcrypt.hash(pw, BCRYPT_ROUNDS);
}
