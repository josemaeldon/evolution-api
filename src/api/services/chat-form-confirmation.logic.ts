export const DEFAULT_CHAT_FORM_CONFIRMATION_MESSAGE = 'Respostas enviadas. Obrigado!';

export function parseChatFormConfirmationMessage(value: unknown): string | null {
  if (value === undefined) return DEFAULT_CHAT_FORM_CONFIRMATION_MESSAGE;
  if (typeof value !== 'string') return null;
  const message = value.trim();
  return message && message.length <= 500 ? message : null;
}
