import { Button } from "@evoapi/design-system/button";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "react-toastify";
import { Plus, ExternalLink, Copy, Pencil, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useInstance } from "@/contexts/InstanceContext";
import { api } from "@/lib/queries/api";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "@/lib/upload-limits";
import { PortalCardView, PortalLanding, useBrandImage, BrandKind } from "@/pages/PublicPortal";
import { categories, ContentPortal, PortalCard, PortalCategory, PortalAppearance, CardLayout } from "@/types/portal";

type Draft = Omit<PortalCard, "id"> & { youtubeUrl: string; imageUpload?: string | null; imagePreview?: string };
const emptyCard = (): Draft => ({ category: "aviso", title: "", description: "", eventDate: "", location: "", imageUrl: "", youtubeUrl: "", linkUrl: "", published: false, position: 0, presentation: { layout: "auto", contactEnabled: true } });
const message = (cause: unknown) => (cause as { response?: { data?: { error?: string } } })?.response?.data?.error || "Não foi possível concluir a operação.";

export default function Portal() {
  const { instance } = useInstance();
  return instance ? <PortalEditor key={instance.id} instanceName={instance.name} /> : <p>Carregando instância...</p>;
}

function PortalEditor({ instanceName }: { instanceName: string }) {
  const client = useQueryClient();
  const key = ["portal", instanceName];
  const base = "/portal/" + encodeURIComponent(instanceName);
  const { data, isLoading, isError } = useQuery<ContentPortal | null>({ queryKey: key, queryFn: async () => (await api.get(base)).data });
  const [settings, setSettings] = useState<{ title: string; description: string; published: boolean; appearance: PortalAppearance } | null>(null);
  const [brandFiles, setBrandFiles] = useState<Partial<Record<BrandKind, { upload: string; preview: string } | null>>>({});
  const [readingBrand, setReadingBrand] = useState(false);
  const savedLogo = useBrandImage(instanceName, "logo", !!data?.branding?.some(image => image.kind === "logo"), true);
  const savedHero = useBrandImage(instanceName, "hero", !!data?.branding?.some(image => image.kind === "hero"), true);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [editing, setEditing] = useState<{ id?: string; draft: Draft } | null>(null);
  const [readingImage, setReadingImage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<PortalCard | null>(null);
  const config = settings ?? { title: data?.title ?? "", description: data?.description ?? "", published: data?.published ?? false, appearance: data?.appearance ?? {} };
  const updateAppearance = (patch: Partial<PortalAppearance>) => setSettings({ ...config, appearance: { ...config.appearance, ...patch } });
  const publicUrl = data ? window.location.origin + "/manager/portal/" + encodeURIComponent(instanceName) : "";
  async function run(action: () => Promise<void>) {
    setBusy(true);
    try { await action(); await Promise.all([client.invalidateQueries({ queryKey: key }), client.invalidateQueries({ queryKey: ["portal-image", instanceName] }), client.invalidateQueries({ queryKey: ["portal-branding", instanceName] })]); toast.success("Alterações salvas."); }
    catch (cause) { toast.error(message(cause)); }
    finally { setBusy(false); }
  }
  if (isLoading) return <p>Carregando portal...</p>;
  if (isError) return <p role="alert">Não foi possível carregar o portal.</p>;
  const patch = (value: Partial<Draft>) => setEditing(current => current ? { ...current, draft: { ...current.draft, ...value } } : null);
  const readImage = async (file: File) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > MAX_UPLOAD_BYTES) {
      toast.error(`Escolha uma imagem JPEG, PNG ou WebP de até ${MAX_UPLOAD_LABEL}.`); return;
    }
    setReadingImage(true);
    try {
      const encoded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      patch({ imageUpload: encoded, imagePreview: "data:" + file.type + ";base64," + encoded, imageUrl: "" });
    } catch { toast.error("Não foi possível ler a imagem."); }
    finally { setReadingImage(false); }
  };
  const readBrand = async (kind: BrandKind, file: File) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > MAX_UPLOAD_BYTES) {
      toast.error(`Escolha uma imagem JPEG, PNG ou WebP de até ${MAX_UPLOAD_LABEL}.`); return;
    }
    setReadingBrand(true);
    try {
      const preview = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      setBrandFiles(current => ({ ...current, [kind]: { upload: preview.split(",")[1], preview } }));
      setSettings(current => { const previous = current ?? config; return { ...previous, appearance: { ...previous.appearance, [kind === "logo" ? "logo" : "heroImage"]: "" } }; });
    } catch { toast.error("Não foi possível ler a imagem."); }
    finally { setReadingBrand(false); }
  };
  const brandPreview = { logo: brandFiles.logo === undefined ? undefined : brandFiles.logo?.preview ?? null, hero: brandFiles.hero === undefined ? undefined : brandFiles.hero?.preview ?? null };
  const renderBrand = (kind: BrandKind) => {
    const field = kind === "logo" ? "logo" : "heroImage";
    const label = kind === "logo" ? "Logotipo" : "Imagem do hero";
    const saved = kind === "logo" ? savedLogo : savedHero;
    const preview = (brandFiles[kind] === undefined ? saved : brandFiles[kind]?.preview) || config.appearance[field];
    return <div className="space-y-2 rounded-lg border p-3 sm:col-span-2">
      <label className="block space-y-1 text-sm">{label}<Input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || readingBrand} onChange={e => { const file = e.target.files?.[0]; if (file) readBrand(kind, file); e.target.value = ""; }} /></label>
      <p className="text-xs text-muted-foreground">JPEG, PNG ou WebP, até {MAX_UPLOAD_LABEL}. {kind === "logo" ? "Prefira uma imagem com fundo transparente." : "Prefira uma imagem horizontal."}</p>
      {preview && <img src={preview} alt={label} className={kind === "logo" ? "h-20 max-w-full object-contain" : "max-h-64 w-full rounded object-contain"} referrerPolicy="no-referrer" />}
      {(preview || (brandFiles[kind] === undefined && data?.branding?.some(image => image.kind === kind))) && <Button type="button" variant="outline" size="sm" disabled={busy || readingBrand} onClick={() => { setBrandFiles(current => ({ ...current, [kind]: null })); updateAppearance({ [field]: "" }); }}>Remover imagem</Button>}
      <label className="block space-y-1 text-sm">Ou URL externa (HTTPS)<Input type="url" disabled={busy || readingBrand} value={config.appearance[field] || ""} onChange={e => { setBrandFiles(current => ({ ...current, [kind]: null })); updateAppearance({ [field]: e.target.value }); }} /></label>
    </div>;
  };
  return <section className="min-w-0 space-y-6">
    <header><h1 className="text-2xl font-bold">Portal</h1><p className="text-sm text-muted-foreground">Gerencie informativos, agenda e conteúdos em uma página pública.</p></header>
    <form className="space-y-4 rounded-xl border bg-card p-4" onSubmit={event => { event.preventDefault(); if (readingBrand || busy) return; run(async () => { await api.put(base, { ...config, logoUpload: brandFiles.logo === null ? null : brandFiles.logo?.upload, heroUpload: brandFiles.hero === null ? null : brandFiles.hero?.upload }); setSettings(null); setBrandFiles({}); }); }}>
      <h2 className="font-semibold">Identidade e publicação</h2>
      {data?.companyBrand?.logo && <p className="text-sm text-muted-foreground">A logo da empresa aparece no link público. O logotipo do portal será usado se a empresa ficar sem logo.</p>}
      <label className="block space-y-1 text-sm">Nome do portal<Input required maxLength={160} value={config.title} onChange={e => setSettings({ ...config, title: e.target.value })} /></label>
      <label className="block space-y-1 text-sm">Descrição<Textarea maxLength={1000} value={config.description} onListEdit={description => setSettings({ ...config, description })} onChange={e => setSettings({ ...config, description: e.target.value })} /></label>
      <fieldset className="grid min-w-0 gap-4 rounded-lg border p-3 sm:grid-cols-2"><legend className="px-2 text-sm font-semibold">Hero e identidade visual</legend>
        <label className="block space-y-1 text-sm">Texto acima do título<Input maxLength={100} value={config.appearance.eyebrow || ""} onChange={e => updateAppearance({ eyebrow: e.target.value })} placeholder="Informações e atendimento" /></label>
        <label className="block space-y-1 text-sm">Título principal<Input maxLength={160} value={config.appearance.heroTitle || ""} onChange={e => updateAppearance({ heroTitle: e.target.value })} placeholder="Nome do portal" /></label>
        <label className="block space-y-1 text-sm">Cor principal<Input type="color" value={config.appearance.color || "#166534"} onChange={e => updateAppearance({ color: e.target.value })} /></label>
        {renderBrand("logo")}
        {renderBrand("hero")}
      </fieldset>
      <fieldset className="grid min-w-0 gap-4 rounded-lg border p-3 sm:grid-cols-2"><legend className="px-2 text-sm font-semibold">Atendimento e rodapé</legend>
        <label className="block space-y-1 text-sm">WhatsApp público com DDI<Input maxLength={20} inputMode="tel" value={config.appearance.contact || ""} onChange={e => updateAppearance({ contact: e.target.value })} placeholder="5591999999999" /></label>
        <label className="block space-y-1 text-sm">Texto do botão de contato<Input maxLength={40} value={config.appearance.cta || ""} onChange={e => updateAppearance({ cta: e.target.value })} placeholder="Fale conosco" /></label>
        <label className="block space-y-1 text-sm sm:col-span-2">Mensagem inicial do WhatsApp<Textarea maxLength={500} value={config.appearance.greeting || ""} onListEdit={greeting => updateAppearance({ greeting })} onChange={e => updateAppearance({ greeting: e.target.value })} /></label>
        <label className="block space-y-1 text-sm sm:col-span-2">Texto do rodapé<Textarea maxLength={1000} value={config.appearance.footer || ""} onListEdit={footer => updateAppearance({ footer })} onChange={e => updateAppearance({ footer: e.target.value })} /></label>
        <label className="block space-y-1 text-sm">Endereço<Input maxLength={250} value={config.appearance.address || ""} onChange={e => updateAppearance({ address: e.target.value })} /></label>
        <label className="block space-y-1 text-sm">Site institucional (HTTPS)<Input type="url" value={config.appearance.website || ""} onChange={e => updateAppearance({ website: e.target.value })} /></label>
      </fieldset>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={config.published} onChange={e => setSettings({ ...config, published: e.target.checked })} /> Portal publicado</label>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy || readingBrand}>Salvar configurações</Button><Button type="button" variant="outline" onClick={() => setPreviewOpen(true)}>Pré-visualizar landing page</Button>
        {data && <><Button type="button" variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(publicUrl); toast.success("Link copiado."); } catch { toast.error("Não foi possível copiar o link."); } }}><Copy className="mr-2 h-4 w-4" />Copiar link</Button>
        {data.published && <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm">Abrir portal<ExternalLink className="h-4 w-4" /></a>}</>}
      </div>
      {data && <p className="break-all text-xs text-muted-foreground">{publicUrl}</p>}
    </form>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Cards informativos</h2><Button disabled={!data || busy} onClick={() => setEditing({ draft: emptyCard() })}><Plus className="mr-2 h-4 w-4" />Novo card</Button></div>
    {!data && <p className="text-sm text-muted-foreground">Salve as configurações para começar a criar cards.</p>}
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">{data?.cards.map(card => <div key={card.id} className="min-w-0 space-y-2">
      <PortalCardView card={card} instanceName={instanceName} admin appearance={config.appearance} /><div className="flex flex-wrap items-center gap-2"><span className="mr-auto text-xs text-muted-foreground">{card.published ? "Publicado" : "Rascunho"} · Ordem {card.position}</span>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing({ id: card.id, draft: { ...card, youtubeUrl: card.youtubeId ? "https://www.youtube.com/watch?v=" + card.youtubeId : "" } })}><Pencil className="h-4 w-4" />Editar</Button>
      <Button size="icon" variant="ghost" disabled={busy} aria-label="Excluir card" onClick={() => setDeleting(card)}><Trash2 className="h-4 w-4" /></Button></div>
    </div>)}</div>
    {data && !data.cards.length && <p className="text-sm text-muted-foreground">Nenhum card cadastrado.</p>}
    <Dialog open={previewOpen} onOpenChange={setPreviewOpen}><DialogContent className="w-[calc(100%-1rem)] max-w-6xl p-2 sm:p-4"><DialogTitle>Prévia do portal</DialogTitle><DialogDescription>Simulação com as configurações atuais e os cards publicados.</DialogDescription><PortalLanding data={{ id: data?.id || "", ...config, branding: data?.branding, companyBrand: data?.companyBrand, cards: (data?.cards || []).filter(card => card.published) }} instanceName={instanceName} admin brandPreview={brandPreview} /></DialogContent></Dialog>
    <Dialog open={!!editing} onOpenChange={open => { if (!open && !busy && !readingImage) setEditing(null); }}>
      <DialogContent><DialogTitle>{editing?.id ? "Editar card" : "Novo card"}</DialogTitle><DialogDescription>Configure o conteúdo e escolha quando publicá-lo.</DialogDescription>
      {editing && <form className="space-y-3" onSubmit={event => { event.preventDefault(); if (readingImage) return; const current = editing; const { imagePreview: _preview, ...payload } = current.draft; run(async () => { if (current.id) await api.put(base + "/cards/" + current.id, payload); else await api.post(base + "/cards", payload); setEditing(null); }); }}>
        <label className="block space-y-1 text-sm">Categoria<select className="h-10 w-full rounded-md border bg-background px-3" value={editing.draft.category} onChange={e => patch({ category: e.target.value as PortalCategory })}>{Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="block space-y-1 text-sm">Formato visual<select className="h-10 w-full rounded-md border bg-background px-3" value={editing.draft.presentation?.layout || "auto"} onChange={e => patch({ presentation: { ...editing.draft.presentation, layout: e.target.value as CardLayout } })}><option value="auto">Automático por conteúdo</option><option value="compact">Compacto</option><option value="wide">Amplo</option><option value="feature">Destaque em largura total</option></select></label>
        <label className="block space-y-1 text-sm">Título<Input required maxLength={160} value={editing.draft.title} onChange={e => patch({ title: e.target.value })} /></label>
        <label className="block space-y-1 text-sm">Conteúdo<Textarea required maxLength={10000} rows={5} value={editing.draft.description} onListEdit={description => patch({ description })} onChange={e => patch({ description: e.target.value })} /></label>
        <label className="block space-y-1 text-sm">Data e horário (opcional)<Input type="datetime-local" value={editing.draft.eventDate || ""} onChange={e => patch({ eventDate: e.target.value })} /></label>
        <label className="block space-y-1 text-sm">Local<Input maxLength={200} value={editing.draft.location || ""} onChange={e => patch({ location: e.target.value })} /></label>
        <div className="space-y-2 rounded-lg border p-3">
          <label className="block space-y-1 text-sm">Enviar imagem<Input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || readingImage} onChange={e => { const file = e.target.files?.[0]; if (file) readImage(file); e.target.value = ""; }} /></label>
          <p className="text-xs text-muted-foreground">JPEG, PNG ou WebP, até {MAX_UPLOAD_LABEL}. A imagem será otimizada ao salvar.</p>
          {typeof editing.draft.imageUpload === "string" && <img src={editing.draft.imagePreview} alt="Prévia da imagem selecionada" className="max-h-48 w-full rounded object-contain" />}
          {(typeof editing.draft.imageUpload === "string" || (editing.draft.image && editing.draft.imageUpload !== null)) && <Button type="button" variant="outline" size="sm" disabled={readingImage || busy} onClick={() => patch({ imageUpload: null, imageUrl: "" })}>Remover imagem enviada</Button>}
          <label className="block space-y-1 text-sm">Ou URL da imagem (HTTPS)<Input type="url" value={editing.draft.imageUrl || ""} onChange={e => patch({ imageUrl: e.target.value, imageUpload: null })} /></label>
        </div>
        <label className="block space-y-1 text-sm">Vídeo do YouTube (opcional)<Input type="url" placeholder="https://www.youtube.com/watch?v=..." value={editing.draft.youtubeUrl} onChange={e => patch({ youtubeUrl: e.target.value })} /><span className="text-xs text-muted-foreground">O vídeo poderá ser reproduzido no próprio card, quando permitido pelo YouTube.</span></label>
        <label className="block space-y-1 text-sm">Link complementar (HTTPS)<Input type="url" value={editing.draft.linkUrl || ""} onChange={e => patch({ linkUrl: e.target.value })} /></label>
        <fieldset className="space-y-3 rounded-lg border p-3"><legend className="px-2 text-sm font-semibold">Ações do card</legend>
          <label className="block space-y-1 text-sm">Texto do link complementar<Input maxLength={40} value={editing.draft.presentation?.buttonLabel || ""} onChange={e => patch({ presentation: { ...editing.draft.presentation, buttonLabel: e.target.value } })} placeholder="Saiba mais" /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.draft.presentation?.contactEnabled !== false} onChange={e => patch({ presentation: { ...editing.draft.presentation, contactEnabled: e.target.checked } })} /> Permitir conversa sobre este card</label>
          <label className="block space-y-1 text-sm">Mensagem inicial específica (opcional)<Textarea maxLength={500} value={editing.draft.presentation?.contactMessage || ""} onListEdit={contactMessage => patch({ presentation: { ...editing.draft.presentation, contactMessage } })} onChange={e => patch({ presentation: { ...editing.draft.presentation, contactMessage: e.target.value } })} placeholder="Olá! Gostaria de saber mais sobre este assunto." /></label>
        </fieldset>
        <label className="block space-y-1 text-sm">Ordem de exibição (menor primeiro)<Input type="number" min={0} max={100000} required value={editing.draft.position} onChange={e => patch({ position: Number(e.target.value) })} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.draft.published} onChange={e => patch({ published: e.target.checked })} /> Publicar card</label>
        <Button type="submit" disabled={busy || readingImage} className="w-full">Salvar card</Button>
      </form>}
      </DialogContent>
    </Dialog>
    <Dialog open={!!deleting} onOpenChange={open => { if (!open && !busy) setDeleting(null); }}><DialogContent><DialogTitle>Excluir card?</DialogTitle><DialogDescription>Esta ação é permanente: {deleting?.title}</DialogDescription><Button variant="destructive" disabled={busy} onClick={() => { const card = deleting; if (card) run(async () => { await api.delete(base + "/cards/" + card.id); setDeleting(null); }); }}>Confirmar exclusão</Button></DialogContent></Dialog>
  </section>;
}

