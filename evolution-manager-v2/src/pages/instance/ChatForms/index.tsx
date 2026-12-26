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
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "@/lib/upload-limits";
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
const defaultConfirmationMessage = "Respostas enviadas. Obrigado!";
type PaymentAccount = { id: string; accountName: string; provider: string; selected: boolean };
type PdfFilters = { section?: string; answers: Record<string, string | boolean> };
type PdfOptions = { fieldIds: string[]; filters: PdfFilters };
type PdfSchedule = { id: string; remoteJid: string; runAt: string; status: string; recurrence: "once" | "daily" | "weekly" | "monthly"; sentAt: string | null; options: PdfOptions | null };
const emptyHeader: HeaderConfig = { organization: "", subtitle: "", detail: "", contact: "" };
const dateFilterToInput = (value: string) => { const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value); return match ? `${match[3]}-${match[2]}-${match[1]}` : value; };
const dateFilterFromInput = (value: string) => { const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value); return match ? `${match[3]}/${match[2]}/${match[1]}` : ""; };
const dateTimeToInput = (value: string) => { const date = new Date(value); const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000); return local.toISOString().slice(0, 16); };

function FormFilters({ form, section, answers, onSectionChange, onAnswerChange, lockedAnswerIds = [] }: {
  form: ChatForm;
  section: string;
  answers: Record<string, string>;
  onSectionChange: (value: string) => void;
  onAnswerChange: (id: string, value: string) => void;
  lockedAnswerIds?: string[];
}) {
  return <div className="space-y-3 rounded-xl border bg-muted/20 p-4">
    <p className="text-sm font-medium">Filtrar respostas</p>
    <div className="grid gap-3 sm:grid-cols-2">
      {!!form.sections?.length && <label className="space-y-1 text-xs">Seção
        <select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={section} onChange={(event) => onSectionChange(event.target.value)}>
          <option value="">Todas as seções</option>{form.sections.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>}
      {form.fields.map((field) => <label key={field.id} className="space-y-1 text-xs">{field.label}
        {field.type === "date" ? <Input type="date" disabled={lockedAnswerIds.includes(field.id)} value={dateFilterToInput(answers[field.id] || "")} onChange={(event) => onAnswerChange(field.id, dateFilterFromInput(event.target.value))} /> : field.type === "select" || field.type === "checkbox" ? <select disabled={lockedAnswerIds.includes(field.id)} className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={answers[field.id] || ""} onChange={(event) => onAnswerChange(field.id, event.target.value)}>
          <option value="">Qualquer valor</option>
          {field.type === "checkbox" ? <><option value="true">Sim</option><option value="false">Não</option></> : field.options?.map((option) => <option key={option} value={option}>{option}</option>)}
        </select> : <Input disabled={lockedAnswerIds.includes(field.id)} placeholder="Valor exato" value={answers[field.id] || ""} onChange={(event) => onAnswerChange(field.id, event.target.value)} />}
      </label>)}
    </div>
  </div>;
}

function PdfFieldPicker({ form, selectedIds, onChange }: { form: ChatForm; selectedIds: string[]; onChange: (ids: string[]) => void }) {
  return <fieldset className="space-y-2 rounded-xl border p-4">
    <legend className="px-1 text-sm font-medium">Dados exibidos no PDF</legend>
    <p className="text-xs text-muted-foreground">O PDF mostra somente os dados, sem os rótulos dos campos.</p>
    <div className="grid gap-2 sm:grid-cols-2">{form.fields.map((field) => <label key={field.id} className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={selectedIds.includes(field.id)} onChange={(event) => onChange(event.target.checked ? [...selectedIds, field.id] : selectedIds.filter((id) => id !== field.id))} />{field.label}
    </label>)}</div>
  </fieldset>;
}

export default function ChatForms() {
  const { instance } = useInstance();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get("formId"));
  const [detailTab, setDetailTab] = useState<"responses" | "schedules">("responses");
  const [creating, setCreating] = useState(false);
  const [editingFormId, setEditingFormId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [confirmationMessage, setConfirmationMessage] = useState(defaultConfirmationMessage);
  const [mode, setMode] = useState<"single" | "permanent">("single");
  const [sectionsText, setSectionsText] = useState("");
  const [contributionEnabled, setContributionEnabled] = useState(false);
  const [contributionAmounts, setContributionAmounts] = useState("");
  const [contributionCustom, setContributionCustom] = useState(false);
  const [contributionAccount, setContributionAccount] = useState("");
  const [headerOpen, setHeaderOpen] = useState(false);
  const [header, setHeader] = useState<HeaderConfig>(emptyHeader);
  const [sharingUrl, setSharingUrl] = useState("");
  const [search, setSearch] = useState("");
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [scheduleNumber, setScheduleNumber] = useState("");
  const [scheduleAt, setScheduleAt] = useState("");
  const [scheduleRecurrence, setScheduleRecurrence] = useState<"once" | "daily" | "weekly" | "monthly">("once");
  const [scheduleSection, setScheduleSection] = useState("");
  const [scheduleAnswers, setScheduleAnswers] = useState<Record<string, string>>({});
  const [scheduleFieldIds, setScheduleFieldIds] = useState<string[] | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [filterSection, setFilterSection] = useState("");
  const [filterAnswers, setFilterAnswers] = useState<Record<string, string>>({});
  const [pdfFieldIds, setPdfFieldIds] = useState<string[] | null>(null);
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
  const { data: paymentAccounts = [] } = useQuery<PaymentAccount[]>({
    queryKey: ["chatFormPaymentAccounts", instance?.name],
    queryFn: async () => (await api.get(`/forms/${instance?.name}/payment-accounts`)).data,
    enabled: !!instance?.name,
  });
  const selected = forms.find((form) => form.id === selectedId);
  const filters: PdfFilters = {
    ...(filterSection ? { section: filterSection } : {}),
    answers: Object.fromEntries(Object.entries(filterAnswers).filter(([, value]) => value !== "").map(([id, value]) => [id, selected?.fields.find((field) => field.id === id)?.type === "checkbox" ? value === "true" : value])),
  };
  const pdfOptions: PdfOptions = { fieldIds: pdfFieldIds === null ? selected?.fields.map((field) => field.id) || [] : pdfFieldIds, filters };
  const scheduledDateFields = selected?.fields.filter((field) => field.label.trim().toLocaleLowerCase("pt-BR") === "data") || [];
  const scheduleDateValue = scheduleAt.split("T", 1)[0].split("-").reverse().join("/");
  const scheduleFilterAnswers = {
    ...scheduleAnswers,
    ...(scheduleRecurrence === "daily" && scheduleDateValue ? Object.fromEntries(scheduledDateFields.map((field) => [field.id, scheduleDateValue])) : {}),
  };
  const schedulePdfOptions: PdfOptions = {
    fieldIds: scheduleFieldIds === null ? selected?.fields.map((field) => field.id) || [] : scheduleFieldIds,
    filters: {
      ...(scheduleSection ? { section: scheduleSection } : {}),
      answers: Object.fromEntries(Object.entries(scheduleAnswers).filter(([, value]) => value !== "").map(([id, value]) => [id, selected?.fields.find((field) => field.id === id)?.type === "checkbox" ? value === "true" : value])),
    },
  };
  const scheduledPdfOptions: PdfOptions = {
    ...schedulePdfOptions,
    filters: {
      ...schedulePdfOptions.filters,
      answers: {
        ...schedulePdfOptions.filters.answers,
        ...(scheduleRecurrence === "daily" && scheduleDateValue ? Object.fromEntries(scheduledDateFields.map((field) => [field.id, scheduleDateValue])) : {}),
      },
    },
  };
  const listOptions = JSON.stringify({ fieldIds: selected?.fields.map((field) => field.id) || [], filters });
  const visibleForms = forms.filter((form) => `${form.title} ${form.description || ""}`.toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR")));

  const { data: schedules = [], refetch: refreshSchedules } = useQuery<PdfSchedule[]>({
    queryKey: ["chatFormSchedules", instance?.name, selectedId],
    queryFn: async () => (await api.get(`/forms/${instance?.name}/${selectedId}/schedules`)).data,
    enabled: !!instance?.name && !!selectedId,
  });

  useEffect(() => {
    const formId = searchParams.get("formId");
    if (formId && forms.some((form) => form.id === formId)) setSelectedId(formId);
  }, [forms, searchParams]);
  const { data: submissionPage, isLoading: loadingSubmissions } = useQuery<{ items: FormSubmission[]; hasMore: boolean }>({
    queryKey: ["chatFormSubmissions", instance?.name, selectedId, page, listOptions],
    queryFn: async () => (await api.get(`/forms/${instance?.name}/${selectedId}/submissions`, { params: { page, options: listOptions } })).data,
    enabled: !!instance?.name && !!selectedId,
  });
  const submissions = submissionPage?.items || [];

  const exportSubmissions = async () => {
    if (!instance || !selected) return;
    if (!pdfOptions.fieldIds.length) { toast.error("Selecione pelo menos um campo para o PDF"); return; }
    try {
      const response = await api.get(`/forms/${instance.name}/${selected.id}/pdf`, { params: { options: JSON.stringify(pdfOptions) }, responseType: "blob" });
      const url = URL.createObjectURL(new Blob([response.data], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `respostas-${selected.title.replace(/[^a-z0-9-]/gi, "-")}.pdf`;
      link.click();
      setExportOpen(false);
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
    if (!["image/png", "image/jpeg"].includes(file.type) || file.size > MAX_UPLOAD_BYTES) {
      toast.error(`Use PNG ou JPEG de até ${MAX_UPLOAD_LABEL}`);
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
    if (!instance || !selected || savingSchedule) return;
    const numbers = scheduleNumber.split(/[\n,;]+/).map((value) => value.trim()).filter(Boolean);
    const normalizedNumbers = numbers.map((value) => value.replace(/^\+/, ""));
    if (!numbers.length) {
      toast.error("Informe pelo menos um contato com DDI");
      return;
    }
    if (numbers.length > 20) {
      toast.error("Informe no máximo 20 contatos");
      return;
    }
    if (editingScheduleId && numbers.length !== 1) {
      toast.error("Informe apenas um contato ao editar esta programação");
      return;
    }
    if (numbers.some((value) => !/^\+?\d{8,15}$/.test(value))) {
      toast.error("Confira os números: use DDI e DDD, somente números, um contato por linha");
      return;
    }
    if (new Set(normalizedNumbers).size !== numbers.length) {
      toast.error("Remova os contatos repetidos");
      return;
    }
    const runAt = new Date(scheduleAt);
    if (!scheduleAt || !Number.isFinite(runAt.getTime())) {
      toast.error("Informe a data e o horário do envio");
      return;
    }
    if (!schedulePdfOptions.fieldIds.length) { toast.error("Selecione pelo menos um campo para o PDF"); return; }
    setSavingSchedule(true);
    try {
      const payload = { runAt: runAt.toISOString(), recurrence: scheduleRecurrence, options: scheduledPdfOptions };
      if (editingScheduleId) {
        await api.put(`/forms/${instance.name}/${selected.id}/schedules/${editingScheduleId}`, { ...payload, remoteJid: `${normalizedNumbers[0]}@s.whatsapp.net` });
      } else {
        await api.post(`/forms/${instance.name}/${selected.id}/schedules`, { ...payload, remoteJids: normalizedNumbers.map((value) => `${value}@s.whatsapp.net`) });
      }
      await refreshSchedules();
      setScheduleOpen(false);
      setEditingScheduleId(null);
      setScheduleNumber("");
      setScheduleRecurrence("once");
      setScheduleAt("");
      toast.success(editingScheduleId ? "Programação atualizada" : "Envio do PDF programado");
    } catch (cause: any) { toast.error(cause?.response?.data?.error || "Não foi possível salvar a programação"); }
    finally { setSavingSchedule(false); }
  };

  const startSchedule = () => {
    setEditingScheduleId(null);
    setScheduleNumber("");
    setScheduleAt("");
    setScheduleRecurrence("once");
    setScheduleSection(filterSection);
    setScheduleAnswers({ ...filterAnswers });
    setScheduleFieldIds(pdfFieldIds);
    setScheduleOpen(true);
  };

  const editSchedule = (job: PdfSchedule) => {
    const savedAnswers = Object.fromEntries(Object.entries(job.options?.filters?.answers || {}).map(([id, value]) => [id, String(value)]));
    if (job.recurrence === "daily") for (const field of scheduledDateFields) delete savedAnswers[field.id];
    setEditingScheduleId(job.id);
    setScheduleNumber(job.remoteJid.split("@")[0]);
    setScheduleAt(dateTimeToInput(job.runAt));
    setScheduleRecurrence(job.recurrence);
    setScheduleSection(job.options?.filters?.section || "");
    setScheduleAnswers(savedAnswers);
    setScheduleFieldIds(job.options?.fieldIds || null);
    setScheduleOpen(true);
  };

  const removeSchedule = async (job: PdfSchedule) => {
    if (!instance || !selected || !window.confirm(job.status === "queued" ? "Excluir esta programação e impedir seus próximos envios?" : "Excluir esta programação do histórico?")) return;
    try {
      await api.delete(`/forms/${instance.name}/${selected.id}/schedules/${job.id}/remove`);
      await refreshSchedules();
      toast.success("Programação excluída");
    } catch (cause: any) { toast.error(cause?.response?.data?.error || "Não foi possível excluir a programação"); }
  };

  const startCreate = () => {
    setEditingFormId(null);
    setTitle("");
    setDescription("");
    setConfirmationMessage(defaultConfirmationMessage);
    setMode("single");
    setSectionsText("");
    setContributionEnabled(false);
    setContributionAmounts("");
    setContributionCustom(false);
    setContributionAccount("");
    setFields([newField()]);
    setCreating(true);
  };

  const startEdit = (form: ChatForm) => {
    setEditingFormId(form.id);
    setTitle(form.title);
    setDescription(form.description || "");
    setConfirmationMessage(form.confirmationMessage || defaultConfirmationMessage);
    setMode(form.mode || "single");
    setSectionsText((form.sections || []).join("\n"));
    setContributionEnabled(Boolean(form.contribution?.enabled));
    setContributionAmounts((form.contribution?.amounts || []).map((cents) => (cents / 100).toFixed(2).replace(".", ",")).join("\n"));
    setContributionCustom(Boolean(form.contribution?.allowCustom));
    setContributionAccount(form.contribution?.provider && form.contribution.accountId ? `${form.contribution.provider}:${form.contribution.accountId}` : "");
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
    if (!confirmationMessage.trim() || confirmationMessage.trim().length > 500) { toast.error("Informe uma mensagem de confirmação com até 500 caracteres"); return; }
    const sections = sectionsText.split("\n").map((item) => item.trim()).filter(Boolean);
    if (!sections.length || sections.length > 30 || sections.some((item) => item.length > 120) || new Set(sections).size !== sections.length) {
      toast.error("Informe de 1 a 30 seções diferentes, uma por linha"); return;
    }
    const invalidField = clean.findIndex((field) => !field.label || (field.type === "select" && (field.options?.length || 0) < 2));
    if (invalidField >= 0) {
      toast.error(clean[invalidField].label ? `Campo ${invalidField + 1}: informe pelo menos duas opções` : `Campo ${invalidField + 1}: informe a pergunta ou remova o campo`);
      return;
    }
    const amounts = contributionAmounts.split(/[\n;]+/).map((value) => value.trim()).filter(Boolean).map((value) => Math.round(Number(value.replace(",", ".")) * 100));
    if (contributionEnabled && (amounts.some((amount) => !Number.isInteger(amount) || amount < 1 || amount > 99999999999) || (!amounts.length && !contributionCustom))) {
      toast.error("Configure valores Pix válidos ou habilite outro valor"); return;
    }
    const account = paymentAccounts.find((item) => `${item.provider}:${item.id}` === contributionAccount);
    if (contributionEnabled && !account) { toast.error("Selecione a conta Pix deste formulário"); return; }
    const payload = { title: title.trim(), description: description.trim(), confirmationMessage: confirmationMessage.trim(), fields: clean, sections, mode, contribution: { enabled: contributionEnabled, amounts, allowCustom: contributionCustom, ...(account && contributionEnabled ? { provider: account.provider, accountId: account.id } : {}) } };
    setSaving(true);
    try {
      const response = editingFormId
        ? await api.put<ChatForm>(`/forms/${instance.name}/${editingFormId}`, payload)
        : await api.post<ChatForm>(`/forms/${instance.name}`, payload);
      await queryClient.invalidateQueries({ queryKey: ["chatForms", instance.name] });
      setSelectedId(response.data.id);
      setSearchParams({ formId: response.data.id }, { replace: true });
      setPage(0);
      setFilterSection("");
      setFilterAnswers({});
      setPdfFieldIds(null);
      setCreating(false);
      setTitle("");
      setDescription("");
      setConfirmationMessage(defaultConfirmationMessage);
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
                setDetailTab("responses");
                setSearchParams({ formId: form.id }, { replace: true });
                setPage(0);
                setFilterSection("");
                setFilterAnswers({});
                setPdfFieldIds(null);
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
                  <Button type="button" variant="outline" size="sm" onClick={startSchedule}>Programar PDF</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => setExportOpen(true)}><Download className="mr-1 h-4 w-4" /> Exportar PDF</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => startEdit(selected)}><Pencil className="mr-1 h-4 w-4" /> Editar</Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => deleteForm(selected)}><Trash2 className="mr-1 h-4 w-4" /> Excluir</Button>
                </div>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">{selected.mode === "permanent" ? "Link permanente: aceita várias respostas." : "Cada link aceita uma resposta; gere um novo para cada compartilhamento."}</p>
              <div className="mt-5 flex gap-2 border-b" role="tablist" aria-label="Conteúdo do formulário">
                <Button type="button" role="tab" aria-selected={detailTab === "responses"} variant={detailTab === "responses" ? "default" : "ghost"} size="sm" onClick={() => setDetailTab("responses")}>Respostas</Button>
                <Button type="button" role="tab" aria-selected={detailTab === "schedules"} variant={detailTab === "schedules" ? "default" : "ghost"} size="sm" onClick={() => setDetailTab("schedules")}>PDFs programados ({schedules.length})</Button>
              </div>
              {detailTab === "schedules" && <div className="mt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-medium">Programações e histórico</h3>
                  {schedules.some((job) => ["sent", "failed", "uncertain", "cancelled"].includes(job.status)) && <Button type="button" size="sm" variant="outline" onClick={async () => {
                    if (!window.confirm("Excluir o histórico dos PDFs programados? Agendamentos ativos serão mantidos.")) return;
                    try { await api.delete(`/forms/${instance?.name}/${selected.id}/schedules/history`); await refreshSchedules(); toast.success("Histórico de PDFs excluído"); }
                    catch (cause: any) { toast.error(cause?.response?.data?.error || "Não foi possível excluir o histórico"); }
                  }}><Trash2 className="mr-1 h-4 w-4" /> Excluir histórico</Button>}
                </div>
                {!schedules.length && <p className="rounded-lg border p-4 text-sm text-muted-foreground">Nenhum PDF programado.</p>}
                {schedules.map((job) => <div key={job.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-xs">
                  <span className="min-w-0 break-words">{job.remoteJid.split("@")[0]} · {new Date(job.runAt).toLocaleString("pt-BR")} · {job.recurrence === "daily" ? "Diário" : job.recurrence === "weekly" ? "Semanal" : job.recurrence === "monthly" ? "Mensal" : "Único"} · {job.status === "queued" ? (job.sentAt ? "Próximo envio" : "Aguardando") : job.status === "sent" ? "Envio solicitado" : job.status === "failed" ? "Falhou" : job.status === "uncertain" ? "Resultado incerto" : job.status === "cancelled" ? "Cancelado" : "Enviando"}</span>
                  <div className="flex shrink-0 flex-wrap gap-1">
                    {job.status === "queued" && <Button type="button" size="sm" variant="outline" onClick={() => editSchedule(job)}><Pencil className="mr-1 h-3.5 w-3.5" /> Editar</Button>}
                    {job.status === "queued" && <Button type="button" size="sm" variant="ghost" onClick={async () => { try { await api.delete(`/forms/${instance?.name}/${selected.id}/schedules/${job.id}`); await refreshSchedules(); toast.success("Programação cancelada"); } catch (cause: any) { toast.error(cause?.response?.data?.error || "Não foi possível cancelar a programação"); } }}>Cancelar</Button>}
                    {job.status !== "sending" && <Button type="button" size="sm" variant="ghost" onClick={() => removeSchedule(job)}><Trash2 className="mr-1 h-3.5 w-3.5" /> Excluir</Button>}
                  </div>
                </div>)}
              </div>}
              {detailTab === "responses" && (
              <div className="mt-5 border-t pt-5">
                <h3 className="font-medium">Respostas por contato</h3>
                <div className="mt-3"><FormFilters form={selected} section={filterSection} answers={filterAnswers} onSectionChange={(value) => { setFilterSection(value); setPage(0); }} onAnswerChange={(id, value) => { setFilterAnswers((current) => ({ ...current, [id]: value })); setPage(0); }} /></div>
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
                      {submission.section && <p className="text-xs font-medium">Seção: {submission.section}</p>}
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
              )}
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
            <label className="block space-y-1 text-sm font-medium">Mensagem de confirmação após o envio
              <Textarea required maxLength={500} value={confirmationMessage} onChange={(event) => setConfirmationMessage(event.target.value)} />
              <span className="block text-xs font-normal text-muted-foreground">Será exibida após o contato enviar as respostas, com ou sem colaboração Pix.</span>
            </label>
            <fieldset className="space-y-2 rounded-xl border p-4">
              <legend className="px-1 text-sm font-medium">Como o formulário será usado?</legend>
              <label className="flex items-start gap-2 text-sm"><input type="radio" name="formMode" checked={mode === "single"} onChange={() => setMode("single")} /> <span><strong>Único por envio</strong><br /><span className="text-muted-foreground">Cada link aceita uma resposta. Gere um link novo para cada conversa ou compartilhamento.</span></span></label>
              <label className="flex items-start gap-2 text-sm"><input type="radio" name="formMode" checked={mode === "permanent"} onChange={() => setMode("permanent")} /> <span><strong>Permanente</strong><br /><span className="text-muted-foreground">O mesmo link pode receber várias respostas.</span></span></label>
            </fieldset>
            <label className="block space-y-1 text-sm font-medium">Seções (uma por linha)
              <Textarea placeholder={"Seção 1\nSeção 2"} value={sectionsText} onChange={(event) => setSectionsText(event.target.value)} />
              <span className="block text-xs font-normal text-muted-foreground">O contato escolhe a seção antes de visualizar os campos. Cada seção aparece no PDF.</span>
            </label>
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
                <p className="text-xs text-muted-foreground">O contato escolhe se quer colaborar antes de enviar. Após o envio, o QR Code e o código Pix aparecem na confirmação.</p>
                <label className="block space-y-1 text-sm">Conta para receber o Pix
                  <select className="h-10 w-full rounded-md border bg-background px-3" value={contributionAccount} onChange={(event) => setContributionAccount(event.target.value)} required>
                    <option value="">Selecione uma conta</option>
                    {paymentAccounts.map((account) => <option key={`${account.provider}:${account.id}`} value={`${account.provider}:${account.id}`}>{account.provider === "sicoob" ? "Sicoob" : account.provider === "stripe" ? "Stripe" : "Mercado Pago"} · {account.accountName}</option>)}
                  </select>
                </label>
                {!paymentAccounts.length && <p className="text-xs text-destructive">Configure uma conta em Cobranças antes de habilitar a colaboração.</p>}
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
              <label>{label}<Input type="file" accept="image/png,image/jpeg" onChange={(event) => uploadLogo(key, event.target.files?.[0])} /></label><p className="text-xs text-muted-foreground">PNG ou JPEG, até {MAX_UPLOAD_LABEL}.</p>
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

      <Dialog open={exportOpen} onOpenChange={setExportOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>Exportar respostas</DialogTitle><DialogDescription>Escolha os dados e filtros que entram no PDF.</DialogDescription></DialogHeader>
          {selected && <div className="space-y-4">
            <FormFilters form={selected} section={filterSection} answers={filterAnswers} onSectionChange={(value) => { setFilterSection(value); setPage(0); }} onAnswerChange={(id, value) => { setFilterAnswers((current) => ({ ...current, [id]: value })); setPage(0); }} />
            <PdfFieldPicker form={selected} selectedIds={pdfOptions.fieldIds} onChange={setPdfFieldIds} />
            <Button onClick={exportSubmissions}><Download className="mr-2 h-4 w-4" /> Baixar PDF</Button>
          </div>}
        </DialogContent>
      </Dialog>

      <Dialog open={scheduleOpen} onOpenChange={(open) => { if (!savingSchedule) { setScheduleOpen(open); if (!open) setEditingScheduleId(null); } }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{editingScheduleId ? "Editar programação do PDF" : "Programar envio do PDF"}</DialogTitle><DialogDescription>O PDF será gerado na data escolhida com as respostas disponíveis naquele momento.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            {selected && <><FormFilters form={selected} section={scheduleSection} answers={scheduleFilterAnswers} lockedAnswerIds={scheduleRecurrence === "daily" ? scheduledDateFields.map((field) => field.id) : []} onSectionChange={setScheduleSection} onAnswerChange={(id, value) => setScheduleAnswers((current) => ({ ...current, [id]: value }))} /><PdfFieldPicker form={selected} selectedIds={schedulePdfOptions.fieldIds} onChange={setScheduleFieldIds} /></>}
            <label className="block space-y-1 text-sm">{editingScheduleId ? "WhatsApp do contato com DDI" : "WhatsApp dos contatos com DDI"}<Textarea placeholder={editingScheduleId ? "5591999999999" : "5591999999999\n5591888888888"} value={scheduleNumber} onChange={(event) => setScheduleNumber(event.target.value)} /><span className="text-xs text-muted-foreground">{editingScheduleId ? "Edite o contato desta programação." : "Informe um único contato ou vários, um por linha (até 20)."}</span></label>
            <label className="block space-y-1 text-sm">Data e horário<Input type="datetime-local" value={scheduleAt} onChange={(event) => setScheduleAt(event.target.value)} /></label>
            <label className="block space-y-1 text-sm">Repetição
              <select className="h-10 w-full rounded-md border bg-background px-3" value={scheduleRecurrence} onChange={(event) => setScheduleRecurrence(event.target.value as typeof scheduleRecurrence)}>
                <option value="once">Enviar uma vez</option><option value="daily">Todos os dias</option><option value="weekly">Toda semana</option><option value="monthly">Todo mês</option>
              </select>
            </label>
            {scheduleRecurrence === "daily" && scheduledDateFields.length > 0 && <p className="text-xs text-muted-foreground">O filtro Data acompanha cada execução e mostra apenas respostas com a data do envio.</p>}
            {scheduleRecurrence !== "once" && <p className="text-xs text-muted-foreground">A repetição usa o mesmo horário UTC da primeira data e ignora horários perdidos. Cancelar interrompe os próximos envios.</p>}
            <Button disabled={savingSchedule} onClick={schedulePdf}>{savingSchedule ? "Salvando..." : editingScheduleId ? "Salvar programação" : "Programar envio"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
