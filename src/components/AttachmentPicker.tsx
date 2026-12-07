"use client";

import { useRef } from "react";
import {
  FileText,
  Image as ImageIcon,
  Link2,
  Paperclip,
  Trash2,
  Upload,
} from "lucide-react";

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB

export interface AttachmentValue {
  enabled: boolean;
  source: "UPLOAD" | "URL";
  mediaType: "IMAGE" | "FILE";
  url: string;
  data: string; // Data URL or base64
  mimeType: string;
  filename: string;
  sizeBytes: number;
}

export const EMPTY_ATTACHMENT: AttachmentValue = {
  enabled: false,
  source: "UPLOAD",
  mediaType: "IMAGE",
  url: "",
  data: "",
  mimeType: "",
  filename: "",
  sizeBytes: 0,
};

interface AttachmentPickerProps {
  value: AttachmentValue;
  onChange: (next: AttachmentValue) => void;
  onError?: (msg: string) => void;
  label?: string;
  hint?: string;
}

function formatBytes(bytes: number): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function AttachmentPicker({
  value,
  onChange,
  onError,
  label = "Attach Media or File (Upload or URL)",
  hint = "Supports local files up to 5 MB (Images, PDF, DOCX, CSV, ZIP) or a public URL.",
}: AttachmentPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  function handleFileChange(file: File) {
    if (file.size > MAX_ATTACHMENT_BYTES) {
      onError?.("Attachment exceeds the 5 MB upload limit.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result) {
        onError?.("Failed to read selected file.");
        return;
      }
      const isImage = file.type.startsWith("image/");
      onChange({
        ...value,
        enabled: true,
        source: "UPLOAD",
        mediaType: isImage ? "IMAGE" : "FILE",
        url: "",
        data: result,
        mimeType: file.type || "application/octet-stream",
        filename: file.name,
        sizeBytes: file.size,
      });
    };
    reader.onerror = () => {
      onError?.("Unable to read attachment file.");
    };
    reader.readAsDataURL(file);
  }

  const isPreviewableImage =
    value.source === "UPLOAD"
      ? value.data.startsWith("data:image/")
      : value.mediaType === "IMAGE" && /^https?:\/\//i.test(value.url);

  return (
    <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 dark:border-[#262626] dark:bg-[#111111]">
      <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-bold text-neutral-800 dark:text-white">
        <span className="flex items-center gap-2">
          <Paperclip className="h-4 w-4 text-[#0dbd7f]" />
          {label}
        </span>
        <input
          type="checkbox"
          checked={value.enabled}
          onChange={(e) => onChange({ ...value, enabled: e.target.checked })}
          className="h-4 w-4 rounded border-neutral-300 accent-[#0dbd7f]"
        />
      </label>

      {value.enabled && (
        <div className="mt-3 space-y-3">
          {/* Source & Kind Switchers */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex rounded-lg border border-neutral-200 bg-white p-0.5 dark:border-[#2e2e2e] dark:bg-[#181818]">
              <button
                type="button"
                onClick={() => onChange({ ...value, source: "UPLOAD" })}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                  value.source === "UPLOAD"
                    ? "bg-[#0dbd7f] text-neutral-950"
                    : "text-neutral-600 dark:text-neutral-300"
                }`}
              >
                <Upload className="h-3 w-3" />
                Upload File
              </button>
              <button
                type="button"
                onClick={() => onChange({ ...value, source: "URL" })}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                  value.source === "URL"
                    ? "bg-[#0dbd7f] text-neutral-950"
                    : "text-neutral-600 dark:text-neutral-300"
                }`}
              >
                <Link2 className="h-3 w-3" />
                Public URL
              </button>
            </div>

            <div className="flex rounded-lg border border-neutral-200 bg-white p-0.5 dark:border-[#2e2e2e] dark:bg-[#181818]">
              <button
                type="button"
                onClick={() => onChange({ ...value, mediaType: "IMAGE" })}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                  value.mediaType === "IMAGE"
                    ? "bg-[#0dbd7f] text-neutral-950"
                    : "text-neutral-600 dark:text-neutral-300"
                }`}
              >
                <ImageIcon className="h-3 w-3" />
                Image
              </button>
              <button
                type="button"
                onClick={() => onChange({ ...value, mediaType: "FILE" })}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                  value.mediaType === "FILE"
                    ? "bg-[#0dbd7f] text-neutral-950"
                    : "text-neutral-600 dark:text-neutral-300"
                }`}
              >
                <FileText className="h-3 w-3" />
                Document
              </button>
            </div>
          </div>

          {value.source === "UPLOAD" ? (
            <div>
              {value.data ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-[#0dbd7f]/35 bg-white p-2.5 dark:bg-[#181818]">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {isPreviewableImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={value.data}
                        alt={value.filename || "Attachment preview"}
                        className="h-10 w-10 shrink-0 rounded-lg border border-neutral-200 object-cover dark:border-[#2e2e2e]"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0dbd7f]/15 text-[#0dbd7f]">
                        <FileText className="h-5 w-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-neutral-900 dark:text-white">
                        {value.filename}
                      </p>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        {value.mediaType} · {formatBytes(value.sizeBytes)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => inputRef.current?.click()}
                      className="rounded-lg border border-neutral-200 px-2 py-1 text-[11px] font-semibold text-neutral-700 hover:border-[#0dbd7f] dark:border-[#2e2e2e] dark:text-neutral-300"
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          ...value,
                          data: "",
                          filename: "",
                          mimeType: "",
                          sizeBytes: 0,
                        })
                      }
                      className="rounded-lg p-1 text-rose-500 hover:bg-rose-500/10"
                      title="Remove file"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-300 bg-white px-3 py-3 text-xs font-semibold text-neutral-700 transition hover:border-[#0dbd7f] hover:text-[#0dbd7f] dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-300"
                >
                  <Upload className="h-4 w-4 text-[#0dbd7f]" />
                  Choose Image, PDF, or Document from Device (max 5 MB)
                </button>
              )}
              <input
                ref={inputRef}
                type="file"
                accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFileChange(f);
                  e.target.value = "";
                }}
              />
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-12">
              <input
                type="url"
                value={value.url}
                onChange={(e) => {
                  const nextUrl = e.target.value;
                  const clean = nextUrl.split("?")[0]?.toLowerCase() || "";
                  const inferredType = /\.(png|jpe?g|webp|gif)$/i.test(clean)
                    ? "IMAGE"
                    : /\.(pdf|docx?|xlsx?|csv|txt|zip)$/i.test(clean)
                      ? "FILE"
                      : value.mediaType;
                  onChange({
                    ...value,
                    url: nextUrl,
                    mediaType: inferredType,
                  });
                }}
                placeholder="https://yourdomain.com/promo.jpg or brochure.pdf"
                className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100 sm:col-span-8"
              />
              <input
                type="text"
                value={value.filename}
                onChange={(e) =>
                  onChange({ ...value, filename: e.target.value })
                }
                placeholder="Filename (optional)"
                className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100 sm:col-span-4"
              />
            </div>
          )}

          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            {hint}
          </p>
        </div>
      )}
    </div>
  );
}
