"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Loader2 } from "lucide-react";

export default function UserPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/user/dashboard");
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas">
      <div className="flex flex-col items-center gap-3 border border-frame bg-panel px-8 py-6">
        <Loader2 className="h-6 w-6 animate-spin text-hazard" />
        <p className="font-mono text-[0.62rem] uppercase tracking-[0.08em] text-ghost">
          Routing to cockpit...
        </p>
      </div>
    </div>
  );
}