import { ProfileAvatarImage } from "@/components/profile-avatar-image";
import "./style.css";
import { Avatar, AvatarFallback } from "@evoapi/design-system/avatar";
import { Button } from "@evoapi/design-system/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@evoapi/design-system/dropdown-menu";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { ContactRound, ListFilter, MessageCircle, MoreVertical, Plus, Search, Trash2, User, Users } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "react-toastify";

import { useInstance } from "@/contexts/InstanceContext";

import { useFindChats } from "@/lib/queries/chat/findChats";
import { api } from "@/lib/queries/api";
import { saasApi, useManagerAccount } from "@/lib/queries/saas";
import { getToken, TOKEN_ID } from "@/lib/queries/token";
import { cn } from "@/lib/utils";

import { connectSocket, disconnectSocket } from "@/services/websocket/socket";

import { Chat as ChatType } from "@/types/evolution.types";

import { Messages } from "./messages";
import { realtimeItems } from "./realtime";
import { useCloudbrCalls } from "./calls";
import { ContactConversationMenu, ConversationMenuItem, ConversationStatusBadge, conversationStatusLabels, type ConversationStatus, type ConversationStatusRecord } from "./conversation-status";

const formatJid = (remoteJid: string): string => remoteJid.split("@")[0];
const toPickerDate = (date: string) => (date ? `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}` : "");
const fromPickerDate = (date: string) => {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : "";
};

type ChatKind = "contacts" | "groups";
type ContactFormMode = "contact" | "conversation" | "edit" | null;
type ManagedContact = { remoteJid: string; pushName?: string; profilePicUrl?: string };
type OrganizationLabels = {
  labels: { id: string; name: string; color: string }[];
  contacts: {
    id: string;
    remoteJid: string;
    pushName?: string;
    customName?: string;
    marketingOptIn: boolean;
    birthDate?: string | null;
    labels: { id: string; name: string; color: string }[];
  }[];
};
const getLocalDate = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

function Chat() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const lastMessageRef = useRef<HTMLDivElement | null>(null);
  const [textareaHeight] = useState("auto");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const { instance } = useInstance();
  const { data: managerAccount } = useManagerAccount();
  const [statusBusy, setStatusBusy] = useState(false);
  const statusBusyRef = useRef(false);

  const [realtimeChats, setRealtimeChats] = useState<ChatType[]>([]);
  const [unreadOverrides, setUnreadOverrides] = useState<Record<string, number>>({});
  const seenMessageIdsRef = useRef(new Set<string>());
  const realtimeUnreadIdsRef = useRef(new Map<string, Set<string>>());
  const activeChatRef = useRef<string | undefined>(undefined);
  const serverUnreadRef = useRef<Record<string, number>>({});
  const previousServerUnreadRef = useRef(new Map<string, number>());
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<ChatKind>("contacts");
  const [showArchived, setShowArchived] = useState(false);
  const { data: deskPrefs = [] } = useQuery<{remoteJid: string; pinned: boolean; archived: boolean; muted: boolean}[]>({
    queryKey: ["desk", instance?.id, "preferences"],
    queryFn: async () => (await saasApi.get(`/saas/instance/${instance?.id}/desk/preferences`)).data,
    enabled: !!instance?.id, refetchInterval: 15000, retry: false,
  });
  const deskPrefsByJid = useMemo(() => new Map(deskPrefs.map(p => [p.remoteJid, p])), [deskPrefs]);
  const [labelFilter, setLabelFilter] = useState("");
  const [contactsOpen, setContactsOpen] = useState(false);
  const [contactSearch, setContactSearch] = useState("");
  const [conversationOpen, setConversationOpen] = useState(false);
  const [conversationSearch, setConversationSearch] = useState("");
  const [contactFormMode, setContactFormMode] = useState<ContactFormMode>(null);
  const [contactNumber, setContactNumber] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactBirthDate, setContactBirthDate] = useState("");
  const [savingContact, setSavingContact] = useState(false);
  const localDate = getLocalDate();

  const { data: chats } = useFindChats({ instanceName: instance?.name, refetchInterval: 5000 });
  const { data: participatingGroups, isSuccess: participatingGroupsLoaded } = useQuery<Array<{ id: string }>>({
    queryKey: ["chats", "participatingGroups", instance?.name],
    queryFn: async () =>
      (await api.get(`/group/fetchAllGroups/${instance!.name}`, {
        params: { getParticipants: "false" },
        headers: { apikey: instance!.token },
      })).data,
    enabled: !!instance?.name,
    refetchInterval: 30000,
  });
  const participatingGroupIds = useMemo(
    () => new Set((participatingGroups || []).map((group) => group.id)),
    [participatingGroups],
  );
  serverUnreadRef.current = Object.fromEntries((chats || []).map((chat) => [chat.remoteJid, chat.unreadCount || 0]));
  const {
    data: contacts = [],
    isPending: contactsPending,
    isError: contactsError,
  } = useQuery<ManagedContact[]>({
    queryKey: ["chats", "findContacts", instance?.name],
    queryFn: async () => (await api.post(`/chat/findContacts/${instance?.name}`, { where: {} }, { headers: { apikey: instance?.token } })).data,
    enabled: !!instance?.name,
  });
  const { data: organization } = useQuery<OrganizationLabels>({
    queryKey: ["contactOrganization", instance?.id, localDate],
    queryFn: async () => (await saasApi.get(`/saas/instance/${instance?.id}/organization?date=${localDate}`)).data,
    enabled: !!instance?.id,
  });

  const allChats = useMemo(() => {
    const map = new Map<string, ChatType>();
    chats?.forEach((c) => map.set(c.remoteJid, c));
    realtimeChats.forEach((c) => {
      const existing = map.get(c.remoteJid);
      map.set(c.remoteJid, existing ? { ...c, ...existing, profilePicUrl: existing.profilePicUrl || c.profilePicUrl } : c);
    });
    contacts.forEach((contact) => {
      const existing = map.get(contact.remoteJid);
      if (existing)
        map.set(contact.remoteJid, {
          ...existing,
          pushName: contact.remoteJid.endsWith("@g.us") ? existing.pushName : contact.pushName || existing.pushName,
          profilePicUrl: contact.profilePicUrl || existing.profilePicUrl,
        });
    });
    return Array.from(map.values());
  }, [chats, realtimeChats, contacts]);

  const { instanceId, remoteJid } = useParams<{ instanceId: string; remoteJid: string }>();
  const calling = useCloudbrCalls(instance?.name, remoteJid);
  const navigate = useNavigate();
  activeChatRef.current = remoteJid;

  useEffect(() => {
    if (remoteJid?.endsWith("@g.us")) setKind("groups");
  }, [remoteJid]);

  useEffect(() => {
    seenMessageIdsRef.current.clear();
    realtimeUnreadIdsRef.current.clear();
    setUnreadOverrides({});
  }, [instance?.id]);

  useEffect(() => {
    if (remoteJid) setUnreadOverrides((current) => ({ ...current, [remoteJid]: 0 }));
  }, [remoteJid]);

  useEffect(() => {
    if (!instance?.name) return;
    const serverUrl = getToken(TOKEN_ID.API_URL) || window.location.origin;

    const socket = connectSocket(serverUrl, instance.token, instance.name);

    const handle = (data: { instance?: string; data?: { key?: { id?: string; fromMe?: boolean; remoteJid?: string; profilePictureUrl?: string }; pushName?: string; status?: string } }) => {
      if (!instance || data.instance !== instance.name) return;
      const jid = data?.data?.key?.remoteJid;
      if (!jid) return;

      const key = data.data?.key;
      const messageId = key?.id ? `${jid}:${key.id}` : "";
      const isNew = !messageId || !seenMessageIdsRef.current.has(messageId);
      if (key?.fromMe === false && messageId && isNew) {
        seenMessageIdsRef.current.add(messageId);
        if (seenMessageIdsRef.current.size > 5000) seenMessageIdsRef.current.delete(seenMessageIdsRef.current.values().next().value!);
      }

      // The list badge counts only messages still awaiting a read receipt.
      if (isNew && key?.fromMe === false && key.id && data.data?.status === "DELIVERY_ACK" && activeChatRef.current !== jid) {
        const unreadIds = realtimeUnreadIdsRef.current.get(jid) || new Set<string>();
        unreadIds.add(key.id);
        realtimeUnreadIdsRef.current.set(jid, unreadIds);
        setUnreadOverrides((current) => ({
          ...current,
          [jid]: Math.max(current[jid] ?? serverUnreadRef.current[jid] ?? 0, (serverUnreadRef.current[jid] || 0) + unreadIds.size),
        }));
      }

      setRealtimeChats((prev) => {
        const idx = prev.findIndex((c) => c.remoteJid === jid);
        const incoming = data.data as Partial<ChatType> | undefined;
        const obj: ChatType = {
          ...incoming,
          id: jid,
          remoteJid: jid,
          pushName: jid.endsWith("@g.us") ? (idx !== -1 ? prev[idx].pushName : formatJid(jid)) : data?.data?.pushName || formatJid(jid),
          profilePicUrl: data?.data?.key?.profilePictureUrl || "",
          labels: incoming?.labels ?? null,
          createdAt: incoming?.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          instanceId: instance.id,
        };
        if (idx !== -1) {
          const next = [...prev];
          next[idx] = { ...next[idx], ...obj };
          return next;
        }
        return [...prev, obj];
      });
    };

    const handleBatch = (event: any) => {
      for (const data of realtimeItems<any>(event, instance.name)) handle({ instance: instance.name, data });
    };
    socket.on("manager.message.received", handleBatch);
    socket.on("messages.upsert", handleBatch);
    socket.on("send.message", handleBatch);
    let deskRefresh: ReturnType<typeof setTimeout> | undefined;
    const refreshDesk = () => {
      if (deskRefresh) clearTimeout(deskRefresh);
      deskRefresh = setTimeout(() => void queryClient.invalidateQueries({ queryKey: ["desk", instance.id, "conversation-statuses"] }), 200);
    };
    socket.on("manager.message.persisted", refreshDesk);
    socket.on("connect", () => {
      void queryClient.invalidateQueries({ queryKey: ["chats", "findChats"] });
      refreshDesk();
    });
    socket.connect();

    return () => {
      if (deskRefresh) clearTimeout(deskRefresh);
      socket.off("manager.message.persisted");
      socket.off("manager.message.received");
      socket.off("connect");
      socket.off("messages.upsert");
      socket.off("send.message");
      disconnectSocket(socket);
    };
  }, [instance, instance?.name]);

  useEffect(() => {
    (chats || []).forEach((chat) => {
      const serverCount = chat.unreadCount || 0;
      const override = unreadOverrides[chat.remoteJid];
      const previousServerCount = previousServerUnreadRef.current.get(chat.remoteJid);
      if (override > 0 && (serverCount >= override || (previousServerCount !== undefined && serverCount < previousServerCount))) {
        setUnreadOverrides((current) => {
          if (current[chat.remoteJid] !== override) return current;
          const next = { ...current };
          delete next[chat.remoteJid];
          return next;
        });
        realtimeUnreadIdsRef.current.delete(chat.remoteJid);
      }
      previousServerUnreadRef.current.set(chat.remoteJid, serverCount);
    });
  }, [chats, unreadOverrides]);

  const scrollToBottom = useCallback(() => {
    lastMessageRef.current?.scrollIntoView({});
  }, []);

  const handleTextareaChange = () => {
    if (!textareaRef.current) return;
    textareaRef.current.style.height = "auto";
    const scrollHeight = textareaRef.current.scrollHeight;
    const lineHeight = parseInt(getComputedStyle(textareaRef.current).lineHeight);
    const maxHeight = Math.min((lineHeight || 24) * 10, Math.max(48, window.innerHeight * 0.25));
    textareaRef.current.style.height = `${Math.min(scrollHeight, maxHeight)}px`;
  };

  const handleChat = (jid: string) => {
    setKind(jid.endsWith("@g.us") ? "groups" : "contacts");
    activeChatRef.current = jid;
    realtimeUnreadIdsRef.current.delete(jid);
    setUnreadOverrides((current) => ({ ...current, [jid]: 0 }));
    navigate(`/manager/instance/${instanceId}/chat/${jid}`);
  };

  const handleBack = () => navigate(`/manager/instance/${instanceId}/chat`);

  const handleKindChange = (nextKind: ChatKind) => {
    setKind(nextKind);
    if (remoteJid && remoteJid.endsWith("@g.us") !== (nextKind === "groups")) {
      navigate(`/manager/instance/${instanceId}/chat`);
    }
  };

  const refreshChats = () => {
    queryClient.invalidateQueries({ queryKey: ["chats", "findChats"] }).catch(console.error);
    queryClient.invalidateQueries({ queryKey: ["chats", "findContacts"] }).catch(console.error);
    queryClient.invalidateQueries({ queryKey: ["chats", "findMessages"] }).catch(console.error);
  };

  const openContactForm = (mode: Exclude<ContactFormMode, null>, contact?: ManagedContact) => {
    setContactsOpen(false);
    setConversationOpen(false);
    setContactFormMode(mode);
    setContactNumber(contact?.remoteJid.split("@")[0] || "");
    setContactName(contact?.pushName || "");
    setContactBirthDate(organization?.contacts.find((saved) => saved.remoteJid === contact?.remoteJid)?.birthDate?.slice(0, 10) || "");
  };

  const saveContact = async () => {
    if (!instance || !contactFormMode || savingContact) return;
    const digits = contactNumber.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 15) {
      toast.error("Informe o telefone com DDI e DDD");
      return;
    }
    if (contactFormMode !== "conversation" && !contactName.trim()) {
      toast.error("Informe o nome do contato");
      return;
    }
    try {
      setSavingContact(true);
      const response = await api.post(
        `/chat/saveContact/${instance.name}`,
        { remoteJid: contactFormMode === "edit" ? `${digits}@s.whatsapp.net` : digits, name: contactName.trim() || digits },
        { headers: { apikey: instance.token } },
      );
      if (contactFormMode !== "conversation" && response.data?.id) {
        await saasApi.put(`/saas/instance/${instance.id}/contacts/${response.data.id}/organization`, {
          birthDate: contactBirthDate || null,
        });
        queryClient.invalidateQueries({ queryKey: ["contactOrganization", instance.id] });
      }
      setContactFormMode(null);
      refreshChats();
      if (contactFormMode === "conversation") handleChat(response.data.remoteJid);
      else toast.success(contactFormMode === "edit" ? "Contato atualizado" : "Contato adicionado");
    } catch (error) {
      console.error("Error saving contact:", error);
      toast.error("Não foi possível salvar o contato");
    } finally {
      setSavingContact(false);
    }
  };

  const deleteContact = async (jid: string) => {
    if (!instance || !window.confirm("Excluir este contato? As mensagens da conversa serão mantidas.")) return;
    try {
      await api.delete(`/chat/deleteContact/${instance.name}`, { data: { remoteJid: jid }, headers: { apikey: instance.token } });
      refreshChats();
      toast.success("Contato excluído");
    } catch (error) {
      console.error("Error deleting contact:", error);
      toast.error("Não foi possível excluir o contato");
    }
  };

  const deleteConversation = async () => {
    if (!instance || !remoteJid || !window.confirm("Excluir esta conversa e suas mensagens desta instância?")) return;
    try {
      await api.delete(`/chat/deleteConversation/${instance.name}`, { data: { remoteJid }, headers: { apikey: instance.token } });
      setRealtimeChats((current) => current.filter((chat) => chat.remoteJid !== remoteJid));
      refreshChats();
      handleBack();
      toast.success("Conversa excluída");
    } catch (error) {
      console.error("Error deleting conversation:", error);
      toast.error("Não foi possível excluir a conversa");
    }
  };

  const leaveGroup = async () => {
    if (!instance || !remoteJid || !window.confirm("Sair deste grupo? Você deixará de receber novas mensagens.")) return;
    try {
      await api.delete(`/group/leaveGroup/${instance.name}`, {
        data: { groupJid: remoteJid },
        headers: { apikey: instance.token },
      });
      queryClient.invalidateQueries({ queryKey: ["chats", "participatingGroups", instance.name] });
      setRealtimeChats((current) => current.filter((chat) => chat.remoteJid !== remoteJid));
      refreshChats();
      handleBack();
      toast.success("Você saiu do grupo");
    } catch (error) {
      console.error("Error leaving group:", error);
      toast.error("Não foi possível sair do grupo");
    }
  };

  const deleteGroup = async () => {
    if (!instance || !remoteJid || !window.confirm("Apagar este grupo para todos? Os participantes serão removidos e a instância sairá do grupo.")) return;
    try {
      await api.delete(`/group/deleteGroup/${instance.name}`, {
        data: { groupJid: remoteJid },
        headers: { apikey: instance.token },
      });
      queryClient.invalidateQueries({ queryKey: ["chats", "participatingGroups", instance.name] });
      setRealtimeChats((current) => current.filter((chat) => chat.remoteJid !== remoteJid));
      refreshChats();
      handleBack();
      toast.success("Grupo apagado");
    } catch (error) {
      console.error("Error deleting group:", error);
      toast.error("Não foi possível apagar o grupo. Verifique se a instância é administradora.");
    }
  };

  const selectedContact = contacts.find((contact) => contact.remoteJid === remoteJid);
  const contactList = contacts.filter((contact) => contact.remoteJid.endsWith("@s.whatsapp.net")).sort((a, b) => (a.pushName || a.remoteJid).localeCompare(b.pushName || b.remoteJid));
  const normalizedSearch = conversationSearch
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const searchDigits = conversationSearch.replace(/\D/g, "");
  const matchingContacts = contactList.filter(
    (contact) =>
      !normalizedSearch ||
      (contact.pushName || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .includes(normalizedSearch) ||
      (searchDigits.length > 0 && formatJid(contact.remoteJid).includes(searchDigits)),
  );
  const normalizedContactSearch = contactSearch
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const contactSearchDigits = contactSearch.replace(/\D/g, "");
  const managedContacts = contactList.filter(
    (contact) =>
      !normalizedContactSearch ||
      (contact.pushName || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .includes(normalizedContactSearch) ||
      (contactSearchDigits.length > 0 && formatJid(contact.remoteJid).includes(contactSearchDigits)),
  );

  const contactLabelsByJid = useMemo(() => new Map((organization?.contacts || []).map((contact) => [contact.remoteJid, contact.labels])), [organization?.contacts]);

  const visibleChats = useMemo(() => {
    const isContacts = kind === "contacts";
    const filtered = allChats.filter(
      (c) =>
        c.remoteJid !== "0@s.whatsapp.net" &&
        (!!deskPrefsByJid.get(c.remoteJid)?.archived === showArchived) &&
        (isContacts ? c.remoteJid.includes("@s.whatsapp.net") : c.remoteJid.includes("@g.us")) &&
        (isContacts || !participatingGroupsLoaded || participatingGroupIds.has(c.remoteJid)) &&
        (!labelFilter || contactLabelsByJid.get(c.remoteJid)?.some((label) => label.id === labelFilter)),
    );
    filtered.sort((a,b) => Number(!!deskPrefsByJid.get(b.remoteJid)?.pinned) - Number(!!deskPrefsByJid.get(a.remoteJid)?.pinned));
    if (!search.trim()) return filtered;
    const q = search.toLowerCase();
    return filtered.filter((c) => (c.pushName && c.pushName.toLowerCase().includes(q)) || c.remoteJid.toLowerCase().includes(q));
  }, [allChats, kind, search, contactLabelsByJid, labelFilter, participatingGroupsLoaded, participatingGroupIds, deskPrefsByJid, showArchived]);

  const statusJids = useMemo(() => [...new Set([
    ...allChats.map(c => c.remoteJid), ...(remoteJid ? [remoteJid] : []),
  ].filter(jid => /^\d{5,20}@(s\.whatsapp\.net|lid)$/.test(jid)))].sort(), [allChats, remoteJid]);
  const accountScope = managerAccount?.id || (managerAccount?.role === "superadmin" ? "global" : "");
  const statusKey = ["desk", instance?.id, "conversation-statuses", accountScope, statusJids];
  const statusQuery = useQuery<ConversationStatusRecord[]>({
    queryKey: statusKey,
    enabled: !!instance?.id && !!accountScope && statusJids.length > 0,
    queryFn: async ({ signal }) => {
      const results: ConversationStatusRecord[] = [];
      // Batch requests: only stored tickets are returned; never call WhatsApp for a status.
      for (let i = 0; i < statusJids.length; i += 500) {
        const response = await saasApi.post<ConversationStatusRecord[]>(`/saas/instance/${instance!.id}/desk/conversation-statuses`,
          { remoteJids: statusJids.slice(i, i + 500) }, { signal });
        results.push(...response.data);
      }
      return results;
    },
    refetchInterval: 5000, retry: false, gcTime: 0,
  });
  const statusByJid = useMemo(() => new Map((statusQuery.data || []).map(record => [record.remoteJid, record])), [statusQuery.data]);
  const statusFor = (jid: string, finalizedAt?: unknown): ConversationStatus | undefined =>
    statusQuery.data ? statusByJid.get(jid)?.status || (finalizedAt ? "closed" : "waiting") : undefined;
  const selectedStatus = remoteJid ? statusFor(remoteJid, allChats.find(c => c.remoteJid === remoteJid)?.finalizedAt) : undefined;
  const directAttendance = Boolean(remoteJid && /^\d{5,20}@(s\.whatsapp\.net|lid)$/.test(remoteJid));
  const currentTicket = remoteJid ? statusByJid.get(remoteJid) : undefined;
  const isReopening = Boolean(currentTicket?.hasOpenedBefore || currentTicket?.chatOpenedAt || selectedStatus === "closed");
  const isAdministrator = managerAccount?.role === "admin" || managerAccount?.role === "superadmin";
  const ownedByAnother = Boolean(currentTicket?.status === "active" &&
    ((currentTicket.assigneeId && currentTicket.assigneeId !== accountScope) ||
      (currentTicket.chatOpenedBy && currentTicket.chatOpenedBy !== accountScope)));
  const attendanceReady = !directAttendance || Boolean(statusQuery.data && accountScope &&
    currentTicket?.status === "active" && currentTicket.chatOpenedBy === accountScope && currentTicket.chatOpenedAt);
  const requestKey = ["desk", instance?.id, "transfer-requests", accountScope, remoteJid];
  type TransferRequest = { id: string; requesterId: string; requesterName: string; ownerName: string; status: string; canDecide: boolean; createdAt: string };
  const transferRequests = useQuery<TransferRequest[]>({
    queryKey: requestKey, enabled: !!instance?.id && !!accountScope && directAttendance,
    queryFn: async ({ signal }) => (await saasApi.get<TransferRequest[]>(`/saas/instance/${instance!.id}/desk/transfer-requests/${encodeURIComponent(remoteJid!)}`, { signal })).data,
    refetchInterval: 5000, retry: false, gcTime: 0,
  });
  const attendanceAction = async (mode: "open" | "request" | "decision", requestId?: string, decision?: string) => {
    if (!instance?.id || !remoteJid || !statusQuery.data || statusBusyRef.current) return;
    const jid = remoteJid, id = instance.id;
    statusBusyRef.current = true;
    setStatusBusy(true);
    try {
      if (mode === "open") {
        const { data } = await saasApi.post<ConversationStatusRecord>(`/saas/instance/${id}/desk/conversation-open/${encodeURIComponent(jid)}`, { version: statusByJid.get(jid)?.version ?? null });
        await queryClient.cancelQueries({ queryKey: statusKey, exact: true });
        queryClient.setQueryData<ConversationStatusRecord[]>(statusKey, previous => [
          ...(previous || []).filter(item => item.remoteJid !== jid), { ...data, assigneeName: managerAccount?.name },
        ]);
        toast.success(isReopening ? "Conversa reaberta para atendimento" : "Conversa aberta para atendimento");
      } else {
        const endpoint = `/saas/instance/${id}/desk/transfer-requests/${encodeURIComponent(jid)}`;
        await saasApi.post(mode === "decision" ? `${endpoint}/${requestId}` : endpoint, mode === "decision" ? { decision } : {});
        toast.success(mode === "request" ? "Pedido de transferência enviado" : decision === "accepted" ? "Transferência autorizada" : "Pedido recusado");
      }
    } catch (error) {
      const response = error as { response?: { data?: { error?: string } } };
      toast.error(response.response?.data?.error || "Não foi possível atualizar o atendimento");
    } finally {
      await queryClient.invalidateQueries({ queryKey: ["desk", id] });
      statusBusyRef.current = false;
      setStatusBusy(false);
    }
  };
  const [assignJid, setAssignJid] = useState("");
  const [assignTarget, setAssignTarget] = useState("");
  const agentsQuery = useQuery<{id: string; name: string}[]>({
    queryKey: ["desk", instance?.id, "conversation-agents", accountScope],
    enabled: !!assignJid && !!instance?.id && isAdministrator,
    queryFn: async () => (await saasApi.get(`/saas/instance/${instance!.id}/desk/conversation-agents`)).data,
  });
  const assignConversation = async () => {
    if (!instance?.id || !assignJid || !assignTarget || statusBusyRef.current) return;
    const id = instance.id, jid = assignJid;
    statusBusyRef.current = true; setStatusBusy(true);
    try {
      await saasApi.post(`/saas/instance/${id}/desk/conversation-open/${encodeURIComponent(jid)}`, { version: statusByJid.get(jid)?.version ?? null, assigneeId: assignTarget });
      setAssignJid(""); toast.success("Conversa atribuída ao atendente");
    } catch (error) {
      const response = error as { response?: { data?: { error?: string } } };
      toast.error(response.response?.data?.error || "Não foi possível atribuir a conversa");
    } finally {
      await queryClient.invalidateQueries({ queryKey: ["desk", id] });
      statusBusyRef.current = false; setStatusBusy(false);
    }
  };
  const pendingRequest = transferRequests.data?.some(r => r.status === "pending" && r.requesterId === accountScope);
  const changeConversationStatus = async (status: ConversationStatus) => {
    if (!instance?.id || !remoteJid || !statusQuery.data || statusBusyRef.current) return;
    const jid = remoteJid;
    const id = instance.id;
    statusBusyRef.current = true;
    setStatusBusy(true);
    try {
      const { data } = await saasApi.patch<ConversationStatusRecord>(`/saas/instance/${id}/desk/conversation-status/${encodeURIComponent(jid)}`, {
        status, version: statusByJid.get(jid)?.version ?? null,
      });
      await queryClient.cancelQueries({ queryKey: statusKey, exact: true });
      queryClient.setQueryData<ConversationStatusRecord[]>(statusKey, previous => [
        ...(previous || []).filter(item => item.remoteJid !== jid), data,
      ]);
      toast.success(`Conversa: ${conversationStatusLabels[data.status]}`);
    } catch (error) {
      const response = error as { response?: { data?: { error?: string } } };
      toast.error(response.response?.data?.error || "Não foi possível alterar o status da conversa");
    } finally {
      await queryClient.invalidateQueries({ queryKey: ["desk", id] });
      statusBusyRef.current = false;
      setStatusBusy(false);
    }
  };

  const activeContact = organization?.contacts.find((contact) => contact.remoteJid === remoteJid);
  const activeContactName = activeContact?.customName?.trim() || activeContact?.pushName?.trim() || selectedContact?.pushName || (remoteJid ? formatJid(remoteJid) : "");
  const activeBirthDate = activeContact?.birthDate?.slice(0, 10) || "";
  const activeBirthDateValue = activeBirthDate ? new Date(`${activeBirthDate}T00:00:00`).toLocaleDateString("pt-BR") : "";
  const activeAge = activeBirthDate ? String(new Date().getFullYear() - Number(activeBirthDate.slice(0, 4))) : "";

  return (
    <div className={cn("chat-workspace flex h-full min-h-0 min-w-0 w-full overflow-hidden border sm:rounded-lg", remoteJid && "chat-workspace-selected")}>
      <aside className="chat-conversation-list flex min-h-0 min-w-0 flex-col border-r bg-card/50">
        <div className="shrink-0 space-y-3 border-b p-3 sm:p-4">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" placeholder={t("chat.search")} value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
            </div>
            <Button
              type="button"
              size="icon"
              variant="outline"
              title="Iniciar conversa"
              aria-label="Iniciar conversa"
              onClick={() => {
                setConversationSearch("");
                setConversationOpen(true);
              }}>
              <Plus className="h-4 w-4" />
            </Button>
            <Button type="button" size="icon" variant="outline" title="Gerenciar contatos" aria-label="Gerenciar contatos" onClick={() => setContactsOpen(true)}>
              <ContactRound className="h-4 w-4" />
            </Button>
          </div>

          {kind === "contacts" && !!organization?.labels.length && (
            <label className="flex items-center gap-2">
              <ListFilter className="h-4 w-4 text-muted-foreground" />
              <select
                aria-label="Filtrar conversas por etiqueta"
                value={labelFilter}
                onChange={(event) => setLabelFilter(event.target.value)}
                className="h-9 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm">
                <option value="">Todas as etiquetas</option>
                {organization.labels.map((label) => (
                  <option key={label.id} value={label.id}>
                    {label.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant={kind === "contacts" ? "secondary" : "ghost"} className="h-8" onClick={() => handleKindChange("contacts")}>
              <User className="mr-1 h-4 w-4" />
              {t("chat.tabs.contacts")}
            </Button>
            <Button type="button" size="sm" variant={kind === "groups" ? "secondary" : "ghost"} className="h-8" onClick={() => handleKindChange("groups")}>
              <Users className="mr-1 h-4 w-4" />
              {t("chat.tabs.groups")}
            </Button>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">{t("chat.count", { count: visibleChats.length })}</span>
            <Button size="sm" variant="ghost" onClick={()=>setShowArchived(x=>!x)}>{showArchived?"Conversas":"Arquivadas"}</Button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {visibleChats.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center">
              <MessageCircle className="mb-3 h-10 w-10 text-muted-foreground/50" />
              <p className="text-sm font-medium text-muted-foreground">{search ? t("chat.empty.search") : t("chat.empty.default")}</p>
              {search && <p className="mt-1 text-xs text-muted-foreground">{t("chat.empty.tryAnother")}</p>}
            </div>
          ) : (
            visibleChats.map((chat) => {
              const selected = remoteJid === chat.remoteJid;
              const name = (deskPrefsByJid.get(chat.remoteJid)?.pinned ? "★ " : "") + (chat.pushName || formatJid(chat.remoteJid));
              const unreadCount = selected ? 0 : (unreadOverrides[chat.remoteJid] ?? chat.unreadCount ?? 0);

              return (
                <button
                  key={chat.remoteJid}
                  type="button"
                  onClick={() => handleChat(chat.remoteJid)}
                  className={cn("block w-full cursor-pointer p-4 text-left transition-colors", selected ? "border-l-2 border-l-primary bg-primary/10" : "border-b border-border/50 hover:bg-accent")}>
                  <div className="flex items-start gap-3">
                    <Avatar className="h-10 w-10 flex-shrink-0">
                      <ProfileAvatarImage jid={chat.remoteJid} alt={name} />
                      <AvatarFallback className="bg-muted text-muted-foreground">{kind === "groups" ? <Users className="h-5 w-5" /> : <User className="h-5 w-5" />}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="mb-0.5 flex items-center justify-between gap-2">
                        <p className={cn("truncate font-medium", unreadCount > 0 && "font-semibold")}>{name}</p>
                        {unreadCount > 0 && (
                          <span
                            aria-label={`${unreadCount} mensagens não lidas`}
                            className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-red-500 px-1 text-[11px] font-bold text-white">
                            {unreadCount > 99 ? "99+" : unreadCount}
                          </span>
                        )}
                      </div>
                      <div className="flex min-w-0 items-center justify-between gap-2">
                        <p className="min-w-0 truncate text-sm text-muted-foreground">{formatJid(chat.remoteJid)}</p>
                        {kind === "contacts" && <ConversationStatusBadge status={statusFor(chat.remoteJid, chat.finalizedAt)} />}
                      </div>
                      {kind === "contacts" && statusByJid.get(chat.remoteJid)?.status === "active" && statusByJid.get(chat.remoteJid)?.assigneeName && <p className="mt-1 truncate text-right text-xs font-medium text-muted-foreground" title="Atendente responsável">{statusByJid.get(chat.remoteJid)?.assigneeName}</p>}
                      {deskPrefsByJid.get(chat.remoteJid)?.muted && <span className="mt-1 text-xs text-muted-foreground">Silenciada</span>}
                      {kind === "groups" && chat.finalizedAt && <span className="mt-1 inline-block rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">Finalizada</span>}
                      {contactLabelsByJid.get(chat.remoteJid)?.length ? (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {contactLabelsByJid.get(chat.remoteJid)?.map((label) => (
                            <span key={label.id} className="rounded px-1.5 py-0.5 text-[10px]" style={{ backgroundColor: `${label.color}20`, color: label.color }}>
                              {label.name}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      <main className="chat-conversation-panel flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {remoteJid ? (
          <>
            <Messages
              key={remoteJid}
              onBack={handleBack}
              contacts={organization?.contacts || contactList}
              contactVariables={{
                name: activeContactName,
                phone: remoteJid.split("@")[0],
                birthDate: activeBirthDateValue,
                anniversary: activeBirthDate ? `${activeBirthDate.slice(8, 10)}/${activeBirthDate.slice(5, 7)}` : "",
                age: activeAge,
                labels: activeContact?.labels.map((label) => label.name).join(", ") || "",
              }}
              headerNameOverride={remoteJid.endsWith("@g.us") ? allChats.find((chat) => chat.remoteJid === remoteJid)?.pushName : selectedContact?.pushName}
              headerStatus={/^\d{5,20}@(s\.whatsapp\.net|lid)$/.test(remoteJid) ? <ConversationStatusBadge status={selectedStatus} /> : undefined}
              attendanceReady={attendanceReady}
              attendancePrompt={!attendanceReady ? <div className="flex flex-wrap items-center justify-between gap-3 p-3" role="status">
                <p className="min-w-0 flex-1 text-sm text-muted-foreground">{ownedByAnother ? `Atendimento de ${currentTicket?.assigneeName || "outro atendente"}.` : isReopening ? "Reabra a conversa para retomar o atendimento." : "Abra a conversa para iniciar o atendimento."}</p>
                <Button type="button" disabled={!statusQuery.data || statusBusy || (ownedByAnother && !isAdministrator && (!!pendingRequest || !currentTicket?.chatOpenedAt))}
                  onClick={() => void attendanceAction(ownedByAnother && !isAdministrator ? "request" : "open")}>
                  {ownedByAnother ? isAdministrator ? "Assumir conversa" : pendingRequest ? "Aguardando autorização" : "Pedir permissão para assumir" : isReopening ? "Reabrir conversa" : "Abrir conversa"}
                </Button>
              </div> : undefined}
              transferNotes={transferRequests.data?.slice().reverse().map(request => <div key={request.id} className="my-2 rounded-lg border border-amber-500 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
                <p className="font-semibold">Anotação privada · Solicitação de atendimento</p>
                <p className="mt-1">{request.requesterName} solicitou assumir a conversa de {request.ownerName}.</p>
                <p className="mt-1 text-xs">{({pending:"Aguardando resposta", accepted:"Aceita", declined:"Recusada", expired:"Expirada"} as Record<string,string>)[request.status]} · {new Date(request.createdAt).toLocaleString("pt-BR")}</p>
                {request.canDecide && <div className="mt-2 flex gap-2"><Button size="sm" disabled={statusBusy} onClick={() => void attendanceAction("decision", request.id, "accepted")}>Aceitar</Button><Button size="sm" variant="outline" disabled={statusBusy} onClick={() => void attendanceAction("decision", request.id, "declined")}>Recusar</Button></div>}
              </div>)}
              headerActions={<>
                {attendanceReady && calling.controls}
                {remoteJid.endsWith("@g.us") ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" size="icon" variant="ghost" aria-label="Ações do grupo">
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={leaveGroup}>Sair do grupo</DropdownMenuItem>
                      <DropdownMenuItem className="text-destructive" onClick={deleteGroup}>
                        <Trash2 className="mr-2 h-4 w-4" /> Apagar grupo para todos
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : /^\d{5,20}@(s\.whatsapp\.net|lid)$/.test(remoteJid) && (
                  <ContactConversationMenu status={selectedStatus} disabled={statusBusy || !statusQuery.data} onChange={status => void changeConversationStatus(status)}
                    trigger={<Button type="button" size="icon" variant="ghost" aria-label="Ações da conversa"><MoreVertical className="h-4 w-4" /></Button>}>
                    {isAdministrator && <ConversationMenuItem onSelect={() => { setAssignTarget(""); setAssignJid(remoteJid); }}>Atribuir a um atendente</ConversationMenuItem>}
                    <ConversationMenuItem onSelect={() => navigate(`/manager/instance/${instanceId}/desk?jid=${encodeURIComponent(remoteJid)}`)}>Gerenciar atendimento</ConversationMenuItem>
                    <ConversationMenuItem onSelect={() => openContactForm(selectedContact ? "edit" : "contact", selectedContact || { remoteJid })}>
                      {selectedContact ? "Editar contato" : "Adicionar contato"}
                    </ConversationMenuItem>
                    {selectedContact && <ConversationMenuItem onSelect={() => void deleteContact(remoteJid)}>Excluir contato</ConversationMenuItem>}
                    <ConversationMenuItem destructive onSelect={() => void deleteConversation()}>
                      <Trash2 className="h-4 w-4" /> Excluir conversa
                    </ConversationMenuItem>
                  </ContactConversationMenu>
                )}
              </>}
              textareaRef={textareaRef}
              handleTextareaChange={handleTextareaChange}
              textareaHeight={textareaHeight}
              lastMessageRef={lastMessageRef}
              scrollToBottom={scrollToBottom}
            />
          </>
        ) : (
          <div className="flex h-full flex-1 items-center justify-center p-8">
            <div className="text-center">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted">
                <MessageCircle className="h-8 w-8 text-muted-foreground" />
              </div>
              <h3 className="mb-1 text-lg font-semibold">{t("chat.empty.selectTitle")}</h3>
              <p className="text-sm text-muted-foreground">{t("chat.empty.selectDescription")}</p>
            </div>
          </div>
        )}
      </main>

      <Dialog open={!!assignJid} onOpenChange={open => { if (!open && !statusBusy) setAssignJid(""); }}>
        <DialogContent>
          <DialogTitle>Atribuir conversa</DialogTitle>
          <DialogDescription>Escolha um atendente ativo da empresa. Ele deverá abrir a conversa antes de atender.</DialogDescription>
          <select className="w-full rounded-md border bg-background p-2" aria-label="Atendente" value={assignTarget} onChange={e => setAssignTarget(e.target.value)} disabled={statusBusy || agentsQuery.isLoading}>
            <option value="">{agentsQuery.isLoading ? "Carregando…" : "Selecione um atendente"}</option>
            {agentsQuery.data?.map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
          </select>
          <DialogFooter><Button disabled={!assignTarget || statusBusy} onClick={() => void assignConversation()}>Atribuir conversa</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={conversationOpen} onOpenChange={setConversationOpen}>
        <DialogContent className="max-h-[85dvh] sm:max-w-lg">
          <DialogTitle>Iniciar conversa</DialogTitle>
          <DialogDescription>Pesquise um contato pelo nome ou número.</DialogDescription>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              autoFocus
              aria-label="Pesquisar contatos"
              placeholder="Nome ou número"
              value={conversationSearch}
              onChange={(event) => setConversationSearch(event.target.value)}
              className="pl-9"
            />
          </div>
          <div className="max-h-[48dvh] space-y-1 overflow-y-auto" aria-label="Contatos encontrados">
            {contactsPending && <p className="py-4 text-center text-sm text-muted-foreground">Carregando contatos...</p>}
            {contactsError && <p className="py-4 text-center text-sm text-destructive">Não foi possível carregar os contatos.</p>}
            {!contactsPending && !contactsError && matchingContacts.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">Nenhum contato encontrado.</p>}
            {matchingContacts.map((contact) => {
              const name = contact.pushName || formatJid(contact.remoteJid);
              return (
                <button
                  key={contact.remoteJid}
                  type="button"
                  className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary"
                  onClick={() => {
                    setConversationOpen(false);
                    handleChat(contact.remoteJid);
                  }}>
                  <Avatar className="h-10 w-10 flex-shrink-0">
                    <ProfileAvatarImage jid={contact.remoteJid} alt={name} />
                    <AvatarFallback>
                      <User className="h-5 w-5" />
                    </AvatarFallback>
                  </Avatar>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{name}</span>
                    <span className="block truncate text-sm text-muted-foreground">{formatJid(contact.remoteJid)}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <Button type="button" variant="outline" className="w-full" onClick={() => openContactForm("conversation")}>
            <Plus className="mr-2 h-4 w-4" /> Conversar com novo número
          </Button>
        </DialogContent>
      </Dialog>

      <Dialog
        open={contactsOpen}
        onOpenChange={(open) => {
          setContactsOpen(open);
          if (!open) setContactSearch("");
        }}>
        <DialogContent className="flex max-h-[min(85dvh,calc(100dvh-2rem))] flex-col overflow-hidden sm:max-w-xl">
          <DialogTitle>Gerenciar contatos</DialogTitle>
          <DialogDescription>Contatos salvos nesta instância.</DialogDescription>
          <Button type="button" size="sm" className="w-fit" onClick={() => openContactForm("contact")}>
            <Plus className="mr-2 h-4 w-4" /> Adicionar contato
          </Button>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Pesquisar contatos salvos"
              placeholder="Pesquisar por nome ou número"
              value={contactSearch}
              onChange={(event) => setContactSearch(event.target.value)}
              className="pl-9"
            />
          </div>
          <div className="min-h-0 space-y-2 overflow-y-auto pr-1" aria-label="Contatos salvos">
            {managedContacts.length === 0 && <p className="text-sm text-muted-foreground">Nenhum contato encontrado.</p>}
            {managedContacts.map((contact) => (
              <div key={contact.remoteJid} className="flex flex-wrap items-center gap-2 rounded-md border p-2 sm:flex-nowrap">
                <Avatar className="h-9 w-9 flex-shrink-0">
                  <ProfileAvatarImage jid={contact.remoteJid} alt={contact.pushName || formatJid(contact.remoteJid)} />
                  <AvatarFallback>
                    <User className="h-4 w-4" />
                  </AvatarFallback>
                </Avatar>
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() => {
                    setContactsOpen(false);
                    handleChat(contact.remoteJid);
                  }}>
                  <span className="block text-sm font-medium break-all">{contact.pushName || formatJid(contact.remoteJid)}</span>
                  <span className="block text-xs text-muted-foreground break-all">{formatJid(contact.remoteJid)}</span>
                </button>
                <Button type="button" size="sm" variant="ghost" className="ml-auto sm:ml-0" onClick={() => openContactForm("edit", contact)}>
                  Editar
                </Button>
                <Button type="button" size="icon" variant="ghost" aria-label={`Excluir ${contact.pushName || contact.remoteJid}`} onClick={() => deleteContact(contact.remoteJid)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={contactFormMode !== null}
        onOpenChange={(open) => {
          if (!open && !savingContact) setContactFormMode(null);
        }}>
        <DialogContent
          className="sm:max-w-md"
          onInteractOutside={(event) => {
            if (event.target instanceof Element && event.target.closest("[data-datepicker-calendar]")) event.preventDefault();
          }}>
          <DialogTitle>{contactFormMode === "conversation" ? "Iniciar conversa" : contactFormMode === "edit" ? "Editar contato" : "Adicionar contato"}</DialogTitle>
          <DialogDescription>Informe o telefone com código do país e DDD.</DialogDescription>
          <div className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="contact-number" className="text-sm font-medium">
                Telefone
              </label>
              <Input
                id="contact-number"
                type="tel"
                placeholder="5591999999999"
                value={contactNumber}
                disabled={contactFormMode === "edit" || savingContact}
                onChange={(event) => setContactNumber(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="contact-name" className="text-sm font-medium">
                Nome {contactFormMode === "conversation" ? "(opcional)" : ""}
              </label>
              <Input id="contact-name" value={contactName} disabled={savingContact} onChange={(event) => setContactName(event.target.value)} maxLength={100} />
            </div>
            {contactFormMode !== "conversation" && (
              <div className="space-y-1">
                <label htmlFor="contact-birth-date" className="text-sm font-medium">Data de nascimento (opcional)</label>
                <DatePicker id="contact-birth-date" value={toPickerDate(contactBirthDate)} disabled={savingContact} onChange={(value) => setContactBirthDate(fromPickerDate(value))} inline />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={savingContact} onClick={() => setContactFormMode(null)}>
              Cancelar
            </Button>
            <Button type="button" disabled={savingContact} onClick={saveContact}>
              {contactFormMode === "conversation" ? "Abrir conversa" : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export { Chat };
