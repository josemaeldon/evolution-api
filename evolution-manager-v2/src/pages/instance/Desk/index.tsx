import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@evoapi/design-system/button";
import { Textarea } from "@/components/ui/textarea";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import { saasApi, useManagerAccount } from "@/lib/queries/saas";

type Agent = { id: string; name: string; deskAgent?: { availability: string } };
type Department = { id: string; name: string; members: string[]; autoAssign: boolean };
type Ticket = { id: string; remoteJid: string; status: string; stage: string; version: number; assigneeId?: string; departmentId?: string; pinned: boolean; archived: boolean; muted: boolean; satisfaction?: number; customFields: Record<string, string> };
type Task = { id: string; remoteJid: string; body: string; kind: string; status: string; dueAt: string; error?: string };
type Event = { id: string; kind: string; actorId?: string; createdAt: string; detail: Record<string, unknown> };
type Mark = { keyId: string; pinned: boolean; favorite: boolean };
type HistoryRow = { id: string; fromMe: boolean; text: string; type: string; timestamp: number; status?: string };
type Desk = { agents: Agent[]; departments: Department[]; tickets: Ticket[]; tasks: Task[]; counts: { status: string; departmentId?: string; assigneeId?: string; _count: { _all: number } }[]; metrics: { firstResponseSeconds: number | null; resolutionSeconds: number | null }; metricsSample: number };
const stageLabels: Record<string, string> = { new: "Novo", qualified: "Qualificado", negotiation: "Em negociação", won: "Concluído", lost: "Perdido" };
const statusLabels: Record<string, string> = { waiting: "Na fila", active: "Em atendimento", closed: "Encerrado", available: "Disponível", busy: "Ocupado", away: "Ausente", pending: "Pendente", sent: "Enviada", sending: "Em envio", review: "Revisar envio", done: "Concluída", cancelled: "Cancelada" };
const label = (value: string) => statusLabels[value] || value;
const field = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
const card = "rounded-xl border bg-card p-4 space-y-3 min-w-0";
const time = (seconds: number | null | undefined) => seconds == null ? "—" : seconds < 60 ? seconds + " s" : Math.round(seconds / 60) + " min";

export function DeskPage() {
  const { instanceId } = useParams();
  const [params, setParams] = useSearchParams();
  const jid = params.get("jid") || "";
  const base = "/saas/instance/" + instanceId + "/desk";
  const client = useQueryClient();
  const { data: account } = useManagerAccount();
  const isAdmin = account?.role === "superadmin" || account?.role === "admin";
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("queue");
  const [phone, setPhone] = useState("");
  const [department, setDepartment] = useState("");
  const [departmentName, setDepartmentName] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const [auto, setAuto] = useState(false);
  const [target, setTarget] = useState("");
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [marksFilter, setMarksFilter] = useState("all");
  const [taskBody, setTaskBody] = useState("");
  const [due, setDue] = useState("");
  const [taskKind, setTaskKind] = useState("reminder");
  const [customKey, setCustomKey] = useState("");
  const [customValue, setCustomValue] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const data = useQuery<Desk>({ queryKey: ["desk", instanceId], queryFn: async () => (await saasApi.get(base)).data, enabled: !!instanceId, refetchInterval: 10000 });
  const detail = useQuery<{ ticket: Ticket | null; events: Event[]; marks: Mark[] }>({ queryKey: ["desk", instanceId, jid], queryFn: async () => (await saasApi.get(base + "/ticket/" + encodeURIComponent(jid))).data, enabled: !!jid, refetchInterval: 10000 });
  const history = useQuery<{messages: HistoryRow[]; hasMore: boolean}>({ queryKey: ["desk-history", instanceId, jid, query, page], queryFn: async () => (await saasApi.get(base + "/history/" + encodeURIComponent(jid), {params: {q: query, page}})).data, enabled: !!jid && tab === "history" });
  const ticket = detail.data?.ticket;
  const agents = data.data?.agents || [];
  const departments = data.data?.departments || [];
  const tickets = data.data?.tickets || [];
  const tasks = data.data?.tasks || [];
  const canEdit = !!ticket && (isAdmin || ticket.assigneeId === account?.id);
  const eligibleClaim = (ticket?.status === "waiting" || ticket?.status === "active") && !ticket.assigneeId && !!account?.id;
  const selectTicket = (value: string) => { setParams({ jid: value }); setTab("queue"); setQuery(""); setPage(1); setNote(""); setDepartment(""); setTarget(""); };
  const run = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try { await action(); await client.invalidateQueries({ queryKey: ["desk", instanceId] }); toast.success("Alteração salva"); }
    catch (e: any) { toast.error(e?.response?.data?.error || "Não foi possível concluir a operação"); await client.invalidateQueries({ queryKey: ["desk", instanceId] }); }
    finally { setBusy(false); }
  };
  const change = (action: string, extra: Record<string, unknown> = {}) => run(() => saasApi.post(base + "/ticket/" + encodeURIComponent(jid), { action, version: ticket?.version, ...extra }));
  const exportHistory = async () => {
    if (busy || !jid) return;
    setBusy(true);
    try {
      const rows: HistoryRow[] = [];
      for (let p = 1; p <= 100; p++) {
        const { data: result } = await saasApi.get<{ messages: HistoryRow[]; hasMore: boolean }>(base + "/history/" + encodeURIComponent(jid), { params: { page: p } });
        rows.push(...result.messages);
        if (!result.hasMore) break;
        if (p === 100) toast.info("Exportação limitada às 10.000 mensagens mais recentes");
      }
      const csv = (v: unknown) => '"' + String(v ?? "").replace(/^[=+@-]/, "'$&").replace(/"/g, '""') + '"';
      const content = ["Data,Direção,Tipo,Status,Texto", ...rows.map(r => [new Date(r.timestamp * 1000).toISOString(), r.fromMe ? "Enviada" : "Recebida", r.type, r.status, r.text].map(csv).join(","))].join("\n");
      const url = URL.createObjectURL(new Blob(["\uFEFF" + content], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a"); a.href = url; a.download = "historico-atendimento.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { toast.error("Não foi possível exportar o histórico"); } finally { setBusy(false); }
  };
  const nameOf = (id?: string) => agents.find(a => a.id === id)?.name || "Sem atendente";
  return <main className="h-full overflow-auto p-4 sm:p-6 space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold">Central de atendimento</h1><p className="text-sm text-muted-foreground">Organize a equipe, os atendimentos e os compromissos.</p></div>
      {account?.id && <select aria-label="Minha disponibilidade" className="rounded-md border bg-background p-2" disabled={busy} value={agents.find(a => a.id === account.id)?.deskAgent?.availability || "away"} onChange={e => run(() => saasApi.put(base + "/availability", { availability: e.target.value }))}><option value="available">Disponível</option><option value="busy">Ocupado</option><option value="away">Ausente</option></select>}
    </header>
    {data.isError && <p role="alert" className="rounded border p-3 text-destructive">Não foi possível carregar a central de atendimento. <Button onClick={() => data.refetch()}>Tentar novamente</Button></p>}
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {[["Na fila", data.data?.counts.filter(c => c.status === "waiting").reduce((n,c)=>n+c._count._all,0) ?? "—"], ["Em atendimento", data.data?.counts.filter(c => c.status === "active").reduce((n,c)=>n+c._count._all,0) ?? "—"], ["Primeira resposta (30 dias)", time(data.data?.metrics.firstResponseSeconds)], ["Resolução (30 dias)", time(data.data?.metrics.resolutionSeconds)]].map(([k,v]) => <div key={k} className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">{k}</p><p className="text-2xl font-semibold">{v}</p></div>)}
    </div>
    <nav aria-label="Central de atendimento" className="flex flex-wrap gap-2">
      {[["queue","Atendimentos"],["kanban","Funil"],["tasks","Tarefas"],["reports","Relatórios"], ...(isAdmin ? [["departments","Departamentos"]] : []), ...(jid ? [["history","Histórico de mensagens"]] : [])].map(([id,title])=><Button key={id} variant={tab===id?"default":"outline"} onClick={()=>setTab(id)}>{title}</Button>)}
    </nav>
    {tab === "departments" && isAdmin && <section className={card}>
      <h2 className="font-semibold">Configurar departamento</h2>
      <input className={field} placeholder="Nome do departamento" value={departmentName} onChange={e=>setDepartmentName(e.target.value)} maxLength={100}/>
      <div className="flex flex-wrap gap-3">{agents.map(a=><label key={a.id} className="flex gap-2 items-center text-sm"><input type="checkbox" checked={members.includes(a.id)} onChange={e=>setMembers(x=>e.target.checked?[...x,a.id]:x.filter(y=>y!==a.id))}/>{a.name}</label>)}</div>
      <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={auto} onChange={e=>setAuto(e.target.checked)}/>Distribuir automaticamente entre membros disponíveis</label>
      <Button disabled={busy || !departmentName.trim()} onClick={()=>run(()=>saasApi.post(base+"/departments",{name:departmentName,members,autoAssign:auto}))}>Salvar departamento</Button>
      {departments.map(d=><button key={d.id} className="block w-full rounded border p-3 text-left" onClick={()=>{setDepartmentName(d.name);setMembers(d.members);setAuto(d.autoAssign);}}>{d.name} · {d.members.length} atendentes · {d.autoAssign?"Automático":"Manual"}</button>)}
    </section>}
    {(tab==="queue" || tab==="kanban") && <div className="grid lg:grid-cols-[minmax(260px,1fr)_minmax(320px,1.35fr)] gap-4">
      <section className={card}>
        <h2 className="font-semibold">{tab==="kanban"?"Funil de atendimento":"Fila e atendimentos"}</h2>
        <form className="flex gap-2" onSubmit={e=>{e.preventDefault();if(phone.trim())selectTicket(phone.trim().includes("@")?phone.trim():phone.replace(/\D/g,"")+"@s.whatsapp.net");}}>
          <input className={field} placeholder="Telefone com DDI" value={phone} onChange={e=>setPhone(e.target.value)}/><Button type="submit">Abrir</Button>
        </form>
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/>Mostrar arquivados</label>
        {(tab==="kanban"?Object.keys(stageLabels):["waiting","active","closed"]).map(group=><div key={group} className="space-y-2">
          <h3 className="text-xs uppercase font-semibold text-muted-foreground">{tab==="kanban"?stageLabels[group]:label(group)}</h3>
          {tickets.filter(t=>(showArchived||!t.archived)&&(tab==="kanban"?t.stage:t.status)===group).map(t=><button key={t.id} onClick={()=>selectTicket(t.remoteJid)} className={"block w-full text-left p-3 rounded-lg border "+(jid===t.remoteJid?"border-primary bg-primary/10":"bg-background")}>
            <div className="font-medium">{t.pinned?"★ ":""}{t.remoteJid.split("@")[0]}</div><div className="text-xs text-muted-foreground">{nameOf(t.assigneeId)} · {departments.find(d=>d.id===t.departmentId)?.name||"Sem setor"}</div>
          </button>)}
        </div>)}
      </section>
      <section className={card}>
        {!jid?<p className="text-muted-foreground">Selecione uma conversa para gerenciar o atendimento.</p>:<>
          <div className="flex justify-between flex-wrap gap-2"><h2 className="font-semibold">{jid.split("@")[0]}</h2><Link className="text-sm underline" to={"/manager/instance/"+instanceId+"/chat/"+encodeURIComponent(jid)}>Abrir chat</Link></div>
          {detail.isError?<p className="text-destructive">Erro ao consultar atendimento.</p>:detail.isLoading?<p>Carregando…</p>:!ticket?<><select className={field} value={department} onChange={e=>setDepartment(e.target.value)}><option value="">Sem departamento</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select><Button disabled={busy} onClick={()=>change("open",{departmentId:department})}>Colocar na fila</Button></>:<>
            <p className="text-sm">{label(ticket.status)} · {nameOf(ticket.assigneeId)}</p>
            {eligibleClaim&&<Button disabled={busy} onClick={()=>change("claim")}>Assumir atendimento</Button>}
            {canEdit&&<>
              <div className="flex flex-wrap gap-2">
                {ticket.status!=="closed"&&<Button disabled={busy} variant="outline" onClick={()=>change("close")}>Encerrar</Button>}
                <Button disabled={busy} variant="outline" onClick={()=>change("preferences",{pinned:!ticket.pinned})}>{ticket.pinned?"Desafixar":"Fixar"}</Button>
                <Button disabled={busy} variant="outline" onClick={()=>change("preferences",{archived:!ticket.archived})}>{ticket.archived?"Desarquivar":"Arquivar"}</Button>
                <Button disabled={busy} variant="outline" onClick={()=>change("preferences",{muted:!ticket.muted})}>{ticket.muted?"Remover silêncio":"Silenciar"}</Button>
              </div>
              <div className="flex gap-2"><select className={field} value={department} onChange={e=>setDepartment(e.target.value)}><option value="">Sem setor</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select><Button disabled={busy} onClick={()=>change("queue",{departmentId:department})}>Enviar à fila</Button></div>
              {ticket.status!=="closed"&&<div className="flex gap-2"><select className={field} value={target} onChange={e=>setTarget(e.target.value)}><option value="">Transferir para…</option>{agents.map(a=><option key={a.id} value={a.id}>{a.name} · {label(a.deskAgent?.availability||"away")}</option>)}</select><Button disabled={busy||!target} onClick={()=>change("transfer",{assigneeId:target})}>Transferir</Button></div>}
              <label className="block text-sm">Etapa do funil<select disabled={busy} className={field} value={ticket.stage} onChange={e=>change("stage",{stage:e.target.value})}>{Object.entries(stageLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
              {ticket.status==="closed"&&<label className="block text-sm">Avaliação informada pelo cliente<select className={field} disabled={busy} value={ticket.satisfaction||""} onChange={e=>change("rating",{rating:Number(e.target.value)})}><option value="" disabled>Não registrada</option>{[1,2,3,4,5].map(n=><option key={n}>{n}</option>)}</select></label>}
              <h3 className="font-medium text-sm">Nota interna</h3><Textarea className={field} value={note} onListEdit={setNote} onChange={e=>setNote(e.target.value)} placeholder="Visível apenas para a equipe" maxLength={4000}/><Button disabled={busy||!note.trim()} onClick={()=>change("note",{note}).then(()=>setNote(""))}>Salvar nota</Button>
              <h3 className="font-medium text-sm">Campos do relacionamento</h3>{Object.entries(ticket.customFields||{}).map(([k,v])=><p key={k} className="text-sm break-words"><strong>{k}:</strong> {v}</p>)}
              <div className="flex flex-wrap gap-2"><input className={field} placeholder="Nome do campo" value={customKey} onChange={e=>setCustomKey(e.target.value)}/><input className={field} placeholder="Valor" value={customValue} onChange={e=>setCustomValue(e.target.value)}/><Button disabled={busy||!customKey.trim()} onClick={()=>change("fields",{fields:{...ticket.customFields,[customKey.trim()]:customValue}})}>Salvar campo</Button></div>
              <h3 className="font-medium text-sm">Agendar mensagem ou lembrete</h3>
              <select className={field} value={taskKind} onChange={e=>setTaskKind(e.target.value)}><option value="reminder">Lembrete interno</option><option value="message">Mensagem por WhatsApp</option></select>
              <Textarea className={field} placeholder="Conteúdo" value={taskBody} onListEdit={setTaskBody} onChange={e=>setTaskBody(e.target.value)}/><input aria-label="Data e hora" type="datetime-local" className={field} value={due} onChange={e=>setDue(e.target.value)}/>
              <Button disabled={busy||!taskBody.trim()||!due} onClick={()=>run(()=>saasApi.post(base+"/tasks",{remoteJid:jid,body:taskBody,dueAt:new Date(due).toISOString(),kind:taskKind}))}>Agendar</Button>
            </>}
            <h3 className="font-medium">Histórico de atendimento</h3>
            {detail.data?.events.map(e=><div key={e.id} className="rounded border p-2 text-sm"><strong>{({opened:"Aberto",conversation_status:"Status alterado no chat",incoming_reopened:"Disponível por nova mensagem do contato",chat_opened:"Conversa aberta para atendimento",auto_assigned:"Distribuído automaticamente",claim:"Assumido",transfer:"Transferido",queue:"Enviado à fila",close:"Encerrado",note:"Nota interna",stage:"Etapa alterada",rating:"Avaliação",fields:"Campos alterados",preferences:"Preferências"} as Record<string,string>)[e.kind]||e.kind}</strong><p className="text-xs text-muted-foreground">{new Date(e.createdAt).toLocaleString("pt-BR")} · {e.actorId?nameOf(e.actorId):"Sistema"}</p>{typeof e.detail.note==="string"&&<p className="whitespace-pre-wrap">{e.detail.note}</p>}{typeof e.detail.to==="string"&&<p>Para {nameOf(e.detail.to)}</p>}</div>)}
          </>}
        </>}
      </section>
    </div>}
    {tab==="tasks"&&<section className={card}><h2 className="font-semibold">Compromissos e mensagens agendadas</h2>{!tasks.length&&<p>Nenhuma tarefa cadastrada.</p>}{tasks.map(t=><div key={t.id} className="rounded border p-3 space-y-2"><p className="font-medium">{t.kind==="message"?"Mensagem":"Lembrete"} · {label(t.status)}{t.status==="pending"&&new Date(t.dueAt)<new Date()?" · Vencido":""}</p><p className="whitespace-pre-wrap break-words">{t.body}</p><p className="text-xs text-muted-foreground">{new Date(t.dueAt).toLocaleString("pt-BR")} · {t.remoteJid.split("@")[0]}</p>{t.error&&<p className="text-sm text-destructive">{t.error}</p>}{t.status==="pending"&&<div className="flex gap-2">{t.kind==="reminder"&&<Button disabled={busy} onClick={()=>run(()=>saasApi.patch(base+"/tasks/"+t.id,{status:"done"}))}>Concluir</Button>}<Button disabled={busy} variant="outline" onClick={()=>run(()=>saasApi.patch(base+"/tasks/"+t.id,{status:"cancelled"}))}>Cancelar</Button></div>}</div>)}</section>}
    {tab==="reports"&&<section className={card}><h2 className="font-semibold">Atendimentos por responsável e setor</h2><p className="text-xs text-muted-foreground">Contagem de atendimentos atuais. Médias calculadas sobre até 5.000 registros abertos nos últimos 30 dias ({data.data?.metricsSample||0} registros).</p>{data.data?.counts.map((c,i)=><div key={i} className="flex justify-between items-center gap-2 border-b py-2 text-sm"><span>{nameOf(c.assigneeId)} · {departments.find(d=>d.id===c.departmentId)?.name||"Sem setor"} · {label(c.status)}</span><strong>{c._count._all}</strong></div>)}</section>}
    {tab==="history"&&jid&&<section className={card}><div className="flex flex-wrap justify-between gap-2"><h2 className="font-semibold">Pesquisa de mensagens</h2><Button disabled={busy} variant="outline" onClick={exportHistory}>Exportar CSV</Button></div>
      <form className="flex gap-2" onSubmit={e=>{e.preventDefault();setQuery(search.trim());setPage(1);}}><input className={field} placeholder="Pesquisar no texto" value={search} onChange={e=>setSearch(e.target.value)}/><Button type="submit">Pesquisar</Button></form>
      {history.isError&&<p className="text-destructive">Não foi possível consultar as mensagens.</p>}
      <label className="text-sm">Exibir <select className={field} value={marksFilter} onChange={e=>setMarksFilter(e.target.value)}><option value="all">Todas</option><option value="pinned">Fixadas nesta página</option><option value="favorite">Favoritas nesta página</option></select></label>
      {history.data?.messages.filter(m => marksFilter==="all" || detail.data?.marks.some(x=>x.keyId===m.id&&(marksFilter==="pinned"?x.pinned:x.favorite))).map(m=>{const mark=detail.data?.marks.find(x=>x.keyId===m.id); return <div key={m.id} className="rounded border p-3 space-y-2"><p className="text-xs text-muted-foreground">{new Date(m.timestamp*1000).toLocaleString("pt-BR")} · {m.fromMe?"Enviada":"Recebida"}</p><p className="whitespace-pre-wrap break-words">{m.text||m.type}</p>{ticket&&<div className="flex gap-2"><Button disabled={busy} size="sm" variant="outline" onClick={()=>run(()=>saasApi.put(base+"/mark/"+encodeURIComponent(jid)+"/"+encodeURIComponent(m.id),{pinned:!mark?.pinned}))}>{mark?.pinned?"Desafixar":"Fixar"}</Button><Button disabled={busy} size="sm" variant="outline" onClick={()=>run(()=>saasApi.put(base+"/mark/"+encodeURIComponent(jid)+"/"+encodeURIComponent(m.id),{favorite:!mark?.favorite}))}>{mark?.favorite?"Remover favorito":"Favoritar"}</Button></div>}</div>})}
      <div className="flex gap-2"><Button disabled={page===1} variant="outline" onClick={()=>setPage(x=>x-1)}>Anterior</Button><Button disabled={!history.data?.hasMore} variant="outline" onClick={()=>setPage(x=>x+1)}>Próxima</Button></div>
    </section>}
  </main>;
}

