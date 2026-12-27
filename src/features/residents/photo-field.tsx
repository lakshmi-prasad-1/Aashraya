"use client";

import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/avatar";
import { PHOTO_MAX_BYTES, PHOTO_SIDE, PHOTO_TYPES } from "@/lib/photos/photo-url";

/** Cuts the middle square out of a photo and shrinks it, so a large phone photo uploads in a moment even on slow internet. */
async function toSquare(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    const out = Math.min(side, PHOTO_SIDE * 2);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = out;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, out, out);
    ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, out, out);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    return blob ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : file;
  } finally {
    bitmap.close();
  }
}

/** Choose or take a photo, with a round preview. On a phone the picker also offers the camera. */
export function PhotoField({ name = "", currentSrc = null, optional }: { name?: string; currentSrc?: string | null; optional?: boolean }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const url = useRef<string | null>(null);
  useEffect(() => () => { if (url.current) URL.revokeObjectURL(url.current); }, []);

  async function choose(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
    setPreview(null);
    setProblem(null);
    if (!file) return;
    const refuse = (message: string) => { input.value = ""; setProblem(message); };
    if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return refuse("Use a JPG, PNG or WebP photo.");
    let photo: File;
    try { photo = await toSquare(file); } catch { return refuse("That photo could not be read. Try another one."); }
    if (input.files?.[0] !== file) return;   // another photo was chosen meanwhile
    if (photo.size > PHOTO_MAX_BYTES) return refuse("The photo must be 4 MB or smaller.");
    const transfer = new DataTransfer();
    transfer.items.add(photo);
    input.files = transfer.files;
    url.current = URL.createObjectURL(photo);
    setPreview(url.current);
  }

  return (
    <label className="flex items-center gap-4 text-sm">
      <Avatar name={name} src={preview ?? currentSrc} className="h-20 w-20 text-xl" />
      <span className="min-w-0 flex-1">
        <span className="mb-2 block font-medium text-zinc-700">Photo {optional ? <span className="text-xs font-normal text-zinc-500">(optional)</span> : null}</span>
        <input type="file" name="photo" accept={PHOTO_TYPES.join(",")} onChange={choose}
          className="block w-full max-w-md rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm file:mr-3 file:min-h-10 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-zinc-700" />
        {problem ? <span role="alert" className="mt-2 block font-medium text-red-700">{problem}</span> : null}
      </span>
    </label>
  );
}
