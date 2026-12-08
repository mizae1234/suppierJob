'use client';

import React, { useState, useMemo } from 'react';
import { useTheme } from '@/hooks/useTheme';
import { UserItem, CompanyData, SupplierData } from './types';
import {
  UserPlus,
  Edit2,
  X,
  RefreshCw,
  MapPin,
  Building2,
  Truck,
  Shield,
  RotateCw,
} from 'lucide-react';
import CustomDropdown, { DropdownOption } from '@/components/ui/CustomDropdown';
import { evaluatePasswordPolicy, generateSecurePassword } from '@/lib/password-policy';
import { PasswordStrengthChecklist } from '@/components/ui/PasswordStrengthChecklist';

export interface UserFormModalProps {
  isOpen: boolean;
  editingUser: UserItem | null;
  companies: CompanyData[];
  suppliers: SupplierData[];
  onClose: () => void;
  onSuccess: () => void;
  showToast: (msg: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

function UserFormModalBody({
  editingUser,
  companies,
  suppliers,
  onClose,
  onSuccess,
  showToast,
}: Omit<UserFormModalProps, 'isOpen'>) {
  const theme = useTheme();

  const [formData, setFormData] = useState(() => {
    if (editingUser) {
      return {
        username: editingUser.username,
        password: '',
        displayName: editingUser.displayName,
        firstName: editingUser.firstName || '',
        lastName: editingUser.lastName || '',
        position: editingUser.position || '',
        phone: editingUser.phone || '',
        role: editingUser.role,
        companyId: editingUser.companyId || (companies[0]?.id || ''),
        branchId: editingUser.branchId || '',
        managedBranchIds: (editingUser.managedBranches || []).map((mb) => mb.branch.id),
        supplierId: editingUser.supplierId || (suppliers[0]?.id || ''),
      };
    }
    return {
      username: '',
      password: generateSecurePassword(),
      displayName: '',
      firstName: '',
      lastName: '',
      position: '',
      phone: '',
      role: 'ADMIN' as 'MASTER' | 'GM' | 'ADMIN' | 'SUPPLIER',
      companyId: companies[0]?.id || '',
      branchId: companies[0]?.branches[0]?.id || '',
      managedBranchIds: [] as string[],
      supplierId: suppliers[0]?.id || '',
    };
  });
  const [formSubmitting, setFormSubmitting] = useState(false);

  const passwordEvaluation = useMemo(
    () => evaluatePasswordPolicy(formData.password, { username: formData.username }),
    [formData.password, formData.username]
  );

  const modalBranches = useMemo(() => {
    if (!formData.companyId) return [];
    const comp = companies.find(c => c.id === formData.companyId);
    return comp?.branches || [];
  }, [formData.companyId, companies]);

  const companyOptions: DropdownOption[] = useMemo(() => [
    { value: '', label: 'เลือกบริษัท' },
    ...companies.map(c => ({
      value: c.id,
      label: `${c.code} — ${c.name}`,
      dot: c.code === 'EV7' ? '#2d6a4f' : '#3b82f6',
      icon: Building2,
    })),
  ], [companies]);

  const branchOptions: DropdownOption[] = useMemo(() => [
    { value: '', label: 'เลือกสาขา' },
    ...modalBranches.map(b => ({
      value: b.id,
      label: `${b.code} — ${b.name}`,
      icon: MapPin,
      dot: '#10b981',
    })),
  ], [modalBranches]);

  const supplierOptions: DropdownOption[] = useMemo(() => [
    { value: '', label: 'เลือก Supplier' },
    ...suppliers.map(s => ({
      value: s.id,
      label: `${s.code} — ${s.name}`,
      icon: Truck,
      dot: '#f59e0b',
    })),
  ], [suppliers]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.displayName.trim()) {
      showToast('กรุณากรอกชื่อที่แสดง (Display Name)', 'warning');
      return;
    }

    setFormSubmitting(true);
    try {
      if (editingUser) {
        const res = await fetch(`/api/users/${editingUser.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            displayName: formData.displayName,
            firstName: formData.firstName,
            lastName: formData.lastName,
            position: formData.position,
            phone: formData.phone,
            role: formData.role,
            companyId: formData.role === 'MASTER' ? null : formData.companyId,
            branchId: formData.role === 'ADMIN' ? formData.branchId : null,
            managedBranchIds: formData.role === 'GM' ? formData.managedBranchIds : [],
            supplierId: formData.role === 'SUPPLIER' ? formData.supplierId : null,
          }),
        });

        const data = await res.json();
        if (res.ok) {
          showToast('บันทึกการแก้ไขเรียบร้อยแล้ว', 'success');
          onSuccess();
          onClose();
        } else {
          showToast(data.error || 'เกิดข้อผิดพลาดในการบันทึก', 'error');
        }
      } else {
        if (!formData.username.trim() || formData.username.length < 3) {
          showToast('Username ต้องมีความยาวอย่างน้อย 3 ตัวอักษร', 'warning');
          setFormSubmitting(false);
          return;
        }
        if (!passwordEvaluation.valid) {
          showToast(passwordEvaluation.error || 'รหัสผ่านไม่ผ่านเกณฑ์ความปลอดภัย', 'warning');
          setFormSubmitting(false);
          return;
        }

        const res = await fetch('/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: formData.username,
            password: formData.password,
            displayName: formData.displayName,
            firstName: formData.firstName,
            lastName: formData.lastName,
            position: formData.position,
            phone: formData.phone,
            role: formData.role,
            companyId: formData.role === 'MASTER' ? null : formData.companyId,
            branchId: formData.role === 'ADMIN' ? formData.branchId : null,
            managedBranchIds: formData.role === 'GM' ? formData.managedBranchIds : [],
            supplierId: formData.role === 'SUPPLIER' ? formData.supplierId : null,
          }),
        });

        const data = await res.json();
        if (res.ok) {
          showToast(`สร้างผู้ใช้ "${data.user.displayName}" สำเร็จ`, 'success');
          onSuccess();
          onClose();
        } else {
          showToast(data.error || 'เกิดข้อผิดพลาดในการสร้างผู้ใช้', 'error');
        }
      }
    } catch (err) {
      console.error('Submit user error:', err);
      showToast('เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์', 'error');
    } finally {
      setFormSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-fade-in">
      <div className="bg-white rounded-3xl shadow-2xl border border-gray-100 w-full max-w-lg overflow-hidden animate-scale-up">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/50">
          <div className="flex items-center gap-2.5">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center text-white"
              style={{ backgroundColor: theme.primary }}
            >
              {editingUser ? <Edit2 className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
            </div>
            <div>
              <h3 className="font-bold text-gray-900 text-sm">
                {editingUser ? `แก้ไขผู้ใช้งาน: ${editingUser.displayName}` : 'เพิ่มผู้ใช้งานใหม่'}
              </h3>
              <p className="text-[11px] text-gray-400">
                {editingUser ? 'แก้ไขข้อมูล สิทธิ์ และสังกัดของผู้ใช้' : 'กรอกข้อมูลเพื่อสร้างบัญชีผู้ใช้ใหม่ในระบบ'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Username & Password */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Username <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                disabled={!!editingUser}
                value={formData.username}
                onChange={e => setFormData(prev => ({ ...prev, username: e.target.value.toLowerCase().trim() }))}
                placeholder="เช่น user.ev7"
                className="w-full px-3.5 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:bg-white focus:border-emerald-600 disabled:opacity-60 disabled:cursor-not-allowed font-mono"
              />
              {editingUser && (
                <span className="text-[10px] text-gray-400 mt-0.5 block">Username ไม่สามารถเปลี่ยนได้</span>
              )}
            </div>

            {!editingUser && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-gray-700">
                    รหัสผ่านเริ่มต้น <span className="text-red-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, password: generateSecurePassword() }))}
                    className="text-[10px] text-emerald-600 hover:underline flex items-center gap-0.5 cursor-pointer"
                  >
                    <RefreshCw className="w-2.5 h-2.5" /> สุ่มรหัส
                  </button>
                </div>
                <div className="relative">
                  <input
                    type="text"
                    required
                    value={formData.password}
                    onChange={e => setFormData(prev => ({ ...prev, password: e.target.value }))}
                    className="w-full px-3.5 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:bg-white focus:border-emerald-600 font-mono"
                  />
                </div>
              </div>
            )}
          </div>

          {!editingUser && (
            <div className="p-3 rounded-xl bg-gray-50/80 border border-gray-100">
              <PasswordStrengthChecklist evaluation={passwordEvaluation} compact />
            </div>
          )}

          {/* Display Name */}
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              ชื่อที่แสดง (Display Name) <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={formData.displayName}
              onChange={e => setFormData(prev => ({ ...prev, displayName: e.target.value }))}
              placeholder="เช่น สมชาย ใจดี (พระราม 9)"
              className="w-full px-3.5 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:bg-white focus:border-emerald-600"
            />
          </div>

          {/* First & Last Name */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">ชื่อจริง</label>
              <input
                type="text"
                value={formData.firstName}
                onChange={e => setFormData(prev => ({ ...prev, firstName: e.target.value }))}
                placeholder="ชื่อจริง"
                className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">นามสกุล</label>
              <input
                type="text"
                value={formData.lastName}
                onChange={e => setFormData(prev => ({ ...prev, lastName: e.target.value }))}
                placeholder="นามสกุล"
                className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:bg-white"
              />
            </div>
          </div>

          {/* Position & Phone */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">ตำแหน่งงาน</label>
              <input
                type="text"
                value={formData.position}
                onChange={e => setFormData(prev => ({ ...prev, position: e.target.value }))}
                placeholder="เช่น ผู้จัดการสาขา, จนท.ขาย"
                className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">เบอร์โทรศัพท์</label>
              <input
                type="text"
                value={formData.phone}
                onChange={e => setFormData(prev => ({ ...prev, phone: e.target.value }))}
                placeholder="08X-XXX-XXXX"
                className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:bg-white"
              />
            </div>
          </div>

          {/* Role Selection */}
          <div className="pt-2 border-t border-gray-100">
            <label className="block text-xs font-bold text-gray-700 mb-2">
              บทบาทและสิทธิ์การใช้งาน (Role) <span className="text-red-500">*</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              {([
                { key: 'ADMIN', label: 'ADMIN', desc: 'แอดมินสาขา', icon: MapPin },
                { key: 'GM', label: 'GM', desc: 'ผู้จัดการทั่วไป / ระดับบริษัท', icon: Building2 },
                { key: 'SUPPLIER', label: 'SUPPLIER', desc: 'คู่ค้าบริการ', icon: Truck },
                { key: 'MASTER', label: 'MASTER', desc: 'ผู้ดูแลระบบสูงสุด', icon: Shield },
              ] as const).map(r => {
                const isSelected = formData.role === r.key;
                const Icon = r.icon;
                return (
                  <button
                    key={r.key}
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, role: r.key }))}
                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-50/60 border-emerald-500 ring-1 ring-emerald-500 text-emerald-950'
                        : 'bg-gray-50/50 border-gray-200 text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${isSelected ? 'text-emerald-600' : 'text-gray-400'}`} />
                    <div>
                      <p className="font-bold text-xs">{r.label}</p>
                      <p className="text-[10px] text-gray-400">{r.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Conditional: Company & Branch if GM or ADMIN */}
          {(formData.role === 'GM' || formData.role === 'ADMIN') && (
            <div className="space-y-3 p-3.5 rounded-xl bg-gray-50/70 border border-gray-200/70">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  สังกัดบริษัท <span className="text-red-500">*</span>
                </label>
                <CustomDropdown
                  value={formData.companyId}
                  onChange={(newCompId) => {
                    const comp = companies.find(c => c.id === newCompId);
                    setFormData(prev => ({
                      ...prev,
                      companyId: newCompId,
                      branchId: comp?.branches[0]?.id || '',
                      managedBranchIds: prev.managedBranchIds.filter((bid) =>
                        (comp?.branches || []).some((b) => b.id === bid)
                      ),
                    }));
                  }}
                  options={companyOptions}
                  icon={Building2}
                  dropdownWidth="w-full"
                  placeholder="เลือกบริษัท"
                  buttonClassName="bg-white"
                />
              </div>

              {formData.role === 'GM' && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold text-gray-700">
                      สาขาที่ดูแลรับผิดชอบ (เลือกได้หลายสาขา)
                    </label>
                    {formData.managedBranchIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setFormData(prev => ({ ...prev, managedBranchIds: [] }))}
                        className="text-[10px] font-semibold text-blue-600 hover:underline cursor-pointer"
                      >
                        ล้างทั้งหมด (ดูทั้งบริษัท)
                      </button>
                    )}
                  </div>
                  {modalBranches.length === 0 ? (
                    <span className="text-[10px] text-amber-600 block">
                      บริษัทนี้ยังไม่มีข้อมูลสาขา
                    </span>
                  ) : (
                    <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-0.5">
                      {modalBranches.map((b) => {
                        const checked = formData.managedBranchIds.includes(b.id);
                        return (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() =>
                              setFormData(prev => ({
                                ...prev,
                                managedBranchIds: checked
                                  ? prev.managedBranchIds.filter((id) => id !== b.id)
                                  : [...prev.managedBranchIds, b.id],
                              }))
                            }
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-left text-[11px] transition-all cursor-pointer ${
                              checked
                                ? 'bg-blue-50 border-blue-400 text-blue-900 font-semibold'
                                : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                            }`}
                          >
                            <span
                              className={`w-3.5 h-3.5 rounded flex items-center justify-center text-[9px] shrink-0 border ${
                                checked
                                  ? 'bg-blue-600 border-blue-600 text-white'
                                  : 'bg-white border-gray-300'
                              }`}
                            >
                              {checked ? '✓' : ''}
                            </span>
                            <span className="font-mono font-bold shrink-0">{b.code}</span>
                            <span className="truncate text-[10px] opacity-80">{b.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <p className="text-[10px] text-gray-400 mt-1.5">
                    {formData.managedBranchIds.length === 0
                      ? 'หากไม่เลือกสาขา จะดูแลและเห็นข้อมูลทุกสาขาในบริษัทนี้'
                      : `เลือกแล้ว ${formData.managedBranchIds.length} สาขา — เห็นและจัดการเฉพาะสาขาที่เลือก`}
                  </p>
                </div>
              )}

              {formData.role === 'ADMIN' && (
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    สังกัดสาขา <span className="text-red-500">*</span>
                  </label>
                  <CustomDropdown
                    value={formData.branchId}
                    onChange={(branchId) => setFormData(prev => ({ ...prev, branchId }))}
                    options={branchOptions}
                    icon={MapPin}
                    dropdownWidth="w-full"
                    placeholder="เลือกสาขา"
                    buttonClassName="bg-white"
                    disabled={modalBranches.length === 0}
                  />
                  {modalBranches.length === 0 && (
                    <span className="text-[10px] text-amber-600 mt-1 block">
                      บริษัทนี้ยังไม่มีข้อมูลสาขา
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Conditional: Supplier if SUPPLIER */}
          {formData.role === 'SUPPLIER' && (
            <div className="p-3.5 rounded-xl bg-amber-50/50 border border-amber-200/70">
              <label className="block text-xs font-bold text-amber-900 mb-1">
                สังกัดคู่ค้า Supplier <span className="text-red-500">*</span>
              </label>
              <CustomDropdown
                value={formData.supplierId}
                onChange={(supplierId) => setFormData(prev => ({ ...prev, supplierId }))}
                options={supplierOptions}
                icon={Truck}
                dropdownWidth="w-full"
                placeholder="เลือก Supplier"
                buttonClassName="bg-white border-amber-200"
              />
            </div>
          )}

          {/* Modal Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={formSubmitting || (!editingUser && !passwordEvaluation.valid)}
              className="flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-bold text-white shadow-sm hover:shadow transition-all cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: theme.primary }}
            >
              {formSubmitting && <RotateCw className="w-3.5 h-3.5 animate-spin" />}
              <span>{editingUser ? 'บันทึกการแก้ไข' : 'สร้างผู้ใช้งาน'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function UserFormModal(props: UserFormModalProps) {
  if (!props.isOpen && !props.editingUser) return null;
  return (
    <UserFormModalBody
      key={props.editingUser?.id || 'create-new-user'}
      editingUser={props.editingUser}
      companies={props.companies}
      suppliers={props.suppliers}
      onClose={props.onClose}
      onSuccess={props.onSuccess}
      showToast={props.showToast}
    />
  );
}

export default UserFormModal;
