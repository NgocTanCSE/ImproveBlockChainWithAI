"use client";

import { Suspense, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { safeNextPath } from "@/lib/auth-paths";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;
    setError(null);
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      if (!response.ok) {
        setError("Invalid username or password.");
        return;
      }

      const next = safeNextPath(searchParams.get("next"));
      router.replace(next);
    } catch {
      setError("Unable to reach the authentication service. Try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-canvas px-4 py-10 font-sans text-phosphor">
      <div className="w-full max-w-sm border border-frame bg-panel">
        <div className="flex items-center gap-2.5 border-b border-frame px-4 py-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-hazard-hair bg-hazard-glass">
            <Shield className="h-4 w-4 text-hazard" strokeWidth={2.25} />
          </span>
          <div className="min-w-0">
            <h1 className="text-[15px] font-semibold leading-none text-phosphor">Sign in</h1>
            <p className="mt-1 text-[11.5px] leading-none text-ghost">Sentinel risk operations</p>
          </div>
        </div>

        <form onSubmit={onSubmit} className="flex flex-col gap-4 px-4 py-5" noValidate>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="username" className="text-[12px] text-dim">
              Username or email
            </Label>
            <Input
              id="username"
              name="username"
              type="text"
              autoComplete="username"
              autoFocus
              required
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              aria-invalid={Boolean(error)}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="password" className="text-[12px] text-dim">
              Password
            </Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-invalid={Boolean(error)}
            />
          </div>

          {error && (
            <p role="alert" className="border-l-2 border-hazard bg-hazard-glass px-3 py-2 text-[12.5px] text-hazard">
              {error}
            </p>
          )}

          <Button type="submit" variant="default" className="w-full justify-center" disabled={isSubmitting}>
            {isSubmitting ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
