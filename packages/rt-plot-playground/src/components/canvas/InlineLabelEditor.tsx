import type React from "react";
import type { InlineEditState } from "./types.js";

interface InlineLabelEditorProps {
  inlineEdit: NonNullable<InlineEditState>;
  inlinePos: { left: number; top: number };
  inlineBoxRef: React.RefObject<HTMLDivElement | null>;
  inlineTextRef: React.RefObject<HTMLTextAreaElement | null>;
  inlineBadgeRef: React.RefObject<HTMLInputElement | null>;
  setInlineEdit: React.Dispatch<React.SetStateAction<InlineEditState>>;
  commitInlineEdit: (state: InlineEditState) => void;
}

export function InlineLabelEditor(props: InlineLabelEditorProps) {
  const { inlineEdit, inlinePos, inlineBoxRef, inlineTextRef, inlineBadgeRef, setInlineEdit, commitInlineEdit } = props;

  return (
    <div
      ref={inlineBoxRef}
      className="inline-label-editor"
      role="dialog"
      aria-label="Inline label editor"
      style={{ left: inlinePos.left, top: inlinePos.top }}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          setInlineEdit(null);
        }
      }}
      onBlur={(e) => {
        const nextFocus = e.relatedTarget as Node | null;
        if (nextFocus && inlineBoxRef.current?.contains(nextFocus)) return;
        commitInlineEdit(inlineEdit);
      }}
    >
      {inlineEdit.kind === "zone" && inlineEdit.hasBadgeField ? (
        <div className="inline-split-row">
          <input
            ref={inlineBadgeRef}
            type="text"
            aria-label="Zone split pill badge"
            placeholder="Badge"
            value={inlineEdit.badge}
            style={{ width: 78 }}
            onChange={(e) => setInlineEdit({ ...inlineEdit, badge: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitInlineEdit(inlineEdit);
              }
            }}
          />
          <textarea
            ref={inlineTextRef}
            aria-label="Zone label text"
            placeholder="Zone text"
            rows={1}
            value={inlineEdit.text}
            onChange={(e) => setInlineEdit({ ...inlineEdit, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                commitInlineEdit(inlineEdit);
              }
            }}
          />
        </div>
      ) : (
        <textarea
          ref={inlineTextRef}
          aria-label="Label text"
          placeholder="Label text (empty hides)"
          rows={inlineEdit.text.includes("\n") ? 2 : 1}
          value={inlineEdit.text}
          onChange={(e) => setInlineEdit({ ...inlineEdit, text: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              commitInlineEdit(inlineEdit);
            }
          }}
        />
      )}
      <div className="inline-editor-hint">
        <span>Enter: apply · Shift+Enter: newline · Esc: cancel</span>
      </div>
    </div>
  );
}
