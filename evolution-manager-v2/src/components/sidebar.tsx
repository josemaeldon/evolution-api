import * as DrawerPrimitive from "@radix-ui/react-dialog";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@evoapi/design-system/collapsible";
import { BookOpen, ChevronDown, X, Menu as MenuIcon, Cog, FileQuestion, IterationCcw, LayoutDashboard, MessageCircle, ClipboardList, Building2, Zap, Info, Images, Tag, Send, CircleDot, ContactRound, Workflow } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, useLocation } from "react-router-dom";

import { Button } from "@evoapi/design-system/button";
import { Badge } from "@evoapi/design-system/badge";
import { useTheme } from "@/components/theme-provider";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CLOUD_BR_CHAT_LOGO, CLOUD_BR_CHAT_LOGO_DARK } from "@/lib/branding";
import { useInstance } from "@/contexts/InstanceContext";
import { useManagerAccount } from "@/lib/queries/saas";

import { FEATURES, FeatureKey, isFeatureEnabled } from "@/lib/provider/features";
import { cn } from "@/lib/utils";

const GATED_IDS = new Set<string>(Object.keys(FEATURES));
const isGated = (id: string): id is FeatureKey => GATED_IDS.has(id);
const shouldShow = (id?: string) => !id || !isGated(id) || isFeatureEnabled(id);

type MenuLeaf = {
  id: string;
  title: string;
  icon?: typeof LayoutDashboard;
  path?: string;
  link?: string;
};

type MenuGroup = {
  title: string;
  icon: typeof LayoutDashboard;
  children: MenuLeaf[];
};

type Menu = MenuLeaf | MenuGroup;

function SidebarShell({ children, footer, companyLogo, companyName }: { children: React.ReactNode; footer?: React.ReactNode; companyLogo?: string | null; companyName?: string }) {
  const currentYear = new Date().getFullYear();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setMobileOpen(false), [pathname]);
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1280px)");
    const closeOnDesktop = () => { if (desktop.matches) setMobileOpen(false); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);
  const { theme } = useTheme();
  const logoSrc = companyLogo || (theme === "dark" ? CLOUD_BR_CHAT_LOGO_DARK : CLOUD_BR_CHAT_LOGO);

  const navigation = (mobile = false) => (
    <aside className={cn("flex min-h-0 flex-col bg-sidebar text-sidebar-foreground", mobile ? "h-full min-h-0 w-full flex-1" : "hidden xl:flex w-56 shrink-0 border-r border-sidebar-border")}>
      <div className={cn("h-16 shrink-0 flex items-center px-4 border-b border-sidebar-border", mobile && "pr-14")}>
        <img src={logoSrc} alt={companyLogo ? `Logo de ${companyName || "empresa"}` : "CloudBR Chat"} className="h-8 max-w-full w-auto object-contain" />
      </div>

      <nav aria-label="Menu principal" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-4 space-y-1" onClick={(event) => { if (mobile && (event.target as HTMLElement).closest("a")) setMobileOpen(false); }}>{children}</nav>

      {footer && <div className="shrink-0 border-t border-sidebar-border px-2 py-3 space-y-1">{footer}</div>}

      <div className="shrink-0 p-4 border-t border-sidebar-border">
        <div className="text-sm font-medium text-primary">{companyName || "CloudBR Chat"}</div>
        <div className="mt-1 text-xs text-muted-foreground">© {currentYear} All rights reserved</div>
      </div>
    </aside>
  );
  return (
    <>
      {navigation()}
      <DrawerPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <div className="manager-mobile-nav xl:hidden">
          <DrawerPrimitive.Trigger asChild>
            <Button type="button" size="icon" variant="ghost" className="h-10 w-10" aria-label="Abrir menu principal">
              <MenuIcon className="h-5 w-5" />
            </Button>
          </DrawerPrimitive.Trigger>
        </div>
        <DrawerPrimitive.Portal>
          <DrawerPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 xl:hidden" />
          <DrawerPrimitive.Content
            className="fixed inset-y-0 left-0 z-50 flex min-h-0 w-[min(20rem,calc(100vw-2rem))] max-w-full flex-col overflow-hidden border-r border-sidebar-border bg-sidebar shadow-xl xl:hidden"
            style={{ top: 0, left: 0, bottom: "auto", height: "100dvh", maxHeight: "100dvh", transform: "none", translate: "none" }}>
            <DrawerPrimitive.Title className="sr-only">Menu principal</DrawerPrimitive.Title>
            <DrawerPrimitive.Description className="sr-only">Navegação do CloudBR Chat</DrawerPrimitive.Description>
            <DrawerPrimitive.Close asChild>
              <Button type="button" size="icon" variant="ghost" className="absolute right-2 top-2 z-10 h-10 w-10" aria-label="Fechar menu principal">
                <X className="h-5 w-5" />
              </Button>
            </DrawerPrimitive.Close>
            {navigation(true)}
          </DrawerPrimitive.Content>
        </DrawerPrimitive.Portal>
      </DrawerPrimitive.Root>
    </>
  );
}

function NavItem({ to, icon: Icon, label, isExternal }: { to: string; icon?: typeof LayoutDashboard; label: string; isExternal?: boolean }) {
  if (isExternal) {
    return (
      <a
        href={to}
        target="_blank"
        rel="noreferrer"
        className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium text-muted-foreground transition-all hover:bg-accent hover:text-foreground">
        {Icon && <Icon className="h-5 w-5 flex-shrink-0" />}
        <span>{label}</span>
      </a>
    );
  }
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        cn("flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-all", isActive ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground")
      }>
      {({ isActive }) => (
        <>
          {Icon && <Icon className={cn("h-5 w-5 flex-shrink-0", isActive && "text-primary")} />}
          <span>{label}</span>
        </>
      )}
    </NavLink>
  );
}

function ExternalLinks() {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const [aboutOpen, setAboutOpen] = useState(false);
  const logoSrc = theme === "dark" ? CLOUD_BR_CHAT_LOGO_DARK : CLOUD_BR_CHAT_LOGO;
  return (
    <>
      <NavItem to="/manager/docs" icon={FileQuestion} label={t("sidebar.documentation")} />
      <Button type="button" variant="ghost" onClick={() => setAboutOpen(true)} className="w-full justify-start gap-3 px-3 py-2.5 text-sm font-medium text-muted-foreground hover:text-foreground">
        <Info className="h-5 w-5 flex-shrink-0" />
        <span>Sobre o CloudBR Chat</span>
      </Button>
      <Dialog open={aboutOpen} onOpenChange={setAboutOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <img src={logoSrc} alt="CloudBR Chat" className="mb-2 h-10 w-auto self-start" />
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle>Bem-vindo ao CloudBR Chat</DialogTitle>
              <Badge variant="secondary">Versão 3.0.0</Badge>
            </div>
            <DialogDescription>Gerencie suas conversas e instâncias WhatsApp em um só lugar.</DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">Acompanhe conversas, configure integrações e gerencie suas instâncias WhatsApp.</p>
          <p className="border-t pt-4 text-xs text-muted-foreground">© {new Date().getFullYear()} CloudBR Chat</p>
        </DialogContent>
      </Dialog>
    </>
  );
}

function MainSidebar() {
  const { t } = useTranslation();
  const { data: account } = useManagerAccount();
  return (
    <SidebarShell footer={<ExternalLinks />} companyLogo={account?.company?.logo} companyName={account?.company?.name}>
      <NavItem to="/manager" icon={LayoutDashboard} label={t("sidebar.dashboard")} />
      {(account?.role === "superadmin" || account?.role === "admin") && (
        <NavItem to="/manager/companies" icon={Building2} label={account.role === "superadmin" ? "Empresas e usuários" : "Usuários da empresa"} />
      )}
    </SidebarShell>
  );
}

function InstanceSidebar() {
  const { t } = useTranslation();
  const { instance } = useInstance();
  const { pathname } = useLocation();
  const { data: account } = useManagerAccount();

  const base = instance ? `/manager/instance/${instance.id}` : "";

  const menus: Menu[] = useMemo(
    () => [
      { id: "dashboard", title: t("sidebar.dashboard"), icon: LayoutDashboard, path: "dashboard" },
      { id: "chat", title: t("sidebar.chat"), icon: MessageCircle, path: "chat" },
      { id: "desk", title: "Atendimento", icon: ClipboardList, path: "desk" },
      { id: "automation", title: "Automação", icon: Workflow, path: "automation" },
      { id: "contacts", title: t("sidebar.contacts"), icon: ContactRound, path: "contacts" },
      { id: "statuses", title: "Status", icon: CircleDot, path: "statuses" },
      { id: "labels", title: "Etiquetas", icon: Tag, path: "labels" },
      { id: "bulkMessaging", title: "Envio em Massa", icon: Send, path: "bulk-messaging" },
      { id: "files", title: "Arquivos e Mídias", icon: Images, path: "files" },
      { id: "forms", title: "Formulários", icon: ClipboardList, path: "forms" },
      { id: "portal", title: "Portal", icon: BookOpen, path: "portal" },
      {
        title: t("sidebar.configurations"),
        icon: Cog,
        children: [
          { id: "settings", title: t("sidebar.settings"), path: "settings" },
          { id: "proxy", title: t("sidebar.proxy"), path: "proxy" },
          { id: "officeHours", title: "Expediente", path: "office-hours" },
        ],
      },
      {
        title: t("sidebar.events"),
        icon: IterationCcw,
        children: [
          { id: "webhook", title: t("sidebar.webhook"), path: "webhook" },
          { id: "websocket", title: t("sidebar.websocket"), path: "websocket" },
          { id: "rabbitmq", title: t("sidebar.rabbitmq"), path: "rabbitmq" },
          { id: "sqs", title: t("sidebar.sqs"), path: "sqs" },
        ],
      },
      {
        title: t("sidebar.integrations"),
        icon: Zap,
        children: [
          { id: "charges", title: "Cobranças", path: "charges" },
          { id: "evoai", title: t("sidebar.evoai"), path: "evoai" },
          { id: "n8n", title: t("sidebar.n8n"), path: "n8n" },
          { id: "evolutionBot", title: t("sidebar.evolutionBot"), path: "evolutionBot" },
          { id: "chatwoot", title: t("sidebar.chatwoot"), path: "chatwoot" },
          { id: "typebot", title: t("sidebar.typebot"), path: "typebot" },
          { id: "openai", title: t("sidebar.openai"), path: "openai" },
          { id: "dify", title: t("sidebar.dify"), path: "dify" },
          { id: "flowise", title: t("sidebar.flowise"), path: "flowise" },
        ],
      },
    ],
    [t],
  );

  const visibleMenus = useMemo(
    () =>
      menus
        .filter((menu) => {
          if ("id" in menu && menu.id === "statuses") {
            return ["superadmin", "admin", "user"].includes(account?.role || "");
          }
          if ("id" in menu && menu.id === "files") return account?.role === "admin" || account?.role === "superadmin";
          return account?.role !== "user" || ("id" in menu && ["chat", "desk", "automation", "contacts", "forms", "portal", "labels", "bulkMessaging", "statuses"].includes(menu.id));
        })
        .map((menu) => {
          if ("children" in menu) {
            return { ...menu, children: menu.children.filter((c) => shouldShow(c.id)) };
          }
          return menu;
        })
        .filter((menu) => {
          if ("children" in menu) return menu.children.length > 0;
          return shouldShow(menu.id);
        }),
    [menus, account?.role],
  );

  return (
    <SidebarShell footer={<ExternalLinks />} companyLogo={account?.company?.logo} companyName={account?.company?.name}>
      <NavItem to="/manager" icon={LayoutDashboard} label={`← ${t("dashboard.title")}`} />
      <div className="my-2 border-t border-sidebar-border" />
      {visibleMenus.map((menu) => {
        if ("children" in menu) {
          const groupActive = menu.children.some((c) => c.path && pathname.includes(c.path));
          return (
            <Collapsible key={menu.title} defaultOpen={groupActive}>
              <CollapsibleTrigger
                className={cn(
                  "flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-all",
                  groupActive ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}>
                <menu.icon className={cn("h-5 w-5 flex-shrink-0", groupActive && "text-primary")} />
                <span>{menu.title}</span>
                <ChevronDown className="ml-auto h-4 w-4 transition-transform data-[state=open]:rotate-180" />
              </CollapsibleTrigger>
              <CollapsibleContent className="ml-7 mt-1 flex flex-col gap-1 border-l border-sidebar-border pl-3">
                {menu.children.map((child) => (
                  <NavLink
                    key={child.id}
                    to={`${base}/${child.path}`}
                    className={({ isActive }) => cn("rounded-md px-3 py-1.5 text-sm transition-all", isActive ? "text-primary font-medium" : "text-muted-foreground hover:text-foreground")}>
                    {child.title}
                  </NavLink>
                ))}
              </CollapsibleContent>
            </Collapsible>
          );
        }
        return <NavItem key={menu.id} to={`${base}/${menu.path}`} icon={menu.icon} label={menu.title} />;
      })}
    </SidebarShell>
  );
}

export { MainSidebar, InstanceSidebar };
