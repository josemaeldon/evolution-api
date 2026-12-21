import type { ReactNode } from "react";

const WHATSAPP_FORMAT_MARKERS = ["```", "**", "~~", "*", "_", "~", "`"];

const renderWhatsAppInline = (text: string, keyPrefix = "text"): ReactNode[] => {
  const parts: ReactNode[] = [];
  let plainStart = 0;
  let index = 0;
  let partIndex = 0;

  while (index < text.length) {
    const marker = WHATSAPP_FORMAT_MARKERS.find((candidate) => text.startsWith(candidate, index));
    if (!marker || (index > 0 && text[index - 1] === "\\")) {
      index += 1;
      continue;
    }

    const closeIndex = text.indexOf(marker, index + marker.length);
    if (closeIndex <= index + marker.length) {
      index += marker.length;
      continue;
    }
    const content = text.slice(index + marker.length, closeIndex);
    if (!content.trim()) {
      index = closeIndex + marker.length;
      continue;
    }

    if (index > plainStart) parts.push(text.slice(plainStart, index));
    const children = marker === "```" || marker === "`" ? [content] : renderWhatsAppInline(content, `${keyPrefix}-${partIndex}`);
    const key = `${keyPrefix}-${partIndex++}`;
    if (marker === "*" || marker === "**") parts.push(<strong key={key}>{children}</strong>);
    else if (marker === "_") parts.push(<em key={key}>{children}</em>);
    else if (marker === "~" || marker === "~~") parts.push(<del key={key}>{children}</del>);
    else parts.push(<code key={key} className="rounded bg-black/10 px-1 py-0.5 font-mono text-[0.92em]">{children}</code>);

    index = closeIndex + marker.length;
    plainStart = index;
  }

  if (plainStart < text.length) parts.push(text.slice(plainStart));
  return parts;
};

export const WhatsAppFormattedText = ({ text, className = "" }: { text: string; className?: string }) => {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
        quoteLines.push(lines[index].replace(/^\s*>\s?/, ""));
        index += 1;
      }
      blocks.push(<blockquote key={`quote-${index}`} className="border-l-2 border-current pl-3">{quoteLines.map((quoteLine, lineIndex) => <div key={lineIndex}>{renderWhatsAppInline(quoteLine, `quote-${index}-${lineIndex}`)}</div>)}</blockquote>);
      continue;
    }

    const bulletMatch = line.match(/^\s*[-*]\s+(.+)$/);
    if (bulletMatch) {
      const items: string[] = [];
      while (index < lines.length) {
        const match = lines[index].match(/^\s*[-*]\s+(.+)$/);
        if (!match) break;
        items.push(match[1]);
        index += 1;
      }
      blocks.push(<ul key={`list-${index}`} className="list-disc space-y-0.5 pl-5">{items.map((item, itemIndex) => <li key={itemIndex}>{renderWhatsAppInline(item, `list-${index}-${itemIndex}`)}</li>)}</ul>);
      continue;
    }

    const orderedMatch = line.match(/^\s*(\d+)[.)]\s+(.+)$/);
    if (orderedMatch) {
      const items: string[] = [];
      const start = Number(orderedMatch[1]);
      while (index < lines.length) {
        const match = lines[index].match(/^\s*\d+[.)]\s+(.+)$/);
        if (!match) break;
        items.push(match[1]);
        index += 1;
      }
      blocks.push(<ol key={`ordered-${index}`} start={start} className="list-decimal space-y-0.5 pl-5">{items.map((item, itemIndex) => <li key={itemIndex}>{renderWhatsAppInline(item, `ordered-${index}-${itemIndex}`)}</li>)}</ol>);
      continue;
    }

    blocks.push(line ? <div key={`line-${index}`}>{renderWhatsAppInline(line, `line-${index}`)}</div> : <div key={`line-${index}`} className="h-3" />);
    index += 1;
  }

  return <div className={`whitespace-pre-wrap break-words ${className}`}>{blocks}</div>;
};
