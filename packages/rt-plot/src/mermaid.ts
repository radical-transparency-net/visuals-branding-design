import { parseMapYaml } from "./model.js";
import { renderMapSvg, sanitizeSvgId } from "./renderSvg.js";
import type { MapSpec, RenderOptions, ThemeMode } from "./types.js";

export interface MermaidDiagramPluginOptions {
  renderOptions?: Omit<RenderOptions, "theme" | "svgId">;
}

export interface ParsedMermaidDiagram {
  spec: MapSpec;
  theme: ThemeMode;
}

export function extractRtLinkmapSource(text: string): { yamlText: string; theme: ThemeMode } {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let startIdx = 0;
  let theme: ThemeMode = "light";

  while (startIdx < lines.length && lines[startIdx]!.trim() === "") {
    startIdx++;
  }
  if (startIdx < lines.length && /^\s*rt-linkmap\b/i.test(lines[startIdx]!)) {
    const header = lines[startIdx]!.toLowerCase();
    if (header.includes("dark")) theme = "dark";
    startIdx++;
  }
  const yamlText = lines.slice(startIdx).join("\n");
  return { yamlText, theme };
}

export function createRtLinkmapMermaidPlugin(options: MermaidDiagramPluginOptions = {}) {
  const bySource = new Map<string, ParsedMermaidDiagram>();
  let lastSourceKey: string | null = null;

  function parseSource(text: string): ParsedMermaidDiagram {
    const { yamlText, theme } = extractRtLinkmapSource(text);
    const spec = parseMapYaml(yamlText, options.renderOptions?.tokens);
    const parsed = { spec, theme };
    bySource.set(text, parsed);
    lastSourceKey = text;
    return parsed;
  }

  const db = {
    clear() {
      bySource.clear();
      lastSourceKey = null;
    },
    setDiagram(data: ParsedMermaidDiagram, sourceKey = "__default__") {
      bySource.set(sourceKey, data);
      lastSourceKey = sourceKey;
    },
    getDiagram(sourceKey?: string): ParsedMermaidDiagram | null {
      if (sourceKey !== undefined && bySource.has(sourceKey)) {
        return bySource.get(sourceKey)!;
      }
      if (lastSourceKey !== null && bySource.has(lastSourceKey)) {
        return bySource.get(lastSourceKey)!;
      }
      return null;
    },
  };

  const parser = {
    parse(text: string) {
      parseSource(text);
    },
  };

  const renderer = {
    draw(text: string, id: string, _version: string, diagObj?: { db?: unknown }) {
      const targetDb = (diagObj?.db as typeof db | undefined) ?? db;
      let parsed: ParsedMermaidDiagram | null = null;
      if (text && text.trim().length > 0) {
        parsed = bySource.get(text) ?? parseSource(text);
      } else if (typeof targetDb.getDiagram === "function") {
        parsed = targetDb.getDiagram(text);
      }
      if (!parsed) return;

      const svgId = sanitizeSvgId(`${id}-svg`);
      const svg = renderMapSvg(parsed.spec, {
        ...options.renderOptions,
        theme: parsed.theme,
        svgId,
      });

      if (typeof document !== "undefined") {
        const container = document.getElementById(id) ?? document.querySelector(`[id="${id}"]`);
        if (container) {
          container.innerHTML = svg;
          const svgEl = container.querySelector("svg");
          if (svgEl) {
            svgEl.style.maxWidth = "100%";
            svgEl.style.height = "auto";
          }
        }
      }
    },
  };

  return {
    id: "rt-linkmap",
    detector: (text: string) => /^\s*rt-linkmap\b/i.test(text),
    loader: async () => ({
      id: "rt-linkmap",
      diagram: {
        db,
        parser,
        renderer,
      },
    }),
  };
}

export const rtLinkmapDiagram = createRtLinkmapMermaidPlugin();
