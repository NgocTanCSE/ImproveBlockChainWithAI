"use client";

import { useState, FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Shield, Loader2, Eye, EyeOff } from "lucide-react";
import { registerUser } from "@/lib/api-auth";

export default function RegisterPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [walletAddress, setWalletAddress] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");

    if (!username.trim() || !email.trim() || !password.trim()) {
      setError("Vui lòng nhập đầy đủ thông tin bắt buộc");
      return;
    }

    if (password !== confirmPassword) {
      setError("Mật khẩu xác nhận không khớp");
      return;
    }

    if (password.length < 6) {
      setError("Mật khẩu phải có ít nhất 6 ký tự");
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      setError("Email không hợp lệ");
      return;
    }

    setIsLoading(true);
    try {
      await registerUser({
        username: username.trim(),
        email: email.trim(),
        password,
        wallet_address: walletAddress.trim() || undefined,
      });
      router.push("/login");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Đăng ký thất bại";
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
          <h1 className="text-2xl font-bold text-text-primary">Tạo Tài Khoản</h1>
          <p className="text-text-muted mt-2">Đăng ký tài khoản Blockchain AI Sentinel</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {error && (
            <div className="p-3 rounded-none bg-red-500/10 border border-red-500/15 text-accent-red text-sm">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="username" className="block text-sm font-medium text-text-secondary mb-2">
              Tên đăng nhập *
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
            <label htmlFor="email" className="block text-sm font-medium text-text-secondary mb-2">
              Email *
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Nhập email"
              disabled={isLoading}
              className="w-full px-4 py-3 rounded-none bg-bg-elevated border border-border-weak text-text-primary placeholder-slate-500 focus:outline-none focus:border-border-weak focus:ring-1 focus:ring-teal-500/15 transition-colors disabled:opacity-50"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-text-secondary mb-2">
              Mật khẩu *
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Tối thiểu 6 ký tự"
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

          <div>
            <label htmlFor="confirmPassword" className="block text-sm font-medium text-text-secondary mb-2">
              Xác nhận mật khẩu *
            </label>
            <input
              id="confirmPassword"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu"
              disabled={isLoading}
              className="w-full px-4 py-3 rounded-none bg-bg-elevated border border-border-weak text-text-primary placeholder-slate-500 focus:outline-none focus:border-border-weak focus:ring-1 focus:ring-teal-500/15 transition-colors disabled:opacity-50"
            />
          </div>

          <div>
            <label htmlFor="walletAddress" className="block text-sm font-medium text-text-secondary mb-2">
              Địa chỉ ví (tùy chọn)
            </label>
            <input
              id="walletAddress"
              type="text"
              value={walletAddress}
              onChange={(e) => setWalletAddress(e.target.value)}
              placeholder="0x..."
              disabled={isLoading}
              className="w-full px-4 py-3 rounded-none bg-bg-elevated border border-border-weak text-text-primary placeholder-slate-500 focus:outline-none focus:border-border-weak focus:ring-1 focus:ring-teal-500/15 transition-colors disabled:opacity-50 font-mono text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-3 rounded-none bg-accent-green hover:bg-bg-elevated text-text-primary font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 " />
                Đang đăng ký...
              </>
            ) : (
              "Đăng ký"
            )}
          </button>
        </form>

        <p className="text-center text-text-primary text-sm mt-6">
          Đã có tài khoản?{" "}
          <Link href="/login" className="text-text-secondary hover:text-text-secondary">
            Đăng nhập
          </Link>
        </p>
      </div>
    </div>
  );
}
