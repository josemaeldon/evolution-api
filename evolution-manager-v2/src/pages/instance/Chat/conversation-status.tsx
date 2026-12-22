import { Check, ChevronRight, CircleDot } from "lucide-react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type ConversationStatus = "waiting" | "active" | "closed";
export type ConversationStatusRecord = { remoteJid: string; status: ConversationStatus; version: number; assigneeId: string | null; chatOpenedBy: string | null; chatOpenedAt: string | null; hasOpenedBefore?: boolean; assigneeName?: string | null };
export const conversationStatusLabels: Record<ConversationStatus, string> = {
  waiting: "Disponível",
  active: "Em atendimento",
  closed: "Encerrada",
};
const tones: Record<ConversationStatus, string> = {
  waiting: "bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200",
  active: "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-200",
  closed: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
};
export function ConversationStatusBadge({ status }: { status: ConversationStatus | undefined }) {
  if (!status) return <span className="inline-flex shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground" aria-label="Status indisponível">—</span>;
  return <span className={cn("inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold", tones[status])}>
    {conversationStatusLabels[status]}
  </span>;
}

const menuContent = "z-50 min-w-44 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md";
const menuItem = "relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

export function ContactConversationMenu({ trigger, children, status, disabled, onChange }: {
  trigger: ReactNode; children: ReactNode; status?: ConversationStatus; disabled: boolean; onChange: (status: ConversationStatus) => void;
}) {
  return <Menu.Root>
    <Menu.Trigger asChild>{trigger}</Menu.Trigger>
    <Menu.Portal>
      <Menu.Content align="end" sideOffset={4} className={menuContent}>
        <Menu.Sub>
          <Menu.SubTrigger className={cn(menuItem, "data-[state=open]:bg-accent")}>
            <CircleDot className="h-4 w-4 shrink-0" /> Status da Conversa <ChevronRight className="ml-auto h-4 w-4" />
          </Menu.SubTrigger>
          <Menu.Portal>
            <Menu.SubContent className={menuContent} sideOffset={4} alignOffset={-4} aria-label="Status da Conversa">
              {(Object.keys(conversationStatusLabels) as ConversationStatus[]).map(value =>
                <Menu.Item key={value} className={menuItem} disabled={disabled} onSelect={() => onChange(value)}>
                  <ConversationStatusBadge status={value} />
                  {status === value && <Check className="ml-auto h-4 w-4" aria-label="Status atual" />}
                </Menu.Item>
              )}
            </Menu.SubContent>
          </Menu.Portal>
        </Menu.Sub>
        {children}
      </Menu.Content>
    </Menu.Portal>
  </Menu.Root>;
}

export function ConversationMenuItem({ children, onSelect, destructive }: { children: ReactNode; onSelect: () => void; destructive?: boolean }) {
  return <Menu.Item className={cn(menuItem, destructive && "text-destructive")} onSelect={onSelect}>{children}</Menu.Item>;
}
