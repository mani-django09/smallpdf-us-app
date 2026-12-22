import { useKoreanCopy } from '../lib/i18n'
import { useState } from 'react'
import { operations } from '../lib/playground'
import { useAuth } from '../context/AuthContext'
import { getApiUrl } from '../lib/getApiUrl'

export function OperationPicker({ value, change }) {
  const ui = useKoreanCopy()
  return <fieldset className="w-full min-w-0 rounded-lg border bg-white p-3 text-sm">
    <legend className="px-1 font-medium">{ui("Operation access")}</legend>
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={value !== null} onChange={e => change(e.target.checked ? [] : null)}/>
      {ui("Limit this key to selected operations")}
    </label>
    {value !== null && <>
      <p className="my-2 text-xs text-slate-600">{ui("Select at least one. Every workflow step and batch operation must be allowed.")}</p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {[...operations, { id: 'templates/render', title: ui('Render PDF templates') }].map(({ id, title }) => <label key={id} className="flex items-center gap-2">
          <input type="checkbox" checked={value.includes(id)}
            onChange={e => change(e.target.checked ? [...value, id] : value.filter(op => op !== id))}/>{ui(title)}
        </label>)}
      </div>
    </>}
  </fieldset>
}

export default function ApiPermissions({ item, saved }) {
  const ui = useKoreanCopy()
  const { authFetch } = useAuth()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    setBusy(true)
    try {
      const response = await authFetch(getApiUrl() + '/api/keys/' + item.id + '/permissions', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ allowedOperations: value }),
      })
      const result = await response.json()
      if (!result.success) throw new Error(result.error || 'Could not save permissions.')
      saved(result.allowedOperations)
      setEditing(false)
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  if (!editing) return <button className="mt-2 text-xs font-semibold text-emerald-800 underline"
    onClick={() => { setValue(item.allowedOperations ?? null); setEditing(true); setError('') }}>
    {ui("Permissions ·")} {item.allowedOperations ? item.allowedOperations.length + (item.allowedOperations.length === 1 ? ' operation' : ' operations') : ui('All operations')}
  </button>
  return <fieldset disabled={busy} className="mt-2 min-w-0">
    <OperationPicker value={value} change={setValue}/>
    <p className="my-2 text-xs">{ui("Changes apply immediately to new requests, including those from deployed apps.")}</p>
    {error && <p role="alert" className="text-sm text-rose-700">{ui(error, 'Request failed')}</p>}
    <button disabled={value?.length === 0} onClick={save} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm text-white disabled:opacity-50">{ui("Save permissions")}</button>
    <button onClick={() => setEditing(false)} className="p-2 text-sm">{ui("Cancel")}</button>
  </fieldset>
}
