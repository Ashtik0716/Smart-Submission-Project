// Strong compression: rasterize pages to JPEG, rebuild the PDF, pick the best quality that fits.
import { PDFDocument } from "pdf-lib";
import { renderPdfToJpegs } from "./pdfrender.js";
import { runQualityLadder } from "./ladder.js";

// Build a PDF from rendered pages: [{ bytes, width, height }] (size in points)
async function buildPdfFromJpegs(pages) {
  const pdf = await PDFDocument.create();
  for (const p of pages) {
    const img = await pdf.embedJpg(p.bytes);
    const page = pdf.addPage([p.width, p.height]);
    page.drawImage(img, { x: 0, y: 0, width: p.width, height: p.height });
  }
  return pdf.save();
}

// Returns { file, quality, met, attempts } or { error }.
// onProgress(text) is optional and lets the UI show what's happening.
export async function compressPdfStrong(file, limitBytes, onProgress = () => {}) {
  try {
    const encode = async (quality) => {
      onProgress(`Trying quality ${Math.round(quality * 100)}%…`);
      const rendered = await renderPdfToJpegs(file, quality);
      if (rendered.error) throw new Error(rendered.error);
      const bytes = await buildPdfFromJpegs(rendered.pages);
      return { size: bytes.length, data: bytes };
    };

    const r = await runQualityLadder(encode, limitBytes);
    if (r.error) return { error: r.error };

    // Never return something bigger than what we started with
    if (r.size >= file.size) {
      return { file, quality: null, met: file.size <= limitBytes, attempts: r.attempts, unchanged: true };
    }

    return {
      file: new File([r.data], file.name, { type: "application/pdf", lastModified: Date.now() }),
      quality: r.quality,
      met: r.met,
      attempts: r.attempts,
    };
  } catch (err) {
    return { error: err.message };
  }
}
