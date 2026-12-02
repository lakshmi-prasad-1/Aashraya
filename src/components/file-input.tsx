"use client";

import { useRef, useState } from "react";
import { MAX_ATTACHMENT_BYTES } from "@/lib/storage/validation";

const MAX_DIMENSION = 1600;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function compressImage(file: File): Promise<File> {
  // Skip tiny images (< 250 KB) or non-images
  if (!file.type.startsWith("image/") || file.size <= 250 * 1024) return file;

  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);

    const outType = file.type === "image/webp" ? "image/webp" : "image/jpeg";
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, outType, 0.82));
    if (!blob || blob.size >= file.size) return file;

    const ext = outType === "image/webp" ? "webp" : "jpg";
    const baseName = file.name.replace(/\.[^.]+$/, "");
    return new File([blob], `${baseName}.${ext}`, { type: outType, lastModified: Date.now() });
  } finally {
    bitmap.close();
  }
}

/**
 * File input that shrinks photos in the browser before form submission and enforces the 5 MB limit.
 * Replaces `input.files` via DataTransfer so standard Server Action forms receive the compressed file.
 */
export function FileField({
  label,
  name,
  required,
  hint = "JPG, PNG, WebP or PDF, max 5 MB. Photos are shrunk automatically.",
}: {
  label: string;
  name: string;
  required?: boolean;
  hint?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onChange() {
    const input = inputRef.current;
    const file = input?.files?.[0];
    setError(null);
    setStatus(null);
    if (!input || !file) return;

    try {
      let finalFile = file;
      if (file.type.startsWith("image/")) {
        finalFile = await compressImage(file);
        if (finalFile !== file) {
          const dt = new DataTransfer();
          dt.items.add(finalFile);
          input.files = dt.files;
        }
      }
      if (finalFile.size > MAX_ATTACHMENT_BYTES) {
        input.value = "";
        setError("File is larger than 5 MB. Choose a smaller file.");
        return;
      }
      setStatus(
        finalFile !== file
          ? `Shrunk ${formatBytes(file.size)} → ${formatBytes(finalFile.size)}`
          : `${finalFile.name} (${formatBytes(finalFile.size)})`,
      );
    } catch {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        input.value = "";
        setError("File is larger than 5 MB. Choose a smaller file.");
      }
    }
  }

  return (
    <label className="block text-sm">
      <span className="mb-2 block font-semibold text-zinc-700">{label}</span>
      <input
        ref={inputRef}
        type="file"
        name={name}
        required={required}
        accept="image/jpeg,image/png,image/webp,application/pdf"
        onChange={onChange}
        className="block w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm shadow-sm shadow-zinc-900/[0.025] file:mr-3 file:min-h-9 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-zinc-700 hover:file:bg-zinc-200"
      />
      {error ? <span role="alert" className="mt-2 block text-xs font-medium text-red-700">{error}</span> : null}
      {!error && status ? <span role="status" className="mt-2 block text-xs font-medium text-green-700">{status}</span> : null}
      {!error && !status && hint ? <span className="mt-2 block text-xs leading-relaxed text-zinc-500">{hint}</span> : null}
    </label>
  );
}
