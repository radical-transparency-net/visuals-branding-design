import { DEFAULT_ICONS } from "./generated/icons.js";

export { DEFAULT_ICONS };

export function extendIcons(
  overrides?: Record<string, string> | null,
  base: Record<string, string> = DEFAULT_ICONS,
): Record<string, string> {
  const merged: Record<string, string> = { ...base };
  if (overrides) {
    for (const [k, v] of Object.entries(overrides)) {
      merged[k] = String(v);
    }
  }
  return merged;
}
