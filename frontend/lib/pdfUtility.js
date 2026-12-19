import { RotateCw, FileText, Hash } from 'lucide-react'

export const pdfUtilities = {
  'rotate-pdf': { ns: 'rotatePdf', Icon: RotateCw, resultKey: 'rotateResult', store: {} },
  'pdf-to-text': { ns: 'pdfToText', Icon: FileText, resultKey: 'pdfTextResult', store: {} },
  'add-page-numbers': { ns: 'addPageNumbers', Icon: Hash, resultKey: 'pageNumbersResult', store: {} },
}
