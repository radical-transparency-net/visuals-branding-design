import { useEffect, useRef } from "react";

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prevFocus?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-modal-title"
      >
        <div className="modal-header">
          <h2 id="shortcuts-modal-title">Keyboard Shortcuts &amp; Canvas Controls</h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="btn"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
          >
            Close
          </button>
        </div>

        <div className="shortcut-grid">
          <div className="shortcut-group">
            <h3>Canvas Tools</h3>
            <div className="shortcut-row"><span>Select / Drag</span><span className="kbd">V</span></div>
            <div className="shortcut-row"><span>Add Station</span><span className="kbd">N</span></div>
            <div className="shortcut-row"><span>Add Edge</span><span className="kbd">E</span></div>
            <div className="shortcut-row"><span>Add @Anchor</span><span className="kbd">A</span></div>
            <div className="shortcut-row"><span>Draw Zone</span><span className="kbd">Z</span></div>
            <div className="shortcut-row"><span>Focus Preview</span><span className="kbd">F</span></div>
            <div className="shortcut-row"><span>Clear Selection / Focus</span><span className="kbd">Esc</span></div>
            <div className="shortcut-row"><span>Delete Selected</span><span className="kbd">Del / Backspace</span></div>
          </div>

          <div className="shortcut-group">
            <h3>Editing &amp; Workspace</h3>
            <div className="shortcut-row"><span>Undo / Redo</span><span className="kbd">Ctrl+Z / Ctrl+Y</span></div>
            <div className="shortcut-row"><span>Toggle Code Pane</span><span className="kbd">Ctrl+B</span></div>
            <div className="shortcut-row"><span>Toggle Inspector</span><span className="kbd">Ctrl+I</span></div>
            <div className="shortcut-row"><span>Zoom In / Out / Fit</span><span className="kbd">+ / - / 0</span></div>
            <div className="shortcut-row"><span>Nudge Station / Anchor / Zone</span><span className="kbd">Arrow Keys</span></div>
            <div className="shortcut-row"><span>Edit Label Inline</span><span className="kbd">Double-click / F2</span></div>
            <div className="shortcut-row"><span>Zone Label Offset / At</span><span className="kbd">Arrows (Shift ±8px)</span></div>
            <div className="shortcut-row"><span>Zone Label Edge / Side</span><span className="kbd">[ ] / S</span></div>
            <div className="shortcut-row"><span>Toggle This Help</span><span className="kbd">?</span></div>
          </div>
        </div>
      </div>
    </div>
  );
}
