/**
 * นโยบายรหัสผ่านมาตรฐานสากล (OWASP ASVS / ISO 27001 / NIST SP 800-63B)
 * ใช้ร่วมกันทั้งฝั่ง Server และ Client (ห้าม import bcrypt หรือโมดูลฝั่ง Node-only)
 */

export const PASSWORD_MIN_LENGTH = 8;
/** bcrypt รองรับสูงสุด 72 bytes — จำกัดที่ 72 ตัวอักษรเพื่อป้องกันการตัดอักขระท้ายโดยไม่รู้ตัว */
export const PASSWORD_MAX_LENGTH = 72;

export const PASSWORD_SPECIAL_CHARS = '!@#$%^&*()_+-=[]{}|;:\'",.<>?/`~\\';
const SPECIAL_CHAR_REGEX = /[^A-Za-z0-9\s]/;
const WHITESPACE_REGEX = /\s/;
const REPEATED_CHAR_REGEX = /(.)\1{3,}/; // ตัวอักษรเดียวกันซ้ำติดกัน 4 ตัวขึ้นไป เช่น aaaa, 1111

/**
 * รายการรหัสผ่านยอดนิยมที่คาดเดาง่าย (เก็บแบบตัวพิมพ์เล็กเพื่อเทียบแบบ case-insensitive)
 * ครอบคลุมทั้งรหัสพื้นฐานและรหัสที่คนมักตั้งให้ผ่านเงื่อนไข 4 ประเภทแบบซ้ำเดิม
 */
const COMMON_WEAK_PASSWORDS = new Set([
  'password',
  'password1',
  'password1!',
  'password123',
  'password123!',
  'password@123',
  'p@ssw0rd',
  'p@ssw0rd1',
  'p@ssw0rd!',
  'p@ssword1',
  'p@ssword123',
  'passw0rd!',
  'admin123',
  'admin@123',
  'admin@1234',
  'admin1234!',
  'admin!123',
  'welcome1',
  'welcome1!',
  'welcome@123',
  'qwerty123',
  'qwerty123!',
  'qwerty@123',
  'abcd1234',
  'abcd@1234',
  'abc12345!',
  'abc@1234',
  'abc@12345',
  '12345678',
  '123456789',
  '1234567890',
  'test@1234',
  'test1234!',
  'user@1234',
  'user1234!',
  'changeme1!',
  'letmein1!',
  'iloveyou1!',
  'qazwsx123!',
  'zaq12wsx!',
  'aa123456!',
  'a1234567!',
  'vendor@123',
  'vendor123!',
  'supplier@123',
  'supplier123!',
]);

export interface PasswordPolicyContext {
  username?: string | null;
}

export interface PasswordRuleCheck {
  id:
    | 'length'
    | 'uppercase'
    | 'lowercase'
    | 'number'
    | 'special'
    | 'noSpaces'
    | 'noUsername'
    | 'notCommon'
    | 'noRepeat';
  label: string;
  ok: boolean;
  /** true = แสดงเสมอในรายการ Checklist, false = แสดงเฉพาะเมื่อไม่ผ่าน (กฎเสริม) */
  alwaysShow: boolean;
}

export type PasswordStrengthLevel = 'EMPTY' | 'WEAK' | 'FAIR' | 'GOOD' | 'STRONG';

export interface PasswordEvaluation {
  valid: boolean;
  error: string | null;
  checks: PasswordRuleCheck[];
  /** คะแนนความแข็งแรง 0–4 */
  score: 0 | 1 | 2 | 3 | 4;
  strengthLevel: PasswordStrengthLevel;
  strengthLabel: string;
}

function containsUsername(password: string, username?: string | null): boolean {
  const cleanUser = (username || '').trim().toLowerCase();
  if (cleanUser.length < 3) return false;
  return password.toLowerCase().includes(cleanUser);
}

function isCommonWeakPassword(password: string): boolean {
  return COMMON_WEAK_PASSWORDS.has(password.trim().toLowerCase());
}

/**
 * ประเมินความแข็งแรงและตรวจสอบทุกกฎของรหัสผ่าน (ใช้ได้ทั้ง UI และ API)
 */
export function evaluatePasswordPolicy(
  password: string,
  context?: PasswordPolicyContext
): PasswordEvaluation {
  const pw = typeof password === 'string' ? password : '';
  const hasValue = pw.length > 0;

  const hasLength = pw.length >= PASSWORD_MIN_LENGTH && pw.length <= PASSWORD_MAX_LENGTH;
  const hasUppercase = /[A-Z]/.test(pw);
  const hasLowercase = /[a-z]/.test(pw);
  const hasNumber = /\d/.test(pw);
  const hasSpecial = SPECIAL_CHAR_REGEX.test(pw);
  const hasNoSpaces = !WHITESPACE_REGEX.test(pw);
  const hasNoUsername = !hasValue || !containsUsername(pw, context?.username);
  const isNotCommon = !hasValue || !isCommonWeakPassword(pw);
  const hasNoRepeat = !hasValue || !REPEATED_CHAR_REGEX.test(pw);

  const checks: PasswordRuleCheck[] = [
    {
      id: 'length',
      label: `ความยาว ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} ตัวอักษร`,
      ok: hasLength,
      alwaysShow: true,
    },
    {
      id: 'uppercase',
      label: 'ตัวอักษรพิมพ์ใหญ่ (A–Z) อย่างน้อย 1 ตัว',
      ok: hasUppercase,
      alwaysShow: true,
    },
    {
      id: 'lowercase',
      label: 'ตัวอักษรพิมพ์เล็ก (a–z) อย่างน้อย 1 ตัว',
      ok: hasLowercase,
      alwaysShow: true,
    },
    {
      id: 'number',
      label: 'ตัวเลข (0–9) อย่างน้อย 1 ตัว',
      ok: hasNumber,
      alwaysShow: true,
    },
    {
      id: 'special',
      label: 'อักขระพิเศษ (เช่น ! @ # $ % & *) อย่างน้อย 1 ตัว',
      ok: hasSpecial,
      alwaysShow: true,
    },
    {
      id: 'noSpaces',
      label: 'ไม่มีช่องว่าง (Space)',
      ok: hasNoSpaces,
      alwaysShow: false,
    },
    {
      id: 'noUsername',
      label: 'ต้องไม่มีชื่อผู้ใช้ (Username) อยู่ในรหัสผ่าน',
      ok: hasNoUsername,
      alwaysShow: false,
    },
    {
      id: 'notCommon',
      label: 'ต้องไม่ใช่รหัสผ่านยอดนิยมที่คาดเดาง่าย',
      ok: isNotCommon,
      alwaysShow: false,
    },
    {
      id: 'noRepeat',
      label: 'ไม่มีตัวอักษรซ้ำติดกัน 4 ตัวขึ้นไป',
      ok: hasNoRepeat,
      alwaysShow: false,
    },
  ];

  // กำหนดข้อความ error แรกที่ควรแจ้งผู้ใช้
  let error: string | null = null;
  if (pw.length < PASSWORD_MIN_LENGTH) {
    error = `รหัสผ่านต้องมีอย่างน้อย ${PASSWORD_MIN_LENGTH} ตัวอักษร`;
  } else if (pw.length > PASSWORD_MAX_LENGTH) {
    error = `รหัสผ่านต้องไม่เกิน ${PASSWORD_MAX_LENGTH} ตัวอักษร`;
  } else if (!hasNoSpaces) {
    error = 'รหัสผ่านต้องไม่มีช่องว่าง';
  } else if (!hasUppercase) {
    error = 'รหัสผ่านต้องมีตัวอักษรพิมพ์ใหญ่ (A–Z) อย่างน้อย 1 ตัว';
  } else if (!hasLowercase) {
    error = 'รหัสผ่านต้องมีตัวอักษรพิมพ์เล็ก (a–z) อย่างน้อย 1 ตัว';
  } else if (!hasNumber) {
    error = 'รหัสผ่านต้องมีตัวเลข (0–9) อย่างน้อย 1 ตัว';
  } else if (!hasSpecial) {
    error = 'รหัสผ่านต้องมีอักขระพิเศษ (เช่น ! @ # $ %) อย่างน้อย 1 ตัว';
  } else if (!hasNoUsername) {
    error = 'รหัสผ่านต้องไม่มีชื่อผู้ใช้ (Username) ผสมอยู่';
  } else if (!isNotCommon) {
    error = 'รหัสผ่านนี้คาดเดาง่ายเกินไป กรุณาตั้งรหัสผ่านใหม่';
  } else if (!hasNoRepeat) {
    error = 'รหัสผ่านต้องไม่มีตัวอักษรซ้ำติดกันตั้งแต่ 4 ตัวขึ้นไป';
  }

  const valid = error === null;

  // คำนวณระดับความแข็งแรง (0–4)
  if (!hasValue) {
    return {
      valid: false,
      error,
      checks,
      score: 0,
      strengthLevel: 'EMPTY',
      strengthLabel: '',
    };
  }

  const corePassed = [hasLength, hasUppercase, hasLowercase, hasNumber, hasSpecial].filter(Boolean).length;
  const securityFlagsOk = hasNoSpaces && hasNoUsername && isNotCommon && hasNoRepeat;

  let score: 0 | 1 | 2 | 3 | 4;
  if (!securityFlagsOk || corePassed <= 2) {
    score = 1;
  } else if (corePassed <= 4) {
    score = 2;
  } else if (pw.length >= 12) {
    score = 4;
  } else {
    score = 3;
  }

  const strengthMeta: Record<1 | 2 | 3 | 4, { level: PasswordStrengthLevel; label: string }> = {
    1: { level: 'WEAK', label: 'อ่อน' },
    2: { level: 'FAIR', label: 'พอใช้' },
    3: { level: 'GOOD', label: 'ดี (ผ่านมาตรฐาน)' },
    4: { level: 'STRONG', label: 'แข็งแรงมาก' },
  };

  return {
    valid,
    error,
    checks,
    score,
    strengthLevel: strengthMeta[score].level,
    strengthLabel: strengthMeta[score].label,
  };
}

/**
 * คืนข้อความ error (ภาษาไทย) เมื่อรหัสผ่านไม่ผ่านนโยบาย หรือ null เมื่อผ่าน
 */
export function validatePasswordStrength(
  pw: unknown,
  context?: PasswordPolicyContext
): string | null {
  if (typeof pw !== 'string') {
    return `รหัสผ่านต้องมีอย่างน้อย ${PASSWORD_MIN_LENGTH} ตัวอักษร`;
  }
  return evaluatePasswordPolicy(pw, context).error;
}

/**
 * สุ่มรหัสผ่านที่ปลอดภัยและผ่านกฎมาตรฐานสากลทุกข้อเสมอ (12 ตัวอักษร, ครบพิมพ์ใหญ่/พิมพ์เล็ก/ตัวเลข/อักขระพิเศษ)
 * ตัดอักขระที่ดูสับสน (0/O, 1/l/I) ออกเพื่อให้ผู้ใช้อ่านและพิมพ์ต่อได้ง่าย
 */
export function generateSecurePassword(length = 12): string {
  const targetLen = Math.max(PASSWORD_MIN_LENGTH, Math.min(PASSWORD_MAX_LENGTH, length));
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const specials = '!@#$%&*?';
  const all = upper + lower + digits + specials;

  for (let attempt = 0; attempt < 10; attempt++) {
    const rand = new Uint32Array(targetLen);
    crypto.getRandomValues(rand);

    const chars: string[] = [
      upper.charAt(rand[0] % upper.length),
      lower.charAt(rand[1] % lower.length),
      digits.charAt(rand[2] % digits.length),
      specials.charAt(rand[3] % specials.length),
    ];

    for (let i = 4; i < targetLen; i++) {
      chars.push(all.charAt(rand[i] % all.length));
    }

    // Fisher–Yates shuffle ด้วย CSPRNG
    const swap = new Uint32Array(chars.length);
    crypto.getRandomValues(swap);
    for (let i = chars.length - 1; i > 0; i--) {
      const j = swap[i] % (i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }

    const candidate = chars.join('');
    if (validatePasswordStrength(candidate) === null) {
      return candidate;
    }
  }

  // Fallback ที่รับประกันว่าผ่านทุกกฎแน่นอน
  return 'Vm9!kQ4@pR7#';
}
