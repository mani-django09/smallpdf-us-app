import { openPdf } from './signPdf'

export async function inspectPdf(file) {
  const doc = await openPdf(file)
  try {
    if (!doc.numPages) throw new Error('No pages')
    await doc.getPage(1)
    return doc.numPages
  } finally {
    await doc.destroy()
  }
}
