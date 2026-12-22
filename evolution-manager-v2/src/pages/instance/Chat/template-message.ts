type RecordValue = Record<string, unknown>;

type TemplateButton = { label: string; url?: string };
type TemplateContent = { title: string; body: string; footer: string; buttons: TemplateButton[] };

const record = (value: unknown): RecordValue | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : null;

const text = (value: unknown): string => typeof value === "string" && value.trim() ? value : "";

const wrappers = [
  "associatedChildMessage", "ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2",
  "viewOnceMessageV2Extension", "documentWithCaptionMessage", "deviceSentMessage",
  "editedMessage", "groupStatusMessage", "groupStatusMessageV2",
];

const safeUrl = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
};

// Read only user-visible hydrated fields. Never return IDs, context or sharing tokens.
export function getTemplateMessage(value: unknown, messageType?: string): TemplateContent | null {
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { value = null; }
  }
  let content = record(value);
  for (let depth = 0; content && depth < 10; depth++) {
    const nested = wrappers.map(key => record(record(content?.[key])?.message)).find(Boolean);
    if (!nested) break;
    content = nested;
  }

  const hasTemplate = !!content && Object.prototype.hasOwnProperty.call(content, "templateMessage");
  if (!hasTemplate && messageType !== "templateMessage") return null;

  const template = hasTemplate ? record(content?.templateMessage) : content;
  const hydrated = record(template?.hydratedTemplate) || record(template?.hydratedFourRowTemplate) || template;
  const buttons: TemplateButton[] = [];
  if (Array.isArray(hydrated?.hydratedButtons)) {
    for (const value of hydrated.hydratedButtons) {
      const button = record(value);
      const urlButton = record(button?.urlButton);
      const action = urlButton || record(button?.quickReplyButton) || record(button?.callButton);
      const label = text(action?.displayText);
      if (!label) continue;
      const url = safeUrl(urlButton?.url);
      buttons.push(url ? { label, url } : { label });
    }
  }

  return {
    title: text(hydrated?.hydratedTitleText),
    body: text(hydrated?.hydratedContentText),
    footer: text(hydrated?.hydratedFooterText),
    buttons,
  };
}

export function templateMessageText(value: unknown, messageType?: string): string {
  const template = getTemplateMessage(value, messageType);
  return template ? [template.title, template.body, template.footer].filter(Boolean).join("\n\n") : "";
}
