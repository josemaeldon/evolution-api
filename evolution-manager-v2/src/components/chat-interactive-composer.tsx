import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ListChecks } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@evoapi/design-system/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/queries/api";
import { ContentPortal } from "@/types/portal";
import { ChatForm } from "@/types/chat-form";
import { AutomationFlow } from "@/types/automation";

type Kind = "buttons" | "sicoob" | "list" | "poll" | "flow" | "form" | "portal" | "automation";

type Props = {
  instanceName: string;
  token: string;
  integration: string;
  remoteJid: string;
  recipientName?: string;
};

const routes: Record<Kind, string> = {
  buttons: "sendButtons",
  sicoob: "sendButtons",
  list: "sendList",
  poll: "sendPoll",
  flow: "sendFlow",
  form: "sendButtons",
  portal: "sendButtons",
  automation: "sendButtons",
};

const labels: Record<Kind, string> = {
  buttons: "Botões",
  sicoob: "Cobrança Pix",
  list: "Lista",
  poll: "Enquete",
  flow: "Flow do WhatsApp",
  form: "Formulário",
  portal: "Portal",
  automation: "Automação",
};

export function ChatInteractiveComposer({ instanceName, token, integration, remoteJid }: Props) {
  const business = integration === "WHATSAPP-BUSINESS";
  const supported = business || integration === "WHATSAPP-BAILEYS";
  const group = remoteJid.endsWith("@g.us");
  const kinds: Kind[] = group ? ["poll"] : business ? ["buttons", "list", "flow", "form", "portal", "automation"] : ["buttons", "sicoob", "list", "poll", "form", "portal", "automation"];
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [formId, setFormId] = useState("");
  const [automationId, setAutomationId] = useState("");
  const { data: automations = [] } = useQuery<AutomationFlow[]>({
    queryKey: ["automations", instanceName],
    queryFn: async () => (await api.get(`/automations/${instanceName}`)).data,
    enabled: open && !!instanceName,
  });
  const { data: forms = [] } = useQuery<ChatForm[]>({
    queryKey: ["chatForms", instanceName],
    queryFn: async () => (await api.get(`/forms/${instanceName}`)).data,
    enabled: open && !!instanceName,
  });
  const { data: portal, isLoading: portalLoading, isError: portalError } = useQuery<ContentPortal | null>({
    queryKey: ["portal", instanceName],
    queryFn: async () => (await api.get("/portal/" + encodeURIComponent(instanceName))).data,
    enabled: open && !!instanceName && !group,
    staleTime: 0,
  });
  const portalUrl = window.location.origin + "/manager/portal/" + encodeURIComponent(instanceName);
  const selectedForm = forms.find((form) => form.id === formId);
  const [kind, setKind] = useState<Kind>(group ? "poll" : "buttons");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [cta, setCta] = useState("");
  const [items, setItems] = useState<string[]>(["", ""]);
  const [flowId, setFlowId] = useState("");
  const [screenId, setScreenId] = useState("");
  // Store integer cents as digits; format only for display and serialize without grouping.
  const [amount, setAmount] = useState("");
  const formattedAmount = amount ? (Number(amount) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "";
  const apiAmount = amount ? (Number(amount) / 100).toFixed(2) : "";
  const [payerEmail, setPayerEmail] = useState("");
  const [selectableCount, setSelectableCount] = useState(1);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const pendingRequestRef = useRef<{ signature: string; id: string } | null>(null);
  const [error, setError] = useState("");

  if (!supported || (business && group)) return null;

  const entries = items.map((item) => item.trim()).filter(Boolean);
  const valid =
    kind === "automation"
      ? Boolean(automations.some((flow) => flow.id === automationId))
      : kind === "portal"
      ? Boolean(portal?.published && !portalError && !portalLoading)
      : kind === "form"
      ? Boolean(selectedForm)
      : kind === "flow"
        ? Boolean(flowId.trim() && body.trim() && cta.trim())
        : kind === "sicoob"
          ? Boolean(/^\d{1,8}\.\d{2}$/.test(apiAmount) && Number(apiAmount) > 0 && body.length <= 140 && title.trim().length > 0 && title.trim().length <= 60)
          : kind === "poll"
            ? Boolean(title.trim() && entries.length >= 2 && selectableCount >= 1 && selectableCount <= entries.length)
            : kind === "list"
              ? Boolean(title.trim() && body.trim() && cta.trim() && entries.length > 0)
              : Boolean(title.trim() && entries.length > 0);

  const send = async () => {
    if (!valid || sendingRef.current) return;
    sendingRef.current = true;
    const signature = JSON.stringify({ remoteJid, kind, title, body, cta, items, flowId, screenId, formId, automationId, amount, selectableCount });
    const clientRequestId = pendingRequestRef.current?.signature === signature ? pendingRequestRef.current.id : crypto.randomUUID();
    pendingRequestRef.current = { signature, id: clientRequestId };
    setSending(true);
    setError("");
    const number = remoteJid.split("@")[0];
    try {
      if (kind === "automation") {
        await api.post(`/automations/${instanceName}/${automationId}/start`, { remoteJid, clientRequestId }, { headers: { apikey: token } });
        pendingRequestRef.current = null;
        await Promise.all([queryClient.invalidateQueries({ queryKey: ["chats", "findMessages"] }), queryClient.invalidateQueries({ queryKey: ["chats", "findChats"] })]);
        setOpen(false);
        setAutomationId("");
        return;
      }
      if (kind === "sicoob") {
        await api.post(`/pix/create-sicoob/${instanceName}`, { remoteJid, title: title.trim(), amount: apiAmount, description: body.trim(), payerEmail: payerEmail.trim() }, { headers: { apikey: token } });
        pendingRequestRef.current = null;
        await Promise.all([queryClient.invalidateQueries({ queryKey: ["chats", "findMessages"] }), queryClient.invalidateQueries({ queryKey: ["chats", "findChats"] })]);
        setOpen(false);
        setAmount("");
        setTitle("");
        setBody("");
        return;
      }
      let formUrl = "";
      if (kind === "form") {
        const response = selectedForm?.mode === "permanent"
          ? await api.post(`/forms/${instanceName}/${formId}/link`)
          : await api.post(`/forms/${instanceName}/${formId}/invite`, { remoteJid });
        formUrl = response.data.url;
      }
      const payload =
        kind === "portal"
          ? { number, title: title.trim() || portal!.title.slice(0, 60), description: body.trim() || "Acesse nosso portal e acompanhe os informativos.", buttons: [{ type: "url", displayText: cta.trim() || "Abrir portal", url: portalUrl }] }
          : kind === "form"
          ? {
              number,
              title: selectedForm!.title,
              description: selectedForm!.description || "Preencha o formulário no botão abaixo.",
              buttons: [{ type: "url", displayText: "Abrir formulário", url: formUrl }],
            }
          : kind === "buttons"
            ? { number, title: title.trim(), buttons: entries.map((displayText, index) => ({ type: "reply", displayText, id: `reply_${index + 1}` })) }
            : kind === "list"
              ? {
                  number,
                  title: title.trim(),
                  description: body.trim(),
                  buttonText: cta.trim(),
                  sections: [{ title: title.trim().slice(0, 24), rows: entries.map((rowTitle, index) => ({ title: rowTitle, description: "", rowId: `row_${index + 1}` })) }],
                }
              : kind === "poll"
                ? { number, name: title.trim(), selectableCount, values: entries }
                : { number, flowId: flowId.trim(), body: body.trim(), cta: cta.trim(), ...(title.trim() && { header: title.trim() }), ...(screenId.trim() && { screenId: screenId.trim() }) };
      await api.post(`/message/${routes[kind]}/${instanceName}`, { ...payload, clientRequestId }, { headers: { apikey: token } });
      pendingRequestRef.current = null;
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["chats", "findMessages"] }), queryClient.invalidateQueries({ queryKey: ["chats", "findChats"] })]);
      setOpen(false);
      setTitle("");
      setBody("");
      setCta("");
      setItems(["", ""]);
      setFlowId("");
      setScreenId("");
      setFormId("");
      setAutomationId("");
      setAmount("");
    } catch (cause: any) {
      setError(cause?.response?.data?.response?.message || cause?.response?.data?.message || cause?.message || "Não foi possível enviar a mensagem.");
    } finally {
      setSending(false);
      sendingRef.current = false;
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="icon" variant="ghost" title="Enviar mensagem interativa" aria-label="Enviar mensagem interativa" className="h-9 w-9 flex-shrink-0">
          <ListChecks className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Enviar mensagem interativa</DialogTitle>
          <DialogDescription>Escolha o formato e preencha os dados que o contato receberá.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          {kinds.map((option) => (
            <Button
              key={option}
              type="button"
              variant={kind === option ? "default" : "outline"}
              size="sm"
              onClick={() => {
                setKind(option);
                setError("");
              }}>
              {labels[option]}
            </Button>
          ))}
        </div>
        <div className="grid gap-3">
          {kind === "form" && (
            <div className="space-y-2">
              <label htmlFor="saved-form" className="text-sm font-medium">
                Formulário para enviar
              </label>
              <select id="saved-form" value={formId} onChange={(event) => setFormId(event.target.value)} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
                <option value="">Selecione um formulário</option>
                {forms.map((form) => (
                  <option key={form.id} value={form.id}>
                    {form.title}
                  </option>
                ))}
              </select>
              {!forms.length && <p className="text-sm text-muted-foreground">Crie um formulário no menu Formulários do chat.</p>}
            </div>
          )}
          {kind === "automation" && (
            <div className="space-y-2">
              <label htmlFor="saved-automation" className="text-sm font-medium">Fluxo de automação</label>
              <select id="saved-automation" value={automationId} onChange={(event) => setAutomationId(event.target.value)} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
                <option value="">Selecione um fluxo</option>
                {automations.map((flow) => <option key={flow.id} value={flow.id}>{flow.name}</option>)}
              </select>
              {!automations.length && <p className="text-sm text-muted-foreground">Crie um fluxo no menu Automação.</p>}
              <p className="text-xs text-muted-foreground">A primeira etapa será enviada agora. As respostas do contato seguirão as conexões dos botões.</p>
            </div>
          )}
          {kind === "portal" && (
            <div className="space-y-2 rounded-lg border p-3 text-sm">
              {portalLoading ? <p>Carregando portal...</p> : portalError ? <p role="alert">Não foi possível consultar o portal.</p> : portal?.published ? <><p className="font-medium">{portal.title}</p><p className="break-all text-muted-foreground">{portalUrl}</p><p>O contato receberá um botão para acessar o portal público.</p></> : <p>Publique o portal no menu Portal antes de enviar.</p>}
            </div>
          )}
          {kind !== "flow" && kind !== "form" && kind !== "automation" && (
            <Input
              aria-label={kind === "poll" ? "Pergunta da enquete" : "Título"}
              placeholder={kind === "portal" ? "Título opcional (nome do portal)" : kind === "poll" ? "Pergunta da enquete" : kind === "sicoob" ? "Título da cobrança" : "Título"}
              maxLength={60}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          )}
          {kind === "flow" && (
            <>
              <p className="text-sm text-muted-foreground">Informe o ID de um Flow publicado no WhatsApp Manager.</p>
              <Input aria-label="ID do Flow" placeholder="ID do Flow publicado" value={flowId} onChange={(event) => setFlowId(event.target.value)} />
              <Input aria-label="Cabeçalho opcional" placeholder="Cabeçalho (opcional)" maxLength={60} value={title} onChange={(event) => setTitle(event.target.value)} />
              <Input aria-label="Tela inicial opcional" placeholder="ID da tela inicial (opcional)" value={screenId} onChange={(event) => setScreenId(event.target.value)} />
            </>
          )}
          {(kind === "list" || kind === "flow" || kind === "sicoob" || kind === "portal") && (
            <Textarea
              aria-label="Texto da mensagem"
              placeholder={kind === "sicoob" ? "Descrição da cobrança (opcional)" : "Texto da mensagem"}
              maxLength={kind === "sicoob" ? 140 : 1024}
              value={body}
              onListEdit={kind === "sicoob" ? undefined : setBody}
              onChange={(event) => setBody(event.target.value)}
            />
          )}
          {(kind === "list" || kind === "flow" || kind === "portal") && <Input aria-label="Texto do botão" placeholder="Texto do botão" maxLength={20} value={cta} onChange={(event) => setCta(event.target.value)} />}
          {kind === "sicoob" && (
            <>
              <Input aria-label="Valor da cobrança Pix" placeholder="R$ 0,00" inputMode="numeric" value={formattedAmount} onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
                if (digits.length <= 10) setAmount(digits === "0" ? "" : digits);
              }} />
              <Input type="email" aria-label="E-mail do pagador" placeholder="E-mail do pagador (Stripe/Mercado Pago)" value={payerEmail} onChange={e=>setPayerEmail(e.target.value)} />
              <p className="text-xs text-muted-foreground">O contato receberá um botão para copiar o código Pix e um link de pagamento do provedor padrão. Stripe e Mercado Pago exigem o e-mail do pagador.</p>
            </>
          )}
          {kind !== "flow" && kind !== "sicoob" && kind !== "form" && kind !== "portal" && kind !== "automation" && (
            <div className="grid gap-2">
              <span className="text-sm font-medium">{kind === "poll" ? "Opções" : kind === "list" ? "Itens da lista" : "Botões"}</span>
              {items.map((item, index) => (
                <div key={index} className="flex gap-2">
                  <Input
                    aria-label={`Opção ${index + 1}`}
                    placeholder={`Opção ${index + 1}`}
                    maxLength={kind === "list" ? 24 : 20}
                    value={item}
                    onChange={(event) => setItems((current) => current.map((value, position) => (position === index ? event.target.value : value)))}
                  />
                  {items.length > (kind === "poll" ? 2 : 1) && (
                    <Button type="button" variant="outline" onClick={() => setItems((current) => current.filter((_, position) => position !== index))}>
                      Remover
                    </Button>
                  )}
                </div>
              ))}
              {items.length < (kind === "buttons" ? 3 : 10) && (
                <Button type="button" variant="outline" onClick={() => setItems((current) => [...current, ""])}>
                  Adicionar opção
                </Button>
              )}
            </div>
          )}
          {kind === "poll" && (
            <label className="text-sm">
              Máximo de escolhas
              <Input type="number" min={1} max={Math.max(1, entries.length)} value={selectableCount} onChange={(event) => setSelectableCount(Number(event.target.value))} />
            </label>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="button" disabled={!valid || sending} onClick={send}>
            {sending ? "Enviando..." : `Enviar ${labels[kind].toLowerCase()}`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

