// Image conversion. The pure helpers are unit-tested; convertImage needs a browser.
const MIME = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
export const IMAGE_EXTS = Object.keys(MIME);

// "photo.final.png" + "jpg" -> "photo.final.jpg"
export function convertedName(name, targetExt) {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  return `${base}.${targetExt}`;
}

// Choose a target image format the field allows, or null if none applies
export function pickImageTarget(sourceExt, allowed) {
  if (!allowed || !IMAGE_EXTS.includes(sourceExt)) return null;
  return allowed.find((e) => IMAGE_EXTS.includes(e) && e !== sourceExt) || null;
}

// Returns { file } on success or { error } on failure. Never throws.
export async function convertImage(file, targetExt, quality = 0.92) {
  const mime = MIME[targetExt];
  if (!mime) return { error: `Unsupported target format: ${targetExt}` };
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");

    if (targetExt === "jpg") {          // JPG can't store transparency
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, bitmap.width, bitmap.height);
    }
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();

    const blob = await canvas.convertToBlob({ type: mime, quality });
    if (blob.type !== mime) {           // browser fell back to another format
      return { error: `This browser could not encode ${targetExt.toUpperCase()}` };
    }
    return {
      file: new File([blob], convertedName(file.name, targetExt), {
        type: mime,
        lastModified: Date.now(),
      }),
    };
  } catch (err) {
    return { error: err.message };
  }
}
