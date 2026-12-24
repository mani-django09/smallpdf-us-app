import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { getApiUrl } from '../lib/getApiUrl'
import useDailyLimit from './useDailyLimit'

export default function useLocalPdfUsage(tool) {
  const { authFetch } = useAuth()
  const { handleDailyLimitError, DailyLimitGate } = useDailyLimit()

  async function countExport(retry) {
    const response = await authFetch(getApiUrl() + '/api/local-pdf-usage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool }),
    })
    if (response.status === 204) return true
    if (response.status === 429 && handleDailyLimitError(response, await response.json(), retry)) return false
    throw new Error('Could not confirm export allowance')
  }

  // Browser-only exports cannot recover their Blob after a hard reload.
  // If loading the result route stalls, offer the very same copy in place.
  const [copy, setCopy] = useState(null)
  const [href, setHref] = useState('')
  useEffect(() => {
    if (!copy) return
    let url
    const timer = setTimeout(() => {
      url = URL.createObjectURL(copy)
      setHref(url)
    }, 4000)
    return () => {
      clearTimeout(timer)
      if (url) URL.revokeObjectURL(url)
    }
  }, [copy])

  const fallback = label => href && copy && (
    <a href={href} download={copy.name} className="fixed bottom-24 inset-x-4 z-[9999] mx-auto max-w-sm rounded-xl bg-blue-700 p-4 text-center font-bold text-white">
      {label}
    </a>
  )
  return { countExport, DailyLimitGate, setCopy, fallback }
}
