export type PortalCategory = "agenda" | "lembrete" | "aviso" | "noticia";
export type PortalCard = { id: string; category: PortalCategory; title: string; description: string; eventDate: string | null; location: string | null; imageUrl: string | null; youtubeId?: string | null; image?: { cardId: string } | null; linkUrl: string | null; published: boolean; position: number };
export type ContentPortal = { id: string; title: string; description: string; published: boolean; cards: PortalCard[] };
export const categories: Record<PortalCategory, string> = { agenda: "Agenda", lembrete: "Lembretes", aviso: "Avisos", noticia: "Notícias" };
