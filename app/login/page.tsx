'use client';

import React, { useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogIn,
  Sparkles,
  Truck,
  User,
} from 'lucide-react';

export default function LoginPage() {
  const { login, isLoading: authLoading } = useAuth();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUsername = username.trim();
    if (!cleanUsername) {
      setError('กรุณากรอกชื่อผู้ใช้');
      return;
    }
    if (!password) {
      setError('กรุณากรอกรหัสผ่าน');
      return;
    }

    setError('');
    setIsSubmitting(true);

    const result = await login(cleanUsername, password);
    if (!result.success) {
      setError(result.error || 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    }
    setIsSubmitting(false);
  };

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f4f9f5]">
        <div className="w-8 h-8 border-4 border-[#0f5238] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#0f5238] via-[#1a6b4a] to-[#0a3d28] px-4 py-8 relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-40 -right-40 w-80 h-80 bg-emerald-400/10 rounded-full blur-3xl" />
        <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-emerald-300/10 rounded-full blur-3xl" />
        <div className="absolute top-1/3 left-1/4 w-64 h-64 bg-emerald-500/5 rounded-full blur-2xl" />
      </div>

      <div className="relative w-full max-w-md">
        {/* Logo & Title */}
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-white/10 backdrop-blur-sm border border-white/20 mb-4 shadow-lg">
            <div className="flex items-center gap-1">
              <Truck className="w-5 h-5 text-emerald-300" />
              <Sparkles className="w-4 h-4 text-emerald-200" />
            </div>
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight">VendorOps</h1>
          <p className="text-emerald-200/80 text-sm mt-1">
            Supplier Job Management System
          </p>
        </div>

        {/* Single-step Login Card */}
        <div className="bg-white rounded-3xl shadow-2xl border border-white/60 p-6 sm:p-8">
          <div className="mb-6">
            <h2 className="text-xl font-bold text-gray-900">เข้าสู่ระบบ</h2>
            <p className="text-xs text-gray-500 mt-1">
              กรอกชื่อผู้ใช้และรหัสผ่านของคุณ ระบบจะพาไปยังหน้าตามสิทธิ์โดยอัตโนมัติ
            </p>
          </div>

          <form onSubmit={handleLogin} className="flex flex-col gap-4">
            {/* Username */}
            <div>
              <label
                htmlFor="login-username"
                className="block text-xs font-bold text-gray-700 mb-1.5"
              >
                ชื่อผู้ใช้ (Username)
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-username"
                  type="text"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="กรอกชื่อผู้ใช้"
                  autoComplete="username"
                  autoFocus
                  disabled={isSubmitting}
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-gray-200 bg-gray-50/60 focus:bg-white text-sm text-gray-900 font-medium focus:outline-none focus:border-[#0f5238] focus:ring-4 focus:ring-emerald-500/15 transition-all placeholder:text-gray-400 placeholder:font-normal disabled:opacity-60"
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-bold text-gray-700 mb-1.5"
              >
                รหัสผ่าน (Password)
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="กรอกรหัสผ่าน"
                  autoComplete="current-password"
                  disabled={isSubmitting}
                  className="w-full h-11 pl-10 pr-11 rounded-xl border border-gray-200 bg-gray-50/60 focus:bg-white text-sm text-gray-900 font-medium focus:outline-none focus:border-[#0f5238] focus:ring-4 focus:ring-emerald-500/15 transition-all placeholder:text-gray-400 placeholder:font-normal disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-lg text-gray-400 hover:text-gray-600 transition-colors cursor-pointer"
                  aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Error Alert */}
            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-1 w-full h-11 rounded-xl bg-[#0f5238] hover:bg-[#0a3d28] text-white text-sm font-bold shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>กำลังเข้าสู่ระบบ...</span>
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>เข้าสู่ระบบ</span>
                </>
              )}
            </button>
          </form>
        </div>

        {/* Footer */}
        <p className="text-center text-emerald-200/60 text-xs mt-6">
          © 2026 VendorOps — Supplier Job Management
        </p>
      </div>
    </div>
  );
}
