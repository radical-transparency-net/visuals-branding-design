import { rtLinkmapDiagram } from "@radical-transparency/rt-plot/mermaid";
import mermaid from "mermaid";
import { useEffect, useId, useState } from "react";

interface MermaidPreviewProps {
  mermaidText: string;
}

let mermaidReadyPromise: Promise<void> | null = null;

async function ensureMermaidReady(): Promise<void> {
  if (!mermaidReadyPromise) {
    mermaidReadyPromise = (async () => {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "loose",
      });
      await mermaid.registerExternalDiagrams([rtLinkmapDiagram]);
    })();
  }
  return mermaidReadyPromise;
}

export function MermaidPreview({ mermaidText }: MermaidPreviewProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [svgHtml, setSvgHtml] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        await ensureMermaidReady();
        const renderId = `rt_mermaid_${uid}_${Date.now()}`;
        const { svg } = await mermaid.render(renderId, mermaidText);
        if (!cancelled) {
          setSvgHtml(svg);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [mermaidText, uid]);

  return (
    <div className="mermaid-preview-wrap">
      <div className="mermaid-card">
        {error ? (
          <div className="parse-banner" role="alert">
            Mermaid render error: {error}
          </div>
        ) : (
          <div dangerouslySetInnerHTML={{ __html: svgHtml }} />
        )}
      </div>
    </div>
  );
}
