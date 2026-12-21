const statusRank: Record<string, number> = { ERROR: -1, PENDING: 0, SERVER_ACK: 1, DELIVERY_ACK: 2, READ: 3, PLAYED: 4 };
export function mergeDeliveryStatus(current?: string, next?: string): string | undefined {
  if (!next || !(next in statusRank)) return current;
  if (current === "DELETED" || current === "EDITED") return current;
  if (!current || !(current in statusRank)) return next;
  if (next === "ERROR") return statusRank[current] <= 0 ? next : current;
  if (current === "ERROR") return next === "PENDING" ? current : next;
  return statusRank[next] >= statusRank[current] ? next : current;
}
export function deliveryLabel(status?: string): string {
  return ({ ERROR: "Falha no envio", PENDING: "Enviando", SERVER_ACK: "Enviada", DELIVERY_ACK: "Entregue", READ: "Lida", PLAYED: "Reproduzida" } as Record<string, string>)[status || ""] || "";
}
