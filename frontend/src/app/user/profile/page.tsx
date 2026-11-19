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
        <h1 className="text-2xl font-bold text-phosphor">Hồ Sơ Cá Nhân</h1>
        <p className="text-ghost mt-1">Trạng thái demo — không có đăng nhập</p>
      </div>

      {}
      <Card className="bg-panel border-hair">
        <CardContent className="p-6">
          <div className="flex items-start gap-6">
            <div className="flex h-20 w-20 items-center justify-center rounded-none bg-elev  ">
              <User className="h-10 w-10 text-phosphor" />
            </div>
            <div className="flex-1">
              <h2 className="text-xl font-bold text-phosphor">{user.username}</h2>
              <p className="text-ghost mt-1">demo@example.local</p>
              <div className="flex items-center gap-2 mt-3">
                <Badge variant="outline" className="border-hair text-dim">
                  Demo
                </Badge>
                <Badge variant="outline" className="border-hair text-ghost">
                  Active
                </Badge>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {}
      <Card className="bg-panel border-hair">
        <CardHeader>
          <CardTitle className="text-phosphor flex items-center gap-2">
            <Wallet className="h-5 w-5 text-dim" />
            Địa Chỉ Ví
          </CardTitle>
          <CardDescription className="text-ghost">
            Địa chỉ ví blockchain của tài khoản demo
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-3 p-4 rounded-none bg-elev border border-hair">
            <p className="flex-1 font-mono text-sm text-dim break-all">
              {formatAddress(user.wallet_address)}
            </p>
            <Button
              variant="ghost"
              size="icon"
              onClick={copyAddress}
              className="text-ghost hover:text-dim shrink-0"
            >
              {copied ? <Check className="h-4 w-4 text-dim" /> : <Copy className="h-4 w-4" />}
            </Button>
          </div>
        </CardContent>
      </Card>

      {}
      <Card className="bg-panel border-hair">
        <CardHeader>
          <CardTitle className="text-phosphor flex items-center gap-2">
            <Mail className="h-5 w-5 text-ghost" />
            Thông Tin Tài Khoản
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="text-ghost">Tên Đăng Nhập</Label>
              <Input
                value={fullName}
                disabled
                className="bg-elev border-hair text-dim"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-ghost">Email</Label>
              <Input
                value="demo@example.local"
                disabled
                className="bg-elev border-hair text-dim"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {}
      <Card className="bg-panel border-hair">
        <CardHeader>
          <CardTitle className="text-phosphor flex items-center gap-2">
            <Bell className="h-5 w-5 text-ghost" />
            Cài Đặt Thông Báo
          </CardTitle>
          <CardDescription className="text-ghost">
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
              className="flex items-center justify-between p-4 rounded-none bg-elev border border-hair"
            >
              <div className="flex items-center gap-3">
                <item.icon className="h-5 w-5 text-ghost" />
                <div>
                  <p className="text-sm font-medium text-phosphor">{item.label}</p>
                  <p className="text-xs text-phosphor">{item.desc}</p>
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
                  notifications[item.key] ? "bg-hazard-glass" : "bg-elev"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-none bg-canvas transition-transform ${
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
      <Card className="bg-panel border-hair">
        <CardHeader>
          <CardTitle className="text-phosphor flex items-center gap-2">
            <Shield className="h-5 w-5 text-ghost" />
            Bảo Mật
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between p-4 rounded-none bg-elev border border-hair">
            <div className="flex items-center gap-3">
              <Shield className="h-5 w-5 text-dim" />
              <div>
                <p className="text-sm font-medium text-phosphor">Phiên đăng nhập</p>
                <p className="text-xs text-phosphor">Một phiên duy nhất, không cần xác thực</p>
              </div>
            </div>
            <span className="text-xs text-ghost">Active now</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
