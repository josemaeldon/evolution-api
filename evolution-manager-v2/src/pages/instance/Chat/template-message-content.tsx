import { WhatsAppFormattedText } from "./whatsapp-formatted-text";
import type { getTemplateMessage } from "./template-message";

export function TemplateMessageContent({ template }: { template: NonNullable<ReturnType<typeof getTemplateMessage>> }) {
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
