import React from "react";

import { Header } from "@/components/header";
import { MainSidebar } from "@/components/sidebar";

interface LayoutProps {
  children: React.ReactNode;
}

function MainLayout({ children }: LayoutProps) {
  return (
    <div className="manager-shell relative flex h-dvh min-h-0 overflow-hidden bg-background">
      <MainSidebar />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Header />
        <main className="manager-page min-h-0 min-w-0 flex-1 overflow-auto p-3 sm:p-6">{children}</main>
      </div>
    </div>
  );
}

export { MainLayout };
