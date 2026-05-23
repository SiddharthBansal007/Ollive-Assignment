"use client";

import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import ChatInterface from "@/components/ChatInterface";

interface Props {
  params: { id?: string[] };
}

export default function ChatPage({ params }: Props) {
  const conversationId = params.id?.[0];
  const router = useRouter();
  const [sidebarRefresh, setSidebarRefresh] = useState(0);
  // Tracks the active conversation for the sidebar highlight without triggering a re-render cascade
  const [activeConvId, setActiveConvId] = useState<string | undefined>(conversationId);

  const handleNewChat = useCallback(() => {
    setActiveConvId(undefined);
    router.push("/chat");
  }, [router]);

  const handleConversationCreated = useCallback((id: string) => {
    setSidebarRefresh((n) => n + 1);
    setActiveConvId(id);
    // Use history.pushState instead of router.push so Next.js does NOT re-render the page
    // with new params — this keeps ChatInterface mounted and streaming uninterrupted.
    window.history.pushState(null, "", `/chat/${id}`);
  }, []);

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar
        onNewChat={handleNewChat}
        activeId={activeConvId}
        refreshTrigger={sidebarRefresh}
      />
      <main className="flex-1 overflow-hidden">
        <ChatInterface
          conversationId={conversationId}
          onConversationCreated={handleConversationCreated}
        />
      </main>
    </div>
  );
}
