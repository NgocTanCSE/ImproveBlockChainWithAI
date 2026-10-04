import { redirect } from "next/navigation";

export default function HomePage() {
  // Canonical no-auth entry for the exchange terminal. The three consoles
  // (/trade, /stress, /dashboard-platform) are direct-URL and need no login.
  redirect("/trade");
}


