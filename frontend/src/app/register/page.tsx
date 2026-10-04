"use client";

import { useState, FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Shield, Loader2, Eye, EyeOff } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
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
      setError(err instanceof Error ? err.message : "Đăng ký thất bại");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-bg-primary flex items-center justify-center px-4">
      <Card className="w-full max-w-xl bg-bg-panel border-border-weak">
        <CardHeader className="text-center">
          <div className="flex justify-center mb-2">
            <div className="flex h-12 w-12 items-center justify-center bg-bg-elevated">
              <Shield className="h-6 w-6 text-text-primary" />
            </div>
          </div>
          <CardTitle className="text-text-primary">Tạo Tài Khoản</CardTitle>
          <CardDescription>Đăng ký tài khoản Blockchain AI Sentinel</CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-5">
            {error && (
              <div className="p-3 bg-accent-red/10 border border-accent-red/30 text-accent-red text-sm">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="md:col-span-2">
                <label htmlFor="username" className="block text-xs uppercase text-text-secondary mb-2">
                  Tên đăng nhập *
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

              <div className="md:col-span-2">
                <label htmlFor="email" className="block text-xs uppercase text-text-secondary mb-2">
                  Email *
                </label>
                <Input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Nhập email"
                  disabled={isLoading}
                  className="bg-bg-elevated border-border-weak text-text-primary placeholder:text-text-muted focus:border-accent-green focus:ring-1 focus:ring-accent-green/20"
                />
              </div>

              <div>
                <label htmlFor="password" className="block text-xs uppercase text-text-secondary mb-2">
                  Mật khẩu *
                </label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Tối thiểu 6 ký tự"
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

              <div>
                <label htmlFor="confirmPassword" className="block text-xs uppercase text-text-secondary mb-2">
                  Xác nhận mật khẩu *
                </label>
                <Input
                  id="confirmPassword"
                  type={showPassword ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Nhập lại mật khẩu"
                  disabled={isLoading}
                  className="bg-bg-elevated border-border-weak text-text-primary placeholder:text-text-muted focus:border-accent-green focus:ring-1 focus:ring-accent-green/20 pr-10"
                />
              </div>

              <div className="md:col-span-2">
                <label htmlFor="walletAddress" className="block text-xs uppercase text-text-secondary mb-2">
                  Địa chỉ ví (tùy chọn)
                </label>
                <Input
                  id="walletAddress"
                  type="text"
                  value={walletAddress}
                  onChange={(e) => setWalletAddress(e.target.value)}
                  placeholder="0x..."
                  disabled={isLoading}
                  className="bg-bg-elevated border-border-weak text-text-primary placeholder:text-text-muted focus:border-accent-green focus:ring-1 focus:ring-accent-green/20 font-mono"
                />
              </div>

              <div className="md:col-span-2">
                <Button
                  type="submit"
                  disabled={isLoading}
                  className="w-full bg-accent-green hover:bg-accent-green/80 text-bg-primary font-black uppercase tracking-wider"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Đang đăng ký...
                    </>
                  ) : (
                    "Đăng ký"
                  )}
                </Button>
              </div>
            </div>
          </form>

          <p className="text-center text-sm text-text-secondary mt-6">
            Đã có tài khoản?{" "}
            <Link href="/login" className="text-accent-green hover:text-accent-red">
              Đăng nhập
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
