import { redirect } from "next/navigation";

export default function HomePage() {
  // Canonical no-auth entry. The three report surfaces are direct-URL:
  // (/reporting/dashboard, /mock-app/test-env, /stress) — no login required.
  redirect("/reporting/dashboard");
}


