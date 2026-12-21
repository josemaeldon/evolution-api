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
        const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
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
