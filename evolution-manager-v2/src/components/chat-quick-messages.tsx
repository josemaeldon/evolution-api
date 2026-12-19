import { Bold, Code2, Italic, List, ListOrdered, MessageSquareText, Pencil, Plus, Quote, Search, Strikethrough, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "react-toastify";

import { Button } from "@evoapi/design-system/button";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/queries/api";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type QuickMessage = { id: string; title: string; text: string };
type Format = "bold" | "italic" | "strike" | "monospace" | "quote" | "bullet" | "numbered";

const formats: { name: string; format: Format; icon: typeof Bold }[] = [
  { name: "Negrito", format: "bold", icon: Bold },
  { name: "Itálico", format: "italic", icon: Italic },
  { name: "Tachado", format: "strike", icon: Strikethrough },
  { name: "Monoespaçado", format: "monospace", icon: Code2 },
  { name: "Citação", format: "quote", icon: Quote },
  { name: "Lista com marcadores", format: "bullet", icon: List },
  { name: "Lista numerada", format: "numbered", icon: ListOrdered },
];

export function ChatQuickMessages({ instanceName, currentText, onSelect, disabled }: {
  instanceName: string;
  currentText: string;
  onSelect: (text: string) => void;
  disabled?: boolean;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<QuickMessage | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const queryKey = ["quickMessages", instanceName];
  const { data: messages = [], isLoading, isError } = useQuery<QuickMessage[]>({
    queryKey,
    queryFn: async () => (await api.get(`/chat/quickMessages/${instanceName}`)).data,
    enabled: open,
  });
  const filtered = messages.filter((message) => `${message.title} ${message.text}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()));

  const startCreate = () => {
    setEditorOpen(true);
    setEditing(null);
    setTitle("");
    setBody(currentText);
  };

  const applyFormat = (format: Format) => {
    const editor = editorRef.current;
    if (!editor) return;
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    const selected = body.slice(start, end);
    const wrappers = { bold: "*", italic: "_", strike: "~", monospace: "```" } as const;
    let replacement: string;
    let selectionStart: number;
    let selectionEnd: number;
    if (format in wrappers) {
      const marker = wrappers[format as keyof typeof wrappers];
      replacement = `${marker}${selected}${marker}`;
      selectionStart = start + marker.length;
      selectionEnd = selectionStart + selected.length;
      setBody(`${body.slice(0, start)}${replacement}${body.slice(end)}`);
    } else {
      const lineStart = body.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
      const lineEnd = end > start ? end : body.indexOf("\n", start) < 0 ? body.length : body.indexOf("\n", start);
      const lines = body.slice(lineStart, lineEnd).split("\n");
      replacement = lines.map((line, index) => `${format === "numbered" ? `${index + 1}. ` : format === "quote" ? "> " : "- "}${line}`).join("\n");
      selectionStart = lineStart + (format === "numbered" ? 3 : 2);
      selectionEnd = lineEnd > lineStart ? lineStart + replacement.length : selectionStart;
      setBody(`${body.slice(0, lineStart)}${replacement}${body.slice(lineEnd)}`);
    }
    requestAnimationFrame(() => {
      editor.focus();
      editor.setSelectionRange(selectionStart, selectionEnd);
    });
  };

  const save = async () => {
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (!cleanTitle || !cleanBody) return toast.error("Informe um título e o texto da mensagem.");
    setBusy(true);
    try {
      if (editing) {
        await api.put(`/chat/quickMessages/${instanceName}/${editing.id}`, { title: cleanTitle, text: cleanBody });
      } else {
        await api.post(`/chat/quickMessages/${instanceName}`, { title: cleanTitle, text: cleanBody });
      }
      await queryClient.invalidateQueries({ queryKey });
      setEditing(null);
      setEditorOpen(false);
      setTitle("");
      setBody("");
      toast.success("Mensagem rápida salva.");
    } catch {
      toast.error("Não foi possível salvar a mensagem rápida.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (message: QuickMessage) => {
    if (!window.confirm(`Excluir a mensagem rápida “${message.title}”?`)) return;
    setBusy(true);
    try {
      await api.delete(`/chat/quickMessages/${instanceName}/${message.id}`);
      await queryClient.invalidateQueries({ queryKey });
      toast.success("Mensagem rápida excluída.");
    } catch {
      toast.error("Não foi possível excluir a mensagem rápida.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button type="button" size="icon" variant="ghost" className="h-9 w-9 flex-shrink-0" aria-label="Mensagens rápidas" title="Mensagens rápidas" disabled={disabled} onClick={() => setOpen(true)}>
        <MessageSquareText className="h-4 w-4" />
      </Button>
      <Dialog open={open} onOpenChange={(next) => { if (!busy) { setOpen(next); if (!next) { setEditorOpen(false); setEditing(null); setTitle(""); setBody(""); } } }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogTitle>Mensagens rápidas</DialogTitle>
          <DialogDescription>Crie textos com a formatação do WhatsApp. Selecione uma mensagem para revisar e enviar na conversa.</DialogDescription>
          {editorOpen ? (
            <div className="space-y-3">
              <Input aria-label="Título da mensagem rápida" placeholder="Título para identificar" maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} />
              <div className="flex flex-wrap gap-1" aria-label="Formatação da mensagem rápida">
                {formats.map(({ name, format, icon: Icon }) => (
                  <Button key={format} type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={name} title={name} onMouseDown={(event) => event.preventDefault()} onClick={() => applyFormat(format)}><Icon className="h-4 w-4" /></Button>
                ))}
              </div>
              <Textarea ref={editorRef} aria-label="Texto da mensagem rápida" placeholder="Escreva a mensagem; variáveis como {{nome}} também funcionam" rows={7} maxLength={10000} value={body} onChange={(event) => setBody(event.target.value)} />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" disabled={busy} onClick={() => { setEditorOpen(false); setEditing(null); setTitle(""); setBody(""); }}>Cancelar</Button>
                <Button type="button" disabled={busy || !title.trim() || !body.trim()} onClick={save}>Salvar</Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex gap-2">
                <div className="relative min-w-0 flex-1"><Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" /><Input aria-label="Pesquisar mensagens rápidas" placeholder="Pesquisar" className="pl-8" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
                <Button type="button" onClick={startCreate}><Plus className="mr-1 h-4 w-4" /> Nova</Button>
              </div>
              {isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
              {isError && <p className="text-sm text-destructive">Não foi possível carregar as mensagens rápidas.</p>}
              {!isLoading && !isError && filtered.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma mensagem rápida encontrada.</p>}
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {filtered.map((message) => (
                  <div key={message.id} className="flex items-start gap-2 rounded-md border p-2">
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { onSelect(message.text); setOpen(false); }}>
                      <span className="block text-sm font-medium">{message.title}</span>
                      <span className="block truncate whitespace-pre-line text-xs text-muted-foreground">{message.text}</span>
                    </button>
                    <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={`Editar ${message.title}`} onClick={() => { setEditorOpen(true); setEditing(message); setTitle(message.title); setBody(message.text); }}><Pencil className="h-4 w-4" /></Button>
                    <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={`Excluir ${message.title}`} disabled={busy} onClick={() => remove(message)}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
