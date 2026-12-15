import type { ThemeMode } from "@radical-transparency/rt-plot";

export function yamlToMermaid(yamlText: string, theme: ThemeMode): string {
  const header = theme === "dark" ? "rt-linkmap dark" : "rt-linkmap";
  return `${header}\n${yamlText.trimEnd()}\n`;
}

export function yamlToMermaidFence(yamlText: string, theme: ThemeMode): string {
  return `\`\`\`mermaid\n${yamlToMermaid(yamlText, theme)}\`\`\`\n`;
}

export function mermaidToYaml(mermaidText: string): { yamlText: string; theme: ThemeMode | null } {
  const lines = mermaidText.replace(/\r\n/g, "\n").split("\n");
  let idx = 0;
  while (idx < lines.length && lines[idx]!.trim() === "") {
    idx++;
  }
  let theme: ThemeMode | null = null;
  if (idx < lines.length && /^\s*rt-linkmap\b/i.test(lines[idx]!)) {
    const header = lines[idx]!.toLowerCase();
    theme = header.includes("dark") ? "dark" : "light";
    idx++;
  }
  const yamlText = lines.slice(idx).join("\n");
  return { yamlText, theme };
}
