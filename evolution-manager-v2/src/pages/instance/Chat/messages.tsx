import { ProfileAvatarImage } from "@/components/profile-avatar-image";
import "./style.css";
import { deliveryLabel, mergeDeliveryStatus } from "./message-status";
import { ArrowLeft, Bold, Braces, CircleDot, Code2, Copy, Forward, Italic, List, ListOrdered, MoreHorizontal, Quote, Reply, Send, Strikethrough, Trash2, Upload, User, X } from "lucide-react";
import { ReactNode, RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { toast } from "react-toastify";

import { Avatar, AvatarFallback } from "@evoapi/design-system/avatar";
import { Button } from "@evoapi/design-system/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@evoapi/design-system/dropdown-menu";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ChatImageGallery, ChatMessageImage } from "@/components/chat-image-lightbox";
import { ChatAudioMessage } from "@/components/chat-audio-message";
import { ChatDocumentMessage } from "@/components/chat-document-message";
import { ChatVideoMessage } from "@/components/chat-video-message";
import { ChatVoiceRecorder } from "@/components/chat-voice-recorder";
import { ChatInteractiveComposer } from "@/components/chat-interactive-composer";
import { ChatInteractiveMessage } from "@/components/chat-interactive-message";
import { ChatEmojiPicker } from "@/components/chat-emoji-picker";
import { ChatContactMessage } from "@/components/chat-contact-message";
import { ChatQuickMessages } from "@/components/chat-quick-messages";

import { useInstance } from "@/contexts/InstanceContext";

import { useFindChat } from "@/lib/queries/chat/findChat";
import { fetchMessagesPage } from "@/lib/queries/chat/findMessages";
import { useSendMessage, useSendMedia, useSendAudio } from "@/lib/queries/chat/sendMessage";
import { api } from "@/lib/queries/api";
import { getToken, TOKEN_ID } from "@/lib/queries/token";
import { useManagerAccount } from "@/lib/queries/saas";

import { Message, QuotedMessage } from "@/types/evolution.types";

import { connectSocket, disconnectSocket } from "@/services/websocket/socket";

// Import components from EmbedChatMessage for attachment functionality
import { MediaOptions, validateChatAttachment } from "../EmbedChatMessage/InputMessage/media-options";
import { SelectedMedia } from "../EmbedChatMessage/InputMessage/selected-media";
import { useChatPresence } from "./use-chat-presence";
import { matchesRealtimeChat, realtimeItems } from "./realtime";
import { type ConversationEntry, PrivateNoteComposer, TimelineEntry, useConversationTimeline } from "./conversation-timeline";
import { WhatsAppFormattedText } from "./whatsapp-formatted-text";
import { formatTextSelection } from "./whatsapp-formatting";
import { findMentionedStatus, getStatusMention, statusMentionLabel } from "./status-mention";
import { getTemplateMessage, templateMessageText } from "./template-message";

type RealtimeMessage = Message & { managerPending?: boolean };

type MessagesProps = {
  onBack?: () => void;
  contacts?: { remoteJid: string; pushName?: string; customName?: string; profilePicUrl?: string }[];
  contactVariables?: { name: string; phone: string; birthDate: string; anniversary: string; age: string; labels: string };
  headerNameOverride?: string;
  headerActions?: ReactNode;
  headerStatus?: ReactNode;
  attendanceReady?: boolean;
  attendancePrompt?: ReactNode;
  transferNotes?: ReactNode;
  textareaRef: RefObject<HTMLTextAreaElement>;
  handleTextareaChange: () => void;
  textareaHeight: string;
  lastMessageRef: RefObject<HTMLDivElement>;
  scrollToBottom: () => void;
};

// Utility function to format dates like WhatsApp
type TFn = (key: string, opts?: Record<string, unknown>) => string;

const usefulSenderName = (name?: string | null) => {
  const value = name?.trim();
  return value && !/^\+?\d[\d\s().:-]*$/.test(value) && !/@(?:lid|s\.whatsapp\.net)$/i.test(value) ? value : undefined;
};

function GroupSenderAvatar({ jid, name }: { jid?: string; name: string }) {
  return (
    <Avatar className="mb-5 h-8 w-8 shrink-0 self-end">
      <ProfileAvatarImage jid={jid} alt={`Foto de ${name}`} />
      <AvatarFallback className="bg-muted text-xs">{usefulSenderName(name) ? name.replace(/^~\s*/, "").slice(0, 1).toUpperCase() : <User className="h-4 w-4" />}</AvatarFallback>
    </Avatar>
  );
}

const formatDateSeparator = (date: Date, t: TFn, locale: string): string => {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  const messageDate = new Date(date);

  if (messageDate.toDateString() === today.toDateString()) {
    return t("chat.date.today", { defaultValue: "Hoje" });
  }

  if (messageDate.toDateString() === yesterday.toDateString()) {
    return t("chat.date.yesterday", { defaultValue: "Ontem" });
  }

  const daysDiff = Math.floor((today.getTime() - messageDate.getTime()) / (1000 * 60 * 60 * 24));
  if (daysDiff < 7) {
    return messageDate.toLocaleDateString(locale, { weekday: "long" });
  }

  return messageDate.toLocaleDateString(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
};

// Utility function to get timestamp from message
const getMessageTimestamp = (message: Message): Date => {
  try {
    if (!message.messageTimestamp) {
      return new Date();
    }

    // Handle case where timestamp is an object
    if (typeof message.messageTimestamp === "object") {
      const possibleTimestamps = [
        (message.messageTimestamp as any).low,
        (message.messageTimestamp as any).seconds,
        (message.messageTimestamp as any).timestamp,
        (message.messageTimestamp as any).time,
        (message.messageTimestamp as any).value,
      ];

      const timestamp = possibleTimestamps.find((val) => typeof val === "number" && !isNaN(val)) || Date.now() / 1000;

      return new Date(timestamp * 1000);
    }
    // Handle number or numeric string
    else if (!isNaN(Number(message.messageTimestamp))) {
      const timestamp = Number(message.messageTimestamp);

      // Check if it's milliseconds format (13 digits) or seconds format (10 digits)
      if (timestamp > 1000000000000) {
        return new Date(timestamp);
      } else {
        return new Date(timestamp * 1000);
      }
    }
    // If it's an ISO date string format
    else if (typeof message.messageTimestamp === "string" && message.messageTimestamp.includes("T")) {
      return new Date(message.messageTimestamp);
    }

    return new Date();
  } catch (error) {
    return new Date();
  }
};

// Component for date separator
const DateSeparator = ({ date }: { date: string }) => (
  <div className="flex items-center justify-center py-3">
    <div className="rounded-full bg-muted/50 px-3 py-1">
      <span className="text-xs font-medium text-muted-foreground">{date}</span>
    </div>
  </div>
);

const formatMessageTime = (date: Date, locale: string): string => date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

// WhatsApp-like deterministic color palette per sender
const SENDER_COLORS = ["#e91e63", "#9c27b0", "#3f51b5", "#2196f3", "#00bcd4", "#009688", "#4caf50", "#ff9800", "#f44336", "#795548"];

const getSenderColor = (key: string): string => {
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) | 0;
  return SENDER_COLORS[Math.abs(hash) % SENDER_COLORS.length];
};

// Helper function to extract text content from message
const getMessageText = (messageObj: any): string => {
  if (!messageObj) return "";

  // Try to parse if it's a string
  if (typeof messageObj === "string") {
    try {
      const parsed = JSON.parse(messageObj);
      return parsed.conversation || parsed.text || messageObj;
    } catch {
      return messageObj;
    }
  }

  // If it's already an object, extract conversation or text
  if (typeof messageObj === "object") {
    return messageObj.conversation || messageObj.text || "";
  }

  return String(messageObj);
};



const messageContent = (message: Message): Record<string, any> => {
  if (typeof message.message !== "string") return message.message || {};
  try {
    return JSON.parse(message.message);
  } catch {
    return { conversation: message.message };
  }
};

type MetaAiRichContent = { text: string; suggestions: string[]; images: string[] };

const getMetaAiRichContent = (richResponse: Record<string, any> | undefined): MetaAiRichContent => {
  if (!richResponse) return { text: "", suggestions: [], images: [] };

  const suggestions: string[] = [];
  const text = (Array.isArray(richResponse.submessages) ? richResponse.submessages : [])
    .map((submessage: Record<string, any>) => {
      const value = typeof submessage.messageText === "string" ? submessage.messageText : "";
      const cleaned = value.replace(/<ui-widget>([\s\S]*?)<\/ui-widget>/gi, (_match, widget: string) => {
        try {
          const parsed = JSON.parse(widget);
          if (parsed.type === "follow_up_suggestions" && Array.isArray(parsed.suggestions)) {
            suggestions.push(
              ...parsed.suggestions
                .map((suggestion: Record<string, unknown>) => suggestion.display_text || suggestion.text)
                .filter((suggestion: unknown): suggestion is string => typeof suggestion === "string" && !!suggestion.trim()),
            );
          }
        } catch {
          // Ignore unsupported widget payloads and keep rendering the text response.
        }
        return "";
      });
      return cleaned.replace(/\{\{\/?IE_\d+\}\}/g, "").trim();
    })
    .filter(Boolean)
    .join("\n\n");

  const images: string[] = [];
  const encodedData = richResponse.unifiedResponse?.data;
  if (typeof encodedData === "string") {
    try {
      const decoded = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encodedData), (char) => char.charCodeAt(0))));
      const visit = (value: unknown): void => {
        if (Array.isArray(value)) {
          value.forEach(visit);
          return;
        }
        if (!value || typeof value !== "object") return;
        const object = value as Record<string, any>;
        const image = object.full_image || object.preview_image;
        const url = typeof image?.url === "string" ? image.url : null;
        if (url) {
          try {
            const parsedUrl = new URL(url);
            if (parsedUrl.protocol === "https:" && parsedUrl.hostname.endsWith("whatsapp.net") && !images.includes(url)) {
              images.push(url);
            }
          } catch {
            // Ignore malformed image URLs from the rich response.
          }
          return;
        }
        Object.values(object).forEach(visit);
      };
      visit(decoded);
    } catch {
      // Older or incomplete rich responses may not contain decodable image metadata.
    }
  }

  return { text, suggestions: [...new Set(suggestions)], images };
};

const ChatMetaAiMessage = ({ richResponse }: { richResponse: Record<string, any> }) => {
  const content = getMetaAiRichContent(richResponse);

  return (
    <div className="flex max-w-lg flex-col gap-3">
      {content.text && <WhatsAppFormattedText text={content.text} className="text-sm" />}
      {content.images.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {content.images.map((url, index) => (
            <a key={url} href={url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir imagem ${index + 1}`}>
              <img src={url} alt={`Imagem ${index + 1} gerada pela Meta AI`} loading="lazy" className="h-auto max-h-64 w-full rounded-lg object-cover" />
            </a>
          ))}
        </div>
      )}
      {content.suggestions.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Sugestões da Meta AI">
          {content.suggestions.map((suggestion) => (
            <span key={suggestion} className="chat-bubble-card rounded-full border px-3 py-1 text-xs">
              {suggestion}
            </span>
          ))}
        </div>
      )}
      {!content.text && content.images.length === 0 && content.suggestions.length === 0 && (
        <span className="text-sm chat-bubble-secondary">Resposta da Meta AI indisponível</span>
      )}
    </div>
  );
};

const normalizeMessageForDisplay = (message: Message): Message => {
  let content = messageContent(message);

  // WhatsApp may wrap paired media in associatedChildMessage. Unwrap it along
  // with other future-proof wrappers before deciding how the chat should render it.
  for (let depth = 0; depth < 10; depth++) {
    const nested =
      content.associatedChildMessage?.message ||
      content.ephemeralMessage?.message ||
      content.viewOnceMessage?.message ||
      content.viewOnceMessageV2?.message ||
      content.viewOnceMessageV2Extension?.message ||
      content.documentWithCaptionMessage?.message ||
      content.deviceSentMessage?.message ||
      content.editedMessage?.message ||
      content.groupStatusMessage?.message ||
      content.groupStatusMessageV2?.message;

    if (!nested || typeof nested !== "object") break;
    content = nested;
  }

  const contentType = Object.keys(content).find((key) => key === "conversation" || (key.endsWith("Message") && key !== "messageContextInfo"));

  return {
    ...message,
    message: {
      ...content,
      ...(message.message?.mediaUrl && { mediaUrl: message.message.mediaUrl }),
      ...(message.message?.base64 && { base64: message.message.base64 }),
    },
    messageType: getStatusMention(content, message.messageType) ? "statusMentionMessage" : contentType || message.messageType,
  };
};

const copyableMessageText = (message: Message): string => {
  const content = messageContent(message);
  const nested = content.viewOnceMessage?.message || content.viewOnceMessageV2?.message || content.ephemeralMessage?.message || content;
  const candidates = [
    templateMessageText(content, message.messageType),
    getMessageText(nested),
    getMetaAiRichContent(nested.richResponseMessage).text,
    nested.extendedTextMessage?.text,
    nested.imageMessage?.caption,
    nested.videoMessage?.caption,
    nested.documentMessage?.caption,
    nested.documentMessage?.fileName,
    nested.documentWithCaptionMessage?.message?.documentMessage?.caption,
    nested.buttonsResponseMessage?.selectedDisplayText,
    nested.listResponseMessage?.title,
    nested.interactiveMessage?.body?.text,
    nested.listMessage?.description,
    nested.pollCreationMessage?.name,
    nested.pollCreationMessageV3?.name,
    nested.locationMessage?.name,
    nested.locationMessage?.address,
  ];
  return candidates.find((value) => typeof value === "string" && value.trim())?.trim() || "";
};

const messagePreview = (message: Message): string =>
  (getStatusMention(message.message, message.messageType) ? "Menção em status" : copyableMessageText(message)) ||
  {
    templateMessage: "Mensagem de modelo",
    imageMessage: "Imagem",
    videoMessage: "Vídeo",
    audioMessage: "Áudio",
    documentMessage: "Documento",
    contactMessage: "Contato",
    locationMessage: "Localização",
    stickerMessage: "Figurinha",
    reactionMessage: message.message?.reactionMessage?.text ? `Reação ${message.message.reactionMessage.text}` : "Reação removida",
    protocolMessage: "Atualização da mensagem",
  }[message.messageType] ||
  "Mensagem";

type MessageReaction = { sender: string; text: string };

const ReactionBadges = ({ reactions }: { reactions?: MessageReaction[] }) => {
  if (!reactions?.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1" aria-label="Reações da mensagem">
      {reactions.map((reaction) => (
        <span key={reaction.sender} title={reaction.sender} className="rounded-full border bg-background px-1.5 py-0.5 text-sm" aria-label={`${reaction.sender} reagiu com ${reaction.text}`}>
          {reaction.text}
        </span>
      ))}
    </div>
  );
};

const quotedMessage = (message: Message): QuotedMessage => ({ key: message.key, message: messageContent(message) });
const PAGE_SIZE = 30;

const quotedMessageId = (message: Message): string | null => {
  const content = messageContent(message) as any;
  const body = content.extendedTextMessage || content.imageMessage || content.videoMessage || content.audioMessage || content.documentMessage || content.templateMessage;
  const context = message.contextInfo || content.contextInfo || body?.contextInfo;
  return context?.stanzaId || context?.quotedMessage?.key?.id || context?.quotedMessage?.id || null;
};

const quotedContentPreview = (message: Message): string | null => {
  const content = messageContent(message);
  const body =
    content.extendedTextMessage || content.imageMessage || content.videoMessage || content.audioMessage || content.documentMessage || content.documentWithCaptionMessage?.message?.documentMessage || content.templateMessage;
  const quoted = message.contextInfo?.quotedMessage || content.contextInfo?.quotedMessage || body?.contextInfo?.quotedMessage;
  if (!quoted) return null;
  if (getStatusMention(quoted)) return "Menção em status";
  const text =
    templateMessageText(quoted) || quoted.conversation || quoted.extendedTextMessage?.text || quoted.imageMessage?.caption || quoted.videoMessage?.caption || quoted.documentMessage?.caption || quoted.documentMessage?.fileName;
  return text || (getTemplateMessage(quoted) ? "Mensagem de modelo" : quoted.imageMessage ? "Imagem" : quoted.videoMessage ? "Vídeo" : quoted.audioMessage ? "Áudio" : quoted.documentMessage ? "Documento" : "Mensagem");
};

const QuotedContent = ({ message, onJump }: { message: Message; onJump: (messageId: string) => void }) => {
  const preview = quotedContentPreview(message);
  if (!preview) return null;
  const targetId = quotedMessageId(message);
  const content = <WhatsAppFormattedText text={preview} className="line-clamp-2" />;
  return targetId ? (
    <button type="button" onClick={() => onJump(targetId)} aria-label="Ir para a mensagem mencionada" className="mb-2 block w-full max-w-full overflow-hidden chat-bubble-quote rounded border-l-2 px-2 py-1 text-left text-xs">
      {content}
    </button>
  ) : (
    <div className="mb-2 max-w-full overflow-hidden chat-bubble-quote rounded border-l-2 px-2 py-1 text-xs">{content}</div>
  );
};

// The outer chat key determines direction; the protocol key points at a different message.
const StatusMentionContent = ({ message, instanceName, token }: { message: Message; instanceName?: string; token?: string }) => {
  const mention = getStatusMention(message.message, message.messageType);
  const reference = mention?.reference;
  const [view, setView] = useState(false);
  const { data: account } = useManagerAccount();
  const scope = localStorage.getItem("managerSaas") === "company"
    ? (account?.id ? `${account.companyId}|${account.id}` : "")
    : (getToken(TOKEN_ID.TOKEN) ? `global|${getToken(TOKEN_ID.API_URL)}` : "");
  const statusQuery = useQuery({
    queryKey: ["chat", "mentioned-status", scope, instanceName, message.key.id, reference?.id, reference?.fromMe, reference?.participant],
    enabled: view && !!scope && !!instanceName && !!token && !!reference,
    queryFn: async ({ signal }) => {
      // The contact status list excludes our own posts. Query just the referenced
      // broadcast message, including own statuses, and never fetch expired media.
      const now = Date.now();
      const { data } = await api.post<{ messages?: { records?: Message[] } }>(
        `/chat/findMessages/${encodeURIComponent(instanceName!)}`,
        { where: { key: { id: reference!.id, remoteJid: "status@broadcast", fromMe: reference!.fromMe },
          messageTimestamp: { gte: new Date(now - 86400000).toISOString(), lte: new Date(now).toISOString() } },
          offset: 2, page: 1 },
        { headers: { apikey: token }, signal },
      );
      return findMentionedStatus(data?.messages?.records || [], reference!, now) || null;
    },
    retry: false, staleTime: 0, gcTime: 0,
  });
  const original = statusQuery.data ? normalizeMessageForDisplay(statusQuery.data) : null;
  const media = original?.messageType;
  const caption = original ? [original.message.conversation, original.message.text, original.message.extendedTextMessage?.text,
    original.message.imageMessage?.caption, original.message.videoMessage?.caption].find(value => typeof value === "string" && value.trim()) || "" : "";
  const supported = !!original && (["imageMessage", "videoMessage", "audioMessage"].includes(media || "") || !!caption);

  return <div className="chat-bubble-card max-w-xs space-y-2 rounded-lg border p-3">
    <div className="flex items-center gap-2 font-semibold">
      <CircleDot className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span>Menção em status</span>
    </div>
    <p className="text-sm">{statusMentionLabel(message.key.fromMe)}</p>
    {!reference && <p className="text-xs chat-bubble-secondary">O status original não foi incluído nesta mensagem.</p>}
    {!!reference && !!scope && !!instanceName && !!token &&
      <button type="button" className="chat-bubble-action w-full rounded-md border px-2 text-sm font-medium" aria-expanded={view}
        onClick={() => { if (view) setView(false); else { setView(true); if (statusQuery.isError) void statusQuery.refetch(); } }}>
        {view ? "Ocultar status original" : "Ver status original"}
      </button>}
    {view && <div className="space-y-2" aria-live="polite">
      {statusQuery.isFetching ? <p className="text-xs chat-bubble-secondary">Consultando status original…</p> :
        statusQuery.isError ? <div className="space-y-2"><p className="text-xs chat-bubble-secondary">Não foi possível consultar o status.</p>
          <button type="button" className="chat-bubble-action w-full rounded-md border px-2 text-sm" onClick={() => void statusQuery.refetch()}>Tentar novamente</button></div> :
        !supported ? <p className="text-xs chat-bubble-secondary">Status original indisponível. Ele pode ter expirado ou não ter sido sincronizado.</p> :
        <>
          {media === "imageMessage" && <ChatMessageImage message={original!} instanceName={instanceName} token={token} className="max-h-64 max-w-full rounded-lg object-contain" />}
          {media === "videoMessage" && <ChatVideoMessage message={original!} instanceName={instanceName} token={token} />}
          {media === "audioMessage" && <ChatAudioMessage message={original!} instanceName={instanceName} token={token} />}
          {caption && <WhatsAppFormattedText text={caption} className="text-sm" />}
        </>}
    </div>}
  </div>;
};

// Component to render different message types based on messageType
const MessageContent = ({ message, instanceName, token }: { message: Message; instanceName?: string; token?: string }) => {
  message = normalizeMessageForDisplay(message);
  const messageType = message.messageType as string;

  const template = getTemplateMessage(message.message, messageType);
  if (template) {
    return (
      <div className="space-y-2">
        {template.title && <WhatsAppFormattedText text={template.title} className="font-semibold" />}
        {template.body && <WhatsAppFormattedText text={template.body} />}
        {template.footer && <WhatsAppFormattedText text={template.footer} className="text-xs chat-bubble-secondary" />}
        {template.buttons.map((button, index) => button.url
          ? <a key={index} className="chat-bubble-action block w-full rounded-md border px-3 py-2 text-center text-sm" href={button.url} target="_blank" rel="noopener noreferrer">{button.label}</a>
          : <div key={index} className="chat-bubble-card rounded-md border px-3 py-2 text-center text-sm">{button.label}</div>
        )}
        {!template.title && !template.body && !template.footer && !template.buttons.length &&
          <span className="text-sm chat-bubble-secondary">Mensagem de modelo — conteúdo indisponível</span>}
      </div>
    );
  }

  switch (messageType) {
    case "conversation":
      if (
        message.message?.buttonsResponseMessage ||
        message.message?.listResponseMessage ||
        message.message?.pollCreationMessage ||
        message.message?.pollCreationMessageV3 ||
        message.message?.interactiveMessage ||
        message.message?.listMessage
      ) {
        return <ChatInteractiveMessage message={message} />;
      }
      if (message.message.contactMessage) {
        return <ChatContactMessage contact={message.message.contactMessage} fromMe={message.key.fromMe} />;
      }

      return <WhatsAppFormattedText text={getMessageText(message.message)} />;

    case "extendedTextMessage":
      return <WhatsAppFormattedText text={message.message.conversation ?? message.message.extendedTextMessage?.text ?? ""} />;

    case "contactMessage":
      return <ChatContactMessage contact={message.message.contactMessage} fromMe={message.key.fromMe} />;

    case "locationMessage": {
      const location = message.message.locationMessage;
      const latitude = location?.degreesLatitude;
      const longitude = location?.degreesLongitude;
      const hasCoordinates = typeof latitude === "number" && Number.isFinite(latitude) && typeof longitude === "number" && Number.isFinite(longitude);

      return (
        <div className="chat-bubble-card max-w-xs rounded-lg border p-3">
          <div className="mb-2 flex items-center gap-2 font-medium">
            <span aria-hidden="true">📍</span> Localização
          </div>
          {location?.name && <p className="text-sm font-medium">{location.name}</p>}
          {location?.address && <p className="text-xs chat-bubble-secondary">{location.address}</p>}
          {hasCoordinates && (
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${latitude},${longitude}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-block text-sm font-medium underline underline-offset-2">
              Abrir no mapa
            </a>
          )}
        </div>
      );
    }

    case "interactiveMessage":
    case "viewOnceMessage":
    case "viewOnceMessageV2":
    case "ephemeralMessage":
    case "deviceSentMessage":
    case "buttonsMessage":
    case "buttonsResponseMessage":
    case "templateButtonReplyMessage":
    case "listMessage":
    case "listResponseMessage":
    case "pollCreationMessage":
    case "pollCreationMessageV2":
    case "pollCreationMessageV3":
    case "pollUpdateMessage":
    case "interactiveResponseMessage":
      return <ChatInteractiveMessage message={message} />;

    case "imageMessage":
      return (
        <div className="flex flex-col gap-2">
          <ChatMessageImage
            message={message}
            instanceName={instanceName}
            token={token}
            className="rounded-lg max-w-full h-auto"
            style={{ maxWidth: "400px", maxHeight: "400px", objectFit: "contain" }}
          />
          {message.message.imageMessage?.caption && <WhatsAppFormattedText text={message.message.imageMessage.caption} className="text-sm" />}
        </div>
      );

    case "videoMessage":
      return (
        <div className="flex flex-col gap-2">
          <ChatVideoMessage message={message} instanceName={instanceName} token={token} />
          {message.message.videoMessage?.caption && <WhatsAppFormattedText text={message.message.videoMessage.caption} className="text-sm" />}
        </div>
      );

    case "audioMessage":
      return <ChatAudioMessage message={message} instanceName={instanceName} token={token} />;

    case "documentMessage":
    case "documentWithCaptionMessage":
      return (
        <div className="flex flex-col gap-2">
          <ChatDocumentMessage message={message} instanceName={instanceName} token={token} />
          {(message.message.documentMessage?.caption || message.message.documentWithCaptionMessage?.message?.documentMessage?.caption) && (
            <WhatsAppFormattedText
              text={message.message.documentMessage?.caption || message.message.documentWithCaptionMessage?.message?.documentMessage?.caption || ""}
              className="text-sm"
            />
          )}
        </div>
      );

    case "stickerMessage":
      return <ChatMessageImage message={message} instanceName={instanceName} token={token} className="max-w-32 max-h-32 object-contain" />;

    case "reactionMessage":
      return <span>{message.message?.reactionMessage?.text ? `Reagiu com ${message.message.reactionMessage.text}` : "Reação removida"}</span>;

    case "statusMentionMessage":
      return <StatusMentionContent key={message.key.id} message={message} instanceName={instanceName} token={token} />;

    case "protocolMessage":
      return <span>Atualização da mensagem</span>;

    case "richResponseMessage":
      return <ChatMetaAiMessage richResponse={message.message.richResponseMessage} />;

    case "secretEncryptedMessage":
      return <span className="text-sm chat-bubble-secondary">Mensagem editada (conteúdo indisponível)</span>;

    case "albumMessage": {
      const images = Number(message.message?.albumMessage?.expectedImageCount) || 0;
      const videos = Number(message.message?.albumMessage?.expectedVideoCount) || 0;
      const parts = [images && `${images} foto${images === 1 ? "" : "s"}`, videos && `${videos} vídeo${videos === 1 ? "" : "s"}`].filter(Boolean);
      return <span className="text-sm chat-bubble-secondary">Álbum com {parts.join(" e ") || "mídias"} · Aguardando mídias</span>;
    }

    default:
      // Fallback for unknown message types
      return (
        <div className="chat-bubble-card text-xs border p-2 rounded max-w-xs">
          <details>
            <summary>Unknown message type: {messageType}</summary>
            <pre className="mt-2 whitespace-pre-wrap break-all text-xs">{JSON.stringify(message.message, null, 2)}</pre>
          </details>
        </div>
      );
  }
};

const DeferredMessageContent = ({ message, instanceName, token }: { message: Message; instanceName?: string; token?: string }) => {
  message = normalizeMessageForDisplay(message);
  const mediaTypes = ["imageMessage", "videoMessage", "audioMessage", "documentMessage", "documentWithCaptionMessage", "stickerMessage"];
  const isMedia = mediaTypes.includes(message.messageType);
  const containerRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!isMedia || visible) return;
    const element = containerRef.current;
    if (!element || !window.IntersectionObserver) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "400px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [isMedia, visible]);

  if (isMedia && (message as RealtimeMessage).managerPending) return <span className="text-sm chat-bubble-secondary">{messagePreview(message)} · Recebendo mídia…</span>;
  if (!isMedia) return <MessageContent message={message} instanceName={instanceName} token={token} />;
  return (
    <div ref={containerRef} className={visible ? undefined : "min-h-20 min-w-32"}>
      {visible ? <MessageContent message={message} instanceName={instanceName} token={token} /> : <span className="text-xs chat-bubble-secondary">{messagePreview(message)}</span>}
    </div>
  );
};

const withoutManagerSignature = (message: Message): Message => {
  if (!message.managerSigned || !message.managerSenderName || !message.message) return message;
  const safeName = message.managerSenderName
    .replace(/[\r\n*_~`]/g, " ")
    .trim()
    .slice(0, 100);
  const prefix = `*${safeName}:*\n`;
  const content = { ...message.message };
  if (typeof content.conversation === "string" && content.conversation.startsWith(prefix)) {
    content.conversation = content.conversation.slice(prefix.length);
  }
  if (typeof content.extendedTextMessage?.text === "string" && content.extendedTextMessage.text.startsWith(prefix)) {
    content.extendedTextMessage = { ...content.extendedTextMessage, text: content.extendedTextMessage.text.slice(prefix.length) };
  }
  for (const kind of ["imageMessage", "videoMessage", "documentMessage"]) {
    if (typeof content[kind]?.caption === "string" && content[kind].caption.startsWith(prefix)) {
      content[kind] = { ...content[kind], caption: content[kind].caption.slice(prefix.length) };
    }
  }
  const nestedDocument = content.documentWithCaptionMessage?.message?.documentMessage;
  if (typeof nestedDocument?.caption === "string" && nestedDocument.caption.startsWith(prefix)) {
    content.documentWithCaptionMessage = {
      ...content.documentWithCaptionMessage,
      message: {
        ...content.documentWithCaptionMessage.message,
        documentMessage: { ...nestedDocument, caption: nestedDocument.caption.slice(prefix.length) },
      },
    };
  }
  return { ...message, message: content };
};

function Messages({ onBack, contacts = [], contactVariables, headerNameOverride, headerActions, headerStatus, attendanceReady = true, attendancePrompt, transferNotes, textareaRef, handleTextareaChange, textareaHeight, lastMessageRef, scrollToBottom }: MessagesProps) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const locale = i18n.language;
  const { instance } = useInstance();
  const { data: managerAccount } = useManagerAccount();
  const { remoteJid } = useParams<{ remoteJid: string }>();
  const companyMode = localStorage.getItem("managerSaas") === "company";
  const timelineScope = companyMode ? (managerAccount?.id ? `${managerAccount.companyId}|${managerAccount.id}|${managerAccount.role}` : "") :
    (getToken(TOKEN_ID.TOKEN) ? `global|${getToken(TOKEN_ID.API_URL)}` : "");
  const timeline = useConversationTimeline(timelineScope, instance?.name || "", remoteJid || "");
  const isGroupChat = Boolean(remoteJid?.endsWith("@g.us"));
  const { data: groupParticipants = [] } = useQuery({
    queryKey: ["groupParticipants", instance?.name, remoteJid],
    queryFn: async () => {
      const response = await api.get(`/group/participants/${instance!.name}`, { params: { groupJid: remoteJid } });
      return response.data?.participants || [];
    },
    enabled: Boolean(instance?.name && isGroupChat && remoteJid),
    staleTime: 5 * 60 * 1000,
    refetchInterval: 30_000,
  });
  const contactsByCanonicalJid = useMemo(() => {
    const normalizeJid = (jid: string) => jid.replace(/:\d+(?=@)/, "");
    return new Map(contacts.map((contact) => [normalizeJid(contact.remoteJid), contact]));
  }, [contacts]);
  const groupParticipantIdentity = useMemo(() => {
    const normalizeJid = (jid: string) => jid.replace(/:\d+(?=@)/, "");
    const names = new Map<string, string>();
    const customNames = new Map<string, string>();
    const phones = new Map<string, string>();
    const pictures = new Map<string, string>();
    groupParticipants.forEach((participant: { id?: string; lid?: string; phoneNumber?: string; name?: string; customName?: string; pushName?: string; imgUrl?: string }) => {
      const name = usefulSenderName(participant.pushName) || usefulSenderName(participant.name);
      const phone = participant.phoneNumber?.split("@")[0];
      [participant.id, participant.lid, participant.phoneNumber].filter((jid): jid is string => Boolean(jid)).forEach((jid) => {
        const normalized = normalizeJid(jid);
        for (const key of [normalized, normalized.split("@")[0]]) {
          if (name && !/^\+?\d[\d\s().:-]*$/.test(name)) names.set(key, name);
          if (usefulSenderName(participant.customName)) customNames.set(key, participant.customName!.trim());
          if (phone) phones.set(key, phone);
          if (participant.imgUrl && participant.imgUrl !== "changed") pictures.set(key, participant.imgUrl);
        }
      });
    });
    return { names, customNames, phones, pictures };
  }, [groupParticipants]);
  const [messageText, setMessageText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [focusRequest, setFocusRequest] = useState(0);
  const focusedRequestRef = useRef(0);
  const sendLockRef = useRef(false);
  const pendingSendRef = useRef<{ kind: string; chat?: string; content: string | File | Blob; caption?: string; id: string } | null>(null);
  const requestIdFor = (kind: string, content: string | File | Blob, caption?: string) => {
    const pending = pendingSendRef.current;
    if (pending?.kind === kind && pending.chat === remoteJid && pending.content === content && pending.caption === caption) return pending.id;
    const id = crypto.randomUUID();
    pendingSendRef.current = { kind, chat: remoteJid, content, caption, id };
    return id;
  };
  const clearRequestId = (id: string) => {
    if (pendingSendRef.current?.id === id) pendingSendRef.current = null;
  };
  const [selectedMedia, setSelectedMedia] = useState<File | null>(null);
  const [preparedMedia, setPreparedMedia] = useState<{ file: File; base64: string } | null>(null);
  const [mediaPreparationProgress, setMediaPreparationProgress] = useState<number | null>(null);
  const [mediaUploadProgress, setMediaUploadProgress] = useState<number | null>(null);
  const [draggingFile, setDraggingFile] = useState(false);
  const [recordingActive, setRecordingActive] = useState(false);
  useLayoutEffect(() => {
    if (focusRequest <= focusedRequestRef.current || isSending || recordingActive || !textareaRef.current) return;
    focusedRequestRef.current = focusRequest;
    textareaRef.current.focus();
  }, [focusRequest, isSending, recordingActive, textareaRef]);
  const [realtimeMessages, setRealtimeMessages] = useState<RealtimeMessage[]>([]);
  const [socketConnected, setSocketConnected] = useState(false);
  const [deliveryStatuses, setDeliveryStatuses] = useState<Record<string, string>>({});
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [forwardSource, setForwardSource] = useState<Message | null>(null);
  const [forwardSearch, setForwardSearch] = useState("");
  const [forwardSelectedJid, setForwardSelectedJid] = useState("");
  const [forwarding, setForwarding] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [reactingId, setReactingId] = useState("");
  const [removedIds, setRemovedIds] = useState<Set<string>>(() => new Set());
  const [olderPages, setOlderPages] = useState<Message[][]>([]);
  const pendingJumpRef = useRef<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loadingOlderRef = useRef(false);
  const readReceiptIdsRef = useRef(new Set<string>());
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const restoreScrollRef = useRef<{ height: number; top: number; expectedPages: number } | null>(null);
  const initialScrollDoneRef = useRef(false);
  const nearBottomRef = useRef(true);
  const { sendText: sendTextMutation } = useSendMessage();
  const { sendMedia: sendMediaMutation } = useSendMedia();
  const { sendAudio: sendAudioMutation } = useSendAudio();

  const { contactTyping, updateTyping, stopTyping } = useChatPresence(instance?.name, instance?.token, instance?.integration, remoteJid);

  useEffect(() => setRecordingActive(false), [remoteJid]);

  useEffect(() => {
    if (!selectedMedia) {
      setPreparedMedia(null);
      setMediaPreparationProgress(null);
      setMediaUploadProgress(null);
      return;
    }
    const reader = new FileReader();
    setPreparedMedia(null);
    setMediaPreparationProgress(0);
    setMediaUploadProgress(null);
    reader.onprogress = (event) => {
      if (event.lengthComputable) setMediaPreparationProgress(Math.round((event.loaded / event.total) * 100));
    };
    reader.onload = () => {
      const base64 = String(reader.result).split(",")[1] || "";
      setPreparedMedia({ file: selectedMedia, base64 });
      setMediaPreparationProgress(100);
    };
    reader.onerror = () => {
      setMediaPreparationProgress(null);
      toast.error("Não foi possível preparar o arquivo para envio.");
    };
    reader.readAsDataURL(selectedMedia);
    return () => {
      if (reader.readyState === FileReader.LOADING) reader.abort();
    };
  }, [selectedMedia]);

  const selectDroppedFile = (file?: File) => {
    if (!file || !validateChatAttachment(file)) return;
    setSelectedMedia(file);
  };

  const sendRecording = async (audio: Blob) => {
    if (!attendanceReady) { toast.error("Abra a conversa antes de iniciar o atendimento"); return; }
    if (!remoteJid || !instance?.name || !instance?.token) throw new Error("Instância indisponível");
    if (sendLockRef.current) throw new Error("Envio em andamento");
    sendLockRef.current = true;
    const clientRequestId = requestIdFor("audio", audio, replyTo?.key.id);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(audio);
      });
      await sendAudioMutation({ instanceName: instance.name, token: instance.token, data: { number: remoteJid, audio: base64, clientRequestId, ...(replyTo && { quoted: quotedMessage(replyTo) }) } });
      clearRequestId(clientRequestId);
      setReplyTo(null);
      setFocusRequest((request) => request + 1);
    } finally {
      sendLockRef.current = false;
    }
  };

  // Handle sending text messages
  const sendTextMessage = async () => {
    if (!messageText.trim() || !remoteJid || !instance?.name || !instance?.token || isSending) return;
    const personalizedText = personalizeMessage(messageText.trim());
    const clientRequestId = requestIdFor("text", personalizedText, replyTo?.key.id);

    try {
      setIsSending(true);
      await sendTextMutation({
        instanceName: instance.name,
        token: instance.token,
        data: {
          number: remoteJid,
          text: personalizedText,
          clientRequestId,
          signMessage: managerAccount?.signMessages === true,
          ...(replyTo && { quoted: quotedMessage(replyTo) }),
        },
      });

      // Clear the input after sending
      clearRequestId(clientRequestId);
      setMessageText("");
      setReplyTo(null);
      if (textareaRef.current) {
        textareaRef.current.value = "";
        handleTextareaChange(); // Reset height
      }
    } catch (error) {
      console.error("Error sending message:", error);
    } finally {
      setIsSending(false);
      setFocusRequest((request) => request + 1);
    }
  };

  // Handle sending media messages
  const sendMediaMessage = async () => {
    if (!selectedMedia || preparedMedia?.file !== selectedMedia || !remoteJid || !instance?.name || !instance?.token || isSending) return;
    const personalizedCaption = personalizeMessage(messageText.trim());
    const clientRequestId = requestIdFor("media", selectedMedia, `${personalizedCaption}\0${replyTo?.key.id || ""}`);

    try {
      setIsSending(true);

      setMediaUploadProgress(0);
      await sendMediaMutation({
        instanceName: instance.name,
        token: instance.token,
        onUploadProgress: setMediaUploadProgress,
        data: {
          number: remoteJid,
          clientRequestId,
          signMessage: managerAccount?.signMessages === true,
          ...(replyTo && { quoted: quotedMessage(replyTo) }),
          mediaMessage: {
            mediatype: ["audio", "video", "image"].includes(selectedMedia.type.split("/")[0]) ? (selectedMedia.type.split("/")[0] as "audio" | "video" | "image") : "document",
            mimetype: selectedMedia.type || "application/octet-stream",
            caption: personalizedCaption,
            media: preparedMedia.base64,
            fileName: selectedMedia.name,
          },
        },
      });

      // Clear the input and media after sending
      clearRequestId(clientRequestId);
      setSelectedMedia(null);
      setMessageText("");
      setReplyTo(null);
      if (textareaRef.current) {
        textareaRef.current.value = "";
        handleTextareaChange(); // Reset height
      }
    } catch (error) {
      console.error("Error sending media:", error);
      setMediaUploadProgress(null);
      toast.error("Não foi possível enviar o arquivo. Tente novamente.");
    } finally {
      setIsSending(false);
      setFocusRequest((request) => request + 1);
    }
  };

  // Handle message sending (decides between text or media)
  const sendMessage = async () => {
    if (!attendanceReady) { toast.error("Abra a conversa antes de iniciar o atendimento"); return; }
    if (sendLockRef.current) return;
    sendLockRef.current = true;
    try {
      stopTyping();
      if (selectedMedia) {
        await sendMediaMessage();
      } else {
        await sendTextMessage();
      }
    } finally {
      sendLockRef.current = false;
    }
  };

  // List Enter is intercepted by the shared Textarea; ordinary Enter sends.
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      sendMessage();
    }
  };

  const handleListEdit = (next: string) => {
    setMessageText(next);
    updateTyping(next);
    requestAnimationFrame(handleTextareaChange);
  };

  // Handle input change
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setMessageText(e.target.value);
    updateTyping(e.target.value);
    handleTextareaChange();
  };

  const insertEmoji = (emoji: string) => {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? messageText.length;
    const end = textarea?.selectionEnd ?? start;
    const next = `${messageText.slice(0, start)}${emoji}${messageText.slice(end)}`;
    setMessageText(next);
    updateTyping(next);
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(start + emoji.length, start + emoji.length);
      handleTextareaChange();
    });
  };

  const insertVariable = (token: string) => {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? messageText.length;
    const end = textarea?.selectionEnd ?? start;
    const next = `${messageText.slice(0, start)}${token}${messageText.slice(end)}`;
    setMessageText(next);
    updateTyping(next);
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(start + token.length, start + token.length);
      handleTextareaChange();
    });
  };

  const personalizeMessage = (text: string) => {
    const values: Record<string, string> = {
      nome: contactVariables?.name || remoteJid?.split("@")[0] || "",
      primeiro_nome: (contactVariables?.name || remoteJid?.split("@")[0] || "").split(/\s+/)[0] || "",
      telefone: contactVariables?.phone || remoteJid?.split("@")[0] || "",
      data_nascimento: contactVariables?.birthDate || "",
      aniversario: contactVariables?.anniversary || "",
      idade: contactVariables?.age || "",
      etiquetas: contactVariables?.labels || "",
    };
    return text.replace(/{{\s*(nome|primeiro_nome|telefone|data_nascimento|aniversario|idade|etiquetas)\s*}}/gi, (_, key: string) => values[key.toLowerCase()] || "");
  };

  const applyWhatsAppFormatting = (format: "bold" | "italic" | "strike" | "monospace" | "quote" | "bullet" | "numbered") => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const { next, selectionStart, selectionEnd } = formatTextSelection(textarea.value, textarea.selectionStart, textarea.selectionEnd, format);
    setMessageText(next);
    updateTyping(next);
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(selectionStart, selectionEnd);
      handleTextareaChange();
    });
  };

  const { data: chat } = useFindChat({
    remoteJid,
    instanceName: instance?.name,
  });

  const { data: messagePage } = useQuery<{ records: Message[]; pages: number }>({
    queryKey: ["chats", "findMessages", instance?.name, remoteJid, PAGE_SIZE],
    queryFn: () => fetchMessagesPage({ instanceName: instance!.name, remoteJid: remoteJid!, offset: PAGE_SIZE, page: 1 }),
    enabled: !!instance?.name && !!remoteJid,
    // Keep incoming messages responsive when Socket.IO is unavailable behind a proxy.
    refetchInterval: socketConnected ? 15_000 : 1500,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
  const messages = messagePage?.records;
  const hasOlder = (messagePage?.pages || 0) > olderPages.length + 1;

  const loadOlder = useCallback(async () => {
    const container = scrollContainerRef.current;
    if (!container || !hasOlder || loadingOlderRef.current || !instance?.name || !remoteJid) return;
    loadingOlderRef.current = true;
    restoreScrollRef.current = { height: container.scrollHeight, top: container.scrollTop, expectedPages: olderPages.length + 1 };
    setLoadingOlder(true);
    try {
      const page = await fetchMessagesPage({ instanceName: instance.name, remoteJid, offset: PAGE_SIZE, page: olderPages.length + 2 });
      setOlderPages((current) => [...current, page.records]);
    } catch (error) {
      restoreScrollRef.current = null;
      toast.error("Não foi possível carregar mensagens anteriores");
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [hasOlder, instance?.name, remoteJid, olderPages.length]);

  const handleHistoryScroll = () => {
    const container = scrollContainerRef.current;
    if (!container) return;
    nearBottomRef.current = container.scrollHeight - container.scrollTop - container.clientHeight < 150;
    if (container.scrollTop < 250) loadOlder();
  };

  // Combine React Query messages with real-time updates
  const allMessages = useMemo(() => {
    if (!messages && !realtimeMessages.length) return [];

    // Merge messages from React Query with real-time updates
    const messageMap = new Map();

    // First add all messages from React Query
    olderPages.flat().forEach((message) => messageMap.set(message.key.id, message));
    (messages || []).forEach((message) => messageMap.set(message.key.id, message));

    // Then add/update with real-time messages
    realtimeMessages.forEach((message) => {
      const stored = messageMap.get(message.key.id) as Message | undefined;
      messageMap.set(message.key.id, {
        ...stored,
        ...message,
        ...(stored && message.managerPending ? stored : {}),
        message: { ...(stored ? messageContent(stored) : {}), ...messageContent(message), ...(stored && message.managerPending ? messageContent(stored) : {}) },
        managerPending: message.managerPending && !stored,
        status: mergeDeliveryStatus(stored?.status, message.status) || message.status || stored?.status,
        pushName: usefulSenderName(message.pushName) || usefulSenderName(stored?.pushName) || message.pushName || stored?.pushName,
        managerSenderId: message.managerSenderId ?? stored?.managerSenderId,
        managerSenderName: message.managerSenderName ?? stored?.managerSenderName,
        managerSigned: message.managerSigned ?? stored?.managerSigned,
      });
    });

    return Array.from(messageMap.values()).map((message: Message) => ({ ...message, status: mergeDeliveryStatus(message.status, deliveryStatuses[message.key.id]) })).filter((message: Message) => !removedIds.has(message.key.id) && !message.key.deleted && message.status !== "DELETED");
  }, [messages, olderPages, realtimeMessages, removedIds, deliveryStatuses]);

  const jumpToQuotedMessage = async (messageId: string) => {
    const findTarget = () => Array.from(document.querySelectorAll<HTMLElement>("[data-message-id]"))
      .find((element) => element.dataset.messageId === messageId);
    if (!findTarget() && instance?.name && remoteJid) {
      const lastPage = messagePage?.pages || 1;
      for (let pageNumber = olderPages.length + 2; pageNumber <= lastPage; pageNumber += 1) {
        try {
          const page = await fetchMessagesPage({ instanceName: instance.name, remoteJid, offset: PAGE_SIZE, page: pageNumber });
          setOlderPages((current) => current.some((existing) => existing[0]?.key.id === page.records[0]?.key.id) ? current : [...current, page.records]);
          if (page.records.some((record: Message) => record.key.id === messageId)) break;
          if (!page.records.length) break;
        } catch {
          toast.error("Não foi possível localizar a mensagem mencionada");
          return;
        }
      }
    }
    pendingJumpRef.current = messageId;
    const target = findTarget();
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      target.classList.add("message-jump-highlight");
      window.setTimeout(() => target.classList.remove("message-jump-highlight"), 1800);
      pendingJumpRef.current = null;
    }
  };

  useEffect(() => {
    const messageId = pendingJumpRef.current;
    if (!messageId || !allMessages.some((message) => message.key.id === messageId)) return;
    const target = Array.from(document.querySelectorAll<HTMLElement>("[data-message-id]"))
      .find((element) => element.dataset.messageId === messageId);
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.classList.add("message-jump-highlight");
    window.setTimeout(() => target.classList.remove("message-jump-highlight"), 1800);
    pendingJumpRef.current = null;
  }, [allMessages]);

  useEffect(() => {
    readReceiptIdsRef.current.clear();
  }, [instance?.id, remoteJid]);

  useEffect(() => {
    if (!instance?.name || !instance.token || !remoteJid || !allMessages.length) return;
    const unreadMessages = allMessages.filter(
      (message) => !message.key.fromMe && !(message as RealtimeMessage).managerPending && matchesRealtimeChat(message.key, remoteJid) && message.status === "DELIVERY_ACK" && !readReceiptIdsRef.current.has(message.key.id),
    );
    if (!unreadMessages.length) return;
    unreadMessages.forEach((message) => readReceiptIdsRef.current.add(message.key.id));
    api
      .post(
        `/chat/markMessageAsRead/${instance.name}`,
        { readMessages: unreadMessages.map(({ key }) => ({ id: key.id, fromMe: false, remoteJid: key.remoteJid })) },
        { headers: { apikey: instance.token } },
      )
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ["chats", "findChats"] }).catch(console.error);
        queryClient.invalidateQueries({ queryKey: ["chats", "findMessages"] }).catch(console.error);
      })
      .catch((error) => {
        unreadMessages.forEach((message) => readReceiptIdsRef.current.delete(message.key.id));
        console.error("Could not mark chat messages as read:", error);
      });
  }, [allMessages, instance?.id, instance?.name, instance?.token, queryClient, remoteJid]);

  // Add websocket functionality for real-time message updates
  useEffect(() => {
    if (!instance?.name || !remoteJid) return;

    const serverUrl = getToken(TOKEN_ID.API_URL) || window.location.origin;

    const socket = connectSocket(serverUrl, instance.token, instance.name);

    // Function to update messages from websocket events
    const updateMessagesFromWebsocket = (data: any, pending = false) => {
      const incoming = realtimeItems<RealtimeMessage>(data, instance.name).filter(
        message => !!message?.key?.id && matchesRealtimeChat(message.key, remoteJid),
      );
      if (!incoming.length) return;
      setRealtimeMessages(previous => {
        const byId = new Map(previous.map(message => [message.key.id, message]));
        for (const message of incoming) {
          const existing = byId.get(message.key.id);
          if (pending && existing) continue;
          byId.set(message.key.id, {
            ...existing,
            ...message,
            managerPending: pending,
            key: { ...existing?.key, ...message.key },
            message: { ...(existing ? messageContent(existing) : {}), ...messageContent(message) },
            managerSenderId: message.managerSenderId ?? existing?.managerSenderId,
            managerSenderName: message.managerSenderName ?? existing?.managerSenderName,
            managerSigned: message.managerSigned ?? existing?.managerSigned,
          });
        }
        return Array.from(byId.values());
      });
    };

    const updateMessageStatus = (data: any) => {
      if (data.instance !== instance.name) return;
      const updates = Array.isArray(data.data) ? data.data : [data.data];
      setDeliveryStatuses(previous => {
        const next = { ...previous };
        for (const update of updates) {
          if (!update || !matchesRealtimeChat(update.key || update, remoteJid)) continue;
          const id = update.keyId || update.key?.id;
          const status = mergeDeliveryStatus(next[id], update.status);
          if (id && status) next[id] = status;
        }
        return next;
      });
    };

    // Set up event listeners
    socket.on("messages.upsert", (data: any) => {
      updateMessagesFromWebsocket(data);
    });

    socket.on("send.message", (data: any) => {
      updateMessagesFromWebsocket(data);
    });

    socket.on("manager.message.received", data => updateMessagesFromWebsocket(data, true));
    socket.on("manager.message.persisted", data => updateMessagesFromWebsocket(data));
    const onConnect = () => {
      setSocketConnected(true);
      void queryClient.invalidateQueries({ queryKey: ["chats", "findMessages", instance.name, remoteJid, PAGE_SIZE] });
    };
    const onDisconnect = () => setSocketConnected(false);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onDisconnect);
    if (socket._socket?.connected) onConnect();
    else onDisconnect();
    socket.on("messages.update", (data: any) => {
      updateMessageStatus(data);
    });

    socket.connect();

    // Cleanup function
    return () => {
      socket.off("manager.message.received");
      socket.off("manager.message.persisted");
      socket.off("connect");
      socket.off("disconnect");
      socket.off("connect_error");
      socket.off("messages.upsert");
      socket.off("send.message");
      socket.off("messages.update");
      disconnectSocket(socket);
    };
  }, [instance?.name, instance?.token, remoteJid, queryClient]);

  const { visibleMessages, reactionsByTarget } = useMemo(() => {
    const reactions = new Map<string, Map<string, MessageReaction>>();
    const edits = new Map<string, Record<string, unknown>>();
    const targetIds = new Set(allMessages.filter((message) => !["reactionMessage", "protocolMessage"].includes(normalizeMessageForDisplay(message).messageType)).map((message) => message.key.id));
    const visible: Message[] = [];

    [...allMessages]
      .sort((a, b) => getMessageTimestamp(a).getTime() - getMessageTimestamp(b).getTime())
      .forEach((message) => {
        const normalized = normalizeMessageForDisplay(message);
        if (normalized.messageType === "protocolMessage") {
          const protocol = normalized.message?.protocolMessage;
          const editedContent = protocol?.editedMessage;
          const targetId = protocol?.key?.id;
          if (editedContent && targetId) {
            if (targetIds.has(targetId)) edits.set(targetId, editedContent);
            else visible.push(normalizeMessageForDisplay({ ...message, message: editedContent, status: "EDITED" }));
          } else {
            visible.push(message);
          }
          return;
        }
        if (normalized.messageType !== "reactionMessage") {
          visible.push(message);
          return;
        }

        const reaction = normalized.message?.reactionMessage;
        const targetId = reaction?.key?.id;
        if (!targetId) {
          visible.push(message);
          return;
        }

        const sender = message.key.fromMe ? "Você" : message.pushName || message.key.participant || message.key.remoteJid;
        const senderKey = message.key.fromMe ? "self" : message.key.participant || message.key.remoteJid;
        const bySender = reactions.get(targetId) || new Map<string, MessageReaction>();
        if (reaction.text) bySender.set(senderKey, { sender, text: reaction.text });
        else bySender.delete(senderKey);
        reactions.set(targetId, bySender);

        if (!targetIds.has(targetId) && reaction.text) visible.push(message);
      });

    const albumParentsWithMedia = new Set(
      visible.flatMap((message) => {
        const content = messageContent(message);
        const association = content.messageContextInfo?.messageAssociation || content.associatedChildMessage?.message?.messageContextInfo?.messageAssociation;
        return association?.associationType === 1 && association.parentMessageKey?.id ? [association.parentMessageKey.id] : [];
      }),
    );

    return {
      visibleMessages: visible.filter((message) => message.messageType !== "albumMessage" || !albumParentsWithMedia.has(message.key.id)).map((message) => {
        const editedContent = edits.get(message.key.id);
        return editedContent ? normalizeMessageForDisplay({ ...message, message: editedContent, status: "EDITED" }) : message;
      }),
      reactionsByTarget: new Map([...reactions].map(([targetId, bySender]) => [targetId, [...bySender.values()]])),
    };
  }, [allMessages]);

  // Group messages by date
  const groupedMessages = useMemo(() => {
    // Sort messages by timestamp first
    const sortedMessages = [...visibleMessages].sort((a, b) => {
      const aTime = getMessageTimestamp(a).getTime();
      const bTime = getMessageTimestamp(b).getTime();
      return aTime - bTime;
    });

    const grouped: { date: string; messages: Message[] }[] = [];
    let currentDate = "";
    let currentGroup: Message[] = [];

    sortedMessages.forEach((message) => {
      const messageDate = getMessageTimestamp(message);
      const dateString = messageDate.toDateString();

      if (dateString !== currentDate) {
        if (currentGroup.length > 0) {
          grouped.push({
            date: formatDateSeparator(new Date(currentDate), t, locale),
            messages: currentGroup,
          });
        }
        currentDate = dateString;
        currentGroup = [message];
      } else {
        currentGroup.push(message);
      }
    });

    if (currentGroup.length > 0) {
      grouped.push({
        date: formatDateSeparator(new Date(currentDate), t, locale),
        messages: currentGroup,
      });
    }

    return grouped;
  }, [visibleMessages, t, locale]);

  const timelineGroups = useMemo(() => {
    type Item = { date: Date; message: Message; entry?: never } | { date: Date; entry: ConversationEntry; message?: never };
    const items: Item[] = groupedMessages.flatMap((group) => group.messages.map((message) => ({ date: getMessageTimestamp(message), message })));
    const firstMessage = items[0]?.date.getTime();
    const entries = new Map((timeline.data?.pages || []).flatMap((page) => page.records).map((entry) => [entry.id, entry]));
    if (timelineScope) for (const entry of entries.values()) {
      const date = new Date(entry.createdAt);
      if (hasOlder && firstMessage !== undefined && date.getTime() < firstMessage) continue;
      items.push({ date, entry });
    }
    items.sort((a, b) => a.date.getTime() - b.date.getTime());
    const groups: { day: string; date: string; items: Item[] }[] = [];
    for (const item of items) {
      const day = item.date.toDateString();
      if (groups[groups.length - 1]?.day !== day) groups.push({ day, date: formatDateSeparator(item.date, t, locale), items: [] });
      groups[groups.length - 1].items.push(item);
    }
    return groups;
  }, [groupedMessages, timeline.data, timelineScope, hasOlder, t, locale]);

  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || !messages) return;
    if (restoreScrollRef.current) {
      const { height, top, expectedPages } = restoreScrollRef.current;
      if (olderPages.length < expectedPages) return;
      container.scrollTop = top + container.scrollHeight - height;
      restoreScrollRef.current = null;
    } else if (!initialScrollDoneRef.current || nearBottomRef.current) {
      scrollToBottom();
      initialScrollDoneRef.current = true;
    }
    if (container.scrollHeight <= container.clientHeight + 100 && hasOlder && !loadingOlder) loadOlder();
  }, [allMessages, messages, scrollToBottom, hasOlder, loadingOlder, loadOlder, olderPages.length, timeline.data]);

  useEffect(() => {
    if (contactTyping && nearBottomRef.current) scrollToBottom();
  }, [contactTyping, scrollToBottom]);

  // Clear selected media and real-time messages when switching chats
  useEffect(() => {
    setSelectedMedia(null);
    setMessageText("");
    setReplyTo(null);
    setForwardSource(null);
    setRemovedIds(new Set());
    setRealtimeMessages([]); // Clear real-time messages when switching chats
    setDeliveryStatuses({});
    setOlderPages([]);
    loadingOlderRef.current = false;
    restoreScrollRef.current = null;
    initialScrollDoneRef.current = false;
    nearBottomRef.current = true;
    if (textareaRef.current) {
      textareaRef.current.value = "";
      handleTextareaChange();
    }
  }, [remoteJid]);

  const copyMessage = async (message: Message) => {
    const text = copyableMessageText(message);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const input = document.createElement("textarea");
      input.value = text;
      input.style.position = "fixed";
      input.style.opacity = "0";
      document.body.appendChild(input);
      input.select();
      const copied = document.execCommand("copy");
      input.remove();
      if (!copied) {
        toast.error("Não foi possível copiar a mensagem");
        return;
      }
    }
    toast.success("Mensagem copiada");
  };

  const deleteForEveryone = async (message: Message) => {
    if (!instance?.name || !instance?.token || !remoteJid || deletingId || !message.key.fromMe || instance.integration !== "WHATSAPP-BAILEYS") return;
    if (!window.confirm("Excluir esta mensagem para todos?")) return;
    try {
      setDeletingId(message.key.id);
      await api.delete(`/chat/deleteMessageForEveryone/${instance.name}`, {
        data: { id: message.key.id, fromMe: true, remoteJid, ...(message.key.participant && { participant: message.key.participant }) },
        headers: { apikey: instance.token },
      });
      setRemovedIds((current) => new Set(current).add(message.key.id));
      await queryClient.invalidateQueries({ queryKey: ["chats", "findMessages"] });
      toast.success("Mensagem excluída para todos");
    } catch (error) {
      console.error("Error deleting message:", error);
      toast.error("Não foi possível excluir a mensagem para todos");
    } finally {
      setDeletingId("");
    }
  };

  const sendReaction = async (message: Message, emoji: string) => {
    if (!attendanceReady) { toast.error("Abra a conversa antes de iniciar o atendimento"); return; }
    if (!instance?.name || !instance?.token || reactingId) return;
    const currentReaction = reactionsByTarget.get(message.key.id)?.find((reaction) => reaction.sender === "Você")?.text;
    const reaction = emoji === currentReaction ? "" : emoji;
    try {
      setReactingId(message.key.id);
      const response = await api.post<Message>(
        `/message/sendReaction/${instance.name}`,
        { key: { id: message.key.id, remoteJid: message.key.remoteJid, fromMe: message.key.fromMe, ...(message.key.participant && { participant: message.key.participant }) }, reaction },
        { headers: { apikey: instance.token } },
      );
      if (response.data?.key?.id && response.data.message?.reactionMessage) {
        setRealtimeMessages((current) => [...current.filter((item) => item.key.id !== response.data.key.id), response.data]);
      }
      await queryClient.invalidateQueries({ queryKey: ["chats", "findMessages"] });
    } catch (error) {
      console.error("Error sending reaction:", error);
      toast.error("Não foi possível enviar a reação");
    } finally {
      setReactingId("");
    }
  };

  const sendForward = async () => {
    if (!attendanceReady) { toast.error("Abra a conversa antes de iniciar o atendimento"); return; }
    if (!forwardSource || !instance?.name || !instance?.token || forwarding || sendLockRef.current) return;
    const number = (forwardSelectedJid || forwardSearch).replace(/\D/g, "");
    if (!/^\d{8,15}$/.test(number)) return;
    sendLockRef.current = true;
    const clientRequestId = requestIdFor("forward", `${forwardSource.key.id}:${number}`);
    try {
      setForwarding(true);
      await api.post(
        `/chat/forwardMessage/${instance.name}`,
        {
          id: forwardSource.key.id,
          remoteJid: forwardSource.key.remoteJid,
          number,
          clientRequestId,
        },
        { headers: { apikey: instance.token } },
      );
      setForwardSource(null);
      clearRequestId(clientRequestId);
      await queryClient.invalidateQueries({ queryKey: ["chats", "findChats"] });
      toast.success("Mensagem encaminhada");
    } catch (error) {
      console.error("Error forwarding message:", error);
      toast.error("Não foi possível encaminhar a mensagem");
    } finally {
      setForwarding(false);
      sendLockRef.current = false;
    }
  };

  const messageActions = (message: Message) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label="Ações da mensagem">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={message.key.fromMe ? "end" : "start"}>
        <DropdownMenuItem
          onClick={() => {
            setReplyTo(message);
            textareaRef.current?.focus();
          }}>
          <Reply className="mr-2 h-4 w-4" /> Responder
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={instance?.integration !== "WHATSAPP-BAILEYS"}
          onClick={() => {
            setForwardSearch("");
            setForwardSelectedJid("");
            setForwardSource(message);
          }}>
          <Forward className="mr-2 h-4 w-4" /> Encaminhar
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!copyableMessageText(message)} onClick={() => copyMessage(message)}>
          <Copy className="mr-2 h-4 w-4" /> Copiar
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!message.key.fromMe || instance?.integration !== "WHATSAPP-BAILEYS" || !!deletingId} className="text-destructive" onClick={() => deleteForEveryone(message)}>
          <Trash2 className="mr-2 h-4 w-4" /> Excluir para todos
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const getGroupSenderIdentity = (message: Message) => {
    const participant = message.key.participant;
    const senderKey = participant || message.pushName || "";
    const normalizeJid = (jid: string) => jid.replace(/:\d+(?=@)/, "");
    const participantCandidates = [participant, message.key.participantAlt, ...(message.key.fromMe && instance?.ownerJid ? [instance.ownerJid] : [])]
      .filter((jid): jid is string => Boolean(jid))
      .map(normalizeJid);
    const groupSenderPhone = participantCandidates
      .map((jid) => groupParticipantIdentity.phones.get(jid) || groupParticipantIdentity.phones.get(jid.split("@")[0]))
      .find(Boolean);
    const senderContacts = [...participantCandidates, ...(groupSenderPhone ? [`${groupSenderPhone}@s.whatsapp.net`] : [])]
      .map((jid) => contactsByCanonicalJid.get(jid));
    const customSenderName = senderContacts.map((contact) => usefulSenderName(contact?.customName)).find(Boolean) || participantCandidates
      .map((jid) => groupParticipantIdentity.customNames.get(jid)).find(Boolean);
    const contactSenderName = senderContacts.map((contact) => usefulSenderName(contact?.pushName)).find(Boolean);
    const groupSenderName = participantCandidates
      .map((jid) => groupParticipantIdentity.names.get(jid) || groupParticipantIdentity.names.get(jid.split("@")[0]))
      .find(Boolean);
    const messageSenderName = message.key.fromMe && message.pushName === "Você" ? undefined : usefulSenderName(message.pushName);
    const username = message.key.participantUsername?.trim();
    const senderName = customSenderName || messageSenderName || contactSenderName || groupSenderName || (message.key.fromMe ? usefulSenderName(instance?.profileName) : undefined);
    const senderPhone = groupSenderPhone || participantCandidates.find((jid) => jid.endsWith("@s.whatsapp.net"))?.split("@")[0];
    const senderJid = senderPhone ? `${senderPhone}@s.whatsapp.net` : participantCandidates[0];
    const displayName = senderName ? `${customSenderName ? "" : "~ "}${senderName}` : username ? `@${username.replace(/^@/, "")}` : message.key.fromMe ? "Você" : "Nome indisponível";

    return { senderKey, senderName, senderPhone, senderJid, displayName, username };
  };

  const renderBubbleRight = (message: Message) => {
    const { senderName, senderPhone, senderJid, displayName, username } = getGroupSenderIdentity(message);
    return (
      <div key={message.key.id} data-message-id={message.key.id} className="mb-4 flex justify-end">
        <div className="chat-message-row flex min-w-0 max-w-[85%] items-start gap-1">
          <ChatEmojiPicker
            label="Reagir à mensagem"
            onSelect={(emoji) => sendReaction(message, emoji)}
            onClear={reactionsByTarget.get(message.key.id)?.some((reaction) => reaction.sender === "Você") ? () => sendReaction(message, "") : undefined}
            disabled={!!reactingId || !["WHATSAPP-BAILEYS", "WHATSAPP-BUSINESS"].includes(instance?.integration || "")}
          />
          {messageActions(message)}
          <div className="min-w-0">
            {message.managerSenderName && <div className="mb-1 px-1 text-right text-xs font-semibold text-primary">{message.managerSenderName}:</div>}
            <div className="chat-bubble chat-bubble--outgoing rounded-lg px-3 py-2 text-sm">
              {isGroupChat && (
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-xs">
                  <span className="min-w-0 break-words font-semibold">{displayName}</span>
                  {senderPhone && <span className="whitespace-nowrap chat-bubble-secondary">+{senderPhone}</span>}
                  {username && senderName && <span className="w-full chat-bubble-secondary">@{username.replace(/^@/, "")}</span>}
                </div>
              )}
              <QuotedContent message={message} onJump={jumpToQuotedMessage} />
              <DeferredMessageContent message={withoutManagerSignature(message)} instanceName={instance?.name} token={instance?.token} />
            </div>
            <ReactionBadges reactions={reactionsByTarget.get(message.key.id)} />
            <span className="mt-0.5 block px-1 text-right text-[11px] text-muted-foreground">
              {formatMessageTime(getMessageTimestamp(message), locale)}
              {deliveryLabel(message.status) && ` · ${deliveryLabel(message.status)}`}
              {message.status === "EDITED" && " · editada"}
            </span>
          </div>
          {isGroupChat && <GroupSenderAvatar jid={senderJid} name={senderName || ""} />}
        </div>
      </div>
    );
  };

  const renderBubbleLeft = (message: Message) => {
    const isGroup = !!remoteJid?.endsWith("@g.us");
    const { senderKey, senderName, senderPhone, senderJid, displayName, username } = getGroupSenderIdentity(message);

    return (
      <div key={message.key.id} data-message-id={message.key.id} className="mb-4 flex justify-start">
        <div className="chat-message-row flex min-w-0 max-w-[85%] items-start gap-1">
          {isGroup && <GroupSenderAvatar jid={senderJid} name={senderName || ""} />}
          <div className="min-w-0">
            <div className="chat-bubble rounded-lg px-3 py-2 text-sm">
              {isGroup && (
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-xs">
                  <span className="min-w-0 break-words font-semibold" style={{ color: getSenderColor(senderKey) }}>{displayName}</span>
                  {senderPhone && <span className="whitespace-nowrap chat-bubble-secondary">+{senderPhone}</span>}
                  {username && senderName && <span className="w-full chat-bubble-secondary">@{username.replace(/^@/, "")}</span>}
                </div>
              )}
              <QuotedContent message={message} onJump={jumpToQuotedMessage} />
              <DeferredMessageContent message={message} instanceName={instance?.name} token={instance?.token} />
            </div>
            <ReactionBadges reactions={reactionsByTarget.get(message.key.id)} />
            <span className="mt-0.5 block px-1 text-[11px] text-muted-foreground">
              {formatMessageTime(getMessageTimestamp(message), locale)}
              {message.status === "EDITED" && " · editada"}
            </span>
          </div>
          {messageActions(message)}
          <ChatEmojiPicker
            label="Reagir à mensagem"
            onSelect={(emoji) => sendReaction(message, emoji)}
            onClear={reactionsByTarget.get(message.key.id)?.some((reaction) => reaction.sender === "Você") ? () => sendReaction(message, "") : undefined}
            disabled={!!reactingId || !["WHATSAPP-BAILEYS", "WHATSAPP-BUSINESS"].includes(instance?.integration || "")}
          />
        </div>
      </div>
    );
  };

  const headerName = headerNameOverride || chat?.pushName || chat?.remoteJid?.split("@")[0] || remoteJid?.split("@")[0];
  const headerSub = chat?.remoteJid?.split("@")[0];
  const forwardQuery = forwardSearch
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const forwardDigits = forwardSearch.replace(/\D/g, "");
  const forwardContacts = contacts.filter(
    (contact) =>
      contact.remoteJid.endsWith("@s.whatsapp.net") &&
      (!forwardQuery ||
        (contact.pushName || "")
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .includes(forwardQuery) ||
        (forwardDigits.length > 0 && contact.remoteJid.includes(forwardDigits))),
  );
  const selectedForwardNumber = (forwardSelectedJid || forwardSearch).replace(/\D/g, "");

  return (
    <ChatImageGallery key={remoteJid} messages={groupedMessages.flatMap((group) => group.messages)}>
      <div
        className="chat-message-panel relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-muted/10"
        onDragEnter={(event) => {
          if (event.dataTransfer.types.includes("Files")) {
            event.preventDefault();
            setDraggingFile(true);
          }
        }}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes("Files")) {
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDraggingFile(false);
        }}
        onDrop={(event) => {
          if (!event.dataTransfer.files.length) return;
          event.preventDefault();
          setDraggingFile(false);
          if (event.dataTransfer.files.length > 1) toast.info("Anexe um arquivo por vez.");
          selectDroppedFile(event.dataTransfer.files[0]);
        }}>
        {draggingFile && (
          <div className="pointer-events-none absolute inset-2 z-50 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-background/90 text-primary shadow-lg">
            <div className="flex flex-col items-center gap-2 text-center">
              <Upload className="h-8 w-8" />
              <span className="font-medium">Solte a mídia ou arquivo para anexar</span>
              <span className="text-sm text-muted-foreground">Tamanho máximo: 25 MB</span>
            </div>
          </div>
        )}
        <div className="chat-contact-header shrink-0 border-b bg-background/95 p-2 backdrop-blur-sm sm:p-3">
          <div className="flex min-w-0 items-center gap-2">
            {onBack && <Button type="button" variant="ghost" size="icon" className="chat-back-button h-10 w-10 shrink-0" onClick={onBack} aria-label={t("chat.back")}><ArrowLeft className="h-5 w-5" /></Button>}
            <Avatar className="h-10 w-10 shrink-0">
              <ProfileAvatarImage jid={remoteJid} alt={headerName || "Foto do contato"} />
              <AvatarFallback className="bg-muted text-muted-foreground">
                <User className="h-5 w-5" />
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <h3 className="truncate font-semibold">{headerName}</h3>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p className="min-w-0 truncate text-xs text-muted-foreground">{headerSub}</p>
                {headerStatus}
              </div>
            </div>
            {headerActions}
          </div>
        </div>
        <div ref={scrollContainerRef} onScroll={handleHistoryScroll} className="chat-history flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-y-auto overflow-x-hidden overscroll-contain px-2 py-3 sm:px-4">
          {loadingOlder && <p className="py-2 text-center text-xs text-muted-foreground">Carregando mensagens anteriores...</p>}
          {hasOlder && !loadingOlder && (
            <button type="button" className="py-2 text-center text-xs text-primary hover:underline" onClick={loadOlder}>
              Carregar mensagens anteriores
            </button>
          )}
          {timeline.hasNextPage && !timeline.isFetchingNextPage && <button type="button" className="py-2 text-center text-xs text-primary hover:underline" onClick={() => void timeline.fetchNextPage()}>Carregar registros anteriores de chamadas e anotações</button>}
          {timeline.isError && <button type="button" className="py-2 text-center text-xs text-muted-foreground" onClick={() => void timeline.refetch()}>Não foi possível carregar chamadas e anotações. Tentar novamente.</button>}
          {timelineGroups.map((group) => (
            <div key={group.day}>
              <DateSeparator date={group.date} />
              {group.items.map((item) => item.entry ? <TimelineEntry key={`${timelineScope}|${instance?.name}|${remoteJid}|${item.entry.id}`} entry={item.entry} locale={locale} scope={timelineScope} instance={instance?.name || ""} jid={remoteJid || ""} /> :
                (item.message.key.fromMe ? renderBubbleRight(item.message) : renderBubbleLeft(item.message)))}
            </div>
          ))}
          {contactTyping && (
            <div className="flex justify-start py-1" role="status" aria-label={`${headerName} está digitando`}>
              <div className="chat-typing-bubble rounded-lg border bg-muted px-3 py-2">
                <span aria-hidden="true" />
                <span aria-hidden="true" />
                <span aria-hidden="true" />
              </div>
            </div>
          )}
          {transferNotes}
          <div ref={lastMessageRef as never} />
        </div>
        <div className="chat-composer shrink-0 border-t bg-background p-2 sm:p-3">
          {!attendanceReady ? attendancePrompt : <div className="rounded-lg border border-border bg-card shadow-sm">
            {replyTo && (
              <div className="flex items-start gap-2 border-b border-border bg-muted/30 px-3 py-2">
                <Reply className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold">Respondendo a {replyTo.key.fromMe ? "você" : replyTo.pushName || headerName}</p>
                  <p className="truncate text-xs text-muted-foreground">{messagePreview(replyTo)}</p>
                </div>
                <Button type="button" size="icon" variant="ghost" className="h-6 w-6" aria-label="Cancelar resposta" onClick={() => setReplyTo(null)}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            )}
            {selectedMedia && (
              <div className="border-b border-border bg-muted/30 px-3 py-2">
                <SelectedMedia selectedMedia={selectedMedia} setSelectedMedia={setSelectedMedia} />
                <div className="mt-3 space-y-1.5" role="status" aria-live="polite">
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>{mediaUploadProgress !== null ? "Enviando arquivo…" : preparedMedia?.file === selectedMedia ? "Pronto para envio" : "Preparando arquivo para envio…"}</span>
                    <span>{mediaUploadProgress ?? mediaPreparationProgress ?? 0}%</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Progresso do arquivo"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={mediaUploadProgress ?? mediaPreparationProgress ?? 0}
                    className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary transition-[width] duration-150" style={{ width: `${mediaUploadProgress ?? mediaPreparationProgress ?? 0}%` }} />
                  </div>
                </div>
              </div>
            )}
            <div className="chat-composer-row flex min-w-0 items-center gap-1 px-2 py-1.5">
              {!recordingActive && <div className="chat-composer-tools flex min-w-0 shrink-0 items-center gap-1 flex-wrap">
              <div className="flex flex-shrink-0 items-center">{instance && <MediaOptions instance={instance} setSelectedMedia={setSelectedMedia} />}</div>
              <PrivateNoteComposer key={`${timelineScope}|${instance?.name}|${remoteJid}`} scope={timelineScope} instance={instance?.name || ""} jid={remoteJid || ""} />
              {!recordingActive && <ChatEmojiPicker label="Inserir emoji" onSelect={insertEmoji} disabled={isSending} />}
              {!recordingActive && instance?.name && (
                <ChatQuickMessages
                  instanceName={instance.name}
                  currentText={messageText}
                  disabled={isSending || Boolean(selectedMedia)}
                  onSelect={(text) => {
                    setMessageText(text);
                    updateTyping(text);
                    requestAnimationFrame(() => {
                      textareaRef.current?.focus();
                      handleTextareaChange();
                    });
                  }}
                />
              )}
              {!recordingActive && instance?.token && remoteJid && (
                <ChatInteractiveComposer
                  key={remoteJid}
                  instanceName={instance.name}
                  token={instance.token}
                  integration={instance.integration}
                  remoteJid={remoteJid}
                  recipientName={instance.profileName}
                />
              )}
              {!recordingActive && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" size="icon" variant="ghost" className="h-9 w-9 flex-shrink-0" aria-label="Formatação de texto" title="Formatação de texto" disabled={isSending}>
                      <Bold className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" side="top">
                    <DropdownMenuItem onClick={() => applyWhatsAppFormatting("bold")}><Bold className="mr-2 h-4 w-4" /> Negrito</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => applyWhatsAppFormatting("italic")}><Italic className="mr-2 h-4 w-4" /> Itálico</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => applyWhatsAppFormatting("strike")}><Strikethrough className="mr-2 h-4 w-4" /> Tachado</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => applyWhatsAppFormatting("monospace")}><Code2 className="mr-2 h-4 w-4" /> Monoespaçado</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => applyWhatsAppFormatting("quote")}><Quote className="mr-2 h-4 w-4" /> Citação</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => applyWhatsAppFormatting("bullet")}><List className="mr-2 h-4 w-4" /> Lista com marcadores</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => applyWhatsAppFormatting("numbered")}><ListOrdered className="mr-2 h-4 w-4" /> Lista numerada</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {!recordingActive && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" size="icon" variant="ghost" className="h-9 w-9 flex-shrink-0" aria-label="Inserir variável do contato" title="Inserir variável do contato" disabled={isSending}>
                      <Braces className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" side="top">
                    {[
                      ["Nome", "{{nome}}"],
                      ["Primeiro nome", "{{primeiro_nome}}"],
                      ["Telefone", "{{telefone}}"],
                      ["Data de nascimento", "{{data_nascimento}}"],
                      ["Aniversário", "{{aniversario}}"],
                      ["Idade", "{{idade}}"],
                      ["Etiquetas", "{{etiquetas}}"],
                    ].map(([label, token]) => (
                      <DropdownMenuItem key={token} onClick={() => insertVariable(token)}>{label} <span className="ml-auto pl-4 font-mono text-xs text-muted-foreground">{token}</span></DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              </div>}
              {!recordingActive && (
                <Textarea
                  placeholder={t("chat.input.placeholder", { defaultValue: "Digite uma mensagem..." })}
                  name="message"
                  id="message"
                  rows={1}
                  ref={textareaRef}
                  value={messageText}
                  onChange={handleInputChange}
                  onListEdit={handleListEdit}
                  onBlur={stopTyping}
                  onKeyDown={handleKeyDown}
                  disabled={isSending}
                  style={{ height: textareaHeight }}
                  className="chat-message-input min-h-9 min-w-0 flex-1 resize-none border-none bg-transparent px-2 py-1.5 text-sm shadow-none focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
                />
              )}
              {!messageText.trim() && !selectedMedia && (
                <ChatVoiceRecorder key={remoteJid} disabled={isSending || !instance?.token || !remoteJid} onActiveChange={setRecordingActive} onSend={sendRecording} />
              )}
              {!recordingActive && (messageText.trim() || selectedMedia) && (
                <Button
                  type="button"
                  size="icon"
                  onClick={sendMessage}
                  disabled={(!messageText.trim() && !selectedMedia) || (selectedMedia !== null && preparedMedia?.file !== selectedMedia) || isSending}
                  className="h-9 w-9 flex-shrink-0 bg-primary text-primary-foreground hover:bg-primary/85 disabled:bg-muted disabled:text-muted-foreground disabled:opacity-50">
                  <Send className="h-4 w-4" />
                  <span className="sr-only">{t("chat.input.send")}</span>
                </Button>
              )}
            </div>
          </div>}
        </div>
      </div>
      <Dialog
        open={attendanceReady && !!forwardSource}
        onOpenChange={(open) => {
          if (!open && !forwarding) setForwardSource(null);
        }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
          <DialogTitle>Encaminhar mensagem</DialogTitle>
          <DialogDescription className="truncate">{forwardSource && messagePreview(forwardSource)}</DialogDescription>
          <Input
            type="search"
            aria-label="Pesquisar destino"
            placeholder="Nome ou número com DDI e DDD"
            value={forwardSearch}
            onChange={(event) => {
              setForwardSearch(event.target.value);
              setForwardSelectedJid("");
            }}
          />
          <div className="max-h-[40dvh] space-y-1 overflow-y-auto">
            {forwardContacts.map((contact) => (
              <button
                key={contact.remoteJid}
                type="button"
                className={`flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-accent ${forwardSelectedJid === contact.remoteJid ? "bg-accent" : ""}`}
                onClick={() => setForwardSelectedJid(contact.remoteJid)}>
                <Avatar className="h-9 w-9 shrink-0">
                  <ProfileAvatarImage jid={contact.remoteJid} alt={contact.pushName || contact.remoteJid} />
                  <AvatarFallback>
                    <User className="h-4 w-4" />
                  </AvatarFallback>
                </Avatar>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{contact.pushName || contact.remoteJid.split("@")[0]}</span>
                  <span className="block text-xs text-muted-foreground">{contact.remoteJid.split("@")[0]}</span>
                </span>
              </button>
            ))}
            {forwardContacts.length === 0 && <p className="py-3 text-center text-sm text-muted-foreground">Nenhum contato encontrado. Você pode digitar um número.</p>}
          </div>
          <Button type="button" disabled={!/^\d{8,15}$/.test(selectedForwardNumber) || forwarding} onClick={sendForward}>
            {forwarding ? "Encaminhando..." : "Encaminhar"}
          </Button>
        </DialogContent>
      </Dialog>
    </ChatImageGallery>
  );
}

export { Messages };
