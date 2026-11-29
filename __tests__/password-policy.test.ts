import { describe, expect, it } from 'vitest';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  evaluatePasswordPolicy,
  generateSecurePassword,
  validatePasswordStrength,
} from '@/lib/password-policy';

describe('password-policy: นโยบายรหัสผ่านมาตรฐานสากล', () => {
  it('ยอมรับรหัสผ่านที่ครบ 4 ประเภทอักขระและผ่านกฎความปลอดภัยทุกข้อ', () => {
    expect(validatePasswordStrength('Kx9!mP2@')).toBeNull();
    expect(validatePasswordStrength('Vnd0r#Ops2026!')).toBeNull();

    const evalGood = evaluatePasswordPolicy('Kx9!mP2@');
    expect(evalGood.valid).toBe(true);
    expect(evalGood.score).toBe(3);
    expect(evalGood.strengthLevel).toBe('GOOD');

    const evalStrong = evaluatePasswordPolicy('Vnd0r#Ops2026!');
    expect(evalStrong.valid).toBe(true);
    expect(evalStrong.score).toBe(4);
    expect(evalStrong.strengthLevel).toBe('STRONG');
  });

  it('ปฏิเสธความยาวที่ต่ำกว่าขั้นต่ำหรือเกินเพดาน bcrypt (72 ตัวอักษร)', () => {
    expect(validatePasswordStrength('')).toContain(String(PASSWORD_MIN_LENGTH));
    expect(validatePasswordStrength('Aa1!567')).toContain(String(PASSWORD_MIN_LENGTH));
    expect(validatePasswordStrength(null)).toContain(String(PASSWORD_MIN_LENGTH));

    const tooLong = `Aa1!${'x'.repeat(PASSWORD_MAX_LENGTH)}`;
    expect(validatePasswordStrength(tooLong)).toContain(String(PASSWORD_MAX_LENGTH));
  });

  it('บังคับให้มีครบทั้งพิมพ์ใหญ่ พิมพ์เล็ก ตัวเลข และอักขระพิเศษ', () => {
    expect(validatePasswordStrength('alllower1!')).toContain('พิมพ์ใหญ่');
    expect(validatePasswordStrength('ALLUPPER1!')).toContain('พิมพ์เล็ก');
    expect(validatePasswordStrength('NoDigitsHere!')).toContain('ตัวเลข');
    expect(validatePasswordStrength('NoSpecial123')).toContain('อักขระพิเศษ');
  });

  it('ปฏิเสธช่องว่าง (whitespace) และตัวอักษรซ้ำติดกัน 4 ตัวขึ้นไป', () => {
    expect(validatePasswordStrength('Kx9! mP2@')).toContain('ช่องว่าง');
    expect(validatePasswordStrength('AAAA1!bc')).toContain('ซ้ำติดกัน');
    expect(validatePasswordStrength('Kx1111!m')).toContain('ซ้ำติดกัน');
    // ซ้ำติดกัน 3 ตัว ยังอนุญาตได้
    expect(validatePasswordStrength('AAA1!bcz')).toBeNull();
  });

  it('ปฏิเสธรหัสผ่านที่มีชื่อผู้ใช้ (username) ผสมอยู่แบบไม่สนตัวพิมพ์เล็ก-ใหญ่', () => {
    expect(validatePasswordStrength('Somchai#2026', { username: 'somchai' })).toContain('ชื่อผู้ใช้');
    expect(validatePasswordStrength('My_BRANCH01!9', { username: 'branch01' })).toContain('ชื่อผู้ใช้');
    // username สั้นกว่า 3 ตัวไม่บังคับห้าม
    expect(validatePasswordStrength('Ab9!xY2@', { username: 'ab' })).toBeNull();
    // ไม่มี username ผสมอยู่ → ผ่าน
    expect(validatePasswordStrength('Kx9!mP2@rT4', { username: 'somchai' })).toBeNull();
  });

  it('ปฏิเสธรหัสผ่านยอดนิยมที่คาดเดาง่ายแม้จะครบ 4 ประเภทอักขระ', () => {
    expect(validatePasswordStrength('P@ssw0rd')).toContain('คาดเดาง่าย');
    expect(validatePasswordStrength('Password123!')).toContain('คาดเดาง่าย');
    expect(validatePasswordStrength('Admin@123')).toContain('คาดเดาง่าย');
    expect(validatePasswordStrength('Welcome1!')).toContain('คาดเดาง่าย');
    expect(validatePasswordStrength('Qwerty123!')).toContain('คาดเดาง่าย');
  });

  it('generateSecurePassword สร้างรหัสผ่านที่ผ่านนโยบายทุกข้อเสมอ', () => {
    for (let i = 0; i < 100; i++) {
      const pw = generateSecurePassword();
      expect(pw.length).toBe(12);
      expect(validatePasswordStrength(pw)).toBeNull();
      expect(evaluatePasswordPolicy(pw).strengthLevel).toBe('STRONG');
    }
  });
});
