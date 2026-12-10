// hooks/useFileSizeGuard.js
// Client-side file-size gate that mirrors the server limits.
//
// Usage in any tool page:
//
//   import { useFileSizeGuard } from '../hooks/useFileSizeGuard'
//
//   const { checkFiles, PremiumGateModal } = useFileSizeGuard('compress-pdf')
//
//   // Inside your file-drop / file-input handler:
//   const allowed = checkFiles(selectedFiles)   // returns true if OK, shows modal if not
//   if (!allowed) return
//   // ... proceed with upload
//
//   // At END of JSX return:
//   {PremiumGateModal}

import { useState, useCallback } from 'react'
import { useAuth } from '../context/AuthContext'
import PremiumModal from '../components/PremiumModal'
import { useTranslations } from '../lib/i18n'

// Limits live in lib/planLimits.js (single source, mirrored by the backend).
import { MAX_FILE_BYTES, FREE_DEFAULT, STARTER_DEFAULT, FREE_LIMITS, STARTER_LIMITS } from '../lib/planLimits'
export { FREE_LIMITS, STARTER_LIMITS }

function fmtMB(bytes) {
  const mb = bytes / (1024 * 1024)
  return mb >= 10 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`
}

/**
 * @param {string} toolName  e.g. 'compress-pdf'
 * @returns {{ checkFiles, handleApiError, PremiumGateModal }}
 *
 * handleApiError(response, files?) — call after every fetch().
 *   If the server returned 413 FILE_SIZE_LIMIT_EXCEEDED it opens the premium
 *   modal automatically, so the user sees an upgrade prompt instead of a
 *   generic "conversion failed" message.
 */
export function useFileSizeGuard(toolName) {
  const { user } = useAuth()
  const { t } = useTranslations()
  const [modalState, setModalState] = useState(null) // null | { isGuest, totalSize, limit }

  // Resolve the applicable limit based on user's plan
  const freeLimit    = FREE_LIMITS[toolName]    ?? FREE_DEFAULT
  const starterLimit = STARTER_LIMITS[toolName] ?? STARTER_DEFAULT
  const limit = (user?.plan === 'starter') ? starterLimit : freeLimit

  /**
   * Call this before uploading.
   * @param {File|File[]|FileList} files
   * @returns {boolean}  true = allowed, false = blocked (modal shown)
   */
  const checkFiles = useCallback((files) => {
    const fileArray = files instanceof FileList
      ? Array.from(files)
      : Array.isArray(files) ? files : [files]

    // No plan can upload a single file over 100 MB (server rejects it). Pro used
    // to pass here, upload e.g. 150 MB, and then get a generic error.
    const huge = fileArray.find((f) => (f?.size || 0) > MAX_FILE_BYTES)
    if (huge) {
      const msg = t('toolErrors.fileTooLarge', { name: huge.name })
      window.alert(msg === 'toolErrors.fileTooLarge' ? `"${huge.name}" is larger than 100 MB, the maximum per file.` : msg)
      return false
    }

    // Pro and Agency/Enterprise users bypass all plan size limits
    if (user && (user.plan === 'pro' || user.plan === 'agency' || user.plan === 'enterprise')) return true

    const totalSize = fileArray.reduce((s, f) => s + (f?.size || 0), 0)
    if (totalSize <= limit) return true

    // Over limit — show upgrade modal
    setModalState({
      isGuest:    !user,
      totalSize,
      limit,
      totalLabel: fmtMB(totalSize),
      limitLabel: fmtMB(limit),
    })
    return false
  }, [user, limit, t])

  const closeModal = useCallback(() => setModalState(null), [])

  /**
   * Call this after every API fetch response.
   * If the server rejected with 413 FILE_SIZE_LIMIT_EXCEEDED, open the
   * premium modal so the user sees an upgrade prompt right away.
   *
   * Usage:
   *   const result = await res.json()
   *   if (handleApiError(res, result)) return   // modal shown, stop processing
   *
   * @param {Response} response   — fetch Response object
   * @param {object}   [body]     — already-parsed JSON body (optional)
   * @returns {boolean}  true if the error was a size limit (modal shown)
   */
  const handleApiError = useCallback((response, body) => {
    if (response?.status !== 413) return false
    const error = body?.error || ''
    if (error !== 'FILE_SIZE_LIMIT_EXCEEDED' && error !== 'BATCH_LIMIT_EXCEEDED') return false

    const limitMB   = body?.limitMB   ? body.limitMB * 1024 * 1024   : limit
    const uploadMB  = body?.uploadedMB ? body.uploadedMB * 1024 * 1024 : limitMB + 1
    setModalState({
      isGuest:    !user,
      totalSize:  uploadMB,
      limit:      limitMB,
      totalLabel: fmtMB(uploadMB),
      limitLabel: fmtMB(limitMB),
    })
    return true
  }, [user, limit])

  // The modal element — drop this anywhere in your JSX (e.g. end of return block)
  const PremiumGateModal = modalState ? (
    <PremiumModal
      isOpen={true}
      onClose={closeModal}
      isGuest={modalState.isGuest}
      totalLabel={modalState.totalLabel}
      limitLabel={modalState.limitLabel}
      toolName={toolName}
    />
  ) : null

  return { checkFiles, handleApiError, PremiumGateModal }
}

export default useFileSizeGuard
