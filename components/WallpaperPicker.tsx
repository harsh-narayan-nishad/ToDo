"use client";
import { useEffect, useRef, useState } from "react";
import { Ban, Check, ImagePlus } from "lucide-react";
import { cn } from "@/lib/utils";
import { WALLPAPERS, WALLPAPER_EVENT, loadWallpaper, removeWallpaperPhoto, saveWallpaper, setWallpaperPhoto, type WallpaperId } from "@/lib/wallpaper";

/**
 * The page wallpaper picker: Palk's chat backgrounds (Doodles, Grid, Plain) or your own photo, kept on this device.
 * Each tile shows its own wallpaper; "Your photo" opens the photo picker (and, once set, can be changed or removed).
 * Shown in the More menu.
 */
export function WallpaperPicker({ className }: { className?: string }) {
  const [id, setId] = useState<WallpaperId>("doodles");
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const sync = () => { const w = loadWallpaper(); setId(w.id); setImage(w.image); };
    sync();
    window.addEventListener(WALLPAPER_EVENT, sync);
    return () => window.removeEventListener(WALLPAPER_EVENT, sync);
  }, []);
  function pick(next: WallpaperId) {
    setError(null);
    if (next === "custom" && !image) { file.current?.click(); return; }
    setId(next);
    saveWallpaper(next);
  }
  async function upload(f: File | undefined) {
    if (!f) return;
    setBusy(true);
    setError(null);
    try { setImage(await setWallpaperPhoto(f)); setId("custom"); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not use this photo."); }
    finally { setBusy(false); if (file.current) file.current.value = ""; }
  }
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div role="radiogroup" aria-label="Wallpaper" className="grid w-full grid-cols-5 gap-2 sm:max-w-md">
        {WALLPAPERS.map((w) => {
          const on = id === w.id;
          const photo = w.id === "custom" && image;
          return (
            <button key={w.id} type="button" role="radio" aria-checked={on} disabled={busy} onClick={() => pick(w.id)} className="flex min-w-0 flex-col items-center gap-1.5 disabled:opacity-60">
              <span data-wp={w.id} style={photo ? { backgroundImage: `url("${image}")`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}
                className={cn("wp-tile relative grid h-20 w-full place-items-center overflow-hidden rounded-[14px] transition-shadow",
                  on ? "ring-2 ring-[#3478F6] ring-offset-2 ring-offset-canvas-raised" : "ring-1 ring-overlay/15")}>
                {w.id === "none" && <Ban className="h-5 w-5 text-ink-faint" aria-hidden />}
                {w.id === "custom" && !image && <ImagePlus className="h-5 w-5 text-ink-muted" aria-hidden />}
                {on && <span className="absolute bottom-1.5 right-1.5 grid h-5 w-5 place-items-center rounded-full bg-[#3478F6] text-white"><Check className="h-3 w-3" strokeWidth={3} aria-hidden /></span>}
              </span>
              <span className={cn("max-w-full text-center text-[13px] leading-tight", on ? "font-medium text-ink" : "text-ink-muted")}>{w.name}</span>
            </button>
          );
        })}
      </div>
      {image && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => file.current?.click()} className="pw-circle-btn h-9 rounded-full px-4 text-[13px] font-medium text-ink active:scale-95 disabled:opacity-60">
            {busy ? "Saving…" : "Change photo"}
          </button>
          <button type="button" disabled={busy} onClick={() => { removeWallpaperPhoto(); setImage(null); setId("doodles"); }} className="pw-circle-btn h-9 rounded-full px-4 text-[13px] font-medium text-accent-extreme active:scale-95 disabled:opacity-60">
            Remove photo
          </button>
        </div>
      )}
      <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => void upload(e.target.files?.[0])} />
      {error && <p className="text-sm text-accent-extreme" role="alert">{error}</p>}
    </div>
  );
}
