import React, { useEffect, useRef } from "react";
import { EditorState, Compartment, type Extension } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLineGutter,
  highlightSpecialChars,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
  highlightActiveLine
} from "@codemirror/view";
import {
  defaultKeymap,
  indentWithTab
} from "@codemirror/commands";
import {
  foldGutter,
  indentOnInput,
  syntaxHighlighting,
  defaultHighlightStyle,
  bracketMatching,
  foldKeymap
} from "@codemirror/language";
import {
  closeBrackets,
  autocompletion,
  closeBracketsKeymap,
  completionKeymap
} from "@codemirror/autocomplete";
import {
  search,
  searchKeymap,
  highlightSelectionMatches
} from "@codemirror/search";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { oneDark } from "@codemirror/theme-one-dark";
import { yCollab, yUndoManagerKeymap } from "y-codemirror.next";
import type { YjsDocumentHandle } from "../hooks/useYjsFile";

export interface CursorStats {
  line: number;
  column: number;
  selectionLength: number;
}

interface CollaborativeEditorProps {
  docHandle: YjsDocumentHandle | null;
  language: string;
  readOnly: boolean;
  onCursorChange?: (stats: CursorStats) => void;
}

function getLanguageExtension(language: string): Extension {
  switch (language.toLowerCase()) {
    case "javascript":
      return javascript({ jsx: true });
    case "typescript":
      return javascript({ typescript: true, jsx: true });
    case "python":
      return python();
    case "html":
      return html();
    case "css":
      return css();
    case "json":
      return json();
    default:
      return javascript({ typescript: true });
  }
}

const ccxDarkEditorTheme = EditorView.theme(
  {
    "&": {
      height: "100%",
      fontSize: "13.5px",
      fontFamily: "'DM Mono', 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
      backgroundColor: "#0c101a"
    },
    ".cm-scroller": {
      overflow: "auto",
      lineHeight: "1.65",
      fontFamily: "inherit"
    },
    ".cm-gutters": {
      backgroundColor: "#0a0d16",
      color: "#525e78",
      borderRight: "1px solid rgba(255, 255, 255, 0.06)",
      paddingRight: "4px"
    },
    ".cm-activeLineGutter": {
      backgroundColor: "rgba(124, 92, 255, 0.12)",
      color: "#b8c3dc"
    },
    ".cm-activeLine": {
      backgroundColor: "rgba(124, 92, 255, 0.06)"
    },
    ".cm-cursor, .cm-dropCursor": {
      borderLeftColor: "#a78bfa",
      borderLeftWidth: "2px"
    },
    ".cm-ySelectionInfo": {
      position: "absolute",
      top: "-1.35em",
      left: "-1px",
      fontSize: "10.5px",
      fontFamily: "'DM Sans', sans-serif",
      fontWeight: "600",
      lineHeight: "1.2",
      padding: "2px 6px",
      borderRadius: "4px 4px 4px 0",
      color: "#0b0e14",
      whiteSpace: "nowrap",
      pointerEvents: "none",
      zIndex: "20",
      opacity: "1",
      boxShadow: "0 2px 8px rgba(0, 0, 0, 0.35)"
    },
    ".cm-ySelectionCaret": {
      position: "relative",
      borderLeft: "2px solid currentColor",
      borderRight: "none",
      marginLeft: "-1px",
      marginRight: "-1px",
      pointerEvents: "none"
    },
    ".cm-panels": {
      backgroundColor: "#111625",
      color: "#f4f6fb",
      borderBottom: "1px solid rgba(255, 255, 255, 0.08)"
    },
    ".cm-searchMatch": {
      backgroundColor: "rgba(251, 191, 36, 0.25)",
      outline: "1px solid rgba(251, 191, 36, 0.5)"
    },
    ".cm-searchMatch.cm-searchMatch-selected": {
      backgroundColor: "rgba(124, 92, 255, 0.45)"
    }
  },
  { dark: true }
);

export const CollaborativeEditor: React.FC<CollaborativeEditorProps> = ({
  docHandle,
  language,
  readOnly,
  onCursorChange
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const languageCompartmentRef = useRef<Compartment>(new Compartment());
  const readOnlyCompartmentRef = useRef<Compartment>(new Compartment());
  const onCursorChangeRef = useRef(onCursorChange);

  useEffect(() => {
    onCursorChangeRef.current = onCursorChange;
  }, [onCursorChange]);

  // Mount CodeMirror 6 bound directly to Yjs Y.Text + Awareness whenever docHandle changes (file switch)
  useEffect(() => {
    if (!containerRef.current || !docHandle) return;

    const languageCompartment = languageCompartmentRef.current;
    const readOnlyCompartment = readOnlyCompartmentRef.current;

    const cursorListener = EditorView.updateListener.of((update) => {
      if (update.selectionSet || update.docChanged) {
        const sel = update.state.selection.main;
        const line = update.state.doc.lineAt(sel.head);
        onCursorChangeRef.current?.({
          line: line.number,
          column: sel.head - line.from + 1,
          selectionLength: Math.abs(sel.to - sel.from)
        });
      }
    });

    const state = EditorState.create({
      doc: docHandle.yText.toString(),
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        foldGutter(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        bracketMatching(),
        closeBrackets(),
        autocompletion(),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        search({ top: true }),
        keymap.of([
          ...yUndoManagerKeymap,
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...foldKeymap,
          ...completionKeymap,
          indentWithTab
        ]),
        oneDark,
        ccxDarkEditorTheme,
        languageCompartment.of(getLanguageExtension(language)),
        readOnlyCompartment.of([
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly)
        ]),
        yCollab(docHandle.yText, docHandle.awareness, {
          undoManager: docHandle.undoManager
        }),
        cursorListener
      ]
    });

    const view = new EditorView({
      state,
      parent: containerRef.current
    });

    viewRef.current = view;
    onCursorChangeRef.current?.({ line: 1, column: 1, selectionLength: 0 });

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [docHandle]);

  // Dynamically switch language highlighting without destroying Y.Doc or editor contents
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: languageCompartmentRef.current.reconfigure(getLanguageExtension(language))
    });
  }, [language]);

  // Dynamically toggle read-only mode if the user's RBAC role changes live
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompartmentRef.current.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly)
      ])
    });
  }, [readOnly]);

  return (
    <div
      ref={containerRef}
      className="cm-collab-host"
      data-testid="collaborative-editor"
      aria-label="Collaborative code editor"
    />
  );
};
