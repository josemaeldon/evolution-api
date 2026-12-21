import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "react-toastify";
import { Button } from "@evoapi/design-system/button";
import { Input } from "@/components/ui/input";
import { saasApi, type ManagerCompany, type UnassignedInstance } from "@/lib/queries/saas";

type Settings = Pick<ManagerCompany, "voipVoice" | "voipVideo" | "voipIncoming" | "voipOutgoing" | "maxVoipInstances"> & { voipEnabled: boolean };
type Audit = { id: string; action: string; actorId: string; targetId: string | null; createdAt: string; details: Record<string, unknown> };
const optionLabels = [
  ["voipEnabled", "Habilitar telefonia WhatsApp"],
  ["voipVoice", "Chamadas de voz"],
  ["voipVideo", "Chamadas de vídeo"],
  ["voipIncoming", "Receber chamadas"],
  ["voipOutgoing", "Efetuar chamadas"],
] as const;
const errorText = (error: unknown) => (error as { response?: { data?: { error?: string } } })?.response?.data?.error || "Não foi possível salvar as configurações de telefonia.";

export function CompanyVoipSettings({ company, instances, superadmin, refresh }: {
  company: ManagerCompany; instances: UnassignedInstance[]; superadmin: boolean; refresh: () => Promise<void>;
}) {
  const [settings, setSettings] = useState<Settings>({
    voipEnabled: company.voipEnabled !== false,
    voipVoice: company.voipVoice, voipVideo: company.voipVideo, voipIncoming: company.voipIncoming,
    voipOutgoing: company.voipOutgoing, maxVoipInstances: company.maxVoipInstances,
  });
  const [busy, setBusy] = useState(false);
  const [showAudit, setShowAudit] = useState(false);
  const { data: audit = [], isError: auditError, isLoading: auditLoading, refetch } = useQuery<Audit[]>({
    queryKey: ["saas", "voip-audit", company.id],
    queryFn: async () => (await saasApi.get(`/saas/companies/${company.id}/voip-audit`)).data,
    enabled: superadmin && showAudit,
  });
  const update = async (action: () => Promise<{ data: { pending?: boolean | number; reconnecting?: boolean | number } }>) => {
    if (busy) return;
    setBusy(true);
    try {
      const { data } = await action();
      if (data.pending) toast.warning("Configuração salva; reconexão pendente. A configuração será aplicada na próxima conexão.");
      else toast.success(data.reconnecting ? "Configuração salva. Reconectando a instância afetada…" : "Configuração salva");
      await refresh();
      if (showAudit) await refetch();
    } catch (error) {
      toast.error(errorText(error));
    } finally { setBusy(false); }
  };
  const used = instances.filter(i => i.voipEnabled === true).length;
  return <section className="space-y-4 rounded-lg border p-4">
    <div>
      <h2 className="text-lg font-semibold">Telefonia WhatsApp</h2>
      <p className="text-sm text-muted-foreground">{company.voipEnabled === null ? "Configuração antiga em uso. Salve as permissões para gerenciar pelo painel." :
        company.voipEnabled ? "Telefonia liberada para a empresa." : "Telefonia desativada pelo superadministrador."}</p>
    </div>
    {superadmin && <form className="space-y-3" onSubmit={e => {
      e.preventDefault();
      void update(() => saasApi.patch(`/saas/companies/${company.id}/voip`, settings));
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        {optionLabels.map(([key, label]) => <label key={key} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={settings[key]} disabled={busy || (key !== "voipEnabled" && !settings.voipEnabled)}
            onChange={e => setSettings(s => ({ ...s, [key]: e.target.checked }))} />
          {label}
        </label>)}
      </div>
      <label className="block space-y-1 text-sm">Limite de instâncias com VoIP (0 = sem limite específico)
        <Input type="number" min={0} max={100000} step={1} value={settings.maxVoipInstances} required disabled={busy}
          onChange={e => setSettings(s => ({ ...s, maxVoipInstances: Number(e.target.value) }))} className="w-40" />
      </label>
      <Button type="submit" disabled={busy}>Salvar telefonia</Button>
    </form>}
    <div className="space-y-2">
      <h3 className="font-medium">Instâncias com chamadas ({used}/{company.maxVoipInstances || "sem limite"})</h3>
      <p className="text-xs text-muted-foreground">Ativar ou desativar pode reconectar somente a instância afetada. Instâncias offline aplicarão a configuração na próxima conexão.</p>
      {instances.filter(i => i.integration === "WHATSAPP-BAILEYS").map(i => <div key={i.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2">
        <div className="min-w-0"><p className="break-all font-medium text-sm">{i.name}</p>
          <p className="text-xs text-muted-foreground">{i.voipEffective ? (i.voipReady ? "VoIP disponível" : "Aguardando conexão ou motor VoIP") : "VoIP desativado"}</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" disabled={busy || (!i.voipEnabled && company.voipEnabled !== true)}
            onClick={() => void update(() => saasApi.patch(`/saas/companies/${company.id}/instances/${i.id}/voip`, { enabled: !i.voipEnabled }))}>
            {i.voipEnabled ? "Desativar" : "Ativar"}
          </Button>
          {i.voipEffective && !i.voipReady && company.voipEnabled === true && <Button type="button" size="sm" variant="outline" disabled={busy}
            onClick={() => void update(() => saasApi.patch(`/saas/companies/${company.id}/instances/${i.id}/voip`, { enabled: true }))}>Aplicar</Button>}
        </div>
      </div>)}
      {!instances.some(i => i.integration === "WHATSAPP-BAILEYS") && <p className="text-sm text-muted-foreground">Nenhuma instância Baileys vinculada.</p>}
    </div>
    {superadmin && <div>
      <Button type="button" variant="outline" size="sm" onClick={() => setShowAudit(s => !s)}>{showAudit ? "Ocultar auditoria" : "Histórico de alterações"}</Button>
      {showAudit && <div className="mt-2 space-y-2 max-h-64 overflow-y-auto">
        {auditLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
        {auditError && <p className="text-sm text-destructive">Não foi possível carregar a auditoria.</p>}
        {!auditLoading && !auditError && !audit.length && <p className="text-sm text-muted-foreground">Nenhuma alteração registrada.</p>}
        {audit.map(a => <div key={a.id} className="border-b py-2 text-xs">
          <p className="font-medium">{({company_settings:"Permissões da empresa",instance_settings:"Configuração de instância",user_settings:"Permissão de usuário"} as Record<string,string>)[a.action] || a.action} · {new Date(a.createdAt).toLocaleString("pt-BR")}</p>
          <p className="text-muted-foreground break-all">{a.targetId || ""} · {a.actorId}</p>
        </div>)}
      </div>}
    </div>}
  </section>;
}
