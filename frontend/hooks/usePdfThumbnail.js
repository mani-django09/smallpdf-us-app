// hooks/usePdfThumbnail.js
// Uses the bundled PDF.js engine and
// exposes a generateThumbnail(file) helper that renders the first page of a PDF
// File object to a small JPEG data URL — for "preview before download" UIs.

import { useCallback } from 'react'
import { openPdf } from '../lib/signPdf'

export function usePdfThumbnail() {
  // Returns { thumbnail: dataURL|null, pageCount: number }
  const generateThumbnail = useCallback(async (file, scale = 0.5) => {
    if (!file) return { thumbnail: null, pageCount: 0 }
    let pdf
    try {
      pdf = await openPdf(file)
      const page = await pdf.getPage(1)
      const viewport = page.getViewport({ scale })

      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')
      canvas.width = viewport.width
      canvas.height = viewport.height

      await page.render({ canvasContext: context, viewport }).promise

      return {
        thumbnail: canvas.toDataURL('image/jpeg', 0.7),
        pageCount: pdf.numPages,
      }
    } catch (_) {
      return { thumbnail: null, pageCount: 0 }
    } finally { await pdf?.destroy() }
  }, [])

  return { ready: true, generateThumbnail }
}
