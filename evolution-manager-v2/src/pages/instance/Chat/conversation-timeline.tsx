import { type InfiniteData, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Bold, Code, Code2, Italic, List, ListOrdered, Lock, Pencil, PhoneIncoming, PhoneOutgoing, Quote, StickyNote, Strikethrough, Trash2, Video } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "react-toastify";

import { Button } from "@evoapi/design-system/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { apiGlobal } from "@/lib/queries/api";
import { ChatEmojiPicker } from "@/components/chat-emoji-picker";
import { WhatsAppFormattedText } from "./whatsapp-formatted-text";
import { formatTextSelection, type TextFormat } from "./whatsapp-formatting";

export type ConversationEntry = {
  id: string;
  kind: "call" | "note" | "attendance";
  body: string | null;
  direction: "incoming" | "outgoing" | null;
  video: boolean | null;
  callStatus: string | null;
  acceptedAt: string | null;
  activeAt: string | null;
  endedAt: string | null;
  createdAt: string;
  noteEditedAt?: string | null;
  isOwn?: boolean;
  authorName?: string;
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

type NoteTarget = { scope: string; instance: string; jid: string };

const formatting = [
  ["bold", "Negrito", Bold], ["italic", "Itálico", Italic], ["strike", "Tachado", Strikethrough],
  ["monospace", "Monoespaçado", Code2], ["inlineCode", "Código em linha", Code],
  ["quote", "Citação", Quote], ["bullet", "Lista com marcadores", List], ["numbered", "Lista numerada", ListOrdered],
] as const;

function NoteEditor({ body, setBody, disabled }: { body: string; setBody: (value: string) => void; disabled: boolean }) {
  const input = useRef<HTMLTextAreaElement>(null);
  const apply = (format: TextFormat) => {
    const textarea = input.current;
    if (!textarea || disabled) return;
    const { next, selectionStart, selectionEnd } = formatTextSelection(body, textarea.selectionStart, textarea.selectionEnd, format);
    if (next.length > 10000) return;
    setBody(next);
    requestAnimationFrame(() => { textarea.focus(); textarea.setSelectionRange(selectionStart, selectionEnd); });
  };
  const emoji = (value: string) => {
    const textarea = input.current;
    const start = textarea?.selectionStart ?? body.length;
    const end = textarea?.selectionEnd ?? start;
    const next = body.slice(0, start) + value + body.slice(end);
    if (next.length > 10000) return;
    setBody(next);
    requestAnimationFrame(() => { textarea?.focus(); textarea?.setSelectionRange(start + value.length, start + value.length); });
  };
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Formatação da anotação">
      {formatting.map(([format, label, Icon]) => <Button key={format} type="button" variant="ghost" size="icon" className="h-9 w-9"
        title={label} aria-label={label} disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={() => apply(format)}>
        <Icon className="h-4 w-4" />
      </Button>)}
      <ChatEmojiPicker label="Inserir emoji na anotação" onSelect={emoji} disabled={disabled} />
    </div>
    <Textarea ref={input} aria-label="Texto da anotação" placeholder="Escreva sua anotação..." rows={5}
      value={body} maxLength={10000} disabled={disabled} onListEdit={setBody} onChange={event => setBody(event.target.value)} />
    {body.trim() && <div className="max-h-40 overflow-y-auto rounded-md border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
      <p className="mb-2 text-xs font-semibold">Prévia</p>
      <WhatsAppFormattedText text={body} className="[overflow-wrap:anywhere]" />
    </div>}
  </div>;
}

function PrivateNoteEntry({ entry, locale, scope, instance, jid }: NoteTarget & { entry: ConversationEntry; locale: string }) {
  const client = useQueryClient();
  const [action, setAction] = useState<"edit" | "delete" | null>(null);
  const [body, setBody] = useState(entry.body || "");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const time = (value: string) => new Date(value).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const commit = async () => {
    if (!action || inFlight.current || !scope || !instance || !jid || (action === "edit" && !body.trim())) return;
    inFlight.current = true;
    setBusy(true);
    const key = timelineKey(scope, instance, jid);
    const url = `/chat/conversationNote/${encodeURIComponent(instance)}/${encodeURIComponent(entry.id)}`;
    try {
      if (action === "edit") await apiGlobal.patch(url, { remoteJid: jid, body });
      else await apiGlobal.delete(url, { params: { remoteJid: jid } });
      await client.cancelQueries({ queryKey: key, exact: true });
      client.setQueryData<InfiniteData<TimelinePage>>(key, previous => previous ? {
        ...previous, pages: previous.pages.map(page => ({ ...page, records: action === "delete" ?
          page.records.filter(r => r.id !== entry.id) : page.records.map(r => r.id === entry.id ?
            { ...r, body: body.trim(), noteEditedAt: new Date().toISOString() } : r) })),
      } : previous);
      setAction(null);
      void client.invalidateQueries({ queryKey: key, exact: true });
      toast.success(action === "edit" ? "Anotação atualizada" : "Anotação excluída");
    } catch {
      toast.error(action === "edit" ? "Não foi possível editar a anotação" : "Não foi possível excluir a anotação");
      void client.invalidateQueries({ queryKey: key, exact: true });
    } finally { inFlight.current = false; setBusy(false); }
  };
  return <div className="mb-3 flex justify-end">
    <div className="max-w-[90%] min-w-0 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100 sm:max-w-[75%]">
      <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs font-semibold">
        <Lock className="h-3.5 w-3.5 shrink-0" />
        <span className="min-w-0 break-words">Anotação privada · {entry.isOwn ? "Você" : entry.authorName || "Usuário"}</span>
        <div className="ml-auto flex gap-1">
          <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-inherit hover:bg-amber-200/60 dark:hover:bg-amber-800/60"
            title="Editar anotação" aria-label="Editar anotação" onClick={() => { setBody(entry.body || ""); setAction("edit"); }}><Pencil className="h-4 w-4" /></Button>
          <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-inherit hover:bg-amber-200/60 dark:hover:bg-amber-800/60"
            title="Excluir anotação" aria-label="Excluir anotação" onClick={() => setAction("delete")}><Trash2 className="h-4 w-4" /></Button>
        </div>
      </div>
      <WhatsAppFormattedText text={entry.body || ""} className="text-sm [overflow-wrap:anywhere]" />
      <p className="mt-1 text-right text-xs">{entry.noteEditedAt ? "Editada · " : ""}{time(entry.createdAt)}</p>
    </div>
    <Dialog open={!!action} onOpenChange={open => { if (!open && !busy) setAction(null); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogTitle>{action === "delete" ? "Excluir anotação privada?" : "Editar anotação privada"}</DialogTitle>
        <DialogDescription>{action === "delete" ? "A anotação será removida definitivamente do histórico para todos os usuários autorizados." : "Apenas você (se for o autor) e administradores autorizados podem acessar esta anotação. Nada será enviado ao contato."}</DialogDescription>
        {action === "edit" && <NoteEditor body={body} setBody={setBody} disabled={busy} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => setAction(null)}>Cancelar</Button>
          <Button type="button" variant={action === "delete" ? "destructive" : "default"}
            disabled={busy || (action === "edit" && !body.trim())} onClick={() => void commit()}>
            {busy ? "Aguarde..." : action === "delete" ? "Excluir" : "Salvar alterações"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  </div>;
}

export function TimelineEntry({ entry, locale, scope, instance, jid }: NoteTarget & { entry: ConversationEntry; locale: string }) {
  const time = (value: string) => new Date(value).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (entry.kind === "note") return <PrivateNoteEntry entry={entry} locale={locale} scope={scope} instance={instance} jid={jid} />;
  if (entry.kind === "attendance") return <div className="mb-3 flex justify-center">
    <div className="flex max-w-[95%] items-start gap-2 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
      <Lock className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">
        <p className="font-medium">{entry.body}</p>
        <p className="text-xs opacity-75">Anotação privada · {entry.authorName || "Sistema"} · {time(entry.createdAt)}</p>
      </div>
    </div>
  </div>;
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
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogTitle className="flex items-center gap-2"><Lock className="h-4 w-4" /> Anotação privada</DialogTitle>
        <DialogDescription>Visível para você e administradores autorizados. Não será enviada ao contato.</DialogDescription>
        <NoteEditor body={body} setBody={setBody} disabled={saving} />
        <Button type="button" disabled={saving || !body.trim()} onClick={save}>{saving ? "Salvando..." : "Salvar anotação"}</Button>
      </DialogContent>
    </Dialog>
  </>;
}
