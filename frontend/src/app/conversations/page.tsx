"use client";

import { useRouter } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import ConversationList from "@/components/ConversationList";

export default function ConversationsPage() {
  const router = useRouter();
  return (
    <div className="flex h-screen overflow-hidden" style={{ background: "var(--bg)" }}>
      <Sidebar onNewChat={() => router.push("/chat")} />
      <main className="flex-1 overflow-y-auto dot-bg">
        <div className="max-w-3xl mx-auto px-6 py-8">
          <h1 className="text-xl font-bold mb-6" style={{ color: "var(--text)" }}>History</h1>
          <ConversationList />
        </div>
      </main>
    </div>
  );
}
