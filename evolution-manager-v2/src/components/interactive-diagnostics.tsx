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
const optionSets = { wireType: ['text','media'], mediaType: ['none','native_flow'], addressMode: ['pn','lid'], flowName: ['mixed','cta_copy','cta_url'], flowVersion: [1,2,3], copyPayload: ['dummy','emv'], biz: ['on','off'] } as const;
const optionLabels = { wireType: 'Tipo de transmissão', mediaType: 'Metadado de mídia (enc)', addressMode: 'Endereçamento verificado', flowName: 'Nome do fluxo', flowVersion: 'Versão da mensagem', copyPayload: 'Conteúdo de cópia (não pagável)', biz: 'Nó comercial biz' };
type Options = { [K in keyof typeof optionSets]: typeof optionSets[K][number] };
const defaults: Options = { wireType: 'text', mediaType: 'none', addressMode: 'pn', flowName: 'mixed', flowVersion: 1, copyPayload: 'dummy', biz: 'on' };
type Run = { options?: Options; id: string; scenario: Scenario; envelope: string; createdAt: number; messageId?: string; addressing?: string; events: { kind: string; at: number; type?: string; error?: string }[] };
const platforms = ["iOS", "Android", "WhatsApp Web"];
export function InteractiveDiagnostics({ instanceName }: { instanceName: string }) {
  const [number, setNumber] = useState("");
  const [scenario, setScenario] = useState<Scenario>("copy_url");
  const [envelope, setEnvelope] = useState("wrapped");
  const [options, setOptions] = useState<Options>(defaults);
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
      const { data } = await api.post<Run>(base, { number: number.replace(/\D/g, ""), scenario, envelope, options });
      setRuns(current => [data, ...current].slice(0, 20));
    } catch { setError("Não foi possível iniciar o teste. Verifique a conexão e a permissão de administrador."); }
    finally { setBusy(false); }
  };
  const exportResults = () => {
    const report = { exportedAt: new Date().toISOString(), instanceName, runs: runs.map(run => ({ ...run, observations: Object.fromEntries(["Remetente", "Destinatário"].map(role => [role, Object.fromEntries(platforms.map(platform => [platform, observed[run.id+role+platform] || "not-tested"]))])) })) };
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = "cloudbr-interactive-diagnostics.json"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <section className="space-y-4 rounded-xl border p-4 sm:p-6">
    <div><h2 className="text-lg font-semibold">Laboratório de mensagens interativas</h2>
      <p className="text-sm text-muted-foreground">Teste os botões em um número autorizado. Nenhuma cobrança bancária será criada. O código de teste não é pagável.</p></div>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">Número de teste (DDI + DDD + número)<Input value={number} onChange={e => setNumber(e.target.value)} placeholder="55..." /></label>
      <label className="grid gap-1 text-sm">Combinação<select className="rounded-md border bg-background p-2" value={scenario} onChange={e => setScenario(e.target.value as Scenario)}>{scenarios.map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Encapsulamento<select className="rounded-md border bg-background p-2" value={envelope} onChange={e => setEnvelope(e.target.value)}><option value="wrapped">viewOnce (referência)</option><option value="direct">Interativo direto (experimental)</option></select></label>
    </div>
    <details open className="rounded-lg border p-3"><summary className="cursor-pointer font-medium">Parâmetros avançados (experimentais)</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {(Object.keys(optionSets) as (keyof Options)[]).map(key => <label key={key} className="grid gap-1 text-sm">{optionLabels[key]}<select className="rounded-md border bg-background p-2" value={options[key]} onChange={e => setOptions(current => ({ ...current, [key]: key === "flowVersion" ? Number(e.target.value) : e.target.value }))}>{optionSets[key].map(value => <option key={value} value={value}>{value}</option>)}</select></label>)}
      </div><p className="mt-2 text-xs text-muted-foreground">Altere um parâmetro por vez. Sem biz, o nome do fluxo não é transmitido. EMV usa uma chave fictícia inválida.</p>
      <Button type="button" variant="outline" onClick={() => setOptions(defaults)}>Restaurar parâmetros</Button>
    </details>
    <Button type="button" variant="outline" disabled={!runs.length} onClick={exportResults}>Exportar JSON</Button>
    <Button type="button" disabled={busy || !/^\d{8,15}$/.test(number.replace(/\D/g, ""))} onClick={send}>{busy ? "Enviando..." : "Enviar teste"}</Button>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <p className="text-xs text-muted-foreground">Registros temporários: até 1 hora no processo da API. Recibos não comprovam a exibição dos botões; registre o resultado visual em cada dispositivo.</p>
    {runs.map(run => <article key={run.id} className="space-y-3 rounded-lg border p-3">
      <div><h3 className="font-medium">{scenarios.find(([id]) => id === run.scenario)?.[1]} · {run.envelope}</h3><p className="break-all text-xs text-muted-foreground">{run.messageId || "Sem ID de transmissão"} · {run.addressing || "Endereço pendente"}</p></div>
      {run.options && <p className="break-words text-xs text-muted-foreground">{Object.entries(run.options).map(([key,value]) => key + "=" + value).join(" · ")}</p>}
      <div className="space-y-1 text-xs">{run.events.map((event, i) => <div key={i} className="flex flex-wrap gap-2"><span>{new Date(event.at).toLocaleTimeString("pt-BR")}</span><span className="font-medium">{event.kind}</span><span>{event.type || ""} {event.error || ""}</span><span className="text-muted-foreground">+{((event.at-run.createdAt)/1000).toFixed(1)}s</span></div>)}</div>
      <div className="grid gap-2 sm:grid-cols-3">{["Remetente","Destinatário"].flatMap(role => platforms.map(platform => <label className="grid gap-1 text-xs" key={role+platform}>{role} · {platform}<select className="rounded-md border bg-background p-2" value={observed[run.id+role+platform] || ""} onChange={e => setObserved(current => ({ ...current, [run.id+role+platform]: e.target.value }))}><option value="">Não testado</option><option value="ok">Exibiu e funcionou</option><option value="partial">Exibiu parcialmente</option><option value="missing">Não apareceu</option><option value="unsupported">Incompatível</option></select></label>))}</div>
    </article>)}
  </section>;
}
