import assert from 'node:assert/strict'
import test from 'node:test'
import { extractPdfText } from '../api/_lib/pdf'
import { parseScreenplay } from '../src/lib/screenplay'

function pdfWithPages(contents: string[]): Uint8Array {
  const pageIds = contents.map((_, index) => 4 + index * 2)
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${contents.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...contents.flatMap((content, index) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageIds[index] + 1} 0 R >>`,
      `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    ]),
  ]
  let document = '%PDF-1.4\n'
  const offsets = [0]
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(document))
    document += `${index + 1} 0 obj\n${object}\nendobj\n`
  }
  const xref = Buffer.byteLength(document)
  document += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`
  document += offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  document += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new Uint8Array(Buffer.from(document))
}

test('extracts screenplay text from a PDF for the existing scene parser', async () => {
  const pdf = pdfWithPages([
    'BT /F1 12 Tf 72 720 Td (INT. LAB - DAY) Tj 0 -24 Td (ALICE) Tj 0 -12 Td (Hello there.) Tj ET',
  ])
  const result = await extractPdfText(pdf)
  const scenes = parseScreenplay(result)
  assert.equal(scenes.length, 1)
  assert.equal(scenes[0].location, 'LAB')
  assert.equal(scenes[0].cues[0].speaker, 'Alice')
  assert.equal(scenes[0].cues[0].line, 'Hello there.')
})

test('rejects PDFs with textless pages or no extractable text', async () => {
  await assert.rejects(extractPdfText(pdfWithPages([
    'BT /F1 12 Tf 72 720 Td (INT. LAB - DAY) Tj ET',
    '',
  ])), /page 2/)
  await assert.rejects(extractPdfText(pdfWithPages([''])), /Scanned and blank pages are not supported/)
  await assert.rejects(extractPdfText(new Uint8Array(Buffer.from('not a PDF'))), /invalid or password-protected/)
})
