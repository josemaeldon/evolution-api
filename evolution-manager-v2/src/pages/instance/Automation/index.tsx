import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, GitBranch, Grip, LayoutGrid, Maximize2, Minus, Plus, Save, Trash2, Workflow } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import { Button } from "@evoapi/design-system/button";

import { useInstance } from "@/contexts/InstanceContext";
import { api } from "@/lib/queries/api";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "@/lib/upload-limits";
import { AutomationDefinition, AutomationFlow, AutomationNode, AutomationSettings } from "@/types/automation";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { flowBounds, NODE_WIDTH, organizeFlow } from "./layout";

const kindLabels: Record<AutomationNode["kind"], string> = {
  buttons: "Pergunta com botões", text: "Mensagem final", message: "Enviar mensagem", input: "Capturar resposta",
  condition: "Condição", set: "Definir variável", handoff: "Atendimento humano",
};
const template = (text: string, vars: Record<string,string>) => text.replace(/\{\{([A-Za-z][A-Za-z0-9_]{0,39})\}\}/g,
  (_, key: string) => Object.prototype.hasOwnProperty.call(vars,key) ? vars[key] : "").slice(0,4096);
const WORLD_WIDTH = 1800;
const WORLD_HEIGHT = 1200;
const PAN_PADDING = 800;
const MIN_ZOOM = 0.01;
const MAX_ZOOM = 2;
const clampZoom = (value: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 16);
const emptyDefinition = (): AutomationDefinition => {
  const start = newId();
  const end = newId();
  const button = newId();
  return {
    startNodeId: start,
    finishConversation: false,
    nodes: [
      { id: start, kind: "buttons", title: "Boas-vindas", body: "Como podemos ajudar?", x: 80, y: 180, buttons: [{ id: button, label: "Continuar" }] },
      { id: end, kind: "text", title: "Encerramento", body: "Obrigado! Em breve entraremos em contato.", x: 550, y: 180, buttons: [] },
    ],
    edges: [{ source: start, buttonId: button, target: end }],
  };
};

function edgePath(from: AutomationNode, buttonIndex: number, toX: number, toY: number) {
  const x1 = from.x + NODE_WIDTH;
  const y1 = from.y + 124 + buttonIndex * 40;
  const middle = Math.max(60, Math.abs(toX - x1) * 0.45);
  return `M ${x1} ${y1} C ${x1 + middle} ${y1}, ${toX - middle} ${toY}, ${toX} ${toY}`;
}

export function Automation() {
  const { instance } = useInstance();
  const queryClient = useQueryClient();
  const [flowId, setFlowId] = useState<string | null>(null);
  const [name, setName] = useState("Novo fluxo");
  const [definition, setDefinition] = useState<AutomationDefinition>(emptyDefinition);
  const [selectedNodeId, setSelectedNodeId] = useState("");
  const [dirty, setDirty] = useState(false);
  const [simulate, setSimulate] = useState(false);
  const [simulationNode, setSimulationNode] = useState("");
  const [simulationSteps, setSimulationSteps] = useState(0);
  const [simVars, setSimVars] = useState<Record<string,string>>({});
  const [simInput,setSimInput] = useState("");
  const [simulationError, setSimulationError] = useState("");
  const importRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settings, setSettings] = useState<AutomationSettings>({ defaultFlowId: null, triggerMode: "off", keyword: null });
  const settingsLoadedFor = useRef<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [isPanning, setIsPanning] = useState(false);
  const [connecting, setConnecting] = useState<{ source: string; buttonId: string; x: number; y: number } | null>(null);
  const isConnecting = Boolean(connecting);
  const canvasRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<{ pointerId: number; clientX: number; clientY: number; scrollLeft: number; scrollTop: number } | null>(null);
  const dragRef = useRef<{ nodeId: string; clientX: number; clientY: number; x: number; y: number } | null>(null);
  const { data: flows = [], isLoading, isError } = useQuery<AutomationFlow[]>({
    queryKey: ["automations", instance?.name],
    queryFn: async () => (await api.get(`/automations/${instance!.name}`)).data,
    enabled: Boolean(instance?.name),
  });
  const { data: savedSettings } = useQuery<AutomationSettings>({
    queryKey: ["automationSettings", instance?.name],
    queryFn: async () => (await api.get(`/automations/${instance!.name}/settings`)).data,
    enabled: Boolean(instance?.name),
  });
  const revisions = useQuery<{id:string;name:string;definition:AutomationDefinition;createdAt:string}[]>({
    queryKey:["automationRevisions",instance?.name,flowId],
    queryFn:async()=>(await api.get(`/automations/${instance!.name}/${flowId}/revisions`)).data,
    enabled:!!instance?.name&&!!flowId,
  });
  const sessions = useQuery<{id:string;remoteJid:string;step:number;status:string;updatedAt:string}[]>({
    queryKey:["automationSessions",instance?.name,flowId],
    queryFn:async()=>(await api.get(`/automations/${instance!.name}/${flowId}/sessions`)).data,
    enabled:!!instance?.name&&!!flowId,refetchInterval:30000,
  });
  const executions = useQuery<{id:string;sessionId:string;nodeId:string;step:number;status:string;createdAt:string}[]>({
    queryKey:["automationExecutions",instance?.name,flowId],
    queryFn:async()=>(await api.get(`/automations/${instance!.name}/${flowId}/executions`)).data,
    enabled:!!instance?.name&&!!flowId,refetchInterval:30000,
  });
  const departments = useQuery<{id:string;name:string}[]>({
    queryKey:["automationDepartments",instance?.name],
    queryFn:async()=>(await api.get(`/automations/${instance!.name}/departments`)).data,
    enabled:!!instance?.name,
  });
  const simNode = definition.nodes.find(n=>n.id===simulationNode);
  const selectedNode = definition.nodes.find((node) => node.id === selectedNodeId);
  const worldWidth = Math.max(WORLD_WIDTH, ...definition.nodes.map((node) => node.x + NODE_WIDTH + 120));
  const worldHeight = Math.max(WORLD_HEIGHT, ...definition.nodes.map((node) => node.y + 300));

  useEffect(() => {
    if (!instance?.name || !savedSettings || settingsLoadedFor.current === instance.name) return;
    setSettings(savedSettings);
    settingsLoadedFor.current = instance.name;
  }, [instance?.name, savedSettings]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewport.scrollLeft = PAN_PADDING;
    viewport.scrollTop = PAN_PADDING;
  }, []);

  const zoomAroundCenter = (value: number) => {
    const viewport = viewportRef.current;
    const next = clampZoom(value);
    if (!viewport) return setZoom(next);
    const centerX = (viewport.scrollLeft - PAN_PADDING + viewport.clientWidth / 2) / zoom;
    const centerY = (viewport.scrollTop - PAN_PADDING + viewport.clientHeight / 2) / zoom;
    setZoom(next);
    requestAnimationFrame(() => {
      viewport.scrollLeft = PAN_PADDING + centerX * next - viewport.clientWidth / 2;
      viewport.scrollTop = PAN_PADDING + centerY * next - viewport.clientHeight / 2;
    });
  };

  const fitToScreen = (nodes = definition.nodes) => {
    const viewport = viewportRef.current;
    if (!viewport || !nodes.length) return;
    const bounds = flowBounds(nodes);
    const next = clampZoom(Math.min((viewport.clientWidth - 80) / bounds.width, (viewport.clientHeight - 80) / bounds.height));
    setZoom(next);
    requestAnimationFrame(() => {
      viewport.scrollLeft = PAN_PADDING + (bounds.left + bounds.width / 2) * next - viewport.clientWidth / 2;
      viewport.scrollTop = PAN_PADDING + (bounds.top + bounds.height / 2) * next - viewport.clientHeight / 2;
    });
  };

  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || connecting || (event.target instanceof Element && event.target.closest('[data-automation-node]'))) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    event.preventDefault();
    viewport.setPointerCapture(event.pointerId);
    panRef.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, scrollLeft: viewport.scrollLeft, scrollTop: viewport.scrollTop };
    setIsPanning(true);
  };

  const movePan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    const viewport = viewportRef.current;
    if (!pan || pan.pointerId !== event.pointerId || !viewport) return;
    viewport.scrollLeft = pan.scrollLeft - (event.clientX - pan.clientX);
    viewport.scrollTop = pan.scrollTop - (event.clientY - pan.clientY);
  };

  const stopPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (panRef.current?.pointerId !== event.pointerId) return;
    panRef.current = null;
    if (viewportRef.current?.hasPointerCapture(event.pointerId)) viewportRef.current.releasePointerCapture(event.pointerId);
    setIsPanning(false);
  };

  const organize = () => {
    const organized = organizeFlow(definition);
    changeDefinition(() => organized);
    fitToScreen(organized.nodes);
  };

  useEffect(() => {
    if (!selectedNodeId) setSelectedNodeId(definition.startNodeId);
  }, [definition.startNodeId, selectedNodeId]);

  useEffect(() => {
    if (!isConnecting) return;
    const move = (event: PointerEvent) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (rect) setConnecting((current) => current ? { ...current, x: (event.clientX - rect.left) / zoom, y: (event.clientY - rect.top) / zoom } : null);
    };
    const stop = () => setConnecting(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
  }, [isConnecting, zoom]);

  const changeDefinition = (update: (current: AutomationDefinition) => AutomationDefinition) => {
    setDefinition(update);
    setDirty(true);
  };

  const changeNode = (nodeId: string, update: (node: AutomationNode) => AutomationNode) => {
    changeDefinition((current) => ({ ...current, nodes: current.nodes.map((node) => node.id === nodeId ? update(node) : node) }));
  };

  const resetNew = () => {
    if (dirty && !window.confirm("Descartar as alterações não salvas?")) return;
    setFlowId(null);
    setName("Novo fluxo");
    const next = emptyDefinition();
    setDefinition(next);
    setSelectedNodeId(next.startNodeId);
    setDirty(false);
    fitToScreen(next.nodes);
  };

  const openFlow = (flow: AutomationFlow) => {
    if (dirty && !window.confirm("Descartar as alterações não salvas?")) return;
    setFlowId(flow.id);
    setName(flow.name);
    setDefinition(flow.definition);
    setSelectedNodeId(flow.definition.startNodeId);
    setDirty(false);
    fitToScreen(flow.definition.nodes);
  };

  const addNode = (kind: AutomationNode["kind"], x = 300, y = 300) => {
    if (definition.nodes.length >= 50) return toast.error("Limite de 50 etapas por fluxo.");
    const id = newId();
    const node: AutomationNode = kind === "buttons"
      ? { id, kind, title: "Nova pergunta", body: "Escolha uma opção:", x, y, buttons: [{ id: newId(), label: "Opção 1" }] }
      : { id, kind, title: kindLabels[kind], body: ["message","text","input"].includes(kind) ? "Digite a mensagem." : "", x, y,
          buttons: kind === "condition" ? [{id:"yes",label:"Sim"},{id:"no",label:"Não"}] :
          ["message","input","set"].includes(kind) ? [{id:"next",label:"Continuar"}] : [],
          ...(["input","condition","set"].includes(kind) ? {variable:"resposta"} : {}),
          ...(["condition","set"].includes(kind) ? {value:""} : {}),
          ...(kind==="condition" ? {operator:"equals" as const} : {}) };
    changeDefinition((current) => ({ ...current, nodes: [...current.nodes, node] }));
    setSelectedNodeId(id);
  };

  const removeNode = (nodeId: string) => {
    if (definition.nodes.length === 1) return toast.error("O fluxo precisa de uma etapa.");
    changeDefinition((current) => {
      const nodes = current.nodes.filter((node) => node.id !== nodeId);
      return { startNodeId: current.startNodeId === nodeId ? nodes[0].id : current.startNodeId, nodes, edges: current.edges.filter((edge) => edge.source !== nodeId && edge.target !== nodeId) };
    });
    setSelectedNodeId("");
  };

  const connect = (source: string, buttonId: string, target: string) => {
    changeDefinition((current) => ({ ...current, edges: [...current.edges.filter((edge) => !(edge.source === source && edge.buttonId === buttonId)), { source, buttonId, target }] }));
    setConnecting(null);
  };

  const save = async () => {
    if (!instance?.name || saving) return;
    if (!name.trim() || name.length > 120) return toast.error("Informe um nome de até 120 caracteres.");
    if (definition.nodes.some(node => (["buttons","text","message","input"].includes(node.kind) && !node.body.trim()) ||
      node.buttons.some(button => !button.label.trim() || !definition.edges.some(edge => edge.source===node.id && edge.buttonId===button.id)))) {
      return toast.error("Preencha as etapas e conecte todas as saídas.");
    }
    setSaving(true);
    try {
      const payload = { name: name.trim(), definition };
      const response = flowId
        ? await api.put<AutomationFlow>(`/automations/${instance.name}/${flowId}`, payload)
        : await api.post<AutomationFlow>(`/automations/${instance.name}`, payload);
      setFlowId(response.data.id);
      setDirty(false);
      await queryClient.invalidateQueries({ queryKey: ["automationRevisions", instance.name] });
      await queryClient.invalidateQueries({ queryKey: ["automations", instance.name] });
      toast.success("Fluxo salvo.");
    } catch (cause: any) {
      toast.error(cause?.response?.data?.error || "Não foi possível salvar o fluxo.");
    } finally {
      setSaving(false);
    }
  };

  const exportFlow = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({name,definition},null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="fluxo-automacao.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const importFlow = async(file?:File) => {
    if(!file||!instance?.name)return;
    if(file.size>MAX_UPLOAD_BYTES){toast.error(`O arquivo deve ter no máximo ${MAX_UPLOAD_LABEL}.`);return;}
    if(dirty&&!window.confirm("Descartar as mudanças não salvas?"))return;
    try {
      const raw=JSON.parse(await file.text());
      const {data}=await api.post<{name:string;definition:AutomationDefinition}>(`/automations/${instance.name}/validate-definition`,raw);
      setFlowId(null);setName(data.name);setDefinition(data.definition);setSelectedNodeId(data.definition.startNodeId);setDirty(true);setSimulate(false);fitToScreen(data.definition.nodes);
      toast.success("Fluxo importado como rascunho");
    }catch{toast.error("Não foi possível importar: verifique o JSON e as conexões");}
    finally{if(importRef.current)importRef.current.value="";}
  };
  const startSimulation = () => {setSimulationNode(definition.startNodeId);setSimulationSteps(0);setSimVars({});setSimInput("");setSimulationError("");setSimulate(true);};
  const advanceSimulation = (buttonId:string) => {
    const target=definition.edges.find(e=>e.source===simulationNode&&e.buttonId===buttonId)?.target;
    if(!target||!definition.nodes.some(n=>n.id===target)){setSimulationError("Botão sem destino válido");return;}
    if(simulationSteps>=100){setSimulationError("Limite de passos atingido: verifique se há ciclos");return;}
    setSimInput("");setSimulationNode(target);setSimulationSteps(n=>n+1);setSimulationError("");
  };

  const saveSettings = async () => {
    if (!instance?.name || savingSettings) return;
    if (settings.triggerMode !== "off" && !settings.defaultFlowId) return toast.error("Selecione o fluxo padrão.");
    if (settings.triggerMode === "keyword" && !settings.keyword?.trim()) return toast.error("Informe a palavra-chave.");
    setSavingSettings(true);
    try {
      const response = await api.put<AutomationSettings>(`/automations/${instance.name}/settings`, settings);
      setSettings(response.data);
      await queryClient.invalidateQueries({ queryKey: ["automationSettings", instance.name] });
      toast.success("Disparo automático configurado.");
    } catch (cause: any) {
      toast.error(cause?.response?.data?.error || "Não foi possível salvar o disparo automático.");
    } finally {
      setSavingSettings(false);
    }
  };

  const removeFlow = async () => {
    if (!instance?.name || !flowId || !window.confirm(`Excluir “${name}” e encerrar suas execuções?`)) return;
    try {
      await api.delete(`/automations/${instance.name}/${flowId}`);
      await queryClient.invalidateQueries({ queryKey: ["automations", instance.name] });
      if (settings.defaultFlowId === flowId) setSettings({ defaultFlowId: null, triggerMode: "off", keyword: null });
      setFlowId(null);
      setName("Novo fluxo");
      setDefinition(emptyDefinition());
      setSelectedNodeId("");
      setDirty(false);
      toast.success("Fluxo excluído.");
    } catch {
      toast.error("Não foi possível excluir o fluxo.");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="flex items-center gap-2 text-2xl font-semibold"><Workflow className="h-6 w-6 text-primary" /> Automação</h1><p className="mt-1 text-sm text-muted-foreground">Monte conversas com botões e conecte cada escolha à próxima etapa.</p></div>
        <div className="flex gap-2"><Button type="button" variant="outline" onClick={resetNew}><Plus className="mr-2 h-4 w-4" /> Novo fluxo</Button><Button type="button" disabled={saving} onClick={save}><Save className="mr-2 h-4 w-4" /> {saving ? "Salvando…" : "Salvar fluxo"}</Button></div>
      </div>
      <section className="rounded-xl border bg-card p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={exportFlow}>Exportar JSON</Button>
          <Button variant="outline" onClick={()=>importRef.current?.click()}>Importar JSON</Button>
          <input type="file" accept=".json,application/json" className="hidden" ref={importRef} onChange={e=>importFlow(e.target.files?.[0])}/>
          <Button variant="outline" onClick={startSimulation}>Simular fluxo</Button>
        </div>
        {simulate&&<div className="rounded border p-3 space-y-2"><div className="flex items-center justify-between gap-2"><strong>Simulação local, sem envio</strong><Button variant="ghost" onClick={()=>setSimulate(false)}>Fechar</Button></div>
          {simNode?<><p className="font-semibold">{simNode.title}</p><p className="whitespace-pre-wrap">{template(simNode.body,simVars)}</p>
            {simNode.kind==="buttons"?simNode.buttons.map(b=><Button key={b.id} variant="outline" className="mr-2" onClick={()=>advanceSimulation(b.id)}>{b.label}</Button>):
            simNode.kind==="input"?<div className="flex gap-2"><Input aria-label="Resposta simulada" value={simInput} onChange={e=>setSimInput(e.target.value)}/><Button disabled={!simInput.trim()} onClick={()=>{if(simNode.variable)setSimVars(v=>({...v,[simNode.variable!]:simInput.trim().slice(0,4096)}));advanceSimulation("next");}}>Responder</Button></div>:
            simNode.kind==="condition"?<Button onClick={()=>{const val=simNode.variable&&Object.prototype.hasOwnProperty.call(simVars,simNode.variable)?simVars[simNode.variable]:"";const expected=template(simNode.value||"",simVars);advanceSimulation((simNode.operator==="exists"?!!val.trim():simNode.operator==="contains"?val.includes(expected):val===expected)?"yes":"no");}}>Avaliar condição</Button>:
            simNode.kind==="set"?<Button onClick={()=>{if(simNode.variable)setSimVars(v=>({...v,[simNode.variable!]:template(simNode.value||"",v)}));advanceSimulation("next");}}>Definir variável</Button>:
            simNode.kind==="message"?<Button onClick={()=>advanceSimulation("next")}>Continuar</Button>:
            <p className="text-sm text-muted-foreground">{simNode.kind==="handoff"?"Transferência simulada (nenhum chamado criado)":"Fim do fluxo"}</p>}
          </>:<p>Etapa inicial inválida.</p>}
          {simulationError&&<p role="alert" className="text-destructive">{simulationError}</p>}<Button size="sm" variant="outline" onClick={startSimulation}>Reiniciar</Button>
        </div>}
        {flowId&&<details><summary className="cursor-pointer font-medium text-sm">Versões salvas e sessões atuais</summary><div className="mt-3 space-y-2">{revisions.data?.map(r=><div key={r.id} className="flex flex-wrap gap-2 items-center justify-between border-b py-2"><span className="text-sm">{r.name} · {new Date(r.createdAt).toLocaleString("pt-BR")}</span><Button size="sm" variant="outline" onClick={()=>{if(dirty&&!window.confirm("Substituir alterações não salvas?"))return;setName(r.name);setDefinition(r.definition);setSelectedNodeId(r.definition.startNodeId);setDirty(true);setSimulate(false);fitToScreen(r.definition.nodes);}}>Restaurar como rascunho</Button></div>)}<p className="text-xs text-muted-foreground">Sessões atuais (até 100; reiniciar um contato substitui a sessão anterior).</p>{sessions.data?.map(session=><div key={session.id} className="text-sm">{session.remoteJid.split("@")[0]} · etapa {session.step+1} · {session.status} · {new Date(session.updatedAt).toLocaleString("pt-BR")}</div>)}</div></details>}
        {flowId&&<details><summary className="cursor-pointer font-medium text-sm">Histórico de execução (últimas 200 etapas)</summary><div className="max-h-80 overflow-auto mt-2 space-y-1">{executions.isError?<p>Não foi possível carregar o histórico.</p>:executions.data?.map(e=><div key={e.id} className="text-xs border-b py-1">{new Date(e.createdAt).toLocaleString("pt-BR")} · {e.sessionId.slice(-8)} · {definition.nodes.find(n=>n.id===e.nodeId)?.title||e.nodeId} · etapa {e.step+1} · {e.status}</div>)}</div></details>}
      </section>
      <section className="grid gap-3 rounded-xl border bg-card p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end" aria-label="Disparo automático">
        <div className="space-y-1"><label htmlFor="automation-default-flow" className="text-sm font-medium">Fluxo padrão</label><select id="automation-default-flow" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={settings.defaultFlowId || ""} onChange={(event) => setSettings((current) => ({ ...current, defaultFlowId: event.target.value || null }))}><option value="">Selecione um fluxo salvo</option>{flows.map((flow) => <option key={flow.id} value={flow.id}>{flow.name}</option>)}</select></div>
        <div className="space-y-1"><label htmlFor="automation-trigger" className="text-sm font-medium">Quando disparar</label><select id="automation-trigger" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={settings.triggerMode} onChange={(event) => setSettings((current) => ({ ...current, triggerMode: event.target.value as AutomationSettings["triggerMode"] }))}><option value="off">Somente envio manual no chat</option><option value="new_conversation">Nova conversa</option><option value="keyword">Palavra-chave</option></select></div>
        <Button type="button" disabled={savingSettings} onClick={saveSettings}>{savingSettings ? "Salvando…" : "Salvar disparo"}</Button>
        {settings.triggerMode === "keyword" && <label className="space-y-1 md:col-span-3"><span className="text-sm font-medium">Palavra-chave</span><Input maxLength={100} value={settings.keyword || ""} onChange={(event) => setSettings((current) => ({ ...current, keyword: event.target.value }))} placeholder="Ex.: atendimento" /><span className="block text-xs text-muted-foreground">O texto recebido deve corresponder à palavra-chave, sem diferenciar maiúsculas de minúsculas.</span></label>}
        <p className="text-xs text-muted-foreground md:col-span-3">O envio manual de qualquer fluxo continua disponível nas mensagens interativas do chat.</p>
      </section>
      <div className="grid gap-4 xl:grid-cols-[220px_minmax(0,1fr)_300px]">
        <aside className="space-y-4 rounded-xl border bg-card p-3">
          <div><h2 className="text-sm font-semibold">Fluxos salvos</h2><p className="text-xs text-muted-foreground">Selecione um fluxo para editar.</p></div>
          {isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
          {isError && <p className="text-sm text-destructive">Não foi possível carregar os fluxos.</p>}
          <div className="max-h-72 space-y-1 overflow-y-auto">
            {flows.map((flow) => <button key={flow.id} type="button" onClick={() => openFlow(flow)} className={`w-full rounded-lg px-3 py-2 text-left text-sm ${flowId === flow.id ? "bg-primary/10 text-primary" : "hover:bg-muted"}`}>{flow.name}</button>)}
            {!isLoading && !isError && !flows.length && <p className="text-xs text-muted-foreground">Nenhum fluxo salvo ainda.</p>}
          </div>
          <div className="border-t pt-3"><p className="mb-2 text-xs font-medium text-muted-foreground">Arraste para o construtor</p>
            <div className="space-y-2">
              {(Object.keys(kindLabels) as AutomationNode["kind"][]).map(kind=><button key={kind} type="button" draggable onDragStart={event=>event.dataTransfer.setData("application/x-automation-kind",kind)} onClick={()=>addNode(kind)} className="flex w-full items-center gap-2 rounded-lg border border-dashed p-3 text-left text-sm hover:border-primary hover:bg-primary/5"><GitBranch className="h-4 w-4"/>{kindLabels[kind]}<Grip className="ml-auto h-4 w-4 text-muted-foreground"/></button>)}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Arraste o fundo para mover o palco. Arraste uma etapa para posicioná-la ou ligue um botão à próxima etapa.</p>
        </aside>

        <section className="min-w-0 space-y-2">
          <label className="block text-sm font-medium">Nome do fluxo <Input className="mt-1" maxLength={120} value={name} onChange={(event) => { setName(event.target.value); setDirty(true); }} /></label>
          <label className="flex items-center gap-2 rounded-lg border bg-card p-3 text-sm"><input type="checkbox" checked={Boolean(definition.finishConversation)} onChange={(event) => changeDefinition((current) => ({ ...current, finishConversation: event.target.checked }))} /> Marcar a conversa como finalizada ao chegar a uma mensagem final</label>
          <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-2" aria-label="Controles do construtor">
            <Button type="button" size="sm" variant="outline" onClick={() => zoomAroundCenter(zoom / 1.25)} disabled={zoom <= MIN_ZOOM} aria-label="Diminuir zoom"><Minus className="h-4 w-4" /></Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => zoomAroundCenter(1)} title="Voltar ao zoom de 100%">{Math.round(zoom * 100)}%</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => zoomAroundCenter(zoom * 1.25)} disabled={zoom >= MAX_ZOOM} aria-label="Aumentar zoom"><Plus className="h-4 w-4" /></Button>
            <Button type="button" size="sm" variant="outline" onClick={() => fitToScreen()}><Maximize2 className="mr-2 h-4 w-4" /> Ajustar à tela</Button>
            <Button type="button" size="sm" variant="outline" onClick={organize}><LayoutGrid className="mr-2 h-4 w-4" /> Organizar fluxo</Button>
          </div>
          <div ref={viewportRef} className={`h-[min(68vh,720px)] touch-none overflow-auto rounded-xl border bg-muted/30 ${isPanning ? "cursor-grabbing" : "cursor-grab"}`} aria-label="Construtor visual de automação" onPointerDown={startPan} onPointerMove={movePan} onPointerUp={stopPan} onPointerCancel={stopPan}>
            <div className="relative" style={{ width: worldWidth * zoom + PAN_PADDING * 2, height: worldHeight * zoom + PAN_PADDING * 2 }}>
            <div ref={canvasRef} className="absolute origin-top-left" style={{ left: PAN_PADDING, top: PAN_PADDING, width: worldWidth, height: worldHeight, transform: `scale(${zoom})`, backgroundImage: "radial-gradient(circle, var(--border) 1px, transparent 1px)", backgroundSize: "22px 22px" }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const kind = event.dataTransfer.getData("application/x-automation-kind"); const rect = canvasRef.current?.getBoundingClientRect(); if (rect && Object.prototype.hasOwnProperty.call(kindLabels,kind)) addNode(kind as AutomationNode["kind"], Math.max(10, Math.min(worldWidth - NODE_WIDTH, (event.clientX - rect.left) / zoom)), Math.max(10, Math.min(worldHeight - 200, (event.clientY - rect.top) / zoom))); }}>
              <svg className="pointer-events-none absolute inset-0" width={worldWidth} height={worldHeight} aria-hidden="true">
                {definition.edges.map((edge) => { const source = definition.nodes.find((node) => node.id === edge.source); const target = definition.nodes.find((node) => node.id === edge.target); const index = source?.buttons.findIndex((button) => button.id === edge.buttonId) ?? -1; return source && target && index >= 0 ? <path key={`${edge.source}:${edge.buttonId}`} d={edgePath(source, index, target.x, target.y + 24)} fill="none" stroke="var(--primary)" strokeWidth="2.5" /> : null; })}
                {connecting && (() => { const source = definition.nodes.find((node) => node.id === connecting.source); const index = source?.buttons.findIndex((button) => button.id === connecting.buttonId) ?? -1; return source && index >= 0 ? <path d={edgePath(source, index, connecting.x, connecting.y)} fill="none" stroke="var(--primary)" strokeWidth="2" strokeDasharray="7 5" /> : null; })()}
              </svg>
              {definition.nodes.map((node) => (
                <div key={node.id} data-automation-node className={`absolute cursor-default rounded-xl border bg-card shadow-md ${selectedNodeId === node.id ? "border-primary ring-2 ring-primary/20" : "border-border"}`} style={{ left: node.x, top: node.y, width: NODE_WIDTH }} onClick={() => setSelectedNodeId(node.id)}>
                  <button type="button" className="absolute -left-3 top-3 z-10 h-6 w-6 rounded-full border-2 border-primary bg-background" title="Solte aqui a conexão de um botão" aria-label={`Conectar à etapa ${node.title}`} onPointerUp={(event) => { event.stopPropagation(); if (connecting) connect(connecting.source, connecting.buttonId, node.id); }} />
                  <div className="flex h-10 cursor-grab items-center gap-2 rounded-t-xl border-b bg-muted/40 px-3 text-sm font-semibold touch-none active:cursor-grabbing" onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); dragRef.current = { nodeId: node.id, clientX: event.clientX, clientY: event.clientY, x: node.x, y: node.y }; setSelectedNodeId(node.id); }} onPointerMove={(event) => { const drag = dragRef.current; if (!drag || drag.nodeId !== node.id) return; const x = Math.max(0, Math.min(worldWidth - NODE_WIDTH, drag.x + (event.clientX - drag.clientX) / zoom)); const y = Math.max(0, Math.min(worldHeight - 240, drag.y + (event.clientY - drag.clientY) / zoom)); changeNode(node.id, (current) => ({ ...current, x, y })); }} onPointerUp={() => { dragRef.current = null; }} onPointerCancel={() => { dragRef.current = null; }}><Grip className="h-4 w-4 text-muted-foreground" /> <span className="truncate">{node.title || (node.kind === "buttons" ? "Pergunta" : "Mensagem")}</span>{definition.startNodeId === node.id && <span className="ml-auto rounded bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">INÍCIO</span>}</div>
                  <p className="flex h-16 items-center overflow-hidden px-3 text-xs text-muted-foreground">{node.body || "Sem texto"}</p>
                  {node.buttons.length ? <div>{node.buttons.map((button) => <div key={button.id} className="relative flex h-10 items-center justify-between border-t px-3 text-xs"><span className="truncate">{button.label || "Botão"}</span><ArrowRight className="mr-1 h-3 w-3 text-primary" /><button type="button" className="absolute -right-3 top-2 h-6 w-6 rounded-full border-2 border-primary bg-background" title={`Conectar o botão ${button.label}`} aria-label={`Conectar o botão ${button.label}`} onPointerDown={(event) => { event.preventDefault(); event.stopPropagation(); const rect = canvasRef.current?.getBoundingClientRect(); setConnecting({ source: node.id, buttonId: button.id, x: rect ? (event.clientX - rect.left) / zoom : node.x + NODE_WIDTH, y: rect ? (event.clientY - rect.top) / zoom : node.y + 124 }); }} /></div>)}</div> : <div className="flex h-10 items-center border-t px-3 text-xs text-muted-foreground">Fim do caminho</div>}
                </div>
              ))}
            </div>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">As linhas indicam o caminho seguido quando o contato escolhe cada botão. Fluxos salvos ficam disponíveis em Mensagens interativas no chat.</p>
        </section>

        <aside className="space-y-4 rounded-xl border bg-card p-4">
          <h2 className="text-sm font-semibold">Editar etapa</h2>
          {!selectedNode ? <p className="text-sm text-muted-foreground">Selecione uma etapa no construtor.</p> : <>
            <div className="rounded-lg bg-muted/40 p-2 text-xs">{kindLabels[selectedNode.kind]}</div>
            <label className="block text-xs font-medium">Título <Input className="mt-1" maxLength={60} value={selectedNode.title} onChange={(event) => changeNode(selectedNode.id, (node) => ({ ...node, title: event.target.value }))} /></label>
            {["buttons","text","message","input"].includes(selectedNode.kind)&&<label className="block text-xs font-medium">Texto enviado <Textarea className="mt-1 min-h-28" maxLength={selectedNode.kind === "buttons" ? Math.max(1, 1022 - selectedNode.title.length) : 4096} value={selectedNode.body} onListEdit={body => changeNode(selectedNode.id, n => ({ ...n, body }))} onChange={(event) => changeNode(selectedNode.id, (node) => ({ ...node, body: event.target.value }))} /><span className="text-muted-foreground">Use variáveis como {"{{resposta}}"}</span></label>}
            {["input","condition","set"].includes(selectedNode.kind)&&<label className="block text-xs font-medium">Nome da variável<Input value={selectedNode.variable||""} maxLength={40} onChange={e=>changeNode(selectedNode.id,n=>({...n,variable:e.target.value}))}/></label>}
            {selectedNode.kind==="condition"&&<label className="block text-xs font-medium">Operador<select className="h-9 w-full rounded border bg-background" value={selectedNode.operator} onChange={e=>changeNode(selectedNode.id,n=>({...n,operator:e.target.value as AutomationNode["operator"]}))}><option value="equals">Igual a</option><option value="contains">Contém</option><option value="exists">Preenchida</option></select></label>}
            {["set","condition"].includes(selectedNode.kind)&&selectedNode.operator!=="exists"&&<label className="block text-xs font-medium">Valor<Input value={selectedNode.value||""} onChange={e=>changeNode(selectedNode.id,n=>({...n,value:e.target.value}))}/></label>}
            {selectedNode.kind==="handoff"&&<label className="block text-xs font-medium">Departamento<select className="h-9 w-full rounded border bg-background" value={selectedNode.departmentId||""} onChange={e=>changeNode(selectedNode.id,n=>({...n,departmentId:e.target.value}))}><option value="">Fila geral</option>{departments.data?.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
            <label className="flex items-center gap-2 text-xs"><input type="radio" name="start-node" checked={definition.startNodeId === selectedNode.id} onChange={() => changeDefinition((current) => ({ ...current, startNodeId: selectedNode.id }))} /> Etapa inicial</label>
            {selectedNode.kind === "buttons" && <div className="space-y-3 border-t pt-3"><h3 className="text-xs font-semibold">Botões e destinos</h3>{selectedNode.buttons.map((button, index) => <div key={button.id} className="space-y-1 rounded-lg border p-2"><div className="flex gap-1"><Input aria-label={`Texto do botão ${index + 1}`} maxLength={20} value={button.label} onChange={(event) => changeNode(selectedNode.id, (node) => ({ ...node, buttons: node.buttons.map((item) => item.id === button.id ? { ...item, label: event.target.value } : item) }))} /><Button type="button" size="icon" variant="ghost" aria-label={`Remover botão ${index + 1}`} disabled={selectedNode.buttons.length <= 1} onClick={() => { changeDefinition((current) => ({ ...current, nodes: current.nodes.map((node) => node.id === selectedNode.id ? { ...node, buttons: node.buttons.filter((item) => item.id !== button.id) } : node), edges: current.edges.filter((edge) => !(edge.source === selectedNode.id && edge.buttonId === button.id)) })); }}><Trash2 className="h-4 w-4" /></Button></div><select aria-label={`Destino do botão ${index + 1}`} className="h-9 w-full rounded-md border bg-background px-2 text-xs" value={definition.edges.find((edge) => edge.source === selectedNode.id && edge.buttonId === button.id)?.target || ""} onChange={(event) => { if (event.target.value) connect(selectedNode.id, button.id, event.target.value); else changeDefinition((current) => ({ ...current, edges: current.edges.filter((edge) => !(edge.source === selectedNode.id && edge.buttonId === button.id)) })); }}><option value="">Conecte a uma etapa…</option>{definition.nodes.map((node) => <option key={node.id} value={node.id}>{node.title || node.id.slice(0, 8)}</option>)}</select></div>)}{selectedNode.buttons.length < 3 && <Button type="button" variant="outline" size="sm" onClick={() => changeNode(selectedNode.id, (node) => ({ ...node, buttons: [...node.buttons, { id: newId(), label: `Opção ${node.buttons.length + 1}` }] }))}><Plus className="mr-1 h-3 w-3" /> Adicionar botão</Button>}</div>}
            {selectedNode.kind!=="buttons"&&selectedNode.buttons.map(port=><label key={port.id} className="block text-xs font-medium">{port.label}<select className="h-9 w-full rounded border bg-background" value={definition.edges.find(e=>e.source===selectedNode.id&&e.buttonId===port.id)?.target||""} onChange={e=>{if(e.target.value)connect(selectedNode.id,port.id,e.target.value);else changeDefinition(d=>({...d,edges:d.edges.filter(x=>!(x.source===selectedNode.id&&x.buttonId===port.id))}));}}><option value="">Selecione o destino</option>{definition.nodes.map(n=><option key={n.id} value={n.id}>{n.title}</option>)}</select></label>)}
            <Button type="button" variant="outline" className="w-full text-destructive" onClick={() => removeNode(selectedNode.id)}><Trash2 className="mr-2 h-4 w-4" /> Excluir etapa</Button>
          </>}
          {flowId && <Button type="button" variant="outline" className="w-full border-destructive/40 text-destructive" onClick={removeFlow}>Excluir fluxo</Button>}
        </aside>
      </div>
    </div>
  );
}

