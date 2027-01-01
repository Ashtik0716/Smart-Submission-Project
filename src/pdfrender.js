// Render PDF pages to JPEG bytes using PDF.js. Needs a browser (worker + canvas).
import * as pdfjsLib from "pdfjs-dist";
// "?url" makes Vite copy the worker into dist/ and give us its path
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

// Render every page to JPEG at the given quality.
// Returns { pages: [{ bytes, width, height }] } or { error }.
// width/height are in PDF points (1/72 inch), so the rebuilt PDF keeps its size.
export async function renderPdfToJpegs(file, quality, scale = 1.5) {
  let task;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    task = pdfjsLib.getDocument({ data });
    const doc = await task.promise;

    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });         // size in points
      const viewport = page.getViewport({ scale });        // size in pixels
      const canvas = new OffscreenCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const ctx = canvas.getContext("2d");

      ctx.fillStyle = "#ffffff";                          
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
      pages.push({
        bytes: new Uint8Array(await blob.arrayBuffer()),
        width: base.width,
        height: base.height,
      });
      page.cleanup();
    }
    return { pages };
  } catch (err) {
    return { error: err.message };
  } finally {
    if (task) await task.destroy();                               
  }
}
