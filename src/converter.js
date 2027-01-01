import { PDFDocument, StandardFonts } from "pdf-lib";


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


// ---------- To PDF ----------

// Split text into lines that fit maxWidth. measure(str) returns a string's width.
// Pure, so it's unit-tested with a fake measure function.
export function wrapText(text, maxWidth, measure) {
  const lines = [];
  for (const paragraph of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (paragraph.trim() === "") { lines.push(""); continue; }
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const test = line ? `${line} ${word}` : word;
      if (measure(test) <= maxWidth) {
        line = test;
      } else {
        if (line) lines.push(line);
        // A single word wider than the page: split it by characters
        let chunk = "";
        for (const ch of word) {
          if (measure(chunk + ch) > maxWidth && chunk) { lines.push(chunk); chunk = ch; }
          else chunk += ch;
        }
        line = chunk;
      }
    }
    lines.push(line);
  }
  return lines;
}

function pdfFile(bytes, sourceName) {
  return new File([bytes], convertedName(sourceName, "pdf"), {
    type: "application/pdf",
    lastModified: Date.now(),
  });
}

// PNG, JPG or WebP -> one-page PDF. Returns { file } or { error }.
export async function imageToPdf(file) {
  try {
    let source = file;
    let ext = file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase();
    if (ext === "webp") {                       // pdf-lib can't embed WebP
      const png = await convertImage(file, "png");
      if (png.error) return { error: png.error };
      source = png.file;
      ext = "png";
    }

    const bytes = new Uint8Array(await source.arrayBuffer());
    const pdf = await PDFDocument.create();
    const image = ext === "png" ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
    const page = pdf.addPage([image.width, image.height]);
    page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
    return { file: pdfFile(await pdf.save(), file.name) };
  } catch (err) {
    return { error: err.message };
  }
}

// Plain text -> PDF (A4, 12pt Helvetica). Latin characters only for now.
export async function textToPdf(file) {
  try {
    const text = await file.text();
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);

    const W = 595, H = 842, MARGIN = 50, SIZE = 12, LEADING = 16;
    const lines = wrapText(text, W - MARGIN * 2, (s) => font.widthOfTextAtSize(s, SIZE));

    let page = pdf.addPage([W, H]);
    let y = H - MARGIN;
    for (const line of lines) {
      if (y < MARGIN) { page = pdf.addPage([W, H]); y = H - MARGIN; }
      if (line) page.drawText(line, { x: MARGIN, y, size: SIZE, font });
      y -= LEADING;
    }
    return { file: pdfFile(await pdf.save(), file.name) };
  } catch (err) {
    // pdf-lib throws on characters the standard font can't encode
    if (/WinAnsi|cannot encode/i.test(err.message))
      return { error: "This text contains characters the built-in font can't draw (non-Latin or emoji)" };
    return { error: err.message };
  }
}

// Pick a converter for "make this a PDF", or null if none applies
export function pickPdfConverter(sourceExt) {
  if (IMAGE_EXTS.includes(sourceExt)) return imageToPdf;
  if (sourceExt === "txt") return textToPdf;
  return null;
}

// Lossless re-save: drops metadata and uses compressed object streams.
// Returns { file, savedBytes } or { error }. The result may be no smaller.
export async function compressPdfLight(file) {
  try {
    const pdf = await PDFDocument.load(await file.arrayBuffer());
    pdf.setTitle(""); pdf.setAuthor(""); pdf.setSubject("");
    pdf.setKeywords([]); pdf.setProducer(""); pdf.setCreator("");
    const bytes = await pdf.save({ useObjectStreams: true });

    // Keep the original if we made it bigger
    if (bytes.length >= file.size) return { file, savedBytes: 0 };
    return {
      file: new File([bytes], file.name, { type: "application/pdf", lastModified: Date.now() }),
      savedBytes: file.size - bytes.length,
    };
  } catch (err) {
    return { error: err.message };
  }
}