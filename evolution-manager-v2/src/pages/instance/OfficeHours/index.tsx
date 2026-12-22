import { Plus, Trash2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";

import { Button } from "@evoapi/design-system/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useInstance } from "@/contexts/InstanceContext";
import { api } from "@/lib/queries/api";

type Period = { start: string; end: string };
type Day = { day: number; periods: Period[] };
type Config = { enabled: boolean; timezone: string; schedule: Day[]; exceptions: {from: string; to: string; label: string}[]; message: string; responseMode: "message" | "flow"; flowId: string | null };
type Flow = { id: string; name: string };

const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const DEFAULT_CONFIG: Config = {
  enabled: false,
  timezone: "America/Belem",
  schedule: [],
  exceptions: [],
  message: "Olá! Recebemos sua mensagem fora do nosso horário de atendimento. Responderemos assim que possível.",
  responseMode: "message",
  flowId: null,
};

export function OfficeHours() {
  const { instance } = useInstance();
  const [config, setConfig] = useState<Config>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const supportsFlow = ["WHATSAPP-BAILEYS", "WHATSAPP-BUSINESS"].includes(instance?.integration || "");
  const flows = useQuery<Flow[]>({
    queryKey: ["automations", instance?.name],
    queryFn: async () => (await api.get<Flow[]>(`/automations/${instance!.name}`)).data,
    enabled: !!instance?.name && supportsFlow,
  });

  useEffect(() => {
    if (!instance) return;
    let active = true;
    setLoading(true);
    api.get<Config>(`/office-hours/find/${instance.name}`, { headers: { apikey: instance.token } })
      .then(({ data }) => { if (active) setConfig({ ...DEFAULT_CONFIG, ...data }); })
      .catch(() => toast.error("Não foi possível carregar o expediente."))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [instance?.name, instance?.token]); // eslint-disable-line react-hooks/exhaustive-deps

  const setDay = (day: number, periods: Period[]) => {
    setConfig((current) => ({
      ...current,
      schedule: [...current.schedule.filter((entry) => entry.day !== day), { day, periods }].sort((a, b) => a.day - b.day),
    }));
  };

  const save = async () => {
    if (!instance) return;
    if (config.enabled && config.responseMode === "message" && !config.message.trim()) {
      toast.error("Informe a mensagem fora do expediente.");
      return;
    }
    if (config.enabled && config.responseMode === "flow" && !config.flowId) {
      toast.error("Selecione um fluxo de Automação.");
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.post<Config>(`/office-hours/set/${instance.name}`, config, {
        headers: { apikey: instance.token },
      });
      setConfig(data);
      toast.success("Expediente salvo.");
    } catch (error: unknown) {
      const message = (error as { response?: { data?: { response?: { message?: string[] | string } } } })
        .response?.data?.response?.message;
      toast.error(Array.isArray(message) ? message.join("; ") : message || "Não foi possível salvar o expediente.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full max-w-4xl space-y-6 pb-12">
      <div>
        <h1 className="text-xl font-semibold">Expediente</h1>
        <p className="text-sm text-muted-foreground">Defina os horários de atendimento e a resposta enviada fora deles.</p>
      </div>

      {loading ? <p className="text-sm text-muted-foreground">Carregando...</p> : <>
        <div className="rounded-lg border p-5 space-y-5">
          <label className="flex items-center gap-3 font-medium">
            <input type="checkbox" checked={config.enabled} onChange={(event) => setConfig({ ...config, enabled: event.target.checked })} />
            Ativar resposta fora do expediente
          </label>
          <div className="space-y-2">
            <label htmlFor="office-timezone" className="text-sm font-medium">Fuso horário</label>
            <Input id="office-timezone" value={config.timezone} onChange={(event) => setConfig({ ...config, timezone: event.target.value })} placeholder="America/Belem" />
            <p className="text-xs text-muted-foreground">Use um fuso IANA, como America/Belem ou America/Sao_Paulo.</p>
          </div>
        </div>

        <div className="rounded-lg border p-5 space-y-4">
          <h2 className="font-semibold">Horários de atendimento</h2>
          <p className="text-sm text-muted-foreground">Marque os dias atendidos. Você pode adicionar mais de um período por dia.</p>
          {WEEKDAYS.map((label, day) => {
            const entry = config.schedule.find((item) => item.day === day);
            return <div key={day} className="border-t pt-4 space-y-3">
              <label className="flex items-center gap-3 font-medium">
                <input type="checkbox" checked={!!entry} onChange={(event) => {
                  setConfig((current) => ({ ...current, schedule: event.target.checked
                    ? [...current.schedule, { day, periods: [{ start: "08:30", end: "12:00" }] }].sort((a, b) => a.day - b.day)
                    : current.schedule.filter((item) => item.day !== day) }));
                }} />
                {label}
              </label>
              {entry?.periods.map((period, index) => <div key={index} className="flex flex-wrap items-center gap-2 pl-7">
                <Input aria-label={`${label} início ${index + 1}`} type="time" className="w-36" value={period.start} onChange={(event) => setDay(day, entry.periods.map((item, i) => i === index ? { ...item, start: event.target.value } : item))} />
                <span>às</span>
                <Input aria-label={`${label} fim ${index + 1}`} type="time" className="w-36" value={period.end} onChange={(event) => setDay(day, entry.periods.map((item, i) => i === index ? { ...item, end: event.target.value } : item))} />
                <Button type="button" variant="ghost" size="icon" aria-label={`Remover período ${index + 1} de ${label}`} onClick={() => setDay(day, entry.periods.filter((_, i) => i !== index))}><Trash2 className="h-4 w-4" /></Button>
              </div>)}
              {entry && <Button type="button" variant="outline" size="sm" className="ml-7" onClick={() => setDay(day, [...entry.periods, { start: "15:00", end: "19:00" }])}><Plus className="mr-2 h-4 w-4" />Adicionar período</Button>}
            </div>;
          })}
        </div>

        <div className="rounded-lg border p-5 space-y-4">
          <h2 className="font-semibold">Feriados, férias e exceções</h2>
          <p className="text-sm text-muted-foreground">Nestes períodos o atendimento é considerado fechado, mesmo que o horário semanal esteja aberto.</p>
          {config.exceptions.map((entry,index)=><div className="flex flex-wrap gap-2 items-center" key={index}>
            <Input aria-label="Descrição" placeholder="Ex.: Férias" value={entry.label} onChange={e=>setConfig(c=>({...c,exceptions:c.exceptions.map((x,i)=>i===index?{...x,label:e.target.value}:x)}))}/>
            <Input aria-label="Início" type="date" value={entry.from} onChange={e=>setConfig(c=>({...c,exceptions:c.exceptions.map((x,i)=>i===index?{...x,from:e.target.value}:x)}))}/>
            <Input aria-label="Fim" type="date" value={entry.to} onChange={e=>setConfig(c=>({...c,exceptions:c.exceptions.map((x,i)=>i===index?{...x,to:e.target.value}:x)}))}/>
            <Button variant="ghost" size="icon" aria-label="Remover exceção" onClick={()=>setConfig(c=>({...c,exceptions:c.exceptions.filter((_,i)=>i!==index)}))}><Trash2 className="h-4 w-4"/></Button>
          </div>)}
          <Button variant="outline" disabled={config.exceptions.length>=100} onClick={()=>setConfig(c=>({...c,exceptions:[...c.exceptions,{from:"",to:"",label:""}]}))}>Adicionar período de fechamento</Button>
        </div>
        <div className="rounded-lg border p-5 space-y-4">
          <div>
            <h2 className="font-semibold">Resposta fora do expediente</h2>
            <p className="text-xs text-muted-foreground">Aplicada somente a conversas individuais. Mensagens em grupos não acionam esta resposta.</p>
          </div>
          <div className="space-y-2">
            <label htmlFor="office-response-mode" className="block text-sm font-medium">Tipo de resposta</label>
            <select id="office-response-mode" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={config.responseMode} onChange={(event) => setConfig({ ...config, responseMode: event.target.value as Config["responseMode"] })}>
              <option value="message">Enviar mensagem automática</option>
              {supportsFlow && <option value="flow">Iniciar fluxo de Automação</option>}
            </select>
          </div>
          {config.responseMode === "flow" ? (
            <div className="space-y-2">
              <label htmlFor="office-flow" className="block text-sm font-medium">Fluxo de Automação</label>
              <select id="office-flow" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={config.flowId || ""} onChange={(event) => setConfig({ ...config, flowId: event.target.value || null })} disabled={!supportsFlow || flows.isLoading || flows.isError}>
                <option value="">Selecione um fluxo salvo</option>
                {(flows.data || []).map((flow) => <option key={flow.id} value={flow.id}>{flow.name}</option>)}
              </select>
              {flows.isError && <p className="text-xs text-destructive">Não foi possível carregar os fluxos.</p>}
              {!flows.isLoading && !flows.isError && !flows.data?.length && <p className="text-xs text-muted-foreground">Nenhum fluxo salvo. <Link className="underline" to={`/manager/instance/${instance?.id}/automation`}>Crie um em Automação</Link>.</p>}
              <p className="text-xs text-muted-foreground">O fluxo começa quando um contato escreve fora do horário. Respostas aos botões seguem o fluxo em andamento.</p>
            </div>
          ) : (
            <div className="space-y-2">
              <label htmlFor="office-message" className="block text-sm font-medium">Mensagem automática</label>
              <Textarea id="office-message" className="w-full min-h-32 rounded-md border bg-background p-3 text-sm" maxLength={4000} value={config.message} onListEdit={message => setConfig(current => ({ ...current, message }))} onChange={(event) => setConfig({ ...config, message: event.target.value })} placeholder="Escreva a mensagem automática" />
            </div>
          )}
        </div>
        <div className="flex justify-end"><Button onClick={save} disabled={saving}>{saving ? "Salvando..." : "Salvar expediente"}</Button></div>
      </>}
    </div>
  );
}

