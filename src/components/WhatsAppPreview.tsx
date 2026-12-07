"use client";

import React from "react";

function renderInlineMarkdown(line: string, lineIdx: number): React.ReactNode[] {
  const tokenRegex =
    /(```[^`]+```|\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g;
  const parts = line.split(tokenRegex);

  return parts.map((part, idx) => {
    const key = `${lineIdx}-${idx}`;
    if (part.startsWith("```") && part.endsWith("```") && part.length > 6) {
      return (
        <code
          key={key}
          className="rounded bg-neutral-200 px-1 py-0.5 font-mono text-[11px] text-neutral-900 dark:bg-[#262626] dark:text-[#0dbd7f]"
        >
          {part.slice(3, -3)}
        </code>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <strong key={key} className="font-bold text-neutral-900 dark:text-white">
          {part.slice(1, -1)}
        </strong>
      );
    }
    if (part.startsWith("_") && part.endsWith("_") && part.length > 2) {
      return (
        <em key={key} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith("~") && part.endsWith("~") && part.length > 2) {
      return (
        <del key={key} className="line-through opacity-75">
          {part.slice(1, -1)}
        </del>
      );
    }
    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

export default function WhatsAppPreview({ text }: { text: string }) {
  if (!text.trim()) {
    return <span className="text-neutral-400">—</span>;
  }

  const lines = text.split(/\r?\n/);

  return (
    <div className="space-y-1 text-xs leading-relaxed text-neutral-700 dark:text-neutral-300">
      {lines.map((line, i) => {
        if (line.startsWith("> ")) {
          return (
            <blockquote
              key={i}
              className="border-l-2 border-[#0dbd7f] pl-2.5 text-neutral-500 dark:text-neutral-400"
            >
              {renderInlineMarkdown(line.slice(2), i)}
            </blockquote>
          );
        }
        if (line.trim() === "") {
          return <div key={i} className="h-2" />;
        }
        return <p key={i}>{renderInlineMarkdown(line, i)}</p>;
      })}
    </div>
  );
}
