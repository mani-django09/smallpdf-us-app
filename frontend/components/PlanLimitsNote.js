// components/PlanLimitsNote.js
// One line shown INSIDE every upload box, before a file is chosen:
// size limit, file count, page limit (OCR) and how long files are kept, for the
// visitor's current plan. Numbers come from lib/planLimits.js, the same table the
// size/batch guards and the pricing page use, so they cannot drift apart.
import Link from 'next/link'
import { useAuth } from '../context/AuthContext'
import { useTranslations } from '../lib/i18n'
import { describeLimits, planKey } from '../lib/planLimits'

// total, perFile, files, one, any, pages, daily, keep, more
const TX = {
  en: ['Up to {n} MB total', 'Up to {n} MB per file', 'up to {n} files', '1 file at a time', 'any number of files', 'max {n} pages', '{n} conversions/day', 'files kept {n} h', 'See all limits'],
  de: ['Bis zu {n} MB insgesamt', 'Bis zu {n} MB pro Datei', 'bis zu {n} Dateien', '1 Datei auf einmal', 'beliebig viele Dateien', 'max. {n} Seiten', '{n} Konvertierungen/Tag', 'Dateien {n} Std. gespeichert', 'Alle Limits ansehen'],
  fr: ['Jusqu’à {n} Mo au total', 'Jusqu’à {n} Mo par fichier', 'jusqu’à {n} fichiers', '1 fichier à la fois', 'nombre de fichiers illimité', '{n} pages max.', '{n} conversions/jour', 'fichiers conservés {n} h', 'Voir toutes les limites'],
  es: ['Hasta {n} MB en total', 'Hasta {n} MB por archivo', 'hasta {n} archivos', '1 archivo a la vez', 'cualquier cantidad de archivos', 'máx. {n} páginas', '{n} conversiones/día', 'archivos guardados {n} h', 'Ver todos los límites'],
  it: ['Fino a {n} MB in totale', 'Fino a {n} MB per file', 'fino a {n} file', '1 file alla volta', 'qualsiasi numero di file', 'max {n} pagine', '{n} conversioni/giorno', 'file conservati {n} h', 'Vedi tutti i limiti'],
  pt: ['Até {n} MB no total', 'Até {n} MB por arquivo', 'até {n} arquivos', '1 arquivo por vez', 'qualquer quantidade de arquivos', 'máx. {n} páginas', '{n} conversões/dia', 'arquivos mantidos {n} h', 'Ver todos os limites'],
  id: ['Maks. {n} MB total', 'Maks. {n} MB per file', 'hingga {n} file', '1 file sekali proses', 'jumlah file tanpa batas', 'maks. {n} halaman', '{n} konversi/hari', 'file disimpan {n} jam', 'Lihat semua batas'],
  vi: ['Tối đa {n} MB tổng cộng', 'Tối đa {n} MB mỗi tệp', 'tối đa {n} tệp', '1 tệp mỗi lần', 'không giới hạn số tệp', 'tối đa {n} trang', '{n} lượt chuyển đổi/ngày', 'tệp lưu {n} giờ', 'Xem tất cả giới hạn'],
  hi: ['कुल {n} MB तक', 'प्रति फ़ाइल {n} MB तक', '{n} फ़ाइलों तक', 'एक बार में 1 फ़ाइल', 'फ़ाइलों की कोई सीमा नहीं', 'अधिकतम {n} पेज', '{n} रूपांतरण/दिन', 'फ़ाइलें {n} घंटे रखी जाती हैं', 'सभी सीमाएँ देखें'],
  ar: ['حتى {n} ميغابايت إجمالاً', 'حتى {n} ميغابايت لكل ملف', 'حتى {n} ملفات', 'ملف واحد في كل مرة', 'عدد غير محدود من الملفات', 'بحد أقصى {n} صفحات', '{n} تحويلات/يوم', 'تُحفظ الملفات {n} ساعة', 'عرض كل الحدود'],
  tr: ['Toplam {n} MB’a kadar', 'Dosya başına {n} MB’a kadar', '{n} dosyaya kadar', 'Tek seferde 1 dosya', 'sınırsız dosya sayısı', 'en fazla {n} sayfa', 'günde {n} dönüşüm', 'dosyalar {n} saat saklanır', 'Tüm limitleri gör'],
  ru: ['До {n} МБ всего', 'До {n} МБ на файл', 'до {n} файлов', '1 файл за раз', 'любое количество файлов', 'макс. {n} стр.', '{n} конвертаций в день', 'файлы хранятся {n} ч', 'Все лимиты'],
  pl: ['Do {n} MB łącznie', 'Do {n} MB na plik', 'do {n} plików', '1 plik naraz', 'dowolna liczba plików', 'maks. {n} stron', '{n} konwersji dziennie', 'pliki przechowywane {n} godz.', 'Zobacz wszystkie limity'],
  ja: ['合計{n} MBまで', '1ファイル{n} MBまで', '最大{n}ファイル', '一度に1ファイル', 'ファイル数無制限', '最大{n}ページ', '1日{n}回まで', 'ファイル保存{n}時間', 'すべての上限を見る'],
}

const fill = (s, n) => s.replace('{n}', n)

export default function PlanLimitsNote({ tool, className = '' }) {
  const { user } = useAuth()
  const { locale } = useTranslations()
  const L = TX[locale] || TX.en
  const plan = planKey(user)
  const d = describeLimits(tool, plan)

  const parts = []
  parts.push(fill(d.totalMb == null ? L[1] : L[0], d.totalMb == null ? d.perFileMb : d.totalMb))
  if (d.maxFiles != null) parts.push(d.unlimitedFiles ? L[4] : d.maxFiles === 1 ? L[3] : fill(L[2], d.maxFiles))
  if (d.ocrMaxPages) parts.push(fill(L[5], d.ocrMaxPages))
  if (d.dailyConversions) parts.push(fill(L[6], d.dailyConversions))
  parts.push(fill(L[7], d.retentionHours))

  return (
    <p
      className={`mb-3 text-center text-[13px] leading-relaxed text-slate-600 ${className}`}
      data-testid="plan-limits-note"
      onClick={(e) => e.stopPropagation()}
    >
      {parts.join(' · ')}{' · '}
      <Link href={locale && locale !== 'en' ? `/${locale}/pricing` : '/pricing'} className="underline hover:text-slate-700">
        {L[8]}
      </Link>
    </p>
  )
}
