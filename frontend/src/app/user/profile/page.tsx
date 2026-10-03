"use client";

import { useState, useEffect } from "react";
import {
  User,
  Mail,
  Shield,
  Wallet,
  Copy,
  Check,
  Bell,
  Lock,
  Globe,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth-context";
import { authFetch } from "@/lib/auth-fetch";
import { formatAddress } from "@/lib/utils";
import { useToast } from "@/lib/toast-context";

interface ProfileData {
  details?: { full_name?: string; phone?: string; address?: string };
  preferences?: { email?: boolean; push?: boolean; sms?: boolean };
}

export default function UserProfile() {
  const { user } = useAuth();
  const [copied, setCopied] = useState(false);
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notifications, setNotifications] = useState({
    email: true,
    push: false,
    sms: false,
  });
  const { notify } = useToast();
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  const copyAddress = () => {
    if (user?.wallet_address) {
      navigator.clipboard.writeText(user.wallet_address);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  // Load full profile (details & preferences) on mount
  useEffect(() => {
    authFetch('/auth/profile/full')
      .then(res => {
        if (!res.ok) throw new Error('Failed to load profile');
        return res.json();
      })
      .then(data => {
          setProfile(data);
          setFullName(data.details?.full_name ?? '');
          setPhone(data.details?.phone ?? '');
          setAddress(data.details?.address ?? '');
        if (data.preferences) {
          setNotifications({
            email: data.preferences.notif_email ?? true,
            push: data.preferences.notif_push ?? false,
            sms: data.preferences.notif_sms ?? false,
          });
        }
      })
      .catch(err => {
        console.error(err);
      });
   }, []);

   // Save profile details
   const saveDetails = async () => {
     try {
        const res = await authFetch('/auth/profile/details', {
         method: 'PATCH',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ full_name: fullName, phone, address })
       });
       if (!res.ok) throw new Error('Failed to save details');
        const updated = await res.json();
         setProfile((prev) => ({ ...prev, details: updated }));
        notify('Details saved', 'success');
      } catch (err) {
        console.error(err);
        notify('Error saving details', 'error');
     }
   };

   // Save preferences
   const savePreferences = async () => {
     try {
        const res = await authFetch('/auth/profile/preferences', {
         method: 'PATCH',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({
           notif_email: notifications.email,
           notif_push: notifications.push,
           notif_sms: notifications.sms
         })
       });
       if (!res.ok) throw new Error('Failed to save preferences');
        const updated = await res.json();
         setProfile((prev) => ({ ...prev, preferences: updated }));
        notify('Preferences saved', 'success');
      } catch (err) {
        console.error(err);
        notify('Error saving preferences', 'error');
     }
   };

   const handleChangePassword = async () => {
     if (!newPassword || !confirmPassword) {
       notify('Please fill in all fields', 'error');
       return;
     }
     if (newPassword !== confirmPassword) {
       notify('New passwords do not match', 'error');
       return;
     }
     if (newPassword.length < 8) {
       notify('Password must be at least 8 characters', 'error');
       return;
     }
     setIsChangingPassword(true);
     try {
       const res = await authFetch('/auth/change-password', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ current_password: currentPassword, new_password: newPassword })
       });
       if (!res.ok) {
         const data = await res.json().catch(() => ({}));
         throw new Error(data.error || 'Failed to change password');
       }
       notify('Password changed successfully', 'success');
       setShowPasswordForm(false);
       setCurrentPassword('');
       setNewPassword('');
       setConfirmPassword('');
     } catch (err) {
       notify(err instanceof Error ? err.message : 'Error changing password', 'error');
     } finally {
       setIsChangingPassword(false);
     }
   };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-text-primary">Hồ Sơ Cá Nhân</h1>
        <p className="text-text-muted mt-1">Quản lý thông tin tài khoản</p>
      </div>

      {/* Profile Card */}
      <Card className="bg-[#0f0f16] border-border-weak">
        <CardContent className="p-6">
          <div className="flex items-start gap-6">
            <div className="flex h-20 w-20 items-center justify-center rounded-none bg-bg-elevated  ">
              <User className="h-10 w-10 text-text-primary" />
            </div>
            <div className="flex-1">
              <h2 className="text-xl font-bold text-text-primary">{user?.username || "User"}</h2>
              <p className="text-text-muted mt-1">{user?.email || "N/A"}</p>
              <div className="flex items-center gap-2 mt-3">
                <Badge variant="outline" className="border-border-weak text-text-secondary">
                  {user?.role === "admin" ? "Admin" : user?.role === "analyst" ? "Analyst" : "User"}
                </Badge>
                <Badge variant="outline" className="border-border-weak text-text-muted">
                  Active
                </Badge>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Wallet Address */}
      <Card className="bg-[#0f0f16] border-border-weak">
        <CardHeader>
          <CardTitle className="text-text-primary flex items-center gap-2">
            <Wallet className="h-5 w-5 text-text-secondary" />
            Địa Chỉ Ví
          </CardTitle>
          <CardDescription className="text-text-muted">
            Địa chỉ ví blockchain được liên kết với tài khoản
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-3 p-4 rounded-none bg-bg-elevated border border-border-weak">
            <p className="flex-1 font-mono text-sm text-text-secondary break-all">
              {user?.wallet_address || "Chưa liên kết"}
            </p>
            {user?.wallet_address && (
              <Button
                variant="ghost"
                size="icon"
                onClick={copyAddress}
                className="text-text-muted hover:text-text-secondary shrink-0"
              >
                {copied ? <Check className="h-4 w-4 text-text-secondary" /> : <Copy className="h-4 w-4" />}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Account Info */}
      <Card className="bg-[#0f0f16] border-border-weak">
        <CardHeader>
          <CardTitle className="text-text-primary flex items-center gap-2">
            <Mail className="h-5 w-5 text-text-muted" />
            Thông Tin Tài Khoản
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="text-text-muted">Tên Đăng Nhập</Label>
              <Input
                value={user?.username || ""}
                disabled
                className="bg-bg-elevated border-border-weak text-text-secondary"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-text-muted">Email</Label>
              <Input
                value={user?.email || ""}
                disabled
                className="bg-bg-elevated border-border-weak text-text-secondary"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Notification Settings */}
      <Card className="bg-[#0f0f16] border-border-weak">
        <CardHeader>
          <CardTitle className="text-text-primary flex items-center gap-2">
            <Bell className="h-5 w-5 text-text-muted" />
            Cài Đặt Thông Báo
          </CardTitle>
          <CardDescription className="text-text-muted">
            Chọn cách nhận thông báo từ hệ thống
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {[
            { key: "email" as const, label: "Email", desc: "Nhận cảnh báo qua email", icon: Mail },
            { key: "push" as const, label: "Push Notification", desc: "Thông báo trên trình duyệt", icon: Bell },
            { key: "sms" as const, label: "SMS", desc: "Nhận tin nhắn SMS", icon: Globe },
          ].map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between p-4 rounded-none bg-bg-elevated border border-border-weak"
            >
              <div className="flex items-center gap-3">
                <item.icon className="h-5 w-5 text-text-muted" />
                <div>
                  <p className="text-sm font-medium text-text-primary">{item.label}</p>
                  <p className="text-xs text-text-primary">{item.desc}</p>
                </div>
              </div>
              <button
                onClick={() =>
                  setNotifications((prev) => ({
                    ...prev,
                    [item.key]: !prev[item.key],
                  }))
                }
                className={`relative inline-flex h-6 w-11 items-center rounded-none transition-colors ${
                  notifications[item.key] ? "bg-accent-green" : "bg-bg-elevated"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-none bg-bg-primary transition-transform ${
                    notifications[item.key] ? "translate-x-6" : "translate-x-1"
                  }`}
                />
                </button>
              </div>
            ))}
          <Button onClick={savePreferences} className="mt-2">Lưu Cài Đặt</Button>
          </CardContent>
      </Card>

      {/* Security */}
      <Card className="bg-[#0f0f16] border-border-weak">
        <CardHeader>
          <CardTitle className="text-text-primary flex items-center gap-2">
            <Lock className="h-5 w-5 text-text-muted" />
            Bảo Mật
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between p-4 rounded-none bg-bg-elevated border border-border-weak">
            <div className="flex items-center gap-3">
              <Shield className="h-5 w-5 text-text-secondary" />
              <div>
                <p className="text-sm font-medium text-text-primary">Đăng Nhập Cuối</p>
                <p className="text-xs text-text-primary">Phiên đăng nhập hiện tại</p>
              </div>
            </div>
            <span className="text-xs text-text-muted">Active now</span>
          </div>
          <Button variant="outline" onClick={() => setShowPasswordForm(!showPasswordForm)} className="border-border-weak text-text-secondary hover:bg-bg-elevated">
            Đổi Mật Khẩu
          </Button>
          {showPasswordForm && (
            <div className="space-y-3 p-4 rounded-none bg-bg-elevated border border-border-weak">
              <div className="space-y-2">
                <Label className="text-text-muted">Mật khẩu hiện tại</Label>
                <Input type="password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} className="bg-bg-elevated border-border-weak text-text-primary" />
              </div>
              <div className="space-y-2">
                <Label className="text-text-muted">Mật khẩu mới</Label>
                <Input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} className="bg-bg-elevated border-border-weak text-text-primary" />
              </div>
              <div className="space-y-2">
                <Label className="text-text-muted">Xác nhận mật khẩu mới</Label>
                <Input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} className="bg-bg-elevated border-border-weak text-text-primary" />
              </div>
              <Button onClick={handleChangePassword} disabled={isChangingPassword} className="bg-accent-green hover:bg-bg-elevated text-text-primary">
                {isChangingPassword ? 'Đang xử lý...' : 'Xác nhận đổi'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
