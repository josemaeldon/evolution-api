import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { useState } from "react";
import { CalendarDays, MapPin, ExternalLink } from "lucide-react";
import { categories, ContentPortal, PortalCard, PortalCategory } from "@/types/portal";

export function PortalCardView({ card }: { card: PortalCard }) {
  const date = card.eventDate ? card.eventDate.split("T") : [];
  return <article className="min-w-0 overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm">
    {card.imageUrl && <img src={card.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-video w-full object-cover" />}
    <div className="space-y-3 p-4">
      <span className="inline-block rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">{categories[card.category]}</span>
      <h2 className="break-words text-lg font-semibold">{card.title}</h2>
      {date[0] && <p className="flex items-center gap-2 text-sm text-muted-foreground"><CalendarDays className="h-4 w-4 shrink-0" />{date[0].split("-").reverse().join("/")}{date[1] ? " às " + date[1] : ""}</p>}
      {card.location && <p className="flex items-center gap-2 break-words text-sm text-muted-foreground"><MapPin className="h-4 w-4 shrink-0" />{card.location}</p>}
      <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed">{card.description}</p>
      {card.linkUrl && <a href={card.linkUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-medium text-primary underline">Saiba mais <ExternalLink className="h-4 w-4" /></a>}
    </div>
  </article>;
}

export default function PublicPortal() {
  const { portalId } = useParams();
  const [filter, setFilter] = useState<PortalCategory | "all">("all");
  const { data, isLoading, isError } = useQuery<ContentPortal>({
    queryKey: ["publicPortal", portalId], enabled: !!portalId, retry: false,
    queryFn: async () => {
      const response = await fetch("/portal/public/" + encodeURIComponent(portalId || ""), { credentials: "omit", cache: "no-store" });
      if (!response.ok) throw new Error("Portal indisponível");
      return response.json();
    },
  });
  const cards = data?.cards.filter(card => filter === "all" || card.category === filter) || [];
  return <main className="h-dvh overflow-y-auto bg-background text-foreground">
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {isLoading ? <p role="status">Carregando portal...</p> : isError || !data ? <p>Portal indisponível.</p> : <>
        <header className="mb-6 rounded-2xl border bg-card p-5 sm:p-8"><h1 className="break-words text-2xl font-bold sm:text-4xl">{data.title}</h1><p className="mt-3 whitespace-pre-wrap [overflow-wrap:anywhere] text-muted-foreground">{data.description}</p></header>
        <nav aria-label="Categorias" className="mb-6 flex flex-wrap gap-2">
          {(["all", ...Object.keys(categories)] as (PortalCategory | "all")[]).map(key => <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)} className={"rounded-full border px-4 py-2 text-sm " + (filter === key ? "bg-primary text-primary-foreground" : "bg-card")}>{key === "all" ? "Todos" : categories[key]}</button>)}
        </nav>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{cards.map(card => <PortalCardView key={card.id} card={card} />)}</div>
        {!cards.length && <p className="py-8 text-center text-muted-foreground">Nenhum informativo publicado nesta categoria.</p>}
      </>}
    </div>
  </main>;
}
