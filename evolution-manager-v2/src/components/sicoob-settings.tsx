import { useEffect, useState } from "react";
import { toast } from "react-toastify";

import { Button } from "@evoapi/design-system/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/queries/api";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "@/lib/upload-limits";

type Account = { id: string; accountName: string; selected: boolean };
type Settings = {
  accountName?: string;
  clientId: string;
  pixKey: string;
  merchantName: string;
  merchantCity: string;
  tokenUrl: string;
  apiUrl: string;
  sandboxMode: boolean;
  expiresIn: number;
  hasCert?: boolean;
  hasKey?: boolean;
  hasCa?: boolean;
  hasClientSecret?: boolean;
};

const defaults: Settings = {
  clientId: "",
  pixKey: "",
  merchantName: "",
  merchantCity: "",
  tokenUrl: "https://auth.sicoob.com.br/auth/realms/cooperado/protocol/openid-connect/token",
  apiUrl: "https://api.sicoob.com.br",
  sandboxMode: false,
  expiresIn: 900,
};

function SicoobAccountSettings({ instanceName }: { instanceName: string }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState("");
  const base = `/pix/sicoob-settings/${encodeURIComponent(instanceName)}`;
  const refresh = async () => {
    const { data } = await api.get<Account[]>(base, { params: { list: true } });
    setAccounts(data);
    return data;
  };
  const [settings, setSettings] = useState<Settings>(defaults);
  const [secret, setSecret] = useState("");
  const [files, setFiles] = useState<Record<string, File | undefined>>({});
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    let active = true;
    setAccountId("");
    refresh().then(items => { if (active) setAccountId(items.find(item => item.selected)?.id || "new"); }).catch(() => { if (active) toast.error("Não foi possível carregar as contas."); });
    return () => { active = false; };
  }, [instanceName]);

  useEffect(() => {
    let active = true;
    setSettings(defaults); setSecret(""); setFiles({});
    if (!accountId || accountId === "new") return;
    api
      .get<Settings | null>(base, { params: { accountId } })
      .then(({ data }) => {
        if (active && data) setSettings(data);
      })
      .catch(() => {
        if (active) toast.error("Não foi possível carregar a configuração Sicoob.");
      });
    return () => {
      active = false;
    };
  }, [instanceName, accountId]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const form = new FormData();
      form.set("accountId", accountId || "new");
      form.set("accountName", settings.accountName || "Conta principal");
      for (const key of ["clientId", "pixKey", "merchantName", "merchantCity", "tokenUrl", "apiUrl", "sandboxMode", "expiresIn"] as const) {
        form.set(key, String(settings[key]));
      }
      if (secret) form.set("clientSecret", secret);
      for (const key of ["cert", "key", "ca"]) if (files[key]) form.set(key, files[key]!);
      const { data } = await api.post(`/pix/sicoob-settings/${encodeURIComponent(instanceName)}`, form);
      setSettings((current) => ({ ...current, hasCert: true, hasKey: true, hasCa: current.hasCa || Boolean(files.ca), hasClientSecret: current.hasClientSecret || Boolean(secret) }));
      await refresh();
      setAccountId(data.id);
      setSecret("");
      setFiles({});
      toast.success(data.webhookRegistered ? "Sicoob salvo e webhook registrado." : "Sicoob salvo. Pagamentos serão verificados automaticamente.");
    } catch (error: any) {
      toast.error(error?.response?.data?.response?.message || error?.response?.data?.message || "Não foi possível salvar o Sicoob.");
    } finally {
      setSaving(false);
    }
  };

  const field = (key: keyof Pick<Settings, "clientId" | "pixKey" | "merchantName" | "merchantCity" | "tokenUrl" | "apiUrl">, label: string) => (
    <label className="grid min-w-0 gap-1 text-sm font-medium" key={key}>
      {label}
      <Input required value={settings[key]} onChange={(event) => setSettings((current) => ({ ...current, [key]: event.target.value }))} />
    </label>
  );
  const file = (key: "cert" | "key" | "ca", label: string, saved?: boolean) => (
    <label className="grid min-w-0 gap-1 text-sm font-medium" key={key}>
      {label} {saved && <span className="text-xs font-normal text-muted-foreground">(salvo)</span>}
      <Input type="file" accept=".pem,.crt,.key,text/plain" required={key !== "ca" && !saved} onChange={(event) => { const selected = event.target.files?.[0]; if (selected && selected.size > MAX_UPLOAD_BYTES) { toast.error(`O arquivo deve ter no máximo ${MAX_UPLOAD_LABEL}.`); event.target.value = ""; return; } setFiles((current) => ({ ...current, [key]: selected })); }} />
      <span className="text-xs font-normal text-muted-foreground">Até {MAX_UPLOAD_LABEL}.</span>
    </label>
  );

  const testConnection = async () => {
    setTesting(true);
    try {
      await api.post(`${base}/test`, { accountId });
      toast.success("Autenticação Sicoob validada.");
    } catch (error: any) {
      toast.error(error?.response?.data?.response?.message || "Falha ao conectar ao Sicoob.");
    } finally {
      setTesting(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-5 rounded-xl border p-4 sm:p-6">
      <div>
        <h1 className="text-lg font-medium">Cobranças</h1>
        <p className="text-sm text-muted-foreground">Configure o Pix Sicoob para enviar cobranças no chat com confirmação automática e comprovante PDF.</p>
      </div>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {accounts.map(account => <Button key={account.id} type="button" variant={accountId === account.id ? "default" : "outline"} disabled={saving} onClick={() => setAccountId(account.id)}>{account.accountName}{account.selected ? " (padrão)" : ""}</Button>)}
          <Button type="button" variant="outline" disabled={saving} onClick={() => setAccountId("new")}>Adicionar conta</Button>
        </div>
        <label className="grid gap-1 text-sm font-medium">Nome da conta<Input required value={settings.accountName || ""} onChange={event => setSettings(current => ({ ...current, accountName: event.target.value }))} /></label>
        {accounts.some(account => account.id === accountId && !account.selected) && <Button type="button" variant="outline" disabled={saving} onClick={async () => { setSaving(true); try { await api.post(base + "/select", { accountId }); await refresh(); toast.success("Conta padrão atualizada."); } catch { toast.error("Não foi possível selecionar a conta."); } finally { setSaving(false); } }}>Usar esta conta para gerar Pix</Button>}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={settings.sandboxMode}
          onChange={(event) =>
            setSettings((current) => ({ ...current, sandboxMode: event.target.checked, apiUrl: event.target.checked ? "https://sandbox.sicoob.com.br/sicoob/sandbox" : "https://api.sicoob.com.br" }))
          }
        />
        Modo sandbox
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        {field("clientId", "Client ID")}
        <label className="grid gap-1 text-sm font-medium">
          Client Secret {settings.hasClientSecret && <span className="text-xs font-normal text-muted-foreground">(salvo; deixe vazio para manter)</span>}
          <Input type="password" value={secret} onChange={(event) => setSecret(event.target.value)} />
        </label>
        {field("pixKey", "Chave Pix")}
        {field("merchantName", "Nome do recebedor")}
        {field("merchantCity", "Cidade do recebedor")}
        <label className="grid gap-1 text-sm font-medium">
          Expiração da cobrança (segundos)
          <Input type="number" min={60} max={86400} required value={settings.expiresIn} onChange={(event) => setSettings((current) => ({ ...current, expiresIn: Number(event.target.value) }))} />
        </label>
      </div>
      {field("tokenUrl", "URL de autenticação")}
      {field("apiUrl", "URL base da API")}
      <div className="grid gap-4 sm:grid-cols-3">
        {file("cert", "Certificado cliente PEM", settings.hasCert)}
        {file("key", "Chave privada PEM", settings.hasKey)}
        {file("ca", "Cadeia/CA PEM (opcional)", settings.hasCa)}
      </div>
      <p className="text-xs text-muted-foreground">
        Os certificados são persistidos de forma criptografada para esta instância. Configure SICOOB_CREDENTIALS_KEY no servidor e mantenha a chave nos backups.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving}>
          {saving ? "Salvando..." : "Salvar Sicoob"}
        </Button>
        <Button type="button" variant="outline" disabled={saving || testing || !settings.hasCert} onClick={testConnection}>
          {testing ? "Testando..." : "Testar conexão"}
        </Button>
      </div>
    </form>
  );
}

type ExternalAccount = {id:string;provider:string;accountName:string;merchantName:string;selected:boolean};
export function SicoobSettings({instanceName}:{instanceName:string}) {
  const [tab,setTab]=useState("sicoob");
  const [provider,setProvider]=useState("sicoob");
  const [accounts,setAccounts]=useState<ExternalAccount[]>([]);
  const [name,setName]=useState("");
  const [merchant,setMerchant]=useState("");
  const [credential,setCredential]=useState("");
  const [busy,setBusy]=useState(false);
  const base="/pix/providers/"+encodeURIComponent(instanceName);
  const accountBase="/pix/accounts/"+encodeURIComponent(instanceName);
  const refresh=async()=>{const {data}=await api.get(base);setProvider(data.provider);setAccounts(data.accounts);};
  useEffect(()=>{refresh().catch(()=>toast.error("Não foi possível carregar os provedores."));},[instanceName]);
  const run=async(action:()=>Promise<unknown>)=>{setBusy(true);try{await action();await refresh();toast.success("Operação concluída.");}catch(error:any){toast.error(error?.response?.data?.message || "Não foi possível concluir a operação.");}finally{setBusy(false);}};
  const labels:Record<string,string>={sicoob:"Sicoob",stripe:"Stripe",mercadopago:"Mercado Pago"};
  return <div className="space-y-4">
    <div className="rounded-xl border p-4 space-y-3"><h1 className="text-lg font-semibold">Provedores de cobrança Pix</h1><p className="text-sm">Provedor padrão: {labels[provider]}</p>
    <div className="flex flex-wrap gap-2">{Object.keys(labels).map(key=><Button key={key} type="button" variant={tab===key?"default":"outline"} disabled={busy} onClick={()=>{setTab(key);setName("");setMerchant("");setCredential("");}}>{labels[key]}</Button>)}</div>
    <Button type="button" variant="outline" disabled={busy||provider===tab} onClick={()=>run(()=>api.post(base,{provider:tab}))}>Usar {labels[tab]} como provedor padrão</Button></div>
    {tab==="sicoob"?<SicoobAccountSettings key={instanceName} instanceName={instanceName}/>:<div className="rounded-xl border p-4 space-y-4">
    {accounts.filter(a=>a.provider===tab).map(a=><div key={a.id} className="rounded-lg border p-3 space-y-2"><p className="font-medium">{a.accountName} {a.selected?"(padrão)":""}</p><p className="text-sm">{a.merchantName}</p><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy||a.selected} onClick={()=>run(()=>api.post(accountBase+"/select",{id:a.id}))}>Selecionar</Button><Button type="button" variant="outline" disabled={busy} onClick={()=>run(()=>api.post(accountBase+"/test",{id:a.id}))}>Testar conexão</Button></div></div>)}
    <form className="space-y-3" onSubmit={e=>{e.preventDefault();run(async()=>{await api.post(accountBase,{provider:tab,accountName:name,merchantName:merchant,credential});setName("");setMerchant("");setCredential("");});}}>
    <h2 className="font-semibold">Adicionar conta</h2><label className="grid gap-1 text-sm">Nome da conta<Input required maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label><label className="grid gap-1 text-sm">Nome do recebedor<Input required maxLength={100} value={merchant} onChange={e=>setMerchant(e.target.value)}/></label><label className="grid gap-1 text-sm">{tab==="stripe"?"Secret Key":"Access Token"}<Input required type="password" autoComplete="new-password" value={credential} onChange={e=>setCredential(e.target.value)}/></label><Button type="submit" disabled={busy}>Salvar conta</Button></form></div>}
  </div>;
}
