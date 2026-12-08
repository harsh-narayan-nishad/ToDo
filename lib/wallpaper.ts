/**
 * The page wallpaper, the same as Palk's chat background (Doodles, Grid, Plain), or your own photo. Kept on this
 * device and applied as `data-wallpaper` on <html> (and the photo as the `--wp-image` CSS variable), which globals.css
 * reads. The layout's head script applies it before the page paints, so it never flashes.
 */
export const WALLPAPERS = [
  { id: "none", name: "None" },
  { id: "doodles", name: "Doodles" },
  { id: "grid", name: "Grid" },
  { id: "plain", name: "Plain" },
  { id: "custom", name: "Your photo" },
] as const;
export type WallpaperId = (typeof WALLPAPERS)[number]["id"];

export const WALLPAPER_KEY = "pacewise-todo-wallpaper";
export const WALLPAPER_IMAGE_KEY = "pacewise-todo-wallpaper-image";

export function loadWallpaper(): { id: WallpaperId; image: string | null } {
  try {
    const id = localStorage.getItem(WALLPAPER_KEY) as WallpaperId | null;
    const image = localStorage.getItem(WALLPAPER_IMAGE_KEY);
    const ok = WALLPAPERS.some((w) => w.id === id) && (id !== "custom" || !!image);
    return { id: ok ? id! : "doodles", image };
  } catch { return { id: "doodles", image: null }; }
}

function apply(id: WallpaperId, image: string | null) {
  const el = document.documentElement;
  el.dataset.wallpaper = id;
  if (id === "custom" && image) el.style.setProperty("--wp-image", `url("${image}")`);
  else el.style.removeProperty("--wp-image");
  window.dispatchEvent(new Event(WALLPAPER_EVENT));
}
/** Fired on window when the wallpaper changes, so every picker on screen (Profile, the More menu) shows it. */
export const WALLPAPER_EVENT = "pacewise-wallpaper";

/** Pick a wallpaper (for "custom", the photo saved before). */
export function saveWallpaper(id: WallpaperId) {
  try { localStorage.setItem(WALLPAPER_KEY, id); } catch { /* storage blocked */ }
  apply(id, loadWallpaper().image); // saved first, so pickers reading it on the change event see the new one
}

/** Your own photo: scaled down (longest side 1920 px, JPEG) so it fits this device's storage, then used at once. */
export async function setWallpaperPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("This image could not be opened."); });
  const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let data = canvas.toDataURL("image/jpeg", 0.82);
  if (data.length > 2_500_000) data = canvas.toDataURL("image/jpeg", 0.6);
  try {
    localStorage.setItem(WALLPAPER_IMAGE_KEY, data);
    localStorage.setItem(WALLPAPER_KEY, "custom");
  } catch { throw new Error("This photo is too large to keep on this device. Try a smaller one."); }
  apply("custom", data);
  return data;
}

/** Forget your photo and go back to Doodles. */
export function removeWallpaperPhoto() {
  try { localStorage.removeItem(WALLPAPER_IMAGE_KEY); } catch { /* storage blocked */ }
  saveWallpaper("doodles");
}

/** For the layout's head script: applies the saved wallpaper before the first paint. */
export const WALLPAPER_SCRIPT = `try{var w=localStorage.getItem("${WALLPAPER_KEY}"),i=localStorage.getItem("${WALLPAPER_IMAGE_KEY}"),d=document.documentElement;if(w==="custom"&&!i)w=null;if(w){d.setAttribute("data-wallpaper",w);if(w==="custom")d.style.setProperty("--wp-image",'url("'+i+'")')}}catch(e){}`;
