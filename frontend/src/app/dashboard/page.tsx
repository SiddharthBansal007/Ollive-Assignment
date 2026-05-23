"use client";

import { useRouter } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import MetricsDashboard from "@/components/MetricsDashboard";

export default function DashboardPage() {
  const router = useRouter();
  return (
    <div className="flex h-screen overflow-hidden" style={{ background: "var(--bg)" }}>
      <Sidebar onNewChat={() => router.push("/chat")} />
      <main className="flex-1 overflow-y-auto px-6 py-8" style={{ background: "var(--bg)" }}>
        <MetricsDashboard />
      </main>
    </div>
  );
}
