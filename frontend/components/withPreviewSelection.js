import { useEffect, useState } from 'react'
import { restorePreview } from '../lib/previewSelection'

// Existing preview components read their store in the first mount effect.
// Finish restoring before mounting them so they cannot redirect prematurely.
export default function withPreviewSelection(Page, tool, store) {
  return function PreviewSelection(props) {
    const [ready, setReady] = useState(false)
    useEffect(() => {
      let active = true
      restorePreview(tool, store).catch(() => {}).finally(() => {
        if (active) setReady(true)
      })
      return () => { active = false }
    }, [])
    return ready ? <Page {...props} /> : <div role="status" aria-busy="true" />
  }
}
