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
    sequence?: number;
    presences?: Record<string, { lastKnownPresence?: string } | string>;
  };
};

const normalizeJid = (jid?: string | null) => jid?.replace(/:\d+(?=@)/g, "").trim().toLowerCase().replace(/@c\.us$/, "@s.whatsapp.net");

export function useChatPresence(instanceName?: string, token?: string, _integration?: string, remoteJid?: string) {
  const [contactTyping, setContactTyping] = useState(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const incomingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSent = useRef(0);
  const active = useRef(false);
  const requestQueue = useRef<Promise<unknown>>(Promise.resolve());
  const normalizedRemoteJid = normalizeJid(remoteJid);
  const isDirectChat = ["@s.whatsapp.net", "@c.us", "@lid"].some((jidType) => normalizedRemoteJid?.endsWith(jidType));
  const isCompanyMode = typeof window !== "undefined" && localStorage.getItem("managerSaas") === "company";
  const canReceivePresence = !!instanceName && !!normalizedRemoteJid && isDirectChat && (!_integration || _integration === "WHATSAPP-BAILEYS");
  const canSendPresence = canReceivePresence && (isCompanyMode || !!token);

  const requestConfig = useMemo(() => (token ? { headers: { apikey: token } } : undefined), [token]);

  const sendPresence = useCallback(
    (presence: Presence) => {
      if (!canSendPresence) return;
      requestQueue.current = requestQueue.current
        .catch(() => undefined)
        .then(() => api.post(`/chat/sendPresence/${instanceName}`, { number: normalizedRemoteJid, presence, delay: 0 }, { ...requestConfig, timeout: 5000 }))
        .catch((error) => console.error("Failed to update typing presence:", error));
    },
    [canSendPresence, instanceName, normalizedRemoteJid, requestConfig],
  );

  const stopTyping = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = null;
    lastSent.current = 0;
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
      const now = Date.now();
      if (canSendPresence && (!active.current || now - lastSent.current >= 4000)) {
        active.current = true;
        lastSent.current = now;
        sendPresence("composing");
      }
      if (idleTimer.current) clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(stopTyping, 3000);
    },
    [canSendPresence, sendPresence, stopTyping],
  );

  useEffect(() => {
    const onVisibility = () => { if (document.hidden) stopTyping(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      stopTyping();
    };
  }, [stopTyping]);

  useEffect(() => {
    setContactTyping(false);
    if (incomingTimer.current) clearTimeout(incomingTimer.current);
    if (!canReceivePresence || !normalizedRemoteJid) return;
    const serverUrl = getToken(TOKEN_ID.API_URL) || window.location.origin;

    const socket = connectSocket(serverUrl, token, instanceName);
    const contactJids = new Set<string>([normalizedRemoteJid]);
    const clearIncoming = () => {
      if (incomingTimer.current) clearTimeout(incomingTimer.current);
      incomingTimer.current = null;
      setContactTyping(false);
    };
    let lastSequence = 0;
    const handlePresence = (event: PresenceEvent) => {
      const data = event.data;
      const selectedJid = normalizedRemoteJid;
      const presenceJids = new Set([data?.id, data?.idAlt, ...Object.keys(data?.presences || {})].map(normalizeJid).filter((jid): jid is string => typeof jid === "string" && jid.length > 0));
      if (event.instance && event.instance !== instanceName) return;
      if (!data || !selectedJid || ![...presenceJids].some((jid) => contactJids.has(jid))) return;
      if (typeof data.sequence === "number") {
        if (data.sequence <= lastSequence) return;
        lastSequence = data.sequence;
      } else if (lastSequence) {
        // Legacy webhook may arrive after a more recent direct presence event.
        return;
      }
      for (const jid of [data.id, data.idAlt].map(normalizeJid)) {
        if (jid) contactJids.add(jid);
      }

      const selectedPresences = Object.entries(data.presences || {}).filter(
        ([jid]) => {
          const normalized = normalizeJid(jid);
          return normalized !== undefined && contactJids.has(normalized);
        },
      );
      const presences =
        selectedPresences.length > 0 ? selectedPresences.map(([, presence]) => presence) : Object.values(data.presences || {});
      const active = presences.some((presence) => {
        const state = typeof presence === "string" ? presence : presence?.lastKnownPresence;
        return state === "composing" || state === "recording";
      });
      setContactTyping(active);
      if (incomingTimer.current) clearTimeout(incomingTimer.current);
      incomingTimer.current = active ? setTimeout(clearIncoming, 10000) : null;
    };

    const handleIncomingMessage = (event: { instance?: string; data?: { key?: { fromMe?: boolean; remoteJid?: string; remoteJidAlt?: string } } }) => {
      if (event.instance && event.instance !== instanceName) return;
      const key = event.data?.key;
      if (key && !key.fromMe && [key.remoteJid, key.remoteJidAlt].map(normalizeJid).some((jid) => jid && contactJids.has(jid))) {
        clearIncoming();
      }
    };

    let disposed = false;
    let subscribing = false;
    const subscribe = () => {
      if (subscribing || disposed) return;
      subscribing = true;
      api.post(`/chat/subscribePresence/${instanceName}`, { number: normalizedRemoteJid }, { ...requestConfig, timeout: 10000 })
        .then(({ data }) => {
          if (disposed || !Array.isArray(data?.jids)) return;
          for (const jid of data.jids) {
            const normalized = normalizeJid(jid);
            if (normalized) contactJids.add(normalized);
          }
        })
        .catch((error) => console.error("Failed to subscribe to typing presence:", error))
        .finally(() => { subscribing = false; });
    };

    socket.on("manager.presence.update", handlePresence);
    socket.on("presence.update", handlePresence);
    socket.on("PRESENCE_UPDATE", handlePresence);
    socket.on("manager.message.received", handleIncomingMessage);
    socket.on("messages.upsert", handleIncomingMessage);
    socket.on("disconnect", () => { lastSequence = 0; clearIncoming(); });
    socket.on("connect", subscribe);
    subscribe();
    socket.connect();
    const refresh = setInterval(() => { if (socket._socket?.connected) subscribe(); }, 60_000);
    return () => {
      disposed = true;
      clearInterval(refresh);
      socket.off("manager.presence.update");
      socket.off("manager.message.received");
      socket.off("presence.update");
      socket.off("PRESENCE_UPDATE");
      socket.off("messages.upsert");
      socket.off("disconnect");
      socket.off("connect");
      disconnectSocket(socket);
      if (incomingTimer.current) clearTimeout(incomingTimer.current);
    };
  }, [canReceivePresence, instanceName, isCompanyMode, token, remoteJid, requestConfig]);

  return { contactTyping, updateTyping, stopTyping };
}

