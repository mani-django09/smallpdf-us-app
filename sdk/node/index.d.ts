interface Single { file: string; output?: string }
type PageOptions = { page?: number; size?: number; start?: number; position?: 'top-right' | 'top-center' | 'bottom-right' | 'bottom-center'; outputFormat?: 'jpg' | 'png' | 'webp'; targetMode?: 'strict' | 'best-effort' }
interface Multiple { files: string[]; output?: string }
interface Render extends Single { quality?: 'standard' | 'high' | 'maximum' }
export interface Job {
  job_id: string
  status: 'queued' | 'processing' | 'completed' | 'failed'
  status_url: string
  download_url: string | null
  expires_at: number | null
  queue_position?: number | null
  code?: string | null
  webhook?: string | null
}

export interface Batch {
  batch_id: string
  status: 'queued' | 'processing' | 'completed' | 'partial' | 'failed'
  endpoint: string
  total: number
  status_url: string
  expires_at: number
  retry_of: string | null
}
export interface BatchStatus extends Batch {
  completed: number
  failed: number
  progress: number
  zip_url: string | null
  csv_url: string
  webhook: string | null
  items: (Job & { index: number; inputs: number })[]
}
export interface Result {
  data?: Uint8Array
  output?: string
  size: number
  contentType: string
  headers: Record<string, string>
  targetReached?: boolean
}
export class SmallPDFError extends Error {
  code: string
  status?: number
  headers: Record<string, string>
}
type DocumentOptions = { pageSize?: 'a4' | 'letter'; language?: 'eng' | 'eng+hin'; width?: number; height?: number; text?: string; opacity?: number }
type WorkflowOptions = DocumentOptions & { file: string; steps: string[]; angle?: number; targetKb?: number; quality?: number; password?: string }
export class SmallPDF {
  workflow(opts: WorkflowOptions & { background?: false; output?: string }): Promise<Result>
  workflow(opts: WorkflowOptions & { background: true; webhook?: boolean }): Promise<Job>
  htmlToPdf(opts: Single & Pick<DocumentOptions, 'pageSize'>): Promise<Result>
  pdfToExcel(opts: Single): Promise<Result>
  pdfToText(opts: Single): Promise<Result>
  ocrPdf(opts: Single & Pick<DocumentOptions, 'language'>): Promise<Result>
  resizeImage(opts: Single & ({ width: number; height?: number } | { width?: number; height: number })): Promise<Result>
  watermarkPdf(opts: Single & Pick<DocumentOptions, 'text' | 'opacity'>): Promise<Result>
  batch(operation: Parameters<SmallPDF['submit']>[0], options: { files: string[]; groups?: number[]; retryOf?: string;
    webhook?: boolean; angle?: number; password?: string; pages?: string; quality?: string | number; targetKb?: number } & DocumentOptions & PageOptions): Promise<Batch>
  getBatch(id: string): Promise<BatchStatus>
  downloadBatch(id: string, options?: { output?: string; report?: boolean }): Promise<Result>
  submit(operation: 'pdf-info' | 'thumbnail' | 'extract-pages' | 'delete-pages' | 'reorder-pages' | 'page-numbers' |
    'excel-to-pdf' | 'ppt-to-pdf' | 'convert-image' | 'html-to-pdf' | 'pdf-to-excel' | 'ocr-pdf' | 'pdf-to-text' | 'resize-image' | 'watermark-pdf' |
    'merge' | 'rotate' | 'protect' | 'compress' | 'compress-image' | 'split' | 'pdf-to-jpg' |
    'pdf-to-png' | 'pdf-to-word' | 'word-to-pdf' | 'jpg-to-pdf' | 'png-to-pdf',
    options: ({ file: string } | { files: string[] }) & { webhook?: boolean; angle?: number; password?: string; pages?: string; quality?: string | number; targetKb?: number } & DocumentOptions & PageOptions): Promise<Job>
  getJob(id: string): Promise<Job>
  download(id: string, options?: { output?: string }): Promise<Result>
  constructor(config?: { apiKey?: string; baseUrl?: string; timeoutMs?: number })
  merge(opts: Multiple): Promise<Result>
  split(opts: Single & { pages?: string }): Promise<Result>
  rotate(opts: Single & { angle?: 90 | 180 | 270 }): Promise<Result>
  protect(opts: Single & { password: string }): Promise<Result>
  pdfInfo(opts: Single): Promise<Result>
  thumbnail(opts: Single & Pick<PageOptions, 'page' | 'size'>): Promise<Result>
  extractPages(opts: Single & { pages: string }): Promise<Result>
  deletePages(opts: Single & { pages: string }): Promise<Result>
  reorderPages(opts: Single & { pages: string }): Promise<Result>
  pageNumbers(opts: Single & Pick<PageOptions, 'start' | 'position'>): Promise<Result>
  excelToPdf(opts: Single): Promise<Result>
  pptToPdf(opts: Single): Promise<Result>
  convertImage(opts: Single & Pick<PageOptions, 'outputFormat'> & { quality?: number }): Promise<Result>
  compress(opts: Single & { targetKb?: number } & Pick<PageOptions, 'targetMode'>): Promise<Result>
  compressImage(opts: Single & { targetKb?: number; quality?: number } & Pick<PageOptions, 'targetMode'>): Promise<Result>
  pdfToWord(opts: Single): Promise<Result>
  wordToPdf(opts: Single): Promise<Result>
  pdfToJpg(opts: Render): Promise<Result>
  pdfToPng(opts: Render): Promise<Result>
  jpgToPdf(opts: Multiple): Promise<Result>
  pngToPdf(opts: Multiple): Promise<Result>
}
export default SmallPDF
