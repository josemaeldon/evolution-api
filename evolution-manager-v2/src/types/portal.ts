export type PortalCategory = "agenda" | "lembrete" | "aviso" | "noticia" | "servico" | "faq" | "video" | "informacao";
export type CardLayout = "auto" | "compact" | "wide" | "feature";
export type PortalAppearance = { color?: string; contact?: string; eyebrow?: string; heroTitle?: string; heroImage?: string | null; logo?: string | null; cta?: string; greeting?: string; footer?: string; address?: string; website?: string | null };
export type CardPresentation = { layout?: CardLayout; buttonLabel?: string; contactMessage?: string; contactEnabled?: boolean };
export type PortalCard = { id: string; category: PortalCategory; title: string; description: string; eventDate: string | null; location: string | null; imageUrl: string | null; youtubeId?: string | null; image?: { cardId: string } | null; linkUrl: string | null; published: boolean; position: number; presentation?: CardPresentation };
import type { PublicCompanyBrand } from "@/components/public-company-logo";

export type ContentPortal = { id: string; title: string; description: string; published: boolean; appearance?: PortalAppearance; branding?: { kind: string }[]; companyBrand?: PublicCompanyBrand; cards: PortalCard[] };
export const categories: Record<PortalCategory, string> = { agenda: "Agenda", lembrete: "Lembretes", aviso: "Avisos", noticia: "Notícias", servico: "Serviços", faq: "Perguntas frequentes", video: "Vídeos", informacao: "Informações" };
export function contactLink(appearance?: PortalAppearance, message?: string) {
  const number = appearance?.contact || "";
  return /^\d{10,15}$/.test(number) ? "https://wa.me/" + number + "?text=" + encodeURIComponent(message || appearance?.greeting || "Olá! Gostaria de mais informações.") : "";
}
export function cardLayout(card: PortalCard): Exclude<CardLayout, "auto"> {
  const selected = card.presentation?.layout;
  if (selected && selected !== "auto") return selected;
  if (card.category === "aviso" || card.youtubeId || card.category === "video") return "wide";
  if (card.category === "noticia" && (card.image || card.imageUrl)) return "feature";
  return "compact";
}
