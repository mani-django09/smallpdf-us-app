import { useEffect, useState } from 'react'
import { getApiUrl } from '../lib/getApiUrl'

export default function useDeveloperPlans() {
  const [data, setData] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    fetch(getApiUrl() + '/api/developer-plans', { signal: controller.signal })
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(setData).catch(() => { if (!controller.signal.aborted) setData(false) })
    return () => controller.abort()
  }, [])
  return data
}
