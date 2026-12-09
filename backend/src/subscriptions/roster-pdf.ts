import { PlacedCell } from './roster';

/** Pages read at most: a company list never needs more. */
const MAX_PAGES = 60;

/**
 * Reads the text of a PDF (exported from Excel, Word or an HR software) as
 * lines of placed cells. A scanned PDF (image only) has no text: the list is
 * then typed by the reception.
 */
/** Text items read from a page (the part of the pdfjs API this module uses). */
type PdfTextItem = { str?: string; transform: number[]; width: number };
type PdfModule = {
  getDocument(options: Record<string, unknown>): {
    promise: Promise<{
      numPages: number;
      getPage(pageNumber: number): Promise<{ getTextContent(): Promise<{ items: PdfTextItem[] }> }>;
      destroy(): Promise<void>;
    }>;
  };
};

/**
 * pdfjs is published as an ES module with top-level await: it cannot be
 * required from the CommonJS build, so it is loaded with a native import()
 * that the TypeScript compiler does not rewrite into require().
 */
const importEsm = new Function('specifier', 'return import(specifier)') as (specifier: string) => Promise<PdfModule>;

export async function pdfLines(buffer: Buffer): Promise<PlacedCell[][]> {
  const pdfjs = await importEsm('pdfjs-dist/legacy/build/pdf.mjs');
  const document = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
  const lines: PlacedCell[][] = [];
  try {
    for (let pageNumber = 1; pageNumber <= Math.min(document.numPages, MAX_PAGES); pageNumber++) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const items = content.items
        .filter((item): item is typeof item & { str: string; transform: number[]; width: number } => 'str' in item && typeof item.str === 'string' && item.str.trim().length > 0)
        .map((item) => ({ x: item.transform[4], y: item.transform[5], end: item.transform[4] + (item.width || 0), text: item.str.trim() }));
      // Same line: same height on the page (within 3 points), from top to bottom.
      items.sort((a, b) => b.y - a.y || a.x - b.x);
      const pageLines: Array<typeof items> = [];
      for (const item of items) {
        const line = pageLines.find((candidate) => Math.abs(candidate[0].y - item.y) <= 3);
        if (line) line.push(item); else pageLines.push([item]);
      }
      for (const line of pageLines) {
        line.sort((a, b) => a.x - b.x);
        const cells: PlacedCell[] = [];
        let previousEnd = -Infinity;
        for (const item of line) {
          // A gap of more than 8 points starts a new cell (a new column).
          if (cells.length && item.x - previousEnd <= 8) cells[cells.length - 1].text += `${item.x - previousEnd > 1 ? ' ' : ''}${item.text}`;
          else cells.push({ x: item.x, text: item.text });
          previousEnd = item.end;
        }
        lines.push(cells);
      }
    }
  } finally {
    await document.destroy();
  }
  return lines;
}
