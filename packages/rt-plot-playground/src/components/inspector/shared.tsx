import { DEFAULT_TOKENS } from "@radical-transparency/rt-plot";
import { useEffect, useState } from "react";
import type { MapSpec } from "@radical-transparency/rt-plot";
import type { Selection } from "../../types/selection.js";

export interface CommitOptions {
  coalesceKey?: string;
}

export interface InspectorPanelProps {
  spec: MapSpec;
  onSelect: (sel: Selection) => void;
  onCommitSpec: (spec: MapSpec, opts?: CommitOptions) => void;
}

export const NODE_TYPE_KEYS = Object.keys(DEFAULT_TOKENS.nodeTypes);
export const COMPASS_LIST = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
export const HEX_EDGES = ["E", "SE", "SW", "W", "NW", "NE"] as const;

export const INDICATOR_PRESETS: Array<{ icon: string; label: string; glyph: string }> = [
  { icon: "i", label: "Info (i)", glyph: "i" },
  { icon: "?", label: "Question (?)", glyph: "?" },
  { icon: "!", label: "Warning (!)", glyph: "!" },
  { icon: "check", label: "Verified (check)", glyph: "✓" },
  { icon: "x", label: "Error (x)", glyph: "×" },
  { icon: "lock", label: "Locked (lock)", glyph: "🔒" },
  { icon: "clock", label: "Pending (clock)", glyph: "◷" },
];

export const EDGE_TYPE_PRESETS = [
  "rel/profile",
  "rel/type",
  "rel/schema:hasPart",
  "rel/alternate",
  "rel/self",
  "rel/canonical",
  "rel/cite-as",
  "rel/describedby",
  "rel/describes",
  "rel/service-desc",
  "rel/service-doc",
  "rel/collection",
  "rel/item",
  "rel/linkset",
  "rel/api-catalog",
  "rel/latest-version",
  "rel/version-history",
  "redirect/303",
  "robots/sitemap",
  "sitemap/loc",
  "rs/ln",
  "prov:wasInformedBy",
  "prov:wasAssociatedWith",
  "prov:used",
];

export function parseCssClassInput(raw: string): string[] {
  return Array.from(new Set(raw.trim().split(/\s+/).filter(Boolean)));
}

export function CommitTextInput({
  id,
  value,
  onCommit,
  placeholder,
  maxLength,
}: {
  id?: string;
  value: string;
  onCommit: (next: string) => void;
  placeholder?: string;
  maxLength?: number;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);

  return (
    <input
      id={id}
      type="text"
      value={draft}
      placeholder={placeholder}
      maxLength={maxLength}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== value) onCommit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur();
        }
      }}
    />
  );
}
