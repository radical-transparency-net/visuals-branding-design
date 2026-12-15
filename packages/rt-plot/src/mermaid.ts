import { parseMapYaml } from "./model.js";
import { renderMapSvg } from "./renderSvg.js";
import type { MapSpec, RenderOptions, ThemeMode } from "./types.js";

export interface MermaidDiagramPluginOptions {
  renderOptions?: Omit<RenderOptions, "theme">;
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
  let latest: ParsedMermaidDiagram | null = null;

  const db = {
    clear() {
      latest = null;
    },
    setDiagram(data: ParsedMermaidDiagram) {
      latest = data;
    },
    getDiagram(): ParsedMermaidDiagram | null {
      return latest;
    },
  };

  const parser = {
    parse(text: string) {
      const { yamlText, theme } = extractRtLinkmapSource(text);
      const spec = parseMapYaml(yamlText, options.renderOptions?.tokens);
      db.setDiagram({ spec, theme });
    },
  };

  const renderer = {
    draw(_text: string, id: string, _version: string, diagObj?: { db?: unknown }) {
      const targetDb = (diagObj?.db as typeof db | undefined) ?? db;
      const parsed = typeof targetDb.getDiagram === "function" ? targetDb.getDiagram() : db.getDiagram();
      if (!parsed) return;
      const svg = renderMapSvg(parsed.spec, {
        ...options.renderOptions,
        theme: parsed.theme,
      });
      if (typeof document !== "undefined") {
        const container = document.getElementById(id) ?? document.querySelector(`[id="${id}"]`);
        if (container) {
          container.innerHTML = svg;
          const svgEl = container.querySelector("svg");
          if (svgEl) {
            svgEl.setAttribute("id", id);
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
