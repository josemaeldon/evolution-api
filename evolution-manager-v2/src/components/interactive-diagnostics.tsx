import { useEffect, useState } from "react";
import { Button } from "@evoapi/design-system/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/queries/api";

const scenarios = [
  ["url", "A — Somente abrir link"],
  ["copy", "B — Somente copiar"],
  ["copy_url", "C — Copiar + abrir"],
  ["url_copy", "D — Abrir + copiar"],
] as const;
type Scenario = typeof scenarios[number][0];
type Run = { id: string; scenario: Scenario; envelope: string; createdAt: number; messageId?: string; addressing?: string; events: { kind: string; at: number; type?: string; error?: string }[] };
const platforms = ["iOS", "Android", "WhatsApp Web"];
export function InteractiveDiagnostics({ instanceName }: { instanceName: string }) {
  const [number, setNumber] = useState("");
  const [scenario, setScenario] = useState<Scenario>("copy_url");
  const [envelope, setEnvelope] = useState("wrapped");
  const [runs, setRuns] = useState<Run[]>([]);
  const [observed, setObserved] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const base = "/pix/diagnostics/" + encodeURIComponent(instanceName);
  useEffect(() => {
    if (!runs.length) return;
    let active = true;
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const results = await Promise.allSettled(runs.map(run => api.get<Run>(base + "/" + run.id)));
        if (active) setRuns(current => current.map(run => {
          const next = results.find(result => result.status === "fulfilled" && result.value.data.id === run.id);
          return next?.status === "fulfilled" ? next.value.data : run;
        }));
      } finally { pending = false; }
    };
    const timer = window.setInterval(refresh, 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [base, runs.map(run => run.id).join(",")]);
  const send = async () => {
    setBusy(true); setError("");
    try {
      const { data } = await api.post<Run>(base, { number: number.replace(/\D/g, ""), scenario, envelope });
      setRuns(current => [data, ...current].slice(0, 20));
    } catch { setError("Não foi possível iniciar o teste. Verifique a conexão e a permissão de administrador."); }
    finally { setBusy(false); }
  };
  return <section className="space-y-4 rounded-xl border p-4 sm:p-6">
    <div><h2 className="text-lg font-semibold">Laboratório de mensagens interativas</h2>
      <p className="text-sm text-muted-foreground">Teste os botões em um número autorizado. Nenhuma cobrança bancária será criada. O código de teste não é pagável.</p></div>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">Número de teste (DDI + DDD + número)<Input value={number} onChange={e => setNumber(e.target.value)} placeholder="55..." /></label>
      <label className="grid gap-1 text-sm">Combinação<select className="rounded-md border bg-background p-2" value={scenario} onChange={e => setScenario(e.target.value as Scenario)}>{scenarios.map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Encapsulamento<select className="rounded-md border bg-background p-2" value={envelope} onChange={e => setEnvelope(e.target.value)}><option value="wrapped">viewOnce (referência)</option><option value="direct">Interativo direto (experimental)</option></select></label>
    </div>
    <Button type="button" disabled={busy || !/^\d{8,15}$/.test(number.replace(/\D/g, ""))} onClick={send}>{busy ? "Enviando..." : "Enviar teste"}</Button>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <p className="text-xs text-muted-foreground">Registros temporários: até 1 hora no processo da API. Recibos não comprovam a exibição dos botões; registre o resultado visual em cada dispositivo.</p>
    {runs.map(run => <article key={run.id} className="space-y-3 rounded-lg border p-3">
      <div><h3 className="font-medium">{scenarios.find(([id]) => id === run.scenario)?.[1]} · {run.envelope}</h3><p className="break-all text-xs text-muted-foreground">{run.messageId || "Sem ID de transmissão"} · {run.addressing || "Endereço pendente"}</p></div>
      <div className="space-y-1 text-xs">{run.events.map((event, i) => <div key={i} className="flex flex-wrap gap-2"><span>{new Date(event.at).toLocaleTimeString("pt-BR")}</span><span className="font-medium">{event.kind}</span><span>{event.type || ""} {event.error || ""}</span><span className="text-muted-foreground">+{((event.at-run.createdAt)/1000).toFixed(1)}s</span></div>)}</div>
      <div className="grid gap-2 sm:grid-cols-3">{platforms.map(platform => <label className="grid gap-1 text-xs" key={platform}>{platform}<select className="rounded-md border bg-background p-2" value={observed[run.id+platform] || ""} onChange={e => setObserved(current => ({ ...current, [run.id+platform]: e.target.value }))}><option value="">Não testado</option><option value="ok">Exibiu e funcionou</option><option value="partial">Exibiu parcialmente</option><option value="missing">Não apareceu</option><option value="unsupported">Incompatível</option></select></label>)}</div>
    </article>)}
  </section>;
}
