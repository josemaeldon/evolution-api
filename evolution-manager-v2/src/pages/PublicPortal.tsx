import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { api } from "@/lib/queries/api";
import { CalendarDays, MapPin, ExternalLink, MessageCircle, Bell, Megaphone, Newspaper, BriefcaseBusiness, CircleHelp, Play, Info, ArrowDown } from "lucide-react";
import { categories, ContentPortal, PortalCard, PortalCategory, PortalAppearance, cardLayout, contactLink } from "@/types/portal";

function CardImage({ card, instanceName, admin = false }: { card: PortalCard; instanceName: string; admin?: boolean }) {
  const [preview, setPreview] = useState("");
  const path = "/portal/" + encodeURIComponent(instanceName) + "/images/" + encodeURIComponent(card.id);
  const { data } = useQuery<Blob>({
    queryKey: ["portal-image", instanceName, card.id],
    queryFn: async () => (await api.get(path, { responseType: "blob" })).data,
    enabled: admin && !!card.image, retry: false,
  });
  useEffect(() => {
    if (!data) { setPreview(""); return; }
    const objectUrl = URL.createObjectURL(data);
    setPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [data]);
  const src = card.image ? (admin ? preview : "/portal/public/" + encodeURIComponent(instanceName) + "/images/" + encodeURIComponent(card.id)) : card.imageUrl;
  return src ? <img src={src} alt={card.title} loading="lazy" referrerPolicy="no-referrer" className="max-h-[28rem] w-full object-contain bg-muted" /> : null;
}

const categoryStyles = {
  agenda: { icon: CalendarDays, color: "bg-blue-50 text-blue-800" },
  lembrete: { icon: Bell, color: "bg-amber-50 text-amber-900" },
  aviso: { icon: Megaphone, color: "bg-orange-50 text-orange-900" },
  noticia: { icon: Newspaper, color: "bg-emerald-50 text-emerald-900" },
  servico: { icon: BriefcaseBusiness, color: "bg-violet-50 text-violet-900" },
  faq: { icon: CircleHelp, color: "bg-slate-100 text-slate-800" },
  video: { icon: Play, color: "bg-rose-50 text-rose-900" },
  informacao: { icon: Info, color: "bg-cyan-50 text-cyan-900" },
};

export function PortalCardView({ card, instanceName, admin = false, appearance }: { card: PortalCard; instanceName: string; admin?: boolean; appearance?: PortalAppearance }) {
  const videoId = card.youtubeId && /^[A-Za-z0-9_-]{11}$/.test(card.youtubeId) ? card.youtubeId : null;
  const [play, setPlay] = useState(false);
  const date = card.eventDate ? card.eventDate.split("T") : [];
  const style = categoryStyles[card.category] || categoryStyles.informacao;
  const Icon = style.icon;
  const layout = cardLayout(card);
  const hasImage = !!(card.image || card.imageUrl);
  const conversation = card.presentation?.contactEnabled === false ? "" : contactLink(appearance, card.presentation?.contactMessage || "Olá! Gostaria de saber mais sobre: " + card.title);
  const body = <div className="min-w-0 space-y-3 p-5 sm:p-6">
    <span className={"inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold " + style.color}><Icon className="h-4 w-4" />{categories[card.category]}</span>
    <h3 className="break-words text-xl font-semibold leading-tight">{card.title}</h3>
    {date[0] && <p className="flex items-center gap-2 text-sm text-muted-foreground"><CalendarDays className="h-4 w-4 shrink-0" />{date[0].split("-").reverse().join("/")}{date[1] ? " às " + date[1] : ""}</p>}
    {card.location && <p className="flex items-center gap-2 break-words text-sm text-muted-foreground"><MapPin className="h-4 w-4 shrink-0" />{card.location}</p>}
    {card.category === "faq" ? <details className="rounded-lg border p-3"><summary className="cursor-pointer font-medium">Ver resposta</summary><p className="mt-3 whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed">{card.description}</p></details> : <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed">{card.description}</p>}
    {videoId && <div className="space-y-2">{play ? <iframe className="aspect-video w-full rounded-lg border-0" src={"https://www.youtube-nocookie.com/embed/" + videoId} title={"Vídeo: " + card.title} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen /> : <button type="button" onClick={() => setPlay(true)} className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg bg-slate-900 text-white"><Play className="h-10 w-10" />Reproduzir vídeo</button>}<a href={"https://www.youtube.com/watch?v=" + videoId} target="_blank" rel="noopener noreferrer" className="text-sm underline">Assistir no YouTube</a></div>}
    <div className="flex flex-wrap gap-3">
      {card.linkUrl && <a href={card.linkUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-semibold underline">{card.presentation?.buttonLabel || "Saiba mais"} <ExternalLink className="h-4 w-4" /></a>}
      {conversation && <a href={conversation} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white"><MessageCircle className="h-4 w-4" />Conversar sobre isso</a>}
    </div>
  </div>;
  return <article className={"min-w-0 overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-sm " + (card.category === "aviso" ? "border-l-4 border-l-orange-500 " : "") + (layout !== "compact" && hasImage && !admin ? "md:grid md:grid-cols-2 md:items-center" : "")}>
    {hasImage && <CardImage card={card} instanceName={instanceName} admin={admin} />}{body}
  </article>;
}

export type BrandKind = "logo" | "hero";
export function useBrandImage(instanceName: string, kind: BrandKind, exists: boolean, admin: boolean) {
  const [preview, setPreview] = useState("");
  const { data } = useQuery<Blob>({
    queryKey: ["portal-branding", instanceName, kind],
    queryFn: async () => (await api.get("/portal/" + encodeURIComponent(instanceName) + "/branding/" + kind, { responseType: "blob" })).data,
    enabled: admin && exists, retry: false,
  });
  useEffect(() => {
    if (!data || !exists) { setPreview(""); return; }
    const objectUrl = URL.createObjectURL(data);
    setPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [data, exists]);
  return exists ? (admin ? preview : "/portal/public/" + encodeURIComponent(instanceName) + "/branding/" + kind) : "";
}
export function PortalLanding({ data, instanceName, admin = false, brandPreview }: { data: ContentPortal; instanceName: string; admin?: boolean; brandPreview?: Partial<Record<BrandKind, string | null>> }) {
  const [filter, setFilter] = useState<PortalCategory | "all">("all");
  const appearance = data.appearance || {};
  const savedLogo = useBrandImage(instanceName, "logo", !!data.branding?.some(image => image.kind === "logo"), admin);
  const savedHero = useBrandImage(instanceName, "hero", !!data.branding?.some(image => image.kind === "hero"), admin);
  const logo = data.companyBrand?.logo
    ? data.companyBrand.logo
    : brandPreview?.logo !== undefined ? brandPreview.logo || appearance.logo : savedLogo || appearance.logo;
  const hero = brandPreview?.hero !== undefined ? brandPreview.hero || appearance.heroImage : savedHero || appearance.heroImage;
  const contact = contactLink(appearance);
  const color = /^#[0-9a-fA-F]{6}$/.test(appearance.color || "") ? appearance.color : "#166534";
  const cards = data.cards.filter(card => filter === "all" || card.category === filter);
  return <div className="min-w-0 bg-background text-foreground">
    <header className="border-b bg-card"><div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6"><div className="flex min-w-0 items-center gap-3">{logo && <img src={logo} alt={data.companyBrand?.logo ? `Logo de ${data.companyBrand.name}` : ""} className="h-10 max-w-24 object-contain" referrerPolicy="no-referrer" />}<span className="break-words font-bold">{data.title}</span></div>{contact && <a href={contact} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold"><MessageCircle className="h-4 w-4" />Contato</a>}</div></header>
    <section style={{ backgroundColor: color }} className="relative overflow-hidden"><div className="absolute inset-0 bg-black/45" /><div className="relative mx-auto grid max-w-6xl items-center gap-8 px-4 py-14 text-white sm:px-6 sm:py-20 md:grid-cols-2">
      <div className="min-w-0 space-y-5"><p className="text-xs font-semibold uppercase tracking-widest text-white/90">{appearance.eyebrow || "Informações e atendimento"}</p><h1 className="break-words text-4xl font-bold leading-tight sm:text-5xl">{appearance.heroTitle || data.title}</h1><p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-base leading-relaxed text-white/95 sm:text-lg">{data.description}</p><div className="flex flex-wrap gap-3">{contact && <a href={contact} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 font-semibold text-slate-900"><MessageCircle className="h-5 w-5" />{appearance.cta || "Fale conosco"}</a>}<a href="#portal-conteudo" className="inline-flex items-center gap-2 rounded-full border border-white/70 px-5 py-3 font-semibold">Explorar <ArrowDown className="h-4 w-4" /></a></div></div>
      {hero ? <img src={hero} alt="" referrerPolicy="no-referrer" className="max-h-96 w-full rounded-2xl object-cover" /> : <div className="hidden rounded-3xl border border-white/20 bg-white/10 p-8 md:block"><MessageCircle className="mb-5 h-12 w-12" /><p className="text-2xl font-semibold">Tudo em um só lugar</p><p className="mt-3 text-white/90">Encontre informações e fale diretamente com nossa equipe.</p></div>}
    </div></section>
    <section id="portal-conteudo" className="mx-auto max-w-6xl scroll-mt-4 px-4 py-10 sm:px-6 sm:py-14">
      <h2 className="text-2xl font-bold sm:text-3xl">Explore nossos conteúdos</h2><p className="mb-6 mt-2 text-muted-foreground">Encontre o que você precisa e tire suas dúvidas.</p>
      <nav aria-label="Categorias" className="mb-7 flex flex-wrap gap-2">{(["all", ...Object.keys(categories)] as (PortalCategory | "all")[]).filter(key => key === "all" || data.cards.some(card => card.category === key)).map(key => <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)} className={"rounded-full border px-4 py-2 text-sm font-medium " + (filter === key ? "bg-foreground text-background" : "bg-card")}>{key === "all" ? "Todos" : categories[key]}</button>)}</nav>
      <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2 lg:grid-cols-3">{cards.map(card => <div key={card.id} className={cardLayout(card) === "feature" ? "min-w-0 md:col-span-2 lg:col-span-3" : cardLayout(card) === "wide" ? "min-w-0 md:col-span-2" : "min-w-0"}><PortalCardView card={card} instanceName={instanceName} admin={admin} appearance={appearance} /></div>)}</div>
      {!cards.length && <p className="rounded-xl border p-8 text-center text-muted-foreground">Nenhum informativo disponível nesta categoria.</p>}
    </section>
    <footer className="border-t bg-card"><div className="mx-auto grid max-w-6xl gap-6 px-4 py-10 sm:px-6 md:grid-cols-2"><div className="min-w-0 space-y-3"><h2 className="text-xl font-bold">{data.title}</h2><p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm text-muted-foreground">{appearance.footer || "Informações e comunicação em um só lugar."}</p>{appearance.address && <p className="text-sm">{appearance.address}</p>}</div><div className="flex flex-col items-start gap-3 md:items-end">{contact && <a href={contact} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full bg-emerald-800 px-5 py-3 font-semibold text-white"><MessageCircle className="h-5 w-5" />{appearance.cta || "Fale conosco"}</a>}{appearance.website && <a href={appearance.website} target="_blank" rel="noopener noreferrer" className="text-sm underline">Visite nosso site</a>}<span className="text-xs text-muted-foreground">© {new Date().getFullYear()} {data.title}</span></div></div></footer>
  </div>;
}

export default function PublicPortal() {
  const { portalId } = useParams();
  const { data, isLoading, isError } = useQuery<ContentPortal>({
    queryKey: ["publicPortal", portalId], enabled: !!portalId, retry: false,
    queryFn: async () => {
      const response = await fetch("/portal/public/" + encodeURIComponent(portalId || ""), { credentials: "omit", cache: "no-store" });
      if (!response.ok) throw new Error("Portal indisponível");
      return response.json();
    },
  });
  useEffect(() => { if (!data) return; const previous = document.title; document.title = data.title; return () => { document.title = previous; }; }, [data]);
  return <main className="h-dvh overflow-y-auto bg-background text-foreground">{isLoading ? <p className="p-6" role="status">Carregando portal...</p> : isError || !data ? <p className="p-6">Portal indisponível.</p> : <PortalLanding data={data} instanceName={portalId || ""} />}</main>;
}
