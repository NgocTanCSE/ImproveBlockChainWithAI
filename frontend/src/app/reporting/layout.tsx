"use client";

import { ReactNode } from "react";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="h-screen w-screen overflow-hidden bg-bg-primary text-text-primary font-sans flex flex-col">
      {children}
    </div>
  );
}
