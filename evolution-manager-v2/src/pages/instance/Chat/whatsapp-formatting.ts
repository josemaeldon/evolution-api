export type TextFormat = "bold" | "italic" | "strike" | "monospace" | "inlineCode" | "quote" | "bullet" | "numbered";

export function formatTextSelection(value: string, inputStart: number, inputEnd: number, format: TextFormat) {
    let start = inputStart;
    let end = inputEnd;
    const originalStart = start;
    const hadSelection = end > start;
    const selected = value.slice(start, end);
    let next: string;
    let selectionStart: number;
    let selectionEnd: number;

    const wrappers = {
      bold: ["*", "*"],
      italic: ["_", "_"],
      strike: ["~", "~"],
      monospace: ["```", "```"],
      inlineCode: ["`", "`"],
    } as const;

    if (format in wrappers) {
      const [before, after] = wrappers[format as keyof typeof wrappers];
      const replacement = `${before}${selected}${after}`;
      next = `${value.slice(0, start)}${replacement}${value.slice(end)}`;
      selectionStart = start + before.length;
      selectionEnd = selectionStart + selected.length;
    } else {
      const listMarkers = { quote: "> ", bullet: "- ", numbered: "1. " } as const;
      const marker = listMarkers[format as keyof typeof listMarkers];
      if (start === end) {
        const lineStart = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
        const lineEndIndex = value.indexOf("\n", start);
        end = lineEndIndex < 0 ? value.length : lineEndIndex;
        start = lineStart;
      }
      const lines = value.slice(start, end).split("\n");
      const replacement = lines.map((line, lineIndex) => `${format === "numbered" ? `${lineIndex + 1}. ` : marker}${line}`).join("\n");
      next = `${value.slice(0, start)}${replacement}${value.slice(end)}`;
      if (hadSelection) {
        selectionStart = start + marker.length;
        selectionEnd = start + replacement.length;
      } else {
        selectionStart = start + marker.length + (originalStart - start);
        selectionEnd = selectionStart;
      }
    }

    return { next, selectionStart, selectionEnd };
}

export type TextEdit = { next: string; selectionStart: number; selectionEnd: number };

/** Continue a WhatsApp-style list without sending the message. */
export function continueTextList(value: string, start: number, end: number): TextEdit | null {
  const lineStart = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
  const newline = value.indexOf("\n", start);
  const lineEnd = newline === -1 ? value.length : newline;
  const line = value.slice(lineStart, lineEnd);
  const match = line.match(/^([ \t]*)([-*]|\d+[.)])([ \t]+)/);
  if (!match || start < lineStart + match[0].length) return null;

  const [, indent, marker, spacing] = match;
  const itemText = line.slice(match[0].length);
  if (!itemText.trim() && start === end) {
    // A second Enter on the empty next item ends the list, keeping the text
    // on either side and leaving the caret ready for a normal paragraph.
    return { next: value.slice(0, lineStart) + value.slice(lineEnd), selectionStart: lineStart, selectionEnd: lineStart };
  }

  const numbered = /^\d/.test(marker);
  const previousNumber = numbered ? Number(marker.slice(0, -1)) : 0;
  if (numbered && !Number.isSafeInteger(previousNumber + 1)) return null;
  const delimiter = marker.slice(-1);
  const nextMarker = numbered ? `${previousNumber + 1}${delimiter}` : marker;
  const insertion = `\n${indent}${nextMarker}${spacing}`;
  const cursor = start + insertion.length;
  let tail = value.slice(end);
  if (numbered) {
    // If inserting inside an existing sequential list, advance only the
    // contiguous items at the same nesting level and leave other text alone.
    const lines = tail.split("\n");
    let expected = previousNumber + 1;
    for (let index = 1; index < lines.length; index++) {
      const nextItem = lines[index].match(/^([ \t]*)(\d+)([.)])([ \t]+)/);
      if (!nextItem || nextItem[1] !== indent || nextItem[3] !== delimiter ||
          Number(nextItem[2]) !== expected || !Number.isSafeInteger(expected + 1)) break;
      lines[index] = `${indent}${expected + 1}${delimiter}${nextItem[4]}${lines[index].slice(nextItem[0].length)}`;
      expected++;
    }
    tail = lines.join("\n");
  }
  return { next: value.slice(0, start) + insertion + tail, selectionStart: cursor, selectionEnd: cursor };
}

/** Mobile keyboards sometimes insert a line break without a keydown event. */
export function continueListAfterLineBreak(value: string, caret: number): TextEdit | null {
  if (caret < 1 || value[caret - 1] !== "\n") return null;
  const before = value.slice(0, caret - 1) + value.slice(caret);
  return continueTextList(before, caret - 1, caret - 1);
}
