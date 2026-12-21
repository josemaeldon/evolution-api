import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, PhoneIncoming, PhoneOutgoing, StickyNote, Video } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "react-toastify";

import { Button } from "@evoapi/design-system/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { apiGlobal } from "@/lib/queries/api";

export type ConversationEntry = {
  id: string;
  kind: "call" | "note";
  body: string | null;
  direction: "incoming" | "outgoing" | null;
  video: boolean | null;
  callStatus: string | null;
  acceptedAt: string | null;
  activeAt: string | null;
  endedAt: string | null;
  createdAt: string;
};

type TimelinePage = { records: ConversationEntry[]; nextCursor: string | null };
const timelineKey = (scope: string, instance: string, jid: string) => ["conversation-timeline", scope, instance, jid];

export function useConversationTimeline(scope: string, instance: string, jid: string) {
  return useInfiniteQuery({
    queryKey: timelineKey(scope, instance, jid),
    queryFn: async ({ pageParam, signal }) => (await apiGlobal.get<TimelinePage>(
      `/chat/conversationHistory/${encodeURIComponent(instance)}`,
      { params: { remoteJid: jid, before: pageParam || undefined }, signal },
    )).data,
    initialPageParam: "",
    getNextPageParam: (page) => page.nextCursor || undefined,
    enabled: !!scope && !!instance && !!jid,
    gcTime: 0,
    refetchInterval: 5000,
    retry: false,
  });
}

const callLabels: Record<string, string> = {
  incoming: "Recebida", ringing: "Tocando", offering: "Efetuada", connecting: "Conectando",
  accepted: "Aceita", ended: "Encerrada", declined: "Recusada", missed: "Perdida",
  unanswered: "Não atendida", failed: "Falhou",
};

export function TimelineEntry({ entry, locale }: { entry: ConversationEntry; locale: string }) {
  const time = (value: string) => new Date(value).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (entry.kind === "note") {
    return <div className="mb-3 flex justify-end">
      <div className="max-w-[90%] min-w-0 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100 sm:max-w-[75%]">
        <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold"><Lock className="h-3.5 w-3.5" /> Anotação privada · Só você</div>
        <p className="whitespace-pre-wrap break-words text-sm [overflow-wrap:anywhere]">{entry.body}</p>
        <p className="mt-1 text-right text-xs">{time(entry.createdAt)}</p>
      </div>
    </div>;
  }
  const Icon = entry.video ? Video : entry.direction === "incoming" ? PhoneIncoming : PhoneOutgoing;
  const seconds = entry.activeAt && entry.endedAt ? Math.max(0, Math.floor((Date.parse(entry.endedAt) - Date.parse(entry.activeAt)) / 1000)) : null;
  return <div className="mb-3 flex justify-center">
    <div className="flex max-w-[95%] items-center gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-sm text-foreground">
      <Icon className="h-4 w-4 shrink-0" />
      <div className="min-w-0">
        <p className="font-medium">Chamada de {entry.video ? "vídeo" : "voz"} {entry.direction === "incoming" ? "recebida" : "efetuada"}</p>
        <p className="text-xs text-muted-foreground">{time(entry.createdAt)} · {callLabels[entry.callStatus || ""] || "Registrada"}
          {entry.acceptedAt ? ` · Aceita às ${time(entry.acceptedAt)}` : ""}
          {seconds !== null ? ` · ${Math.floor(seconds / 60)}min ${seconds % 60}s` : ""}
        </p>
      </div>
    </div>
  </div>;
}

export function PrivateNoteComposer({ scope, instance, jid }: { scope: string; instance: string; jid: string }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const save = async () => {
    if (!body.trim() || inFlight.current || !scope || !instance || !jid) return;
    inFlight.current = true;
    setSaving(true);
    try {
      await apiGlobal.post(`/chat/conversationNote/${encodeURIComponent(instance)}`, { remoteJid: jid, body });
      await client.invalidateQueries({ queryKey: timelineKey(scope, instance, jid) });
      setBody(""); setOpen(false);
      toast.success("Anotação privada salva");
    } catch {
      toast.error("Não foi possível salvar a anotação");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };
  return <>
    <Button type="button" size="icon" variant="ghost" className="h-9 w-9 flex-shrink-0 text-amber-700 dark:text-amber-300"
      title="Anotação privada" aria-label="Anotação privada" disabled={!scope || !instance || !jid} onClick={() => setOpen(true)}>
      <StickyNote className="h-4 w-4" />
    </Button>
    <Dialog open={open} onOpenChange={(value) => { if (!saving) setOpen(value); }}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle className="flex items-center gap-2"><Lock className="h-4 w-4" /> Anotação privada</DialogTitle>
        <DialogDescription>Visível apenas para sua conta. Não será enviada ao contato.</DialogDescription>
        <Textarea aria-label="Texto da anotação" placeholder="Escreva sua anotação..." rows={5}
          value={body} maxLength={10000} disabled={saving} onChange={(event) => setBody(event.target.value)} />
        <Button type="button" disabled={saving || !body.trim()} onClick={save}>{saving ? "Salvando..." : "Salvar anotação"}</Button>
      </DialogContent>
    </Dialog>
  </>;
}
