import express from "express";
import multer from "multer";
import cors from "cors";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, extname } from "node:path";

const run = promisify(execFile);
const PORT = 3001;
const ALLOWED = new Set([".docx", ".pptx", ".xlsx"]);

const app = express();

// Only pages of the form chrome-extension://<id> may call this service
app.use(cors({ origin: (origin, cb) => cb(null, !origin || origin.startsWith("chrome-extension://")) }));

// Keep the upload in memory (25 MB cap); we write it to a temp folder ourselves
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

app.get("/health", (req, res) => res.json({ ok: true }));

app.post("/convert", upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });

  const ext = extname(req.file.originalname).toLowerCase();
  if (!ALLOWED.has(ext)) return res.status(400).json({ error: `Unsupported type: ${ext || "none"}` });

  const dir = await mkdtemp(join(tmpdir(), "ssa-"));
  try {
    const input = join(dir, `input${ext}`);            // safe name, ignores the user's filename
    await writeFile(input, req.file.buffer);

    await run(
      "soffice",
      [
        `-env:UserInstallation=file://${join(dir, "profile")}`,
        "--headless",
        "--convert-to", "pdf",
        "--outdir", dir,
        input,
      ],
      { timeout: 60_000 }
    );

    const pdf = await readFile(join(dir, "input.pdf"));
    res.type("application/pdf").send(pdf);
  } catch (err) {
    console.error("Conversion failed:", err.message);
    res.status(500).json({ error: err.killed ? "Conversion timed out" : "Conversion failed" });
  } finally {
    await rm(dir, { recursive: true, force: true });    // always clean up
  }
});

// Upload too large, etc.
app.use((err, req, res, next) => {
  res.status(400).json({ error: err.code === "LIMIT_FILE_SIZE" ? "File too large (max 25 MB)" : err.message });
});

app.listen(PORT, "127.0.0.1", () => console.log(`Converter listening on http://127.0.0.1:${PORT}`));
