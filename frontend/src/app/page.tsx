import { redirect } from "next/navigation";

export default function HomePage() {
  // Canonical no-auth entry. Report surfaces are direct-URL:
  // (/reporting/dashboard, /mock-app/test-env) — no login required.
  redirect("/reporting/dashboard");
}


