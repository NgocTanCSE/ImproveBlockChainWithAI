"use client";

import { useState, FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Shield, Loader2, Eye, EyeOff } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { loginUser } from "@/lib/api-auth";
import { useAuth } from "@/lib/auth-context";

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");

    if (!username.trim() || !password.trim()) {
      setError("Vui lòng nhập đầy đủ thông tin");
      return;
    }

    setIsLoading(true);
    try {
      const data = await loginUser({ username: username.trim(), password });
      const token = data.access_token;

      const meRes = await fetch("/api/auth/me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!meRes.ok) throw new Error("Không thể lấy thông tin người dùng");
      const userData = await meRes.json();

      login(token, {
        id: userData.id,
        username: userData.username,
        email: userData.email,
        role: userData.role,
        wallet_address: userData.wallet_address || "",
      });

      router.push(userData.role === "admin" || userData.role === "system_admin" ? "/reporting/dashboard" : "/user/dashboard");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Đăng nhập thất bại");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-bg-primary flex items-center justify-center px-4">
      <Card className="w-full max-w-md bg-bg-panel border-border-weak">
        <CardHeader className="text-center">
          <div className="flex justify-center mb-2">
            <div className="flex h-12 w-12 items-center justify-center bg-bg-elevated">
              <Shield className="h-6 w-6 text-text-primary" />
            </div>
          </div>
          <CardTitle className="text-text-primary">Blockchain AI Sentinel</CardTitle>
          <CardDescription>Đăng nhập vào hệ thống giám sát</CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-5">
            {error && (
              <div className="p-3 bg-accent-red/10 border border-accent-red/30 text-accent-red text-sm">
                {error}
              </div>
            )}

            <div>
              <label htmlFor="username" className="block text-xs uppercase text-text-secondary mb-2">
                Tên đăng nhập
              </label>
              <Input
                id="username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Nhập tên đăng nhập"
                disabled={isLoading}
                className="bg-bg-elevated border-border-weak text-text-primary placeholder:text-text-muted focus:border-accent-green focus:ring-1 focus:ring-accent-green/20"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-xs uppercase text-text-secondary mb-2">
                Mật khẩu
              </label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu"
                  disabled={isLoading}
                  className="bg-bg-elevated border-border-weak text-text-primary placeholder:text-text-muted focus:border-accent-green focus:ring-1 focus:ring-accent-green/20 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary hover:text-accent-green"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              disabled={isLoading}
              className="w-full bg-accent-green hover:bg-accent-green/80 text-bg-primary font-black uppercase tracking-wider"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Đang đăng nhập...
                </>
              ) : (
                "Đăng nhập"
              )}
            </Button>
          </form>

          <p className="text-center text-sm text-text-secondary mt-6">
            Chưa có tài khoản?{" "}
            <Link href="/register" className="text-accent-green hover:text-accent-red">
              Đăng ký
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
