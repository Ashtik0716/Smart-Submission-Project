// Pure logic: naming template + user values -> filename. No DOM, no chrome.* APIs.

// Make one user-supplied value safe for use inside a filename
export function sanitizeValue(value) {
  return String(value)
    .normalize("NFC")
    .replace(/[\u0000-\u001f\\/:*?"<>|]/g, "") // illegal or control characters
    .trim()
    .replace(/\s+/g, "-")                       // spaces -> hyphen
    .replace(/^\.+/, "");                       // no leading dots (hidden files)
}

// template: "RegistrationNumber_FullName.pdf"
// values:   { RegistrationNumber: "21BCE1234", FullName: "Ashtik Agrawal" }
// Returns { name } on success, or { missing: [...] } listing tokens with no usable value.
export function buildFileName(template, values, fallbackExt = "") {
  const m = template.match(/^(.*?)(\.[A-Za-z0-9]+)?$/); // base + optional extension
  const missing = [];

  // Replace each word-like token; separators (_ and -) stay untouched
  const base = m[1].replace(/[A-Za-z0-9]+/g, (token) => {
    const v = sanitizeValue(values[token] || "");
    if (!v) {
      if (!missing.includes(token)) missing.push(token);
      return token;
    }
    return v;
  });

  if (missing.length) return { missing };

  // The template's extension wins; otherwise keep the file's own
  const ext = m[2] ? m[2].toLowerCase() : fallbackExt ? "." + fallbackExt : "";
  return { name: base + ext };
}

// New File with the same bytes and a new name. The original is untouched.
export function makeRenamedFile(file, newName) {
  return new File([file], newName, { type: file.type, lastModified: file.lastModified });
}
