import { RotateCw, FileText, LayoutGrid, Hash } from 'lucide-react'

export const pdfUtilities = {
  'rotate-pdf': { ns: 'rotatePdf', Icon: RotateCw, resultKey: 'rotateResult', store: {} },
  'pdf-to-text': { ns: 'pdfToText', Icon: FileText, resultKey: 'pdfTextResult', store: {} },
  'organize-pdf': { ns: 'organizePdf', Icon: LayoutGrid, resultKey: 'organizeResult', store: {} },
  'add-page-numbers': { ns: 'addPageNumbers', Icon: Hash, resultKey: 'pageNumbersResult', store: {} },
}
