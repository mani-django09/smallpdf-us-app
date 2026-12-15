// components/CompressVerify.js
// "Check your result" card on the Compress PDF result page:
//   1. original -> final size per file and whether the target KB limit passed
//   2. a readable preview of the compressed PDF (page by page, zoomable)
//   3. when the limit is missed (or the user wants another size): change the
//      target or remove pages, and compress again right here.
// Compressing again uses the ORIGINAL files kept in this browser (lib/fileStash);
// nothing is re-uploaded unless the user presses the button.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, X, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, ExternalLink, RefreshCw, Loader2, Trash2 } from 'lucide-react'
import { unzipSync } from 'fflate'
import Link from 'next/link'
import { useTranslations } from '../lib/i18n'
import { usePdfPages } from '../hooks/usePdfPages'
import { getApiUrl } from '../lib/getApiUrl'
import { stashFiles } from '../lib/fileStash'
import { goToDownload } from '../lib/fullPageNav'
import { useLocalizedRouter } from '../lib/useLocalizedRouter'

const PRESETS = [20, 50, 100, 200, 500]

// 0 title, 1 pass, 2 fail, 3 preview, 4 pageOf, 5 zoomIn, 6 zoomOut, 7 openFull, 8 fixTitle, 9 changeTarget,
// 10 customKB, 11 again, 12 removePages, 13 pickPages, 14 removeBtn, 15 working, 16 noOriginal, 17 failed, 18 uploadAgain
const TX = {
  en: ['Check your result', 'Passed: {size} is under your {kb} KB limit', 'Not passed: {size} is {by} over your {kb} KB limit', 'Preview', 'Page {n} of {total}', 'Zoom in', 'Zoom out', 'Open full size', 'Over the limit? Fix it here', 'Change target size', 'Custom (KB)', 'Compress again', 'Or remove pages', 'Select the pages to remove', 'Remove {n} and compress again', 'Compressing again…', 'The original file is no longer saved in this browser, so it cannot be compressed again here.', 'Could not compress again. Please try again.', 'Upload it again'],
  de: ['Ergebnis prüfen', 'Bestanden: {size} liegt unter deinem Limit von {kb} KB', 'Nicht bestanden: {size} liegt {by} über deinem Limit von {kb} KB', 'Vorschau', 'Seite {n} von {total}', 'Vergrößern', 'Verkleinern', 'In voller Größe öffnen', 'Über dem Limit? Hier beheben', 'Zielgröße ändern', 'Eigene (KB)', 'Erneut komprimieren', 'Oder Seiten entfernen', 'Seiten zum Entfernen auswählen', '{n} entfernen und erneut komprimieren', 'Wird erneut komprimiert…', 'Die Originaldatei ist nicht mehr in diesem Browser gespeichert und kann hier nicht erneut komprimiert werden.', 'Erneutes Komprimieren fehlgeschlagen. Bitte versuche es noch einmal.', 'Erneut hochladen'],
  fr: ['Vérifiez le résultat', 'Réussi : {size} est sous votre limite de {kb} Ko', 'Échec : {size} dépasse votre limite de {kb} Ko de {by}', 'Aperçu', 'Page {n} sur {total}', 'Zoom avant', 'Zoom arrière', 'Ouvrir en taille réelle', 'Au-dessus de la limite ? Corrigez ici', 'Changer la taille cible', 'Personnalisée (Ko)', 'Compresser à nouveau', 'Ou supprimer des pages', 'Sélectionnez les pages à supprimer', 'Supprimer {n} et compresser à nouveau', 'Nouvelle compression…', 'Le fichier d’origine n’est plus enregistré dans ce navigateur, il ne peut pas être recompressé ici.', 'Impossible de compresser à nouveau. Veuillez réessayer.', 'Le réimporter'],
  es: ['Revisa el resultado', 'Cumple: {size} está por debajo de tu límite de {kb} KB', 'No cumple: {size} supera tu límite de {kb} KB por {by}', 'Vista previa', 'Página {n} de {total}', 'Acercar', 'Alejar', 'Abrir a tamaño completo', '¿Pasa del límite? Corrígelo aquí', 'Cambiar el tamaño objetivo', 'Personalizado (KB)', 'Comprimir de nuevo', 'O quita páginas', 'Selecciona las páginas que quieres quitar', 'Quitar {n} y comprimir de nuevo', 'Comprimiendo de nuevo…', 'El archivo original ya no está guardado en este navegador, así que no se puede comprimir de nuevo aquí.', 'No se pudo comprimir de nuevo. Inténtalo otra vez.', 'Súbelo de nuevo'],
  it: ['Controlla il risultato', 'Superato: {size} è sotto il tuo limite di {kb} KB', 'Non superato: {size} supera il tuo limite di {kb} KB di {by}', 'Anteprima', 'Pagina {n} di {total}', 'Ingrandisci', 'Riduci', 'Apri a dimensione intera', 'Sopra il limite? Correggi qui', 'Cambia la dimensione obiettivo', 'Personalizzata (KB)', 'Comprimi di nuovo', 'Oppure rimuovi pagine', 'Seleziona le pagine da rimuovere', 'Rimuovi {n} e comprimi di nuovo', 'Compressione in corso…', 'Il file originale non è più salvato in questo browser, quindi non può essere ricompresso qui.', 'Impossibile comprimere di nuovo. Riprova.', 'Caricalo di nuovo'],
  pt: ['Confira o resultado', 'Aprovado: {size} está abaixo do seu limite de {kb} KB', 'Reprovado: {size} passa {by} do seu limite de {kb} KB', 'Pré-visualização', 'Página {n} de {total}', 'Ampliar', 'Reduzir', 'Abrir em tamanho real', 'Acima do limite? Corrija aqui', 'Alterar o tamanho alvo', 'Personalizado (KB)', 'Comprimir novamente', 'Ou remova páginas', 'Selecione as páginas a remover', 'Remover {n} e comprimir novamente', 'Comprimindo novamente…', 'O arquivo original não está mais salvo neste navegador, então não pode ser comprimido novamente aqui.', 'Não foi possível comprimir novamente. Tente de novo.', 'Enviar de novo'],
  id: ['Periksa hasilnya', 'Lolos: {size} di bawah batas {kb} KB Anda', 'Belum lolos: {size} melebihi batas {kb} KB Anda sebesar {by}', 'Pratinjau', 'Halaman {n} dari {total}', 'Perbesar', 'Perkecil', 'Buka ukuran penuh', 'Melebihi batas? Perbaiki di sini', 'Ubah ukuran target', 'Kustom (KB)', 'Kompres lagi', 'Atau hapus halaman', 'Pilih halaman yang akan dihapus', 'Hapus {n} lalu kompres lagi', 'Mengompres lagi…', 'File asli tidak lagi tersimpan di browser ini, jadi tidak bisa dikompres ulang di sini.', 'Gagal mengompres lagi. Silakan coba lagi.', 'Unggah ulang'],
  vi: ['Kiểm tra kết quả', 'Đạt: {size} dưới giới hạn {kb} KB của bạn', 'Chưa đạt: {size} vượt giới hạn {kb} KB của bạn {by}', 'Xem trước', 'Trang {n} / {total}', 'Phóng to', 'Thu nhỏ', 'Mở kích thước đầy đủ', 'Vượt giới hạn? Sửa tại đây', 'Đổi dung lượng mục tiêu', 'Tùy chỉnh (KB)', 'Nén lại', 'Hoặc xóa bớt trang', 'Chọn các trang cần xóa', 'Xóa {n} và nén lại', 'Đang nén lại…', 'Tệp gốc không còn được lưu trong trình duyệt này nên không thể nén lại tại đây.', 'Không thể nén lại. Vui lòng thử lại.', 'Tải lên lại'],
  hi: ['नतीजा जाँचें', 'पास: {size} आपकी {kb} KB सीमा से कम है', 'पास नहीं: {size} आपकी {kb} KB सीमा से {by} ज़्यादा है', 'प्रीव्यू', 'पेज {n} / {total}', 'ज़ूम इन', 'ज़ूम आउट', 'पूरे आकार में खोलें', 'सीमा से ऊपर? यहीं ठीक करें', 'लक्ष्य साइज़ बदलें', 'कस्टम (KB)', 'फिर से कंप्रेस करें', 'या पेज हटाएँ', 'हटाने के लिए पेज चुनें', '{n} हटाएँ और फिर से कंप्रेस करें', 'फिर से कंप्रेस हो रहा है…', 'मूल फ़ाइल इस ब्राउज़र में अब सहेजी नहीं है, इसलिए यहाँ दोबारा कंप्रेस नहीं हो सकती।', 'दोबारा कंप्रेस नहीं हो सका। कृपया फिर कोशिश करें।', 'फिर से अपलोड करें'],
  ar: ['تحقق من النتيجة', 'نجح: {size} أقل من حدك البالغ {kb} ك.ب', 'لم ينجح: {size} يتجاوز حدك البالغ {kb} ك.ب بمقدار {by}', 'معاينة', 'صفحة {n} من {total}', 'تكبير', 'تصغير', 'فتح بالحجم الكامل', 'تجاوزت الحد؟ أصلحه هنا', 'تغيير الحجم المستهدف', 'مخصص (ك.ب)', 'ضغط مرة أخرى', 'أو احذف صفحات', 'اختر الصفحات المراد حذفها', 'حذف {n} والضغط مرة أخرى', 'جارٍ الضغط مرة أخرى…', 'لم يعد الملف الأصلي محفوظًا في هذا المتصفح، لذا لا يمكن ضغطه مرة أخرى هنا.', 'تعذّر الضغط مرة أخرى. حاول مجددًا.', 'ارفعه مرة أخرى'],
  tr: ['Sonucu kontrol edin', 'Geçti: {size}, {kb} KB sınırınızın altında', 'Geçmedi: {size}, {kb} KB sınırınızı {by} aşıyor', 'Önizleme', 'Sayfa {n} / {total}', 'Yakınlaştır', 'Uzaklaştır', 'Tam boyutta aç', 'Sınırı aştı mı? Buradan düzeltin', 'Hedef boyutu değiştir', 'Özel (KB)', 'Tekrar sıkıştır', 'Ya da sayfa silin', 'Silinecek sayfaları seçin', '{n} sil ve tekrar sıkıştır', 'Tekrar sıkıştırılıyor…', 'Orijinal dosya bu tarayıcıda artık kayıtlı değil, bu yüzden burada yeniden sıkıştırılamaz.', 'Tekrar sıkıştırılamadı. Lütfen yeniden deneyin.', 'Yeniden yükle'],
  ru: ['Проверьте результат', 'Пройдено: {size} меньше вашего лимита {kb} КБ', 'Не пройдено: {size} превышает ваш лимит {kb} КБ на {by}', 'Просмотр', 'Страница {n} из {total}', 'Увеличить', 'Уменьшить', 'Открыть в полном размере', 'Выше лимита? Исправьте здесь', 'Изменить целевой размер', 'Свой (КБ)', 'Сжать ещё раз', 'Или удалите страницы', 'Выберите страницы для удаления', 'Удалить {n} и сжать ещё раз', 'Повторное сжатие…', 'Исходный файл больше не хранится в этом браузере, поэтому его нельзя сжать повторно здесь.', 'Не удалось сжать повторно. Попробуйте ещё раз.', 'Загрузить заново'],
  pl: ['Sprawdź wynik', 'Zaliczone: {size} mieści się w limicie {kb} KB', 'Niezaliczone: {size} przekracza limit {kb} KB o {by}', 'Podgląd', 'Strona {n} z {total}', 'Powiększ', 'Pomniejsz', 'Otwórz w pełnym rozmiarze', 'Powyżej limitu? Napraw tutaj', 'Zmień docelowy rozmiar', 'Własny (KB)', 'Skompresuj ponownie', 'Albo usuń strony', 'Zaznacz strony do usunięcia', 'Usuń {n} i skompresuj ponownie', 'Ponowna kompresja…', 'Oryginalny plik nie jest już zapisany w tej przeglądarce, więc nie można go tu ponownie skompresować.', 'Nie udało się skompresować ponownie. Spróbuj jeszcze raz.', 'Wgraj go ponownie'],
  ja: ['結果を確認', '合格：{size}は上限{kb} KB以内です', '不合格：{size}は上限{kb} KBを{by}超えています', 'プレビュー', '{n} / {total}ページ', '拡大', '縮小', '原寸大で開く', '上限を超えた？ここで修正', '目標サイズを変更', 'カスタム（KB）', 'もう一度圧縮', 'またはページを削除', '削除するページを選択', '{n}を削除して再圧縮', '再圧縮中…', '元のファイルはこのブラウザに保存されていないため、ここでは再圧縮できません。', '再圧縮できませんでした。もう一度お試しください。', '再アップロード'],
}
const fill = (s, v) => Object.entries(v || {}).reduce((a, [k, x]) => a.replaceAll(`{${k}}`, x), s)

function fmt(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  return `${(bytes / 1024).toFixed(1)} KB`
}

export default function CompressVerify({ result, jobId, originals, originalsChecked }) {
  const { t, locale } = useTranslations()
  const router = useLocalizedRouter()
  const L = TX[locale] || TX.en
  const { ready, } = usePdfPages()

  const files = result?.files?.length ? result.files : []
  const target = Number(result?.targetSizeKB) || 0
  const targetBytes = target * 1024
  const total = Number(result?.compressedSize) || 0
  const hasTarget = target > 0
  const passed = hasTarget && files.length
    ? files.every((f) => f.compressedSize <= targetBytes)
    : hasTarget ? total <= targetBytes : null
  const overBy = hasTarget ? Math.max(0, Math.max(...(files.length ? files.map((f) => f.compressedSize) : [total])) - targetBytes) : 0

  // ── Preview ────────────────────────────────────────────────────────────────
  const [pdfEntries, setPdfEntries] = useState([]) // [{ name, blob }]
  const [entryIdx, setEntryIdx] = useState(0)
  const [pdfDoc, setPdfDoc] = useState(null)
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(1)
  const [thumbs, setThumbs] = useState([])
  const [loadErr, setLoadErr] = useState(false)
  const canvasRef = useRef(null)

  useEffect(() => {
    if (!jobId) return
    let dead = false
    ;(async () => {
      try {
        const res = await fetch(`${getApiUrl()}/api/download-compressed/${jobId}`)
        if (!res.ok) throw new Error(String(res.status))
        const blob = await res.blob()
        const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer())
        const isZip = head[0] === 0x50 && head[1] === 0x4b
        let list = [{ name: files[0]?.originalName || 'compressed.pdf', blob }]
        if (isZip) {
          const un = unzipSync(new Uint8Array(await blob.arrayBuffer()))
          list = Object.keys(un).filter((n) => n.toLowerCase().endsWith('.pdf'))
            .map((n) => ({ name: n.split('/').pop(), blob: new Blob([un[n]], { type: 'application/pdf' }) }))
        }
        if (!dead) setPdfEntries(list)
      } catch (_) { if (!dead) setLoadErr(true) }
    })()
    return () => { dead = true }
  }, [jobId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const entry = pdfEntries[entryIdx]
    if (!ready || !entry || !window.pdfjsLib) return
    let dead = false
    setPdfDoc(null); setThumbs([]); setPage(1)
    ;(async () => {
      try {
        const doc = await window.pdfjsLib.getDocument({ data: await entry.blob.arrayBuffer(), isEvalSupported: false }).promise
        if (dead) return
        setPdfDoc(doc)
        // small thumbnails (also used to pick pages to remove); capped for very long files
        const out = []
        for (let n = 1; n <= Math.min(doc.numPages, 150); n++) {
          const pg = await doc.getPage(n)
          const vp0 = pg.getViewport({ scale: 1 })
          const vp = pg.getViewport({ scale: 110 / vp0.width })
          const c = document.createElement('canvas')
          c.width = Math.round(vp.width); c.height = Math.round(vp.height)
          await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise
          out.push(c.toDataURL('image/jpeg', 0.7))
          if (dead) return
          if (n % 6 === 0 || n === doc.numPages) setThumbs([...out])
        }
        if (!dead) setThumbs(out)
      } catch (_) { if (!dead) setLoadErr(true) }
    })()
    return () => { dead = true }
  }, [ready, pdfEntries, entryIdx])

  // main page, re-rendered for page / zoom changes
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return
    let dead = false
    ;(async () => {
      const pg = await pdfDoc.getPage(page)
      const base = pg.getViewport({ scale: 1 })
      const box = canvasRef.current.parentElement
      const fit = Math.max(240, (box?.clientWidth || 640) - 28)
      const scale = Math.min(3, (fit / base.width) * zoom) * (window.devicePixelRatio > 1 ? 1.5 : 1)
      const vp = pg.getViewport({ scale })
      const c = canvasRef.current
      if (!c || dead) return
      c.width = Math.round(vp.width); c.height = Math.round(vp.height)
      c.style.width = `${Math.round(vp.width / (window.devicePixelRatio > 1 ? 1.5 : 1))}px`
      await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise
    })().catch(() => {})
    return () => { dead = true }
  }, [pdfDoc, page, zoom])

  const openFull = () => {
    const e = pdfEntries[entryIdx]
    if (e) window.open(URL.createObjectURL(e.blob), '_blank', 'noopener')
  }

  // ── Fix panel: new target / remove pages, then compress the originals again ──
  const [open, setOpen] = useState(false)
  const [newTarget, setNewTarget] = useState(target || 100)
  const [custom, setCustom] = useState('')
  const [remove, setRemove] = useState([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { if (passed === false) setOpen(true) }, [passed])

  const canRedo = !!originals?.length
  const singleFile = originals?.length === 1
  const toggleRemove = (n) => setRemove((r) => (r.includes(n) ? r.filter((x) => x !== n) : [...r, n]))

  const recompress = async () => {
    if (!canRedo || busy) return
    setBusy(true); setErr('')
    try {
      const kb = Math.round(Number(custom) || newTarget)
      const fd = new FormData()
      originals.forEach((f) => fd.append('files', f, f.name))
      fd.append('targetSizeKB', String(kb))
      if (singleFile && remove.length && remove.length < (pdfDoc?.numPages || 0)) fd.append('removePages', remove.slice().sort((a, b) => a - b).join(','))
      const res = await fetch(`${getApiUrl()}/api/compress-pdf-batch`, { method: 'POST', body: fd })
      const body = await res.json().catch(() => null)
      if (!res.ok || !body?.jobId) throw new Error(body?.message || 'failed')
      sessionStorage.setItem('pdfCompressResult', JSON.stringify({
        ...body,
        fileCount: originals.length,
        fileName: originals[0]?.name,
        totalOriginalSize: originals.reduce((a, f) => a + f.size, 0),
        targetSizeKB: kb,
      }))
      await stashFiles(body.jobId, originals)
      goToDownload(router, `/compress-pdf/download?jobId=${body.jobId}`)
    } catch (e) {
      setErr(L[17]); setBusy(false)
    }
  }

  if (!result) return null
  return (
    <section className="mt-6 rounded-[20px] border-2 border-[#14130F]/10 p-4 sm:p-5" aria-label={L[0]} data-testid="compress-verify">
      <h3 className="text-base font-bold text-[#14130F] mb-3">{L[0]}</h3>

      {/* 1. sizes + limit check */}
      {hasTarget && (
        <div role="status" className={`mb-3 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm font-semibold ${passed ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
          {passed ? <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : <X className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
          <span>
            {passed
              ? fill(L[1], { size: fmt(Math.max(...(files.length ? files.map((f) => f.compressedSize) : [total]))), kb: target })
              : fill(L[2], { size: fmt(Math.max(...(files.length ? files.map((f) => f.compressedSize) : [total]))), by: fmt(overBy), kb: target })}
          </span>
        </div>
      )}
      {passed === false && result?.minSizeKB > 0 && (
        <p className="-mt-1 mb-3 text-xs text-slate-600">{t('compressPdf.download.targetMissedMin', { kb: target, min: result.minSizeKB })}</p>
      )}
      {files.length > 0 && (
        <ul className="mb-4 divide-y divide-slate-100 rounded-lg border border-slate-100 text-sm">
          {files.map((f, i) => {
            const ok = !hasTarget || f.compressedSize <= targetBytes
            return (
              <li key={i} className="flex items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-slate-700" title={f.originalName}>{f.originalName}</span>
                <span className="whitespace-nowrap text-slate-400 line-through">{fmt(f.originalSize)}</span>
                <span aria-hidden="true">→</span>
                <span className={`whitespace-nowrap font-bold ${ok ? 'text-emerald-600' : 'text-amber-600'}`}>{fmt(f.compressedSize)}</span>
                {hasTarget && (ok ? <Check className="h-4 w-4 text-emerald-600" aria-label="ok" /> : <X className="h-4 w-4 text-amber-600" aria-label="over" />)}
              </li>
            )
          })}
        </ul>
      )}

      {/* 2. readable preview */}
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-slate-800">{L[3]}</span>
        {pdfEntries.length > 1 && (
          <select value={entryIdx} onChange={(e) => setEntryIdx(Number(e.target.value))} className="max-w-[12rem] truncate rounded border border-slate-300 px-1.5 py-1 text-xs">
            {pdfEntries.map((e, i) => <option key={i} value={i}>{e.name}</option>)}
          </select>
        )}
        <span className="flex-1" />
        {pdfDoc && (
          <>
            <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} aria-label="‹" className="rounded border border-slate-300 p-1 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
            <span className="text-xs tabular-nums text-slate-600">{fill(L[4], { n: page, total: pdfDoc.numPages })}</span>
            <button type="button" onClick={() => setPage((p) => Math.min(pdfDoc.numPages, p + 1))} disabled={page >= pdfDoc.numPages} aria-label="›" className="rounded border border-slate-300 p-1 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
            <button type="button" onClick={() => setZoom((z) => Math.max(1, +(z - 0.5).toFixed(1)))} disabled={zoom <= 1} title={L[6]} aria-label={L[6]} className="rounded border border-slate-300 p-1 disabled:opacity-40"><ZoomOut className="h-4 w-4" /></button>
            <button type="button" onClick={() => setZoom((z) => Math.min(3, +(z + 0.5).toFixed(1)))} disabled={zoom >= 3} title={L[5]} aria-label={L[5]} className="rounded border border-slate-300 p-1 disabled:opacity-40"><ZoomIn className="h-4 w-4" /></button>
            <button type="button" onClick={openFull} title={L[7]} aria-label={L[7]} className="rounded border border-slate-300 p-1"><ExternalLink className="h-4 w-4" /></button>
          </>
        )}
      </div>
      <div className="max-h-[520px] overflow-auto rounded-lg border border-slate-200 bg-slate-100 p-2 text-center" style={{ minHeight: 160 }}>
        {loadErr ? null : !pdfDoc ? <Loader2 className="mx-auto my-12 h-6 w-6 animate-spin text-slate-400" aria-hidden="true" /> : <canvas ref={canvasRef} className="mx-auto bg-white shadow" />}
      </div>

      {/* 3. fix it here */}
      <div className="mt-4 border-t border-slate-100 pt-3">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="text-sm font-semibold text-[#14130F] underline underline-offset-2">
          {passed === false ? L[8] : L[9]}
        </button>
        {open && (
          <div className="mt-3 space-y-4">
            {!canRedo ? (
              <p className="text-sm text-slate-600">
                {originalsChecked ? L[16] : '…'}{' '}
                {originalsChecked && <Link href="/compress-pdf" className="font-semibold underline">{L[18]}</Link>}
              </p>
            ) : (
              <>
                <div>
                  <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{L[9]}</div>
                  <div className="flex flex-wrap items-center gap-2">
                    {PRESETS.map((kb) => (
                      <button key={kb} type="button" onClick={() => { setNewTarget(kb); setCustom('') }}
                        className={`rounded-full border-2 px-3 py-1.5 text-sm font-semibold ${!custom && newTarget === kb ? 'border-[#14130F] bg-[#14130F] text-white' : 'border-[#14130F]/20 bg-white text-[#14130F] hover:border-[#14130F]'}`}>
                        {kb} KB
                      </button>
                    ))}
                    <input type="number" min="5" inputMode="numeric" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={L[10]}
                      className="w-28 rounded-lg border border-slate-300 px-2 py-1.5 text-sm" aria-label={L[10]} />
                  </div>
                </div>

                {singleFile && thumbs.length > 1 && (
                  <div>
                    <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{L[12]}</div>
                    <p className="mb-2 text-xs text-slate-500">{L[13]}</p>
                    <ul className="grid max-h-56 grid-cols-4 gap-2 overflow-auto sm:grid-cols-6">
                      {thumbs.map((src, i) => {
                        const n = i + 1, on = remove.includes(n)
                        return (
                          <li key={n}>
                            <button type="button" onClick={() => toggleRemove(n)} aria-pressed={on} aria-label={`${n}`}
                              className={`relative block w-full overflow-hidden rounded border-2 ${on ? 'border-[#D6293E]' : 'border-slate-200'}`}>
                              <img src={src} alt="" className={`block w-full ${on ? 'opacity-40' : ''}`} />
                              <span className="absolute left-0.5 top-0.5 rounded bg-slate-900/70 px-1 text-[10px] font-bold text-white">{n}</span>
                              {on && <Trash2 className="absolute inset-0 m-auto h-5 w-5 text-[#D6293E]" aria-hidden="true" />}
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )}

                {err && <p role="alert" className="text-sm font-medium text-red-700">{err}</p>}
                <button type="button" onClick={recompress} disabled={busy}
                  className="inline-flex items-center gap-2 rounded-full bg-[#14130F] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#2B5BFF] disabled:opacity-60">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
                  {busy ? L[15] : remove.length ? fill(L[14], { n: remove.length }) : L[11]}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
