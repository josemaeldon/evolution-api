import { Button } from "@evoapi/design-system/button";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, Copy, Download, Pencil, Plus, Save, Settings2, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import QRCode from "react-qr-code";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { Textarea } from "@/components/ui/textarea";
import { useInstance } from "@/contexts/InstanceContext";
import { api } from "@/lib/queries/api";
import { ChatForm, FormField, FormFieldType, FormSubmission } from "@/types/chat-form";

const fieldTypes: { value: FormFieldType; label: string }[] = [
  { value: "text", label: "Texto curto" },
  { value: "textarea", label: "Texto longo" },
  { value: "email", label: "E-mail" },
  { value: "phone", label: "Telefone" },
  { value: "number", label: "Número" },
  { value: "date", label: "Data" },
  { value: "select", label: "Escolha única" },
  { value: "checkbox", label: "Confirmação" },
];

const newField = (): FormField => ({ id: crypto.randomUUID(), label: "", type: "text", required: true });
type HeaderConfig = { organization: string; subtitle: string; detail: string; contact: string; leftLogo?: string; rightLogo?: string };
const emptyHeader: HeaderConfig = { organization: "", subtitle: "", detail: "", contact: "" };

export default function ChatForms() {
  const { instance } = useInstance();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get("formId"));
  const [creating, setCreating] = useState(false);
  const [editingFormId, setEditingFormId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [mode, setMode] = useState<"single" | "permanent">("single");
  const [contributionEnabled, setContributionEnabled] = useState(false);
  const [contributionAmounts, setContributionAmounts] = useState("");
  const [contributionCustom, setContributionCustom] = useState(false);
  const [headerOpen, setHeaderOpen] = useState(false);
  const [header, setHeader] = useState<HeaderConfig>(emptyHeader);
  const [sharingUrl, setSharingUrl] = useState("");
  const [search, setSearch] = useState("");
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleNumber, setScheduleNumber] = useState("");
  const [scheduleAt, setScheduleAt] = useState("");
  const [fields, setFields] = useState<FormField[]>(() => [newField()]);
  const [page, setPage] = useState(0);
  const [editingSubmissionId, setEditingSubmissionId] = useState<string | null>(null);
  const [editingAnswers, setEditingAnswers] = useState<Record<string, string | boolean>>({});
  const [savingSubmission, setSavingSubmission] = useState(false);
  const { data: forms = [], isLoading } = useQuery<ChatForm[]>({
    queryKey: ["chatForms", instance?.name],
    queryFn: async () => (await api.get(`/forms/${instance?.name}`)).data,
    enabled: !!instance?.name,
  });
  const selected = forms.find((form) => form.id === selectedId);
  const visibleForms = forms.filter((form) => `${form.title} ${form.description || ""}`.toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR")));

  const { data: schedules = [], refetch: refreshSchedules } = useQuery<{ id: string; remoteJid: string; runAt: string; status: string }[]>({
    queryKey: ["chatFormSchedules", instance?.name, selectedId],
    queryFn: async () => (await api.get(`/forms/${instance?.name}/${selectedId}/schedules`)).data,
    enabled: !!instance?.name && !!selectedId,
  });

  useEffect(() => {
    const formId = searchParams.get("formId");
    if (formId && forms.some((form) => form.id === formId)) setSelectedId(formId);
  }, [forms, searchParams]);
  const { data: submissionPage, isLoading: loadingSubmissions } = useQuery<{ items: FormSubmission[]; hasMore: boolean }>({
    queryKey: ["chatFormSubmissions", instance?.name, selectedId, page],
    queryFn: async () => (await api.get(`/forms/${instance?.name}/${selectedId}/submissions`, { params: { page } })).data,
    enabled: !!instance?.name && !!selectedId,
  });
  const submissions = submissionPage?.items || [];

  const exportSubmissions = async () => {
    if (!instance || !selected) return;
    try {
      const response = await api.get(`/forms/${instance.name}/${selected.id}/pdf`, { responseType: "blob" });
      const url = URL.createObjectURL(new Blob([response.data], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `respostas-${selected.title.replace(/[^a-z0-9-]/gi, "-")}.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch { toast.error("Não foi possível gerar o PDF"); }
  };

  const openHeader = async () => {
    if (!instance) return;
    try {
      const { data } = await api.get<HeaderConfig>(`/forms/${instance.name}/header`);
      setHeader({ ...emptyHeader, ...data });
      setHeaderOpen(true);
    } catch { toast.error("Não foi possível carregar o cabeçalho"); }
  };

  const uploadLogo = (side: "leftLogo" | "rightLogo", file?: File) => {
    if (!file) return;
    if (!["image/png", "image/jpeg"].includes(file.type) || file.size > 250000) {
      toast.error("Use PNG ou JPEG de até 250 KB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setHeader((current) => ({ ...current, [side]: String(reader.result) }));
    reader.readAsDataURL(file);
  };

  const saveHeader = async () => {
    if (!instance) return;
    try {
      await api.put(`/forms/${instance.name}/header`, header);
      setHeaderOpen(false);
      toast.success("Cabeçalho salvo");
    } catch { toast.error("Não foi possível salvar o cabeçalho"); }
  };

  const createLink = async () => {
    if (!instance || !selected) return;
    try {
      const { data } = await api.post<{ url: string }>(`/forms/${instance.name}/${selected.id}/link`);
      setSharingUrl(data.url);
    } catch { toast.error("Não foi possível gerar o link"); }
  };

  const downloadQr = () => {
    const svg = document.querySelector("#form-link-qr svg");
    if (!svg || !selected) return;
    const xml = new XMLSerializer().serializeToString(svg);
    const url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }));
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 600;
      canvas.height = 600;
      const context = canvas.getContext("2d");
      if (context) {
        context.fillStyle = "white";
        context.fillRect(0, 0, 600, 600);
        context.drawImage(image, 30, 30, 540, 540);
        const link = document.createElement("a");
        link.href = canvas.toDataURL("image/png");
        link.download = `qrcode-${selected.title.replace(/[^a-z0-9-]/gi, "-")}.png`;
        link.click();
      }
      URL.revokeObjectURL(url);
    };
    image.onerror = () => { URL.revokeObjectURL(url); toast.error("Não foi possível baixar o QR Code"); };
    image.src = url;
  };

  const schedulePdf = async () => {
    if (!instance || !selected) return;
    const digits = scheduleNumber.replace(/\D/g, "");
    if (!/^\d{8,15}$/.test(digits) || !scheduleAt) {
      toast.error("Informe número com DDI, data e horário");
      return;
    }
    try {
      await api.post(`/forms/${instance.name}/${selected.id}/schedules`, { remoteJid: `${digits}@s.whatsapp.net`, runAt: new Date(scheduleAt).toISOString() });
      await refreshSchedules();
      setScheduleOpen(false);
      setScheduleNumber("");
      setScheduleAt("");
      toast.success("Envio do PDF programado");
    } catch (cause: any) { toast.error(cause?.response?.data?.error || "Não foi possível programar o envio"); }
  };

  const startCreate = () => {
    setEditingFormId(null);
    setTitle("");
    setDescription("");
    setMode("single");
    setContributionEnabled(false);
    setContributionAmounts("");
    setContributionCustom(false);
    setFields([newField()]);
    setCreating(true);
  };

  const startEdit = (form: ChatForm) => {
    setEditingFormId(form.id);
    setTitle(form.title);
    setDescription(form.description || "");
    setMode(form.mode || "single");
    setContributionEnabled(Boolean(form.contribution?.enabled));
    setContributionAmounts((form.contribution?.amounts || []).map((cents) => (cents / 100).toFixed(2).replace(".", ",")).join("\n"));
    setContributionCustom(Boolean(form.contribution?.allowCustom));
    setFields(form.fields.map((field) => ({ ...field, options: field.options ? [...field.options] : undefined })));
    setCreating(true);
  };

  const deleteForm = async (form: ChatForm) => {
    if (!instance || !window.confirm(`Excluir o formulário “${form.title}” e os links e respostas associados?`)) return;
    try {
      await api.delete(`/forms/${instance.name}/${form.id}`);
      await queryClient.invalidateQueries({ queryKey: ["chatForms", instance.name] });
      await queryClient.removeQueries({ queryKey: ["chatFormSubmissions", instance.name, form.id] });
      if (selectedId === form.id) { setSelectedId(null); setSearchParams({}, { replace: true }); }
      toast.success("Formulário excluído");
    } catch (cause: any) {
      toast.error(cause?.response?.data?.error || "Não foi possível excluir o formulário");
    }
  };

  const saveSubmission = async (submissionId: string) => {
    if (!instance || !selected || savingSubmission) return;
    setSavingSubmission(true);
    try {
      await api.put(`/forms/${instance.name}/${selected.id}/submissions/${submissionId}`, { answers: editingAnswers });
      await queryClient.invalidateQueries({ queryKey: ["chatFormSubmissions", instance.name, selected.id] });
      setEditingSubmissionId(null);
      toast.success("Resposta atualizada");
    } catch (cause: any) {
      toast.error(cause?.response?.data?.error || "Não foi possível atualizar a resposta");
    } finally {
      setSavingSubmission(false);
    }
  };

  const deleteSubmission = async (submissionId: string) => {
    if (!instance || !selected || !window.confirm("Excluir esta resposta do formulário?")) return;
    try {
      await api.delete(`/forms/${instance.name}/${selected.id}/submissions/${submissionId}`);
      await queryClient.invalidateQueries({ queryKey: ["chatFormSubmissions", instance.name, selected.id] });
      toast.success("Resposta excluída");
    } catch (cause: any) {
      toast.error(cause?.response?.data?.error || "Não foi possível excluir a resposta");
    }
  };

  const updateField = (id: string, update: Partial<FormField>) => setFields((current) => current.map((field) => (field.id === id ? { ...field, ...update } : field)));

  const save = async () => {
    if (!instance || saving) return;
    const clean = fields.map((field) => ({
      ...field,
      label: field.label.trim(),
      ...(field.type === "select" ? { options: (field.options || []).map((option) => option.trim()).filter(Boolean) } : { options: undefined }),
    }));
    if (!title.trim()) { toast.error("Informe o título do formulário"); return; }
    const invalidField = clean.findIndex((field) => !field.label || (field.type === "select" && (field.options?.length || 0) < 2));
    if (invalidField >= 0) {
      toast.error(clean[invalidField].label ? `Campo ${invalidField + 1}: informe pelo menos duas opções` : `Campo ${invalidField + 1}: informe a pergunta ou remova o campo`);
      return;
    }
    const amounts = contributionAmounts.split(/[\n;]+/).map((value) => value.trim()).filter(Boolean).map((value) => Math.round(Number(value.replace(",", ".")) * 100));
    if (contributionEnabled && (amounts.some((amount) => !Number.isInteger(amount) || amount < 1 || amount > 99999999999) || (!amounts.length && !contributionCustom))) {
      toast.error("Configure valores Pix válidos ou habilite outro valor"); return;
    }
    const payload = { title: title.trim(), description: description.trim(), fields: clean, mode, contribution: { enabled: contributionEnabled, amounts, allowCustom: contributionCustom } };
    setSaving(true);
    try {
      const response = editingFormId
        ? await api.put<ChatForm>(`/forms/${instance.name}/${editingFormId}`, payload)
        : await api.post<ChatForm>(`/forms/${instance.name}`, payload);
      await queryClient.invalidateQueries({ queryKey: ["chatForms", instance.name] });
      setSelectedId(response.data.id);
      setSearchParams({ formId: response.data.id }, { replace: true });
      setPage(0);
      setCreating(false);
      setTitle("");
      setDescription("");
      setFields([newField()]);
      setEditingFormId(null);
      toast.success(editingFormId ? "Formulário atualizado" : "Formulário criado");
    } catch (cause: any) {
      toast.error(cause?.response?.data?.error || "Não foi possível criar o formulário");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Formulários</h1>
          <p className="mt-1 text-sm text-muted-foreground">Crie modelos compartilhados com sua empresa, reutilize-os em novos envios e acompanhe as respostas.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={openHeader}><Settings2 className="mr-2 h-4 w-4" /> Configurar Cabeçalho</Button>
          <Button onClick={startCreate}><Plus className="mr-2 h-4 w-4" /> Criar formulário</Button>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(240px,320px)_minmax(0,1fr)]">
        <aside className="space-y-2">
          <Input aria-label="Buscar formulários" placeholder="Buscar formulários..." value={search} onChange={(event) => setSearch(event.target.value)} />
          {isLoading && <p className="text-sm text-muted-foreground">Carregando formulários...</p>}
          {!isLoading && !forms.length && <p className="rounded-xl border p-5 text-sm text-muted-foreground">Nenhum formulário criado.</p>}
          {!isLoading && forms.length > 0 && !visibleForms.length && <p className="rounded-xl border p-5 text-sm text-muted-foreground">Nenhum formulário encontrado.</p>}
          {visibleForms.map((form) => (
            <button
              key={form.id}
              type="button"
              onClick={() => {
                setSelectedId(form.id);
                setSearchParams({ formId: form.id }, { replace: true });
                setPage(0);
              }}
              className={`flex w-full items-start gap-3 rounded-xl border p-4 text-left transition-colors hover:bg-accent ${selectedId === form.id ? "border-primary bg-primary/5" : "bg-card"}`}>
              <ClipboardList className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <span className="min-w-0">
                <span className="block truncate font-medium">{form.title}</span>
                <span className="text-xs text-muted-foreground">
                  {form.fields.length} campos · {form.mode === "permanent" ? "Permanente" : "Link único"} · {new Date(form.createdAt).toLocaleDateString("pt-BR")}
                </span>
              </span>
            </button>
          ))}
        </aside>

        <section className="min-w-0 rounded-xl border bg-card p-5 sm:p-6">
          {!selected && (
            <p className="text-sm text-muted-foreground">
              Selecione um formulário para consultar as respostas. Para enviá-lo, abra uma conversa e escolha “Formulário” em “Enviar mensagem interativa”.
            </p>
          )}
          {selected && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold">{selected.title}</h2>
                  {selected.description && <p className="mt-2 text-sm text-muted-foreground">{selected.description}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={createLink}><Copy className="mr-1 h-4 w-4" /> Link e QR Code</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => setScheduleOpen(true)}>Programar PDF</Button>
                  <Button type="button" variant="outline" size="sm" onClick={exportSubmissions}><Download className="mr-1 h-4 w-4" /> Exportar PDF</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => startEdit(selected)}><Pencil className="mr-1 h-4 w-4" /> Editar</Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => deleteForm(selected)}><Trash2 className="mr-1 h-4 w-4" /> Excluir</Button>
                </div>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">{selected.mode === "permanent" ? "Link permanente: aceita várias respostas." : "Cada link aceita uma resposta; gere um novo para cada compartilhamento."}</p>
              {schedules.length > 0 && <div className="mt-5 rounded-lg border p-4">
                <h3 className="text-sm font-medium">PDFs programados</h3>
                <div className="mt-2 space-y-2">{schedules.map((job) => <div key={job.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>{job.remoteJid.split("@")[0]} · {new Date(job.runAt).toLocaleString("pt-BR")} · {job.status === "queued" ? "Aguardando" : job.status === "sent" ? "Envio solicitado" : job.status === "failed" ? "Falhou" : job.status === "uncertain" ? "Resultado incerto" : job.status === "cancelled" ? "Cancelado" : "Enviando"}</span>
                  {job.status === "queued" && <Button size="sm" variant="ghost" onClick={async () => { await api.delete(`/forms/${instance?.name}/${selected.id}/schedules/${job.id}`); await refreshSchedules(); }}>Cancelar</Button>}
                </div>)}</div>
              </div>}
              <div className="mt-5 border-t pt-5">
                <h3 className="font-medium">Respostas por contato</h3>
                {loadingSubmissions && <p className="mt-3 text-sm text-muted-foreground">Carregando respostas...</p>}
                {!loadingSubmissions && !submissions.length && <p className="mt-3 text-sm text-muted-foreground">Ainda não há respostas.</p>}
                <div className="mt-3 space-y-3">
                  {submissions.map((submission) => (
                    <article key={submission.id} className="rounded-lg border p-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-1">
                        <strong>{submission.contactName}</strong>
                        <time className="text-xs text-muted-foreground">{new Date(submission.createdAt).toLocaleString("pt-BR")}</time>
                      </div>
                      <p className="text-xs text-muted-foreground">{submission.remoteJid === "manual" ? "Resposta pelo link" : submission.remoteJid.split("@")[0]}</p>
                      {submission.payment && <p className="mt-1 text-xs font-medium">Pix: {submission.payment.status === "paid" ? "Pago" : "Pendente"} · R$ {submission.payment.charge.amount?.replace(".", ",")}</p>}
                      <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                        {submission.fields.map((field) => (
                          <div key={field.id} className="min-w-0">
                            <dt className="text-xs text-muted-foreground">{field.label}</dt>
                            {editingSubmissionId === submission.id ? (
                              field.type === "checkbox" ? (
                                <label className="mt-1 flex items-center gap-2 text-sm">
                                  <input type="checkbox" checked={editingAnswers[field.id] === true} onChange={(event) => setEditingAnswers((current) => ({ ...current, [field.id]: event.target.checked }))} /> Sim
                                </label>
                              ) : field.type === "date" ? (
                                <div className="mt-1"><DatePicker value={String(editingAnswers[field.id] || "")} onChange={(value) => setEditingAnswers((current) => ({ ...current, [field.id]: value }))} required={field.required} inline /></div>
                              ) : field.type === "textarea" ? (
                                <Textarea className="mt-1" value={String(editingAnswers[field.id] || "")} onChange={(event) => setEditingAnswers((current) => ({ ...current, [field.id]: event.target.value }))} />
                              ) : field.type === "select" ? (
                                <select className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm" value={String(editingAnswers[field.id] || "")} onChange={(event) => setEditingAnswers((current) => ({ ...current, [field.id]: event.target.value }))}>
                                  <option value="">Selecione</option>{field.options?.map((option) => <option key={option} value={option}>{option}</option>)}
                                </select>
                              ) : (
                                <Input className="mt-1" type={field.type === "phone" ? "tel" : field.type === "number" ? "number" : field.type === "email" ? "email" : "text"} value={String(editingAnswers[field.id] || "")} onChange={(event) => setEditingAnswers((current) => ({ ...current, [field.id]: event.target.value }))} />
                              )
                            ) : (
                              <dd className="break-words text-sm">
                                {submission.answers[field.id] === true ? "Sim" : submission.answers[field.id] === false ? "Não" : submission.answers[field.id] || "—"}
                              </dd>
                            )}
                          </div>
                        ))}
                      </dl>
                      <div className="mt-3 flex justify-end gap-2">
                        {editingSubmissionId === submission.id ? (
                          <>
                            <Button type="button" variant="ghost" size="sm" onClick={() => setEditingSubmissionId(null)}><X className="mr-1 h-4 w-4" /> Cancelar</Button>
                            <Button type="button" size="sm" disabled={savingSubmission} onClick={() => saveSubmission(submission.id)}><Save className="mr-1 h-4 w-4" /> Salvar</Button>
                          </>
                        ) : (
                          <>
                            <Button type="button" variant="outline" size="sm" onClick={() => { setEditingSubmissionId(submission.id); setEditingAnswers({ ...submission.answers }); }}><Pencil className="mr-1 h-4 w-4" /> Editar</Button>
                            <Button type="button" variant="ghost" size="sm" onClick={() => deleteSubmission(submission.id)}><Trash2 className="mr-1 h-4 w-4" /> Excluir</Button>
                          </>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
                {(page > 0 || submissionPage?.hasMore) && (
                  <div className="mt-4 flex items-center justify-between gap-3">
                    <Button type="button" variant="outline" disabled={page === 0 || loadingSubmissions} onClick={() => setPage((current) => current - 1)}>
                      Anterior
                    </Button>
                    <span className="text-xs text-muted-foreground">Página {page + 1}</span>
                    <Button type="button" variant="outline" disabled={!submissionPage?.hasMore || loadingSubmissions} onClick={() => setPage((current) => current + 1)}>
                      Próxima
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      <Dialog open={creating} onOpenChange={(open) => { setCreating(open); if (!open) setEditingFormId(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingFormId ? "Editar formulário" : "Criar formulário"}</DialogTitle>
            <DialogDescription>{editingFormId ? "Atualize as informações e os campos do formulário." : "Defina as perguntas que o contato deverá responder."}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <label className="block space-y-1 text-sm font-medium">Título do formulário
              <Input placeholder="Ex.: Intenção de Missa" maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} />
            </label>
            <label className="block space-y-1 text-sm font-medium">Descrição (opcional)
              <Textarea maxLength={1000} value={description} onChange={(event) => setDescription(event.target.value)} />
            </label>
            <fieldset className="space-y-2 rounded-xl border p-4">
              <legend className="px-1 text-sm font-medium">Como o formulário será usado?</legend>
              <label className="flex items-start gap-2 text-sm"><input type="radio" name="formMode" checked={mode === "single"} onChange={() => setMode("single")} /> <span><strong>Único por envio</strong><br /><span className="text-muted-foreground">Cada link aceita uma resposta. Gere um link novo para cada conversa ou compartilhamento.</span></span></label>
              <label className="flex items-start gap-2 text-sm"><input type="radio" name="formMode" checked={mode === "permanent"} onChange={() => setMode("permanent")} /> <span><strong>Permanente</strong><br /><span className="text-muted-foreground">O mesmo link pode receber várias respostas.</span></span></label>
            </fieldset>
            <p className="text-xs text-muted-foreground">Para separar o PDF em seções como no exemplo, use uma pergunta “Escolha única” para a categoria. A primeira lista de escolha organiza as respostas no PDF.</p>
            {fields.map((field, index) => (
              <div key={field.id} className="space-y-3 rounded-xl border p-4">
                <div className="flex items-center justify-between">
                  <strong className="text-sm">Campo {index + 1}</strong>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remover campo"
                    disabled={fields.length === 1}
                    onClick={() => setFields((current) => current.filter((item) => item.id !== field.id))}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <Input
                  aria-label={`Pergunta ${index + 1}`}
                  placeholder="Pergunta ou nome do campo"
                  maxLength={120}
                  value={field.label}
                  onChange={(event) => updateField(field.id, { label: event.target.value })}
                />
                <div className="flex flex-wrap gap-3">
                  <select
                    aria-label={`Tipo do campo ${index + 1}`}
                    className="h-10 min-w-40 flex-1 rounded-md border bg-background px-3 text-sm"
                    value={field.type}
                    onChange={(event) => updateField(field.id, { type: event.target.value as FormFieldType, options: event.target.value === "select" ? ["", ""] : undefined })}>
                    {fieldTypes.map((type) => (
                      <option key={type.value} value={type.value}>
                        {type.label}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={field.required} onChange={(event) => updateField(field.id, { required: event.target.checked })} /> Obrigatório
                  </label>
                </div>
                {field.type === "select" && (
                  <Textarea
                    aria-label={`Opções do campo ${index + 1}`}
                    placeholder="Uma opção por linha"
                    value={(field.options || []).join("\n")}
                    onChange={(event) => updateField(field.id, { options: event.target.value.split("\n") })}
                  />
                )}
              </div>
            ))}
            <fieldset className="space-y-3 rounded-xl border p-4">
              <legend className="px-1 text-sm font-medium">Colaboração via Pix</legend>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={contributionEnabled} onChange={(event) => setContributionEnabled(event.target.checked)} /> Oferecer colaboração ao responder</label>
              {contributionEnabled && <>
                <p className="text-xs text-muted-foreground">Usa o provedor e a conta selecionados em Cobranças da instância. O visitante paga na página Pix após enviar as respostas.</p>
                <label className="block space-y-1 text-sm">Valores sugeridos em R$ (um por linha)
                  <Textarea placeholder={"10,00\n25,00\n50,00"} value={contributionAmounts} onChange={(event) => setContributionAmounts(event.target.value)} />
                </label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={contributionCustom} onChange={(event) => setContributionCustom(event.target.checked)} /> Permitir outro valor</label>
              </>}
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={fields.length >= 20} onClick={() => setFields((current) => [...current, newField()])}>
                <Plus className="mr-2 h-4 w-4" /> Adicionar campo
              </Button>
              <Button type="button" variant="outline" disabled={fields.length >= 20 || fields.some((field) => field.type === "select")} onClick={() => setFields((current) => [{ id: crypto.randomUUID(), label: "Categoria", type: "select", required: true, options: ["Categoria 1", "Categoria 2"] }, ...current.filter((field) => field.label.trim())])}>
                Adicionar categorias
              </Button>
              <Button type="button" disabled={saving} onClick={save}>
                {saving ? "Salvando..." : editingFormId ? "Salvar alterações" : "Salvar formulário"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={headerOpen} onOpenChange={setHeaderOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader><DialogTitle>Configurar Cabeçalho</DialogTitle><DialogDescription>Identificação central e dois logotipos para o PDF de respostas.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            {([ ["organization", "Organização"], ["subtitle", "Subtítulo"], ["detail", "Identificação"], ["contact", "Contato"] ] as const).map(([key, label]) => <label key={key} className="block space-y-1 text-sm">{label}<Input value={header[key]} maxLength={180} onChange={(event) => setHeader((current) => ({ ...current, [key]: event.target.value }))} /></label>)}
            <div className="grid gap-4 sm:grid-cols-2">{([ ["leftLogo", "Logo esquerda"], ["rightLogo", "Logo direita"] ] as const).map(([key, label]) => <div key={key} className="space-y-2 rounded-lg border p-3 text-sm">
              <label>{label}<Input type="file" accept="image/png,image/jpeg" onChange={(event) => uploadLogo(key, event.target.files?.[0])} /></label>
              {header[key] && <><img src={header[key]} alt={label} className="h-20 w-full object-contain" /><Button size="sm" variant="ghost" onClick={() => setHeader((current) => ({ ...current, [key]: undefined }))}>Remover</Button></>}
            </div>)}</div>
            <Button onClick={saveHeader}>Salvar cabeçalho</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!sharingUrl} onOpenChange={(open) => { if (!open) setSharingUrl(""); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Link do formulário</DialogTitle><DialogDescription>Compartilhe o link ou baixe o QR Code deste formulário.</DialogDescription></DialogHeader>
          <div className="space-y-4">
            <Input aria-label="Link do formulário" readOnly value={sharingUrl} onFocus={(event) => event.target.select()} />
            <div id="form-link-qr" className="flex justify-center rounded-xl bg-white p-5">{sharingUrl && <QRCode value={sharingUrl} size={220} />}</div>
            <div className="flex flex-wrap gap-2"><Button onClick={async () => { try { await navigator.clipboard.writeText(sharingUrl); toast.success("Link copiado"); } catch { toast.error("Selecione e copie o link acima"); } }}><Copy className="mr-2 h-4 w-4" /> Copiar link</Button><Button variant="outline" onClick={downloadQr}><Download className="mr-2 h-4 w-4" /> Baixar QR Code</Button></div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={scheduleOpen} onOpenChange={setScheduleOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Programar envio do PDF</DialogTitle><DialogDescription>O PDF será gerado na data escolhida com as respostas disponíveis naquele momento.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <label className="block space-y-1 text-sm">WhatsApp do contato com DDI<Input type="tel" placeholder="5591999999999" value={scheduleNumber} onChange={(event) => setScheduleNumber(event.target.value)} /></label>
            <label className="block space-y-1 text-sm">Data e horário<Input type="datetime-local" value={scheduleAt} onChange={(event) => setScheduleAt(event.target.value)} /></label>
            <Button onClick={schedulePdf}>Programar envio</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
