import { NextResponse } from 'next/server';

/**
 * ปิดการใช้งาน endpoint ตรวจสอบชื่อผู้ใช้ก่อนเข้าสู่ระบบ
 * เพื่อป้องกันการไล่เดาชื่อบัญชี (Username Enumeration) และการเปิดเผยชื่อผู้ใช้ต่อสาธารณะ
 */
export async function POST() {
  return NextResponse.json(
    { error: 'Endpoint นี้ถูกปิดใช้งานเพื่อความปลอดภัย กรุณาเข้าสู่ระบบผ่าน /api/auth/login โดยตรง' },
    { status: 410 }
  );
}
