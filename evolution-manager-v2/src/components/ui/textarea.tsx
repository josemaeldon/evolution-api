import * as React from "react";

import { cn } from "@/lib/utils";
import { continueTextList, continueListAfterLineBreak, type TextEdit } from "@/pages/instance/Chat/whatsapp-formatting";

const TEXTAREA_CLASSES =
  "border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:bg-input/30 flex field-sizing-content min-h-16 w-full rounded-md border bg-transparent px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";

type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  /** Opt in only for editable, human-readable message/note content. */
  onListEdit?: (value: string) => void;
};

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, onKeyDown, onChange, onListEdit, ...props }, ref) => {
    const plainEnter = React.useRef(false);
    const applyListEdit = (textarea: HTMLTextAreaElement, edit: TextEdit) => {
      onListEdit?.(edit.next);
      requestAnimationFrame(() => {
        if (document.activeElement === textarea && textarea.value === edit.next) {
          textarea.setSelectionRange(edit.selectionStart, edit.selectionEnd);
        }
      });
    };
    return <textarea ref={ref} data-slot="textarea" className={cn(TEXTAREA_CLASSES, className)} {...props}
      onKeyDown={event => {
        const textarea = event.currentTarget;
        const composing = event.nativeEvent.isComposing || event.keyCode === 229;
        plainEnter.current = event.key === "Enter" && (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || composing);
        if (onListEdit && event.key === "Enter" && !plainEnter.current && !event.defaultPrevented &&
            !textarea.readOnly && !textarea.disabled) {
          const edit = continueTextList(textarea.value, textarea.selectionStart, textarea.selectionEnd);
          if (edit) {
            // Handle list Enter before any parent handler that sends messages.
            event.preventDefault();
            if (textarea.maxLength < 0 || edit.next.length <= textarea.maxLength) applyListEdit(textarea, edit);
            return;
          }
        }
        onKeyDown?.(event);
      }}
      onChange={event => {
        const textarea = event.currentTarget;
        const native = event.nativeEvent as InputEvent;
        const skip = plainEnter.current;
        plainEnter.current = false;
        if (onListEdit && !skip && !native.isComposing &&
            (native.inputType === "insertLineBreak" || native.inputType === "insertParagraph")) {
          const edit = continueListAfterLineBreak(textarea.value, textarea.selectionStart);
          if (edit && (textarea.maxLength < 0 || edit.next.length <= textarea.maxLength)) {
            applyListEdit(textarea, edit);
            return;
          }
        }
        onChange?.(event);
      }} />;
  },
);
Textarea.displayName = "Textarea";

export { Textarea };
