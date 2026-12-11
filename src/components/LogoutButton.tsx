"use client";

import { useRouter } from "next/navigation";

export default function LogoutButton() {
  const router = useRouter();
  async function logout() {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    router.push("/");
    router.refresh();
  }
  return (
    <button
      onClick={logout}
      className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold transition hover:bg-muted"
    >
      Sair
    </button>
  );
}
