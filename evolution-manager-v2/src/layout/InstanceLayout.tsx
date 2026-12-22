import React from "react";
import { useLocation, useParams } from "react-router-dom";

import { Header } from "@/components/header";
import { InstanceSidebar } from "@/components/sidebar";
import { ChatFormNotifications } from "@/components/chat-form-notifications";

import { InstanceProvider } from "@/contexts/InstanceContext";

interface LayoutProps {
  children: React.ReactNode;
}

function InstanceLayout({ children }: LayoutProps) {
  const { instanceId } = useParams<{ instanceId: string }>();

  const { pathname } = useLocation();
  const isChat = /\/chat(?:\/|$)/.test(pathname);

  return (
    <InstanceProvider>
      <ChatFormNotifications />
      <div className="manager-shell relative flex h-dvh min-h-0 overflow-hidden bg-background">
        <InstanceSidebar />
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <Header instanceId={instanceId} />
          <main className={isChat ? "min-h-0 min-w-0 flex-1 overflow-hidden p-0 lg:p-3" : "manager-page min-h-0 min-w-0 flex-1 overflow-auto p-3 sm:p-6"}>{children}</main>
        </div>
      </div>
    </InstanceProvider>
  );
}

export { InstanceLayout };
