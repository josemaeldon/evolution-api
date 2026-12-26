import { Button } from "@evoapi/design-system/button";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bold, Code2, ImagePlus, Italic, List, ListOrdered, Pause, Play, Quote, Send, SquareCode, Strikethrough, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ChatEmojiPicker } from "@/components/chat-emoji-picker";
import { useInstance } from "@/contexts/InstanceContext";
import { saasApi } from "@/lib/queries/saas";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "@/lib/upload-limits";
import { formatTextSelection, type TextFormat } from "@/pages/instance/Chat/whatsapp-formatting";
import { WhatsAppFormattedText } from "@/pages/instance/Chat/whatsapp-formatted-text";

type Label = { id: string; name: string; color: string };
type Group = { id: string; subject: string; size: number };
type Campaign = { id: string; targetType: "contacts" | "groups"; status: string; message: string; mediaFileName?: string | null; intervalSeconds: number; createdAt: string; nextSendAt?: string | null; counts: Record<string, number> };
type Organization = { labels: Label[] };

const statusLabel: Record<string, string> = { queued: "Na fila", processing: "Em andamento", paused: "Pausada", completed: "Concluída" };
const BIRTHDAY_LABEL_ID = "__birthdays_today__";
const intervalOptions = [20, 30, 40, 50, 60];
const MAX_MESSAGE_LENGTH = 4000;
const messageFormats: { name: string; format: TextFormat; icon: typeof Bold }[] = [
  { name: "Negrito", format: "bold", icon: Bold },
  { name: "Itálico", format: "italic", icon: Italic },
  { name: "Tachado", format: "strike", icon: Strikethrough },
  { name: "Monoespaçado", format: "monospace", icon: Code2 },
  { name: "Código inline", format: "inlineCode", icon: SquareCode },
  { name: "Citação", format: "quote", icon: Quote },
  { name: "Lista com marcadores", format: "bullet", icon: List },
  { name: "Lista numerada", format: "numbered", icon: ListOrdered },
];
const messageVariables = [
  { token: "{{nome}}", label: "Nome completo", example: "Maria Silva" },
  { token: "{{primeiro_nome}}", label: "Primeiro nome", example: "Maria" },
  { token: "{{telefone}}", label: "Telefone", example: "5591999999999" },
  { token: "{{etiquetas}}", label: "Etiquetas do contato", example: "Cliente VIP" },
  { token: "{{data_nascimento}}", label: "Data de nascimento", example: "15/08/1990" },
  { token: "{{aniversario}}", label: "Aniversário", example: "15/08" },
  { token: "{{idade}}", label: "Idade", example: "36" },
];
const getLocalDate = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

export default function BulkMessaging() {
  const { instance } = useInstance();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("");
  const [draggingImage, setDraggingImage] = useState(false);
  const [intervalSeconds, setIntervalSeconds] = useState(20);
  const [scheduledAt, setScheduledAt] = useState("");
  const [creating, setCreating] = useState(false);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const messageSelectionRef = useRef({ start: 0, end: 0 });
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [selectedLabels, setSelectedLabels] = useState<string[]>([]);
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [selectedTargetGroups, setSelectedTargetGroups] = useState<string[]>([]);
  const [randomCount, setRandomCount] = useState("");
  const [mode, setMode] = useState<"labels" | "random" | "groups" | "groupChats">("labels");
  const [confirmedConsent, setConfirmedConsent] = useState(false);
  const selectMode = (nextMode: typeof mode) => {
    if (nextMode !== mode) setConfirmedConsent(false);
    setMode(nextMode);
  };
  const localDate = getLocalDate();
  useEffect(() => {
    if (!image) {
      setImagePreview("");
      return;
    }
    const previewUrl = URL.createObjectURL(image);
    setImagePreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [image]);
  const organization = useQuery<Organization>({
    queryKey: ["contactOrganization", instance?.id, localDate],
    queryFn: async () => (await saasApi.get(`/saas/instance/${instance?.id}/organization?date=${localDate}`)).data,
    enabled: !!instance?.id,
  });
  const campaigns = useQuery<Campaign[]>({
    queryKey: ["bulkCampaigns", instance?.id],
    queryFn: async () => (await saasApi.get(`/saas/instance/${instance?.id}/campaigns`)).data,
    enabled: !!instance?.id,
    refetchInterval: 15000,
  });
  const groups = useQuery<Group[]>({
    queryKey: ["bulkCampaignGroups", instance?.id],
    queryFn: async () => (await saasApi.get(`/saas/instance/${instance?.id}/groups`)).data,
    enabled: !!instance?.id && instance.integration === "WHATSAPP-BAILEYS",
  });
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["bulkCampaigns", instance?.id] });
    queryClient.invalidateQueries({ queryKey: ["contactOrganization", instance?.id] });
  };
  const createCampaign = async () => {
    if (!instance || (!message.trim() && !image) || !confirmedConsent || creating) return;
    setCreating(true);
    try {
      const imageData = image
        ? await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
            reader.onerror = () => reject(new Error("Não foi possível ler a imagem"));
            reader.readAsDataURL(image);
          })
        : undefined;
      await saasApi.post(`/saas/instance/${instance.id}/campaigns`, {
        message: message.trim(),
        ...(image && imageData ? { image: { data: imageData, mimetype: image.type, fileName: image.name } } : {}),
        labelIds: mode === "labels" ? selectedLabels : [],
        ...(mode === "labels" && selectedLabels.includes(BIRTHDAY_LABEL_ID) ? { birthdayDate: localDate } : {}),
        groupJids: mode === "groups" ? selectedGroups : mode === "groupChats" ? selectedTargetGroups : [],
        targetType: mode === "groupChats" ? "groups" : "contacts",
        randomCount: mode === "random" ? Number(randomCount) : 0,
        intervalSeconds,
        ...(scheduledAt ? { scheduledAt: new Date(scheduledAt).toISOString() } : {}),
        confirmedConsent: true,
      });
      setMessage("");
      setImage(null);
      setIntervalSeconds(20);
      setScheduledAt("");
      setConfirmedConsent(false);
      setSelectedLabels([]);
      setSelectedGroups([]);
      setSelectedTargetGroups([]);
      setRandomCount("");
      invalidate();
      toast.success("Campanha adicionada à fila");
    } catch (error: any) {
      toast.error(error?.response?.data?.error || "Não foi possível criar a campanha");
    } finally { setCreating(false); }
  };
  const chooseImage = (file?: File) => {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Use uma imagem JPG, PNG ou WebP.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error(`A imagem deve ter no máximo ${MAX_UPLOAD_LABEL}.`);
      return;
    }
    setImage(file);
  };
  const setCampaignStatus = async (campaignId: string, status: "queued" | "paused") => {
    if (!instance) return;
    try {
      await saasApi.patch(`/saas/instance/${instance.id}/campaigns/${campaignId}`, { status });
      invalidate();
    } catch (error: any) {
      toast.error(error?.response?.data?.error || "Não foi possível atualizar a campanha");
    }
  };
  const deleteCampaign = async (campaignId: string) => {
    if (!instance || !window.confirm("Excluir esta campanha e os destinatários associados? Esta ação não pode ser desfeita.")) return;
    try {
      await saasApi.delete(`/saas/instance/${instance.id}/campaigns/${campaignId}`);
      invalidate();
      toast.success("Campanha excluída");
    } catch (error: any) {
      toast.error(error?.response?.data?.error || "Não foi possível excluir a campanha");
    }
  };
  const rememberMessageSelection = () => {
    const textarea = messageRef.current;
    if (textarea) messageSelectionRef.current = { start: textarea.selectionStart, end: textarea.selectionEnd };
  };
  const updateMessage = (next: string, selectionStart: number, selectionEnd = selectionStart) => {
    if (next.length > MAX_MESSAGE_LENGTH) {
      toast.error(`A mensagem deve ter no máximo ${MAX_MESSAGE_LENGTH} caracteres.`);
      return;
    }
    setMessage(next);
    messageSelectionRef.current = { start: selectionStart, end: selectionEnd };
    requestAnimationFrame(() => {
      messageRef.current?.focus();
      messageRef.current?.setSelectionRange(selectionStart, selectionEnd);
    });
  };
  const insertMessageText = (text: string) => {
    const { start, end } = messageSelectionRef.current;
    const next = `${message.slice(0, start)}${text}${message.slice(end)}`;
    updateMessage(next, start + text.length);
  };
  const applyMessageFormat = (format: TextFormat) => {
    const { start, end } = messageSelectionRef.current;
    const { next, selectionStart, selectionEnd } = formatTextSelection(message, start, end, format);
    updateMessage(next, selectionStart, selectionEnd);
  };
  const previewMessage = messageVariables.reduce((preview, variable) => preview.split(variable.token).join(variable.example), message);

  return (
    <section className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-2xl font-bold">Envio em Massa</h1>
        <p className="mt-1 text-sm text-muted-foreground">Crie campanhas para contatos ou envie uma mensagem diretamente aos grupos selecionados.</p>
      </header>
      <div className="space-y-4 rounded-lg border bg-card p-4">
        <div>
          <h2 className="font-semibold">Nova campanha</h2>
          <p className="mt-1 text-xs text-muted-foreground">A fila respeita o intervalo fixo escolhido entre 20 e 60 segundos. A cadência não garante que o WhatsApp não aplique restrições.</p>
        </div>
        <div role="tablist" aria-label="Destinatários da campanha" className="flex flex-wrap gap-2">
          <Button type="button" role="tab" aria-selected={mode === "labels"} variant={mode === "labels" ? "default" : "outline"} onClick={() => selectMode("labels")}>
            Por etiquetas
          </Button>
          <Button type="button" role="tab" aria-selected={mode === "random"} variant={mode === "random" ? "default" : "outline"} onClick={() => selectMode("random")}>
            Seleção aleatória
          </Button>
          <Button type="button" role="tab" aria-selected={mode === "groups"} variant={mode === "groups" ? "default" : "outline"} onClick={() => selectMode("groups")}>
            Participantes de grupos
          </Button>
          <Button type="button" role="tab" aria-selected={mode === "groupChats"} variant={mode === "groupChats" ? "default" : "outline"} onClick={() => selectMode("groupChats")}>
            Grupos
          </Button>
        </div>
        <div className="max-w-xs">
          <label htmlFor="campaignInterval" className="mb-1 block text-sm font-medium">
            Intervalo entre mensagens
          </label>
          <select
            id="campaignInterval"
            value={intervalSeconds}
            onChange={(event) => setIntervalSeconds(Number(event.target.value))}
            className="h-9 w-full rounded-md border bg-background px-3 text-sm">
            {intervalOptions.map((seconds) => (
              <option key={seconds} value={seconds}>
                {seconds < 60 ? `${seconds} segundos` : `${seconds / 60} minuto${seconds === 60 ? "" : "s"}`}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-muted-foreground">Intervalo fixo de 20 a 60 segundos, em passos de 10 segundos.</p>
        </div>
        <label className="block max-w-xs text-sm">Início programado (opcional)<Input type="datetime-local" value={scheduledAt} onChange={e=>setScheduledAt(e.target.value)} /></label>
        {mode === "labels" ? (
          <div className="flex flex-wrap gap-3">
            {(organization.data?.labels || []).map((label) => (
              <label key={label.id} className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                <input
                  type="checkbox"
                  checked={selectedLabels.includes(label.id)}
                  onChange={(event) => setSelectedLabels(event.target.checked ? [...selectedLabels, label.id] : selectedLabels.filter((id) => id !== label.id))}
                />
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: label.color }} />
                {label.name}
              </label>
            ))}
            {!organization.data?.labels.length && <p className="text-sm text-muted-foreground">Crie etiquetas no menu Etiquetas.</p>}
            {selectedLabels.includes(BIRTHDAY_LABEL_ID) && (
              <p className="w-full text-xs text-muted-foreground">A etiqueta é atualizada diariamente e inclui apenas contatos aniversariantes que autorizaram campanhas.</p>
            )}
          </div>
        ) : mode === "random" ? (
          <div className="max-w-xs">
            <label htmlFor="randomCount" className="mb-1 block text-sm font-medium">
              Quantidade aleatória (máximo 500)
            </label>
            <Input id="randomCount" type="number" min={1} max={500} value={randomCount} onChange={(event) => setRandomCount(event.target.value)} placeholder="Ex.: 50" />
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm font-medium">{mode === "groupChats" ? "Selecione os grupos que receberão a mensagem" : "Selecione um ou mais grupos"}</p>
            {mode === "groupChats" && <p className="text-xs text-muted-foreground">{selectedTargetGroups.length}/50 grupos selecionados</p>}
            {instance?.integration !== "WHATSAPP-BAILEYS" ? (
              <p className="text-sm text-muted-foreground">O envio para grupos está disponível em instâncias Baileys.</p>
            ) : groups.isPending ? (
              <p className="text-sm text-muted-foreground">Carregando grupos...</p>
            ) : groups.isError ? (
              <p className="text-sm text-destructive">Não foi possível carregar os grupos. Confira se a instância está conectada.</p>
            ) : groups.data?.length ? (
              <div className="flex max-h-64 flex-col gap-2 overflow-y-auto rounded-md border p-2">
                {groups.data.map((group) => (
                  <label key={group.id} className="inline-flex items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-muted/50">
                    <input
                      type="checkbox"
                      checked={mode === "groupChats" ? selectedTargetGroups.includes(group.id) : selectedGroups.includes(group.id)}
                      disabled={mode === "groupChats" && selectedTargetGroups.length >= 50 && !selectedTargetGroups.includes(group.id)}
                      onChange={(event) => {
                        const selected = mode === "groupChats" ? selectedTargetGroups : selectedGroups;
                        const update = mode === "groupChats" ? setSelectedTargetGroups : setSelectedGroups;
                        update(event.target.checked ? [...selected, group.id] : selected.filter((id) => id !== group.id));
                      }}
                    />
                    <span className="min-w-0 flex-1 truncate">{group.subject || group.id}</span>
                    <span className="text-xs text-muted-foreground">{group.size} participantes</span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Nenhum grupo encontrado na instância.</p>
            )}
            <p className="text-xs text-muted-foreground">{mode === "groupChats" ? "Uma mensagem será enviada em cada grupo selecionado. Nenhum participante receberá mensagem privada." : "Os participantes já desautorizados serão ignorados. Confirme a autorização antes de iniciar a campanha."}</p>
          </div>
        )}
        <div>
          <label htmlFor="bulkMessage" className="mb-1 block text-sm font-medium">
            Mensagem
          </label>
          <div className="mb-2 flex flex-wrap items-center gap-1" role="toolbar" aria-label="Formatação da mensagem da campanha">
            {messageFormats.map(({ name, format, icon: Icon }) => (
              <Button key={format} type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={name} title={name} onMouseDown={(event) => event.preventDefault()} onClick={() => applyMessageFormat(format)}>
                <Icon className="h-4 w-4" />
              </Button>
            ))}
            <ChatEmojiPicker label="Inserir emoji na campanha" onSelect={insertMessageText} />
          </div>
          <Textarea ref={messageRef} id="bulkMessage" rows={5} maxLength={MAX_MESSAGE_LENGTH} value={message} onListEdit={setMessage} onChange={(event) => { setMessage(event.target.value); rememberMessageSelection(); }} onSelect={rememberMessageSelection} onBlur={rememberMessageSelection} placeholder="Escreva a mensagem da campanha" />
          <input
            ref={imageInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(event) => {
              chooseImage(event.target.files?.[0]);
              event.currentTarget.value = "";
            }}
          />
          <div
            role="button"
            tabIndex={0}
            onClick={() => imageInputRef.current?.click()}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") imageInputRef.current?.click();
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setDraggingImage(true);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node)) setDraggingImage(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDraggingImage(false);
              chooseImage(event.dataTransfer.files?.[0]);
            }}
            className={`mt-3 flex min-h-24 cursor-pointer items-center justify-center gap-3 rounded-md border border-dashed p-4 text-sm transition-colors ${draggingImage ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}
            aria-label="Adicionar imagem à campanha arrastando ou selecionando um arquivo">
            {imagePreview ? (
              <div className="flex w-full items-center gap-3">
                <img src={imagePreview} alt="Prévia da imagem da campanha" className="h-20 w-20 rounded object-cover" />
                <span className="min-w-0 flex-1 truncate">{image?.name}</span>
                <button
                  type="button"
                  aria-label="Remover imagem"
                  className="rounded p-2 hover:bg-muted"
                  onClick={(event) => {
                    event.stopPropagation();
                    setImage(null);
                  }}>
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <>
                <ImagePlus className="h-5 w-5 text-muted-foreground" />
                <span>Arraste uma imagem aqui ou clique para selecionar · JPG, PNG ou WebP, até {MAX_UPLOAD_LABEL}</span>
              </>
            )}
          </div>
          {mode !== "groupChats" && <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Inserir variável:</span>
            {messageVariables.map((variable) => (
              <Button key={variable.token} type="button" size="sm" variant="outline" onMouseDown={(event) => event.preventDefault()} onClick={() => insertMessageText(variable.token)} title={`${variable.label}: ${variable.token}`}>
                {variable.label}
              </Button>
            ))}
          </div>}
          {mode !== "groupChats" && <p className="mt-2 text-xs text-muted-foreground">As variáveis são substituídas para cada destinatário. Para etiquetas múltiplas, os nomes aparecem separados por vírgula.</p>}
          {message && (
            <div className="mt-3 rounded-md bg-muted/60 p-3">
              <p className="mb-1 text-xs font-medium text-muted-foreground">{mode === "groupChats" ? "Prévia da mensagem para os grupos" : "Prévia com dados de exemplo"}</p>
              <WhatsAppFormattedText text={mode === "groupChats" ? message : previewMessage} className="text-sm" />
            </div>
          )}
          <div className="mt-1 text-right text-xs text-muted-foreground">{message.length}/{MAX_MESSAGE_LENGTH}</div>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={confirmedConsent} onChange={(event) => setConfirmedConsent(event.target.checked)} className="mt-1" />
          <span>{mode === "groupChats" ? "Confirmo que posso publicar esta mensagem nos grupos selecionados." : "Confirmo que os contatos selecionados autorizaram receber esta mensagem."}</span>
        </label>
        <Button
          onClick={createCampaign}
          disabled={
            creating || (!message.trim() && !image) ||
            !confirmedConsent ||
            (mode === "labels" ? !selectedLabels.length : mode === "random" ? !Number(randomCount) || Number(randomCount) > 500 : mode === "groupChats" ? !selectedTargetGroups.length : !selectedGroups.length)
          }>
          <Send className="mr-2 h-4 w-4" />
          Adicionar à fila
        </Button>
      </div>

      <div className="rounded-lg border bg-card p-4">
        <h2 className="mb-4 font-semibold">Campanhas recentes</h2>
        <div className="space-y-3">
          {(campaigns.data || []).map((campaign) => {
            const total = Object.values(campaign.counts || {}).reduce((sum, count) => sum + count, 0);
            const canToggle = campaign.status === "queued" || campaign.status === "processing" || campaign.status === "paused";
            return (
              <article key={campaign.id} className="flex flex-wrap items-start justify-between gap-3 rounded-md border p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{statusLabel[campaign.status] || campaign.status}</span>
                    <span className="text-xs text-muted-foreground">· {campaign.targetType === "groups" ? "Grupos" : "Contatos"}</span>
                    <span className="text-xs text-muted-foreground">
                      {campaign.counts?.sent || 0}/{total} enviados · {campaign.counts?.failed || 0} falhas · a cada{" "}
                      {campaign.intervalSeconds < 60 ? `${campaign.intervalSeconds}s` : `${campaign.intervalSeconds / 60} min`}
                    </span>
                  </div>
                  {campaign.nextSendAt && campaign.status === "queued" && <p className="text-xs">Próximo envio: {new Date(campaign.nextSendAt).toLocaleString("pt-BR")}</p>}
                  {!!campaign.counts?.review && <p className="text-xs text-amber-600">{campaign.counts.review} envios interrompidos — verificar entrega manualmente</p>}
                  {campaign.mediaFileName && <p className="mt-1 text-xs text-muted-foreground">Inclui imagem: {campaign.mediaFileName}</p>}
                  <WhatsAppFormattedText text={campaign.message} className="mt-1 text-sm text-muted-foreground" />
                  <time className="text-xs text-muted-foreground">{new Date(campaign.createdAt).toLocaleString("pt-BR")}</time>
                </div>
                {campaign.status === "completed" && !!campaign.counts?.failed && <Button size="sm" variant="outline" onClick={async()=>{if(!instance||!window.confirm("Verificou que as mensagens com falha não chegaram? Reprocessar pode duplicar mensagens em casos de confirmação incerta."))return;try{await saasApi.post(`/saas/instance/${instance.id}/campaigns/${campaign.id}/retry-failed`,{confirmed:true});invalidate();}catch(e:any){toast.error(e?.response?.data?.error || "Não foi possível reprocessar");}}}>Reprocessar falhas</Button>}
                {canToggle && (
                  <Button type="button" variant="outline" size="sm" onClick={() => setCampaignStatus(campaign.id, campaign.status === "paused" ? "queued" : "paused")}>
                    {campaign.status === "paused" ? <Play className="mr-1.5 h-4 w-4" /> : <Pause className="mr-1.5 h-4 w-4" />}
                    {campaign.status === "paused" ? "Retomar" : "Pausar"}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Excluir campanha de ${new Date(campaign.createdAt).toLocaleString("pt-BR")}`}
                  title={campaign.status === "processing" ? "Pause a campanha antes de excluí-la" : "Excluir campanha"}
                  disabled={campaign.status === "processing"}
                  onClick={() => deleteCampaign(campaign.id)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </article>
            );
          })}
          {!campaigns.data?.length && <p className="py-6 text-center text-sm text-muted-foreground">Nenhuma campanha criada.</p>}
        </div>
      </div>
    </section>
  );
}

