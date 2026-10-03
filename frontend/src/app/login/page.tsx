"use client";

import { useState, FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Shield, Loader2, Eye, EyeOff } from "lucide-react";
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

      if (userData.role === "admin" || userData.role === "system_admin") {
        router.push("/reporting/dashboard");
      } else {
        router.push("/user/dashboard");
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Đăng nhập thất bại";
      setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg-primary flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-none bg-bg-elevated  ">
              <Shield className="h-7 w-7 text-text-primary" />
            </div>
          </div>
          <h1 className="text-2xl font-bold text-text-primary">Blockchain AI Sentinel</h1>
          <p className="text-text-muted mt-2">Đăng nhập vào hệ thống giám sát</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {error && (
            <div className="p-3 rounded-none bg-red-500/10 border border-red-500/15 text-accent-red text-sm">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="username" className="block text-sm font-medium text-text-secondary mb-2">
              Tên đăng nhập
            </label>
            <input
              id="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Nhập tên đăng nhập"
              disabled={isLoading}
              className="w-full px-4 py-3 rounded-none bg-bg-elevated border border-border-weak text-text-primary placeholder-slate-500 focus:outline-none focus:border-border-weak focus:ring-1 focus:ring-teal-500/15 transition-colors disabled:opacity-50"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-text-secondary mb-2">
              Mật khẩu
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu"
                disabled={isLoading}
                className="w-full px-4 py-3 pr-12 rounded-none bg-bg-elevated border border-border-weak text-text-primary placeholder-slate-500 focus:outline-none focus:border-border-weak focus:ring-1 focus:ring-teal-500/15 transition-colors disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-text-primary hover:text-text-secondary"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-3 rounded-none bg-accent-green hover:bg-bg-elevated text-text-primary font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 " />
                Đang đăng nhập...
              </>
            ) : (
              "Đăng nhập"
            )}
          </button>
        </form>

        <p className="text-center text-text-primary text-sm mt-6">
          Chưa có tài khoản?{" "}
          <Link href="/register" className="text-text-secondary hover:text-text-secondary">
            Đăng ký
          </Link>
        </p>
      </div>
    </div>
  );
}
