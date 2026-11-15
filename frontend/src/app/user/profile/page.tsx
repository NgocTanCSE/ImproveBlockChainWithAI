"use client";

import { useState } from "react";
import {
  User,
  Mail,
  Shield,
  Wallet,
  Copy,
  Check,
  Bell,
  Globe,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { demoUser } from "@/lib/demo";
import { formatAddress } from "@/lib/utils";
import { useToast } from "@/lib/toast-context";

export default function UserProfile() {
  const user = demoUser();
  const [copied, setCopied] = useState(false);
  const [fullName, setFullName] = useState("Demo Operator");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [notifications, setNotifications] = useState({
    email: true,
    push: false,
    sms: false,
  });
  const { notify } = useToast();

  const copyAddress = () => {
    navigator.clipboard.writeText(user.wallet_address);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-text-primary">Hồ Sơ Cá Nhân</h1>
        <p className="text-text-muted mt-1">Trạng thái demo — không có đăng nhập</p>
      </div>

      {}
      <Card className="bg-[#0f0f16] border-border-weak">
        <CardContent className="p-6">
          <div className="flex items-start gap-6">
            <div className="flex h-20 w-20 items-center justify-center rounded-none bg-bg-elevated  ">
              <User className="h-10 w-10 text-text-primary" />
            </div>
            <div className="flex-1">
              <h2 className="text-xl font-bold text-text-primary">{user.username}</h2>
              <p className="text-text-muted mt-1">demo@example.local</p>
              <div className="flex items-center gap-2 mt-3">
                <Badge variant="outline" className="border-border-weak text-text-secondary">
                  Demo
                </Badge>
                <Badge variant="outline" className="border-border-weak text-text-muted">
                  Active
                </Badge>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {}
      <Card className="bg-[#0f0f16] border-border-weak">
        <CardHeader>
          <CardTitle className="text-text-primary flex items-center gap-2">
            <Wallet className="h-5 w-5 text-text-secondary" />
            Địa Chỉ Ví
          </CardTitle>
          <CardDescription className="text-text-muted">
            Địa chỉ ví blockchain của tài khoản demo
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-3 p-4 rounded-none bg-bg-elevated border border-border-weak">
            <p className="flex-1 font-mono text-sm text-text-secondary break-all">
              {formatAddress(user.wallet_address)}
            </p>
            <Button
              variant="ghost"
              size="icon"
              onClick={copyAddress}
              className="text-text-muted hover:text-text-secondary shrink-0"
            >
              {copied ? <Check className="h-4 w-4 text-text-secondary" /> : <Copy className="h-4 w-4" />}
            </Button>
          </div>
        </CardContent>
      </Card>

      {}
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
                value={fullName}
                disabled
                className="bg-bg-elevated border-border-weak text-text-secondary"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-text-muted">Email</Label>
              <Input
                value="demo@example.local"
                disabled
                className="bg-bg-elevated border-border-weak text-text-secondary"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {}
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
          <Button onClick={() => notify("Ứng dụng demo, không lưu", "info")} className="mt-2">Lưu Cài Đặt</Button>
          </CardContent>
      </Card>

      {}
      <Card className="bg-[#0f0f16] border-border-weak">
        <CardHeader>
          <CardTitle className="text-text-primary flex items-center gap-2">
            <Shield className="h-5 w-5 text-text-muted" />
            Bảo Mật
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between p-4 rounded-none bg-bg-elevated border border-border-weak">
            <div className="flex items-center gap-3">
              <Shield className="h-5 w-5 text-text-secondary" />
              <div>
                <p className="text-sm font-medium text-text-primary">Phiên đăng nhập</p>
                <p className="text-xs text-text-primary">Một phiên duy nhất, không cần xác thực</p>
              </div>
            </div>
            <span className="text-xs text-text-muted">Active now</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
