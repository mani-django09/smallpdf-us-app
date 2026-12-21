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

  return { countExport, DailyLimitGate }
}
