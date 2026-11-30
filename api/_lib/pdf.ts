import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { TextItem } from 'pdfjs-dist/types/src/display/api.js'

export class PdfTextError extends Error {}

export async function extractPdfText(data: Uint8Array): Promise<string> {
  const task = getDocument({ data, isEvalSupported: false })
  try {
    const pdf = await task.promise
    const pages: string[] = []
    const pagesWithoutText: number[] = []

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber)
      try {
        const content = await page.getTextContent()
        const items = content.items.filter((item): item is TextItem => 'str' in item)
        let text = ''
        let previous: TextItem | undefined

        for (const item of items) {
          if (previous) {
            const verticalGap = Math.abs(previous.transform[5] - item.transform[5])
            const lineHeight = Math.max(previous.height, item.height, 1)
            if (verticalGap > lineHeight * 0.5) {
              const breaks = verticalGap > lineHeight * 1.5 ? '\n\n' : '\n'
              text = text.replace(/\n*$/, '') + breaks
            } else if (!text.endsWith('\n') && !/\s$/.test(text) && !/^\s/.test(item.str)) {
              const horizontalGap = item.transform[4] - (previous.transform[4] + previous.width)
              if (horizontalGap > lineHeight * 0.15) text += ' '
            }
          }
          text += item.str
          if (item.hasEOL && !text.endsWith('\n')) text += '\n'
          previous = item
        }

        if (!text.trim()) pagesWithoutText.push(pageNumber)
        pages.push(text.trim())
      } finally {
        page.cleanup()
      }
    }

    if (pagesWithoutText.length > 0) {
      const listed = pagesWithoutText.slice(0, 20).join(', ')
      const remaining = pagesWithoutText.length > 20 ? ` and ${pagesWithoutText.length - 20} more` : ''
      throw new PdfTextError(`No extractable text on PDF ${pagesWithoutText.length === 1 ? 'page' : 'pages'} ${listed}${remaining}. Scanned and blank pages are not supported; use a text-based PDF without blank pages.`)
    }
    return pages.join('\n').trim()
  } catch (error) {
    if (error instanceof Error && (error.name === 'InvalidPDFException' || error.name === 'PasswordException')) {
      throw new PdfTextError('The PDF is invalid or password-protected. Choose a valid, unprotected PDF.')
    }
    throw error
  } finally {
    await task.destroy()
  }
}
