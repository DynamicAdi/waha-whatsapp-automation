"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bold,
  Code2,
  Italic,
  Link2,
  List,
  ListOrdered,
  RemoveFormatting,
  Underline,
} from "lucide-react";

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  onFocus?: () => void;
  placeholder?: string;
  availableTokens?: string[];
}

interface FormatState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  unorderedList: boolean;
  orderedList: boolean;
}

const DEFAULT_FORMAT_STATE: FormatState = {
  bold: false,
  italic: false,
  underline: false,
  unorderedList: false,
  orderedList: false,
};

export default function RichTextEditor({
  value,
  onChange,
  onFocus,
  placeholder = "Write your email content...",
  availableTokens = ["name", "email"],
}: RichTextEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [sourceMode, setSourceMode] = useState(false);
  const [formats, setFormats] = useState<FormatState>(DEFAULT_FORMAT_STATE);

  const syncFormatState = useCallback(() => {
    const el = editorRef.current;
    if (!el || sourceMode || typeof document === "undefined") {
      return;
    }
    const selection = document.getSelection();
    const isInsideEditor =
      selection &&
      selection.anchorNode &&
      (el === selection.anchorNode || el.contains(selection.anchorNode));

    if (!isInsideEditor && document.activeElement !== el) {
      return;
    }

    try {
      setFormats({
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        underline: document.queryCommandState("underline"),
        unorderedList: document.queryCommandState("insertUnorderedList"),
        orderedList: document.queryCommandState("insertOrderedList"),
      });
    } catch {
      // Ignore unsupported browser command checks
    }
  }, [sourceMode]);

  // Sync external value changes without breaking cursor position
  useEffect(() => {
    const el = editorRef.current;
    if (!el || sourceMode) return;
    if (el.innerHTML !== value) {
      el.innerHTML = value;
    }
  }, [value, sourceMode]);

  // Track cursor/selection changes so toolbar highlights update immediately
  useEffect(() => {
    const handleSelectionChange = () => {
      syncFormatState();
    };
    document.addEventListener("selectionchange", handleSelectionChange);
    return () => {
      document.removeEventListener("selectionchange", handleSelectionChange);
    };
  }, [syncFormatState]);

  function exec(command: string, commandValue?: string) {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand(command, false, commandValue);
    onChange(el.innerHTML);
    syncFormatState();
  }

  function handleInsertLink() {
    const url = window.prompt("Enter URL (https://...)", "https://");
    if (!url) return;
    exec("createLink", url);
  }

  function handleInsertVariable(token: string) {
    const snippet = `{{${token}}}`;
    if (sourceMode) {
      onChange(`${value}${snippet}`);
      return;
    }
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand("insertText", false, snippet);
    onChange(el.innerHTML);
    syncFormatState();
  }

  function toolbarBtnClass(active: boolean) {
    return `rounded-md p-1.5 transition disabled:opacity-40 ${
      active
        ? "bg-[#0dbd7f] text-neutral-950 font-bold"
        : "text-neutral-600 hover:bg-neutral-200 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-[#242424] dark:hover:text-[#0dbd7f]"
    }`;
  }

  return (
    <div
      onFocus={onFocus}
      className="overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-[#2e2e2e] dark:bg-[#181818]"
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 bg-neutral-50 px-2.5 py-1.5 dark:border-[#262626] dark:bg-[#111111]">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={sourceMode}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec("bold")}
            title="Bold"
            aria-pressed={formats.bold}
            className={toolbarBtnClass(formats.bold)}
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={sourceMode}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec("italic")}
            title="Italic"
            aria-pressed={formats.italic}
            className={toolbarBtnClass(formats.italic)}
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={sourceMode}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec("underline")}
            title="Underline"
            aria-pressed={formats.underline}
            className={toolbarBtnClass(formats.underline)}
          >
            <Underline className="h-3.5 w-3.5" />
          </button>

          <span className="mx-1 h-4 w-px bg-neutral-300 dark:bg-[#2e2e2e]" />

          <button
            type="button"
            disabled={sourceMode}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec("insertUnorderedList")}
            title="Bullet List"
            aria-pressed={formats.unorderedList}
            className={toolbarBtnClass(formats.unorderedList)}
          >
            <List className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={sourceMode}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec("insertOrderedList")}
            title="Numbered List"
            aria-pressed={formats.orderedList}
            className={toolbarBtnClass(formats.orderedList)}
          >
            <ListOrdered className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={sourceMode}
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleInsertLink}
            title="Insert Link"
            className={toolbarBtnClass(false)}
          >
            <Link2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={sourceMode}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              exec("removeFormat");
              setFormats(DEFAULT_FORMAT_STATE);
            }}
            title="Clear Formatting"
            className={toolbarBtnClass(false)}
          >
            <RemoveFormatting className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setSourceMode((prev) => !prev);
            setFormats(DEFAULT_FORMAT_STATE);
          }}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
            sourceMode
              ? "bg-[#0dbd7f] text-neutral-950"
              : "bg-neutral-200/70 text-neutral-700 hover:bg-neutral-200 dark:bg-[#222222] dark:text-neutral-300"
          }`}
        >
          <Code2 className="h-3 w-3" />
          {sourceMode ? "Visual" : "HTML"}
        </button>
      </div>

      {/* Variable Bar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-neutral-100 bg-neutral-50/50 px-3 py-1.5 dark:border-[#242424] dark:bg-[#141414]">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
          Variables:
        </span>
        {availableTokens.map((tok) => (
          <button
            key={tok}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleInsertVariable(tok)}
            className="rounded border border-neutral-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-neutral-700 hover:border-[#0dbd7f] hover:text-[#0dbd7f] dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-300"
          >
            {`{{${tok}}}`}
          </button>
        ))}
      </div>

      {/* Editor Surface */}
      {sourceMode ? (
        <textarea
          rows={6}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full bg-white p-3 font-mono text-xs text-neutral-900 focus:outline-none dark:bg-[#181818] dark:text-neutral-100"
        />
      ) : (
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={(e) => {
            onChange(e.currentTarget.innerHTML);
            syncFormatState();
          }}
          onKeyUp={syncFormatState}
          onMouseUp={syncFormatState}
          onFocus={() => {
            onFocus?.();
            syncFormatState();
          }}
          data-placeholder={placeholder}
          className="min-h-36 max-h-72 overflow-y-auto p-3 text-sm leading-relaxed text-neutral-900 focus:outline-none dark:text-neutral-100 [&_a]:text-[#0dbd7f] [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5"
        />
      )}
    </div>
  );
}
