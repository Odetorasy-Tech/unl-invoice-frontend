// Embedded fonts for the PDFs made in the browser, so clients can edit them in Acrobat and other editors.
// Liberation Sans / Serif have the same letter widths as Arial / Times New Roman (jsPDF's
// helvetica / times), so the layout does not move. They are registered under the names
// "helvetica" and "times", so every existing setFont call picks them up.
// Licence: SIL OFL (public/fonts/LICENSE-liberation.txt).
import type { jsPDF } from "jspdf";

const FILES: [family: "helvetica" | "times", style: string, file: string][] = [
  ["helvetica", "normal", "LiberationSans-Regular.ttf"],
  ["helvetica", "bold", "LiberationSans-Bold.ttf"],
  ["helvetica", "italic", "LiberationSans-Italic.ttf"],
  ["helvetica", "bolditalic", "LiberationSans-BoldItalic.ttf"],
  ["times", "normal", "LiberationSerif-Regular.ttf"],
  ["times", "bold", "LiberationSerif-Bold.ttf"],
  ["times", "italic", "LiberationSerif-Italic.ttf"],
  ["times", "bolditalic", "LiberationSerif-BoldItalic.ttf"],
];

let loading: Promise<Map<string, string> | null> | null = null;

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function loadFonts() {
  if (!loading) {
    loading = Promise.all(
      FILES.map(async ([, , file]) => {
        const res = await fetch(`/fonts/${file}`);
        if (!res.ok) throw new Error(`${file}: ${res.status}`);
        return [file, toBase64(await res.arrayBuffer())] as const;
      }),
    )
      .then((pairs) => new Map(pairs))
      .catch((err) => {
        // a PDF with the built-in fonts beats no PDF; try again next time
        console.warn("PDF fonts not loaded", err);
        loading = null;
        return null;
      });
  }
  return loading;
}

/** Call right after `new jsPDF(...)`. Afterwards setFont("helvetica" | "times", ...) uses the embedded fonts. */
export async function embedFonts(doc: jsPDF): Promise<void> {
  const fonts = await loadFonts();
  if (!fonts) return;
  for (const [family, style, file] of FILES) {
    const data = fonts.get(file);
    if (!data) continue;
    doc.addFileToVFS(file, data);
    doc.addFont(file, family, style);
  }
  doc.setFont("helvetica", "normal");
}
