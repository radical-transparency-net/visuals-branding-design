import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { yaml as yamlLang } from "@codemirror/lang-yaml";
import { defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { Compartment, EditorState } from "@codemirror/state";
import { oneDark } from "@codemirror/theme-one-dark";
import { EditorView, highlightActiveLine, keymap, lineNumbers } from "@codemirror/view";
import type { ThemeMode } from "@radical-transparency/rt-plot";
import { useEffect, useRef } from "react";
import type { CodeTab } from "../types/selection.js";

interface CodePaneProps {
  activeTab: CodeTab;
  onChangeTab: (tab: CodeTab) => void;
  value: string;
  onChange: (nextText: string) => void;
  theme: ThemeMode;
  parseError: string | null;
}

const lightEditorTheme = EditorView.theme({
  "&": {
    backgroundColor: "#ffffff",
    color: "#0b1c30",
    height: "100%",
  },
  ".cm-gutters": {
    backgroundColor: "#f8f9ff",
    color: "#6b788a",
    borderRight: "1px solid #d3e4fe",
  },
  ".cm-activeLine": {
    backgroundColor: "#eff4ff",
  },
});

export function CodePane(props: CodePaneProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompRef = useRef(new Compartment());
  const onChangeRef = useRef(props.onChange);
  const suppressRef = useRef(false);

  onChangeRef.current = props.onChange;

  useEffect(() => {
    if (!hostRef.current) return;
    const themeExt = props.theme === "dark" ? oneDark : lightEditorTheme;
    const state = EditorState.create({
      doc: props.value,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        history(),
        yamlLang(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        themeCompRef.current.of(themeExt),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !suppressRef.current) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });
    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompRef.current.reconfigure(props.theme === "dark" ? oneDark : lightEditorTheme),
    });
  }, [props.theme]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== props.value) {
      suppressRef.current = true;
      view.dispatch({
        changes: { from: 0, to: current.length, insert: props.value },
      });
      suppressRef.current = false;
    }
  }, [props.value]);

  return (
    <section className="pane-left" aria-label="Source code editor">
      <div className="pane-header">
        <span className="pane-title">Specification Source</span>
        <div className="segmented" role="tablist">
          <button
            role="tab"
            aria-selected={props.activeTab === "yaml"}
            className={props.activeTab === "yaml" ? "active" : ""}
            onClick={() => props.onChangeTab("yaml")}
          >
            YAML
          </button>
          <button
            role="tab"
            aria-selected={props.activeTab === "mermaid"}
            className={props.activeTab === "mermaid" ? "active" : ""}
            onClick={() => props.onChangeTab("mermaid")}
          >
            Mermaid
          </button>
        </div>
      </div>

      <div className="editor-wrap" ref={hostRef} />

      {props.parseError && (
        <div className="parse-banner" role="alert">
          {props.parseError}
        </div>
      )}
    </section>
  );
}
