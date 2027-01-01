import { parseRequirements } from "./parser.js";
import { reconcileFormats } from "./formats.js";
import { getFileInfo, checkFile, formatBytes, countPdfPages, readImageSize } from "./analyzer.js";
import { buildFileName } from "./renamer.js";
import { convertImage, pickImageTarget, pickPdfConverter, compressPdfLight } from "./converter.js";
import { renderPdfToJpegs } from "./pdfrender.js";
import { compressPdfStrong } from "./compressor.js";

// ---------- Runs INSIDE the webpage ----------
// Must be fully self-contained: no outside variables or functions.
function detectUploadFields() {
    const inputs = document.querySelectorAll('input[type="file"]');

    return Array.from(inputs).map((input, index) => {
        // 1. Label: explicit <label for="id">, or a wrapping <label>
        let labelText = "";
        if (input.id) {
            const explicit = document.querySelector(`label[for="${CSS.escape(input.id)}"]`);
            if (explicit) labelText = explicit.textContent.trim();
        }
        if (!labelText) {
            const wrapping = input.closest("label");
            if (wrapping) labelText = wrapping.textContent.trim();
        }

        // 2. Fallback: plain text sitting directly in the parent
        const parent = input.parentElement;
        if (!labelText && parent) {
            labelText = Array.from(parent.childNodes)
                .filter((n) => n.nodeType === Node.TEXT_NODE)
                .map((n) => n.textContent.trim())
                .join(" ")
                .trim();
        }

        // 3. Fallback: a heading-like element in a surrounding container
        if (!labelText) {
            let box = input.parentElement;
            for (let depth = 0; depth < 3 && box && box !== document.body; depth++) {
                const heading = Array.from(
                    box.querySelectorAll("strong, b, legend, h1, h2, h3, h4, h5, h6")
                ).find((el) => !el.contains(input) && el.textContent.trim());
                if (heading) {
                    labelText = heading.textContent.trim();
                    break;
                }
                box = box.parentElement;
            }
        }

        // 4. Nearby instructions: widen up to 3 levels, stop at the first
        //    container that has useful text. A Set prevents duplicates.
        const found = new Set();
        let container = input.parentElement;
        for (let depth = 0; depth < 3 && container && container !== document.body; depth++) {
            container.querySelectorAll("p, small, span, div, li").forEach((el) => {
                if (el.contains(input)) return;                          // skip wrappers of the input
                if (el.querySelector("p, small, span, div, li")) return; // leaf elements only
                const t = el.textContent.trim().replace(/\s+/g, " ");
                if (t && t !== labelText) found.add(t);
            });
            if (found.size) break;
            container = container.parentElement;
        }
        const instructions = Array.from(found).slice(0, 3);

        // 4b. Last-resort label: the first instruction line, but only if it
        //     looks like a title (short, no size/page/format rule in it)
        if (!labelText && instructions.length) {
            const first = instructions[0];
            const looksLikeRule = /\d+\s*(kb|mb|gb|pages?)|\b(pdf|docx|pptx|xlsx|png|jpe?g|webp)\b/i.test(first);
            if (first.length <= 80 && !looksLikeRule) {
                labelText = first;
                instructions.shift(); // don't show the same text twice
            }
        }

        // 5. accept attribute as a clean list
        const accept = (input.getAttribute("accept") || "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);

        // 6. Is the input actually visible? Many sites hide it behind a styled button.
        const style = getComputedStyle(input);
        const rect = input.getBoundingClientRect();
        const visible =
            style.display !== "none" &&
            style.visibility !== "hidden" &&
            parseFloat(style.opacity) > 0 &&
            rect.width > 0 &&
            rect.height > 0;

        return {
            index,
            name: input.name || "",
            id: input.id || "",
            label: labelText || "(no label found)",
            accept,
            multiple: input.multiple,
            required: input.required,
            instructions,
            visible,
        };
    });
}

// ---------- Runs in the SIDE PANEL ----------
const analyzeBtn = document.getElementById("analyze-btn");
const resultsEl = document.getElementById("results");
const pageTitleEl = document.getElementById("page-title");
const fileInput = document.getElementById("file-input");
const fileInfoEl = document.getElementById("file-info");

// State: remember the last scan and the chosen file so we can re-render
let lastFields = [];
let currentInfo = null;
let convertError = "";   // last conversion error, shown next to the Convert button
let compressNote = "";

const IS_PREMIUM = true;   // placeholder: a backend license check replaces this in Milestone 7
let progressText = "";

const ICON = { pass: "✓", fail: "✗", unknown: "?" };

// What the user typed for each naming token, kept across re-renders
const nameValues = {};

// Page text is untrusted: escape it before putting it into innerHTML
function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
}

// escapeHtml doesn't escape quotes, so attributes need this extra step
function escapeAttr(str) {
    return escapeHtml(str).replace(/"/g, "&quot;");
}

function previewText(template) {
    const r = buildFileName(template, nameValues, currentInfo ? currentInfo.extension : "");
    return r.name ? `Final name: ${r.name}` : `Fill in: ${r.missing.join(", ")}`;
}

// ---------- File selection ----------
let originalFile = null;   // what the user picked
let currentFile = null;    // what we'd upload (original, or converted)

async function loadFile(file, note = "") {
    currentFile = file;
    currentInfo = getFileInfo(file);

    if (currentInfo.extension === "pdf") {
        fileInfoEl.textContent = "Reading PDF…";
        const result = await countPdfPages(file);
        if (result.pages != null) currentInfo.pages = result.pages;
        else currentInfo.pageError = result.error;
    }
    if (["png", "jpg", "webp"].includes(currentInfo.extension)) {
        fileInfoEl.textContent = "Reading image…";
        const result = await readImageSize(file);
        if (result.width != null) {
            currentInfo.width = result.width;
            currentInfo.height = result.height;
        } else {
            currentInfo.imageError = result.error;
        }
    }

    const pagesText = currentInfo.pages != null ? ` · ${currentInfo.pages} pages` : "";
    const sizeText = currentInfo.width != null ? ` · ${currentInfo.width}×${currentInfo.height}px` : "";
    fileInfoEl.textContent =
        `${currentInfo.name} · ${formatBytes(currentInfo.sizeBytes)}${pagesText}${sizeText} · ${currentInfo.mime}${note}`;
    if (lastFields.length) renderResults(lastFields);
}

fileInput.addEventListener("change", () => {
    const file = fileInput.files[0];
    if (!file) return;
    originalFile = file;
    convertError = "";
    loadFile(file);
});

// ---------- Analyze button ----------
analyzeBtn.addEventListener("click", async () => {
    analyzeBtn.disabled = true;
    resultsEl.innerHTML = '<p class="muted">Scanning…</p>';

    try {
        // Get the tab the user is looking at
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        pageTitleEl.textContent = tab.title || tab.url;

        // Run the detector inside that tab; returns one result per frame
        const [injection] = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: detectUploadFields,
        });

        renderResults(injection.result);
    } catch (err) {
        // Happens on chrome:// pages, the Web Store, or blocked pages
        resultsEl.innerHTML = `<p class="muted">Can't scan this page: ${escapeHtml(err.message)}</p>`;
    } finally {
        analyzeBtn.disabled = false;
    }
});

// ---------- Rendering ----------
function renderResults(fields) {
    lastFields = fields; // remember the scan so picking a file can re-render
    if (!fields || fields.length === 0) {
        resultsEl.innerHTML = '<p class="muted">No file upload fields found on this page.</p>';
        return;
    }

    resultsEl.innerHTML = fields
        .map((f) => {
            // Interpret the raw instruction text here in the panel
            const req = parseRequirements(f.instructions);

            const rules = [];
            if (req.maxSizeBytes !== null)
                rules.push(`Max size: ${formatBytes(req.maxSizeBytes)} (from “${req.evidence.size}”)`);
            if (req.maxPages !== null)
                rules.push(`Max pages: ${req.maxPages} (from “${req.evidence.pages}”)`);
            if (req.minPages !== null)
                rules.push(`Min pages: ${req.minPages} (from “${req.evidence.pages}”)`);
            if (req.maxDimensions)
                rules.push(`Max dimensions: ${req.maxDimensions.width}×${req.maxDimensions.height}px (from “${req.evidence.dimensions}”)`);
            if (req.minDimensions)
                rules.push(`Min dimensions: ${req.minDimensions.width}×${req.minDimensions.height}px (from “${req.evidence.dimensions}”)`);

            const fmt = reconcileFormats(f.accept, req.textFormats);
            if (fmt.allowed)
                rules.push(`Allowed formats: ${fmt.allowed.join(", ")} (from ${fmt.source})`);
            if (fmt.conflict)
                rules.push(`⚠ Page text names different formats than the upload field accepts`);
            if (req.naming)
                rules.push(
                    `Naming: ${req.naming.template} (you'll need to provide: ${req.naming.tokens.join(", ")})`
                );

            const checksHtml = currentInfo
                ? checkFile(currentInfo, req, fmt)
                    .map((c) => `<p class="check ${c.status}">${ICON[c.status]} ${escapeHtml(c.message)}</p>`)
                    .join("")
                : "";

            const namingHtml = req.naming
                ? `<div class="naming">
             ${req.naming.tokens
                    .map(
                        (t) => `<input class="name-input" data-token="${escapeAttr(t)}"
                   placeholder="${escapeAttr(t)}" value="${escapeAttr(nameValues[t] || "")}" />`
                    )
                    .join("")}
             <p class="rule name-preview" data-template="${escapeAttr(req.naming.template)}">
               ${escapeHtml(previewText(req.naming.template))}
             </p>
           </div>`
                : "";

            let convertHtml = "";
            if (currentInfo && fmt.allowed && !fmt.allowed.includes(currentInfo.extension)) {
                const imageTarget = pickImageTarget(currentInfo.extension, fmt.allowed);
                if (imageTarget) {
                    convertHtml = `<button class="btn-secondary convert-btn" data-target="${imageTarget}">Convert to ${imageTarget.toUpperCase()}</button>`;
                } else if (fmt.allowed.includes("pdf") && pickPdfConverter(currentInfo.extension)) {
                    convertHtml = `<button class="btn-secondary convert-btn" data-target="pdf">Convert to PDF</button>`;
                }
            }

            if (!convertHtml && currentInfo && currentInfo.extension === "pdf"
                && (!fmt.allowed || fmt.allowed.includes("pdf"))
                && req.maxSizeBytes !== null && currentInfo.sizeBytes > req.maxSizeBytes) {
                convertHtml = `<button class="btn-secondary convert-btn" data-target="compress">Compress PDF</button>`;
            }

            if (currentInfo && currentInfo.extension === "pdf" && IS_PREMIUM
                && (!fmt.allowed || fmt.allowed.includes("pdf"))
                && req.maxSizeBytes !== null && currentInfo.sizeBytes > req.maxSizeBytes) {
                convertHtml += `<button class="btn-secondary convert-btn" data-target="rasterize" data-limit="${req.maxSizeBytes}">Compress harder (rasterize pages)</button>
                  <p class="muted">Pages become images: text can no longer be selected or searched.</p>`;
            }

            if (convertHtml && convertError)
                convertHtml += `<p class="check fail">✗ ${escapeHtml(convertError)}</p>`;


            return `
      <section class="card">
        <p class="label">Field ${f.index + 1}${f.required ? " · required" : " · optional"}${f.visible ? "" : " · custom upload button"}</p>
        <p><strong>${escapeHtml(f.label)}</strong></p>
        <p class="muted">Accepts: ${f.accept.length ? escapeHtml(f.accept.join(", ")) : "any file type"}</p>
        <p class="muted">Multiple files: ${f.multiple ? "yes" : "no"}</p>
        ${rules.map((r) => `<p class="rule">${escapeHtml(r)}</p>`).join("")}
                ${checksHtml}
        ${namingHtml}
        ${convertHtml}
        ${f.instructions.map((t) => `<p class="muted">“${escapeHtml(t)}”</p>`).join("")}
      </section>`;
        })
        .join("");
}

// Typing updates the previews only. We don't re-render, so the cursor stays put.
resultsEl.addEventListener("input", (e) => {
    if (!e.target.classList.contains("name-input")) return;
    nameValues[e.target.dataset.token] = e.target.value;
    resultsEl.querySelectorAll(".name-preview").forEach((el) => {
        el.textContent = previewText(el.dataset.template);
    });
});

// Convert button (event delegation, since renderResults replaces the HTML)
resultsEl.addEventListener("click", async (e) => {
    const btn = e.target.closest(".convert-btn");
    if (!btn || !currentFile) return;
    btn.disabled = true;
    btn.textContent = "Converting…";

    const target = btn.dataset.target;
    let result;
    if (target === "compress") {
        const before = currentFile.size;
        result = await compressPdfLight(currentFile);
        if (!result.error) {
            compressNote = result.savedBytes > 0
                ? ` · compressed ${formatBytes(before)} → ${formatBytes(result.file.size)}`
                : " · already optimized, no lossless saving possible";
        }
    } else if (target === "pdf") {
        result = await pickPdfConverter(currentInfo.extension)(currentFile);
    } else if (target === "rasterize") {
        const before = currentFile.size;
        result = await compressPdfStrong(currentFile, Number(btn.dataset.limit),
            (t) => (fileInfoEl.textContent = t));
        if (!result.error) {
            compressNote = result.unchanged
                ? " · rasterizing could not make it smaller"
                : ` · rasterized ${formatBytes(before)} → ${formatBytes(result.file.size)} at quality ${result.quality}${result.met ? "" : " (still over the limit)"}`;
        }
    } else {
        result = await convertImage(currentFile, target);
    }

    if (result.error) {
        convertError = result.error;      // shown under the button after re-render
        renderResults(lastFields);
        return;
    }
    convertError = "";
    await loadFile(result.file, (target === "compress" || target === "rasterize") ? compressNote : ` · converted from ${originalFile.name}`);
    const readError = currentInfo.imageError || currentInfo.pageError;
    if (readError) {
        await loadFile(originalFile);
        convertError = `Conversion produced an unreadable file (${readError}). Original kept.`;
        renderResults(lastFields);
    }
});

// TEMPORARY: proves PDF.js works. Remove after Step 3.
fileInfoEl.addEventListener("dblclick", async () => {
    if (!currentFile || currentInfo.extension !== "pdf") return;
    const r = await renderPdfToJpegs(currentFile, 0.6);
    fileInfoEl.textContent = r.error
        ? `Render failed: ${r.error}`
        : `Rendered ${r.pages.length} page(s): ` +
        r.pages.map((p) => formatBytes(p.bytes.length)).join(", ");
});

document.getElementById("test-render").addEventListener("click", async () => {
    if (!currentFile || currentInfo.extension !== "pdf") {
        fileInfoEl.textContent = "Pick a PDF first.";
        return;
    }
    const before = currentFile.size;
    const limit = 2 * 1024 * 1024; // test limit: 2 MB
    const r = await compressPdfStrong(currentFile, limit, (t) => (fileInfoEl.textContent = t));
    if (r.error) {
        fileInfoEl.textContent = `Compression failed: ${r.error}`;
    } else if (r.unchanged) {
        fileInfoEl.textContent = `No smaller result possible (${formatBytes(before)}), original kept.`;
    } else {
        fileInfoEl.textContent =
            `${formatBytes(before)} → ${formatBytes(r.file.size)} at quality ${r.quality}` +
            ` · ${r.met ? "meets" : "still over"} the 2 MB test limit` +
            ` · tried: ${r.attempts.map((a) => `${a.quality}=${formatBytes(a.size)}`).join(", ")}`;
    }
});