import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { api } from "@/lib/queries/api";
import { getToken, TOKEN_ID } from "@/lib/queries/token";
import { connectSocket, disconnectSocket } from "@/services/websocket/socket";

type Presence = "composing" | "paused";

type PresenceEvent = {
  instance?: string;
  data?: {
    id?: string;
    idAlt?: string | null;
    presences?: Record<string, { lastKnownPresence?: string } | string>;
  };
};

const normalizeJid = (jid?: string | null) => jid?.replace(/:\d+(?=@)/g, "").trim().toLowerCase().replace(/@c\.us$/, "@s.whatsapp.net");

export function useChatPresence(instanceName?: string, token?: string, integration?: string, remoteJid?: string) {
  const [contactTyping, setContactTyping] = useState(false);
  const [localTyping, setLocalTyping] = useState(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const incomingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSent = useRef(0);
  const active = useRef(false);
  const requestQueue = useRef<Promise<unknown>>(Promise.resolve());
  const isDirectChat = ["@s.whatsapp.net", "@c.us", "@lid"].some((jidType) => remoteJid?.endsWith(jidType));
  const isCompanyMode = typeof window !== "undefined" && localStorage.getItem("managerSaas") === "company";
  const isBaileys = integration?.toUpperCase() === "WHATSAPP-BAILEYS";
  const canReceivePresence = !!instanceName && !!remoteJid && isDirectChat && isBaileys && (isCompanyMode || !!token);
  const canUsePresence = canReceivePresence;

  const requestConfig = useMemo(() => (token ? { headers: { apikey: token } } : undefined), [token]);

  const sendPresence = useCallback(
    (presence: Presence) => {
      if (!canUsePresence) return;
      requestQueue.current = requestQueue.current
        .catch(() => undefined)
        .then(() => api.post(`/chat/sendPresence/${instanceName}`, { number: remoteJid, presence, delay: 0 }, requestConfig))
        .catch((error) => console.error("Failed to update typing presence:", error));
    },
    [canUsePresence, instanceName, remoteJid, requestConfig],
  );

  const stopTyping = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = null;
    lastSent.current = 0;
    setLocalTyping(false);
    if (active.current) {
      active.current = false;
      sendPresence("paused");
    }
  }, [sendPresence]);

  const updateTyping = useCallback(
    (text: string) => {
      if (!text.trim()) {
        stopTyping();
        return;
      }
      setLocalTyping(true);
      const now = Date.now();
      if (canUsePresence && (!active.current || now - lastSent.current >= 4000)) {
        active.current = true;
        lastSent.current = now;
        sendPresence("composing");
      }
      if (idleTimer.current) clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(stopTyping, 3000);
    },
    [canUsePresence, sendPresence, stopTyping],
  );

  useEffect(() => () => stopTyping(), [stopTyping]);

  useEffect(() => {
    setContactTyping(false);
    if (incomingTimer.current) clearTimeout(incomingTimer.current);
    if (!canUsePresence) return;
    const serverUrl = getToken(TOKEN_ID.API_URL);
    if (!serverUrl) return;

    const socket = connectSocket(serverUrl, token, instanceName);
    const handlePresence = (event: PresenceEvent) => {
      const data = event.data;
      const selectedJid = normalizeJid(remoteJid);
      const presenceJids = new Set([data?.id, data?.idAlt, ...Object.keys(data?.presences || {})].map(normalizeJid).filter(Boolean));
      if (event.instance !== instanceName || !data || !selectedJid || !presenceJids.has(selectedJid)) return;

      const active = Object.values(data.presences || {}).some((presence) => {
        const state = typeof presence === "string" ? presence : presence?.lastKnownPresence;
        return state === "composing" || state === "recording";
      });
      setContactTyping(active);
      if (incomingTimer.current) clearTimeout(incomingTimer.current);
      if (active) incomingTimer.current = setTimeout(() => setContactTyping(false), 15000);
    };

    const subscribe = () => {
      api.post(`/chat/subscribePresence/${instanceName}`, { number: normalizeJid(remoteJid) }, requestConfig)
        .catch((error) => console.error("Failed to subscribe to typing presence:", error));
    };

    socket.on("presence.update", handlePresence);
    socket.on("connect", subscribe);
    if (socket._socket?.connected) subscribe();
    socket.connect();
    const refresh = setInterval(subscribe, 60_000);
    return () => {
      clearInterval(refresh);
      socket.off("presence.update");
      socket.off("connect");
      disconnectSocket(socket);
      if (incomingTimer.current) clearTimeout(incomingTimer.current);
    };
  }, [canUsePresence, instanceName, token, remoteJid, requestConfig]);

  return { contactTyping, localTyping, updateTyping, stopTyping };
}
