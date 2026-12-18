'use client';
import { useAuthStore } from '@/store/auth';
import { User, Building2, Shield, Bell } from 'lucide-react';

export default function SettingsPage() {
  const user = useAuthStore(s => s.user);

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Settings</h1>
        <p className="text-slate-500 text-sm mt-0.5">Manage your account and property configuration</p>
      </div>

      <div className="bg-white rounded-xl border border-slate-100 shadow-sm p-5">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-8 h-8 rounded-lg bg-brand-50 flex items-center justify-center">
            <User className="w-4 h-4 text-brand-600" />
          </div>
          <h2 className="font-semibold text-slate-800">Profile</h2>
        </div>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">First Name</label>
              <input defaultValue={user?.firstName} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Last Name</label>
              <input defaultValue={user?.lastName} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Email</label>
            <input defaultValue={user?.email} disabled className="w-full px-3 py-2 text-sm border border-slate-100 rounded-lg bg-slate-50 text-slate-400 cursor-not-allowed" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Role</label>
            <div className="px-3 py-2 text-sm border border-slate-100 rounded-lg bg-slate-50 text-slate-500">{user?.role?.replace(/_/g, ' ')}</div>
          </div>
          <button className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium rounded-lg transition">
            Save Changes
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-100 shadow-sm p-5">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center">
            <Building2 className="w-4 h-4 text-blue-600" />
          </div>
          <h2 className="font-semibold text-slate-800">Property Settings</h2>
        </div>
        <p className="text-sm text-slate-500 mb-4">Configure property-level defaults for housekeeping and operations.</p>
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Default Check-in Time</label>
            <input type="time" defaultValue="15:00" className="px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Default Check-out Time</label>
            <input type="time" defaultValue="11:00" className="px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500" />
          </div>
          <button className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium rounded-lg transition">
            Save Property Settings
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-100 shadow-sm p-5">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-8 h-8 rounded-lg bg-green-50 flex items-center justify-center">
            <Shield className="w-4 h-4 text-green-600" />
          </div>
          <h2 className="font-semibold text-slate-800">Security</h2>
        </div>
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Current Password</label>
            <input type="password" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500" placeholder="••••••••" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">New Password</label>
            <input type="password" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500" placeholder="Min 8 characters" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Confirm New Password</label>
            <input type="password" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500" placeholder="••••••••" />
          </div>
          <button className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white text-sm font-medium rounded-lg transition">
            Change Password
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-100 shadow-sm p-5">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-8 h-8 rounded-lg bg-purple-50 flex items-center justify-center">
            <Bell className="w-4 h-4 text-purple-600" />
          </div>
          <h2 className="font-semibold text-slate-800">Notifications</h2>
        </div>
        <div className="space-y-3">
          {[
            { label: 'Urgent task alerts', defaultChecked: true },
            { label: 'Task assignment notifications', defaultChecked: true },
            { label: 'Maintenance report updates', defaultChecked: true },
            { label: 'Daily operations summary', defaultChecked: false },
          ].map(({ label, defaultChecked }) => (
            <label key={label} className="flex items-center justify-between cursor-pointer">
              <span className="text-sm text-slate-700">{label}</span>
              <div className="relative">
                <input type="checkbox" defaultChecked={defaultChecked} className="sr-only peer" />
                <div className="w-9 h-5 bg-slate-200 rounded-full peer peer-checked:bg-brand-600 transition" />
                <div className="absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition peer-checked:translate-x-4" />
              </div>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
