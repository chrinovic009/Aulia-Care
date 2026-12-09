import assert from 'node:assert/strict';
import test from 'node:test';
import { pdfLines } from './roster-pdf';

/** Builds a one-page PDF with two lines of two columns, as an HR export would. */
function rosterPdf(): Buffer {
  const content = [
    'BT /F1 12 Tf 50 700 Td (Matricule) Tj ET',
    'BT /F1 12 Tf 200 700 Td (Nom) Tj ET',
    'BT /F1 12 Tf 50 680 Td (A-001) Tj ET',
    'BT /F1 12 Tf 200 680 Td (KABILA) Tj ET',
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

test('Le texte d’un PDF est relu en lignes et en colonnes', async () => {
  const lines = await pdfLines(rosterPdf());
  assert.deepEqual(
    lines.map((line) => line.map((cell) => cell.text)),
    [
      ['Matricule', 'Nom'],
      ['A-001', 'KABILA'],
    ],
  );
});
