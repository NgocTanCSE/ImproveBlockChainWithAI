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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { demoUser } from "@/lib/demo";
import { formatAddress } from "@/lib/utils";
import { useToast } from "@/lib/toast-context";
import { Zone, ZoneBody, ZoneGrid, ZoneCell } from "@/components/ui/zone";

const notificationOptions = [
  { key: "email" as const, label: "Email", desc: "Alert digest to registered address", icon: Mail },
  { key: "push" as const, label: "Push", desc: "Browser push notifications", icon: Bell },
  { key: "sms" as const, label: "SMS", desc: "Critical alerts by text message", icon: Globe },
];

export default function UserProfile() {
  const user = demoUser();
  const [copied, setCopied] = useState(false);
  const [fullName] = useState("Demo Operator");
  const [phone, setPhone] = useState("");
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

  const activeChannels = Object.values(notifications).filter(Boolean).length;

  return (
    <div className="flex flex-col gap-[var(--zone-gap)]">
      <Zone label="PROFILE" meta={<Badge variant="outline">Demo</Badge>}>
        <ZoneBody className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-phosphor">Operator Profile</h1>
            <p className="mt-1 font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ghost">
              Demo identity // no authentication required
            </p>
          </div>
          <Button size="sm" onClick={() => notify("Demo build — settings are not persisted", "info")}>
            Save Settings
          </Button>
        </ZoneBody>
      </Zone>

      <Zone label="Identity">
        <ZoneBody className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center border border-frame bg-deck">
            <User className="h-7 w-7 text-dim" strokeWidth={1.5} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-phosphor">{user.username}</h2>
              <Badge variant="outline">Demo</Badge>
              <Badge variant="live">Active</Badge>
            </div>
            <p className="mt-1 font-mono text-[0.65rem] text-ghost">demo@example.local</p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="flex-1 truncate border border-frame bg-deck px-2.5 py-1.5 font-mono text-[0.65rem] text-dim">
                {formatAddress(user.wallet_address)}
              </span>
              <Button variant="ghost" size="sm" onClick={copyAddress}>
                {copied ? <Check className="h-3.5 w-3.5 text-hazard" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
        </ZoneBody>
      </Zone>

      <ZoneGrid cols={2} className="grid-cols-1 sm:grid-cols-2">
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
            Wallet
          </span>
          <div className="mt-1.5 flex items-center gap-1.5 font-mono text-[0.7rem] text-phosphor">
            <Wallet className="h-3.5 w-3.5 text-ghost" />
            {formatAddress(user.wallet_address)}
          </div>
        </ZoneCell>
        <ZoneCell className="p-2.5">
          <span className="font-mono text-[0.575rem] uppercase tracking-[0.08em] text-ghost">
            Notification channels
          </span>
          <div className="mt-1.5 flex items-center gap-1.5 font-mono text-[0.7rem] text-phosphor">
            <Bell className="h-3.5 w-3.5 text-ghost" />
            {activeChannels} / 3 armed
          </div>
        </ZoneCell>
      </ZoneGrid>

      <div className="grid grid-cols-1 gap-[var(--zone-gap)] lg:grid-cols-2">
        <Zone label="Account">
          <ZoneBody className="flex flex-col gap-3">
            <div className="space-y-1.5">
              <Label className="font-mono text-[0.6rem] uppercase tracking-[0.06em] text-ghost">
                Display name
              </Label>
              <Input value={fullName} disabled />
            </div>
            <div className="space-y-1.5">
              <Label className="font-mono text-[0.6rem] uppercase tracking-[0.06em] text-ghost">
                Email
              </Label>
              <Input value="demo@example.local" disabled />
            </div>
            <div className="space-y-1.5">
              <Label className="font-mono text-[0.6rem] uppercase tracking-[0.06em] text-ghost">
                Phone
              </Label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+84 ..."
              />
            </div>
          </ZoneBody>
        </Zone>

        <Zone label="Notifications" meta={<Badge variant="outline">{activeChannels}/3</Badge>}>
          <ZoneBody className="flex flex-col">
            {notificationOptions.map((item) => {
              const armed = notifications[item.key];
              return (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-3 border-b border-hair py-2.5 last:border-b-0"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <item.icon className="h-4 w-4 shrink-0 text-ghost" strokeWidth={1.75} />
                    <div className="min-w-0">
                      <p className="font-mono text-[0.65rem] uppercase tracking-[0.05em] text-phosphor">
                        {item.label}
                      </p>
                      <p className="truncate font-mono text-[0.6rem] text-ghost">{item.desc}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-pressed={armed}
                    onClick={() =>
                      setNotifications((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                    }
                    className={`relative inline-flex h-5 w-10 shrink-0 items-center border transition-colors ${
                      armed ? "border-hazard-hair bg-hazard-glass" : "border-frame bg-deck"
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transition-transform ${
                        armed ? "translate-x-[1.35rem] bg-hazard" : "translate-x-0.5 bg-ghost"
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </ZoneBody>
        </Zone>
      </div>

      <Zone label="Security">
        <ZoneBody className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Shield className="h-4 w-4 text-hazard" strokeWidth={1.75} />
            <div>
              <p className="font-mono text-[0.65rem] uppercase tracking-[0.05em] text-phosphor">
                Session
              </p>
              <p className="font-mono text-[0.6rem] text-ghost">
                Single demo session // no credential store
              </p>
            </div>
          </div>
          <Badge variant="live">Active now</Badge>
        </ZoneBody>
      </Zone>
    </div>
  );
}