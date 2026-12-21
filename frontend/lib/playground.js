export const sdkDownloads = {
  'Python SDK': { file: 'smallpdf_us-0.6.0-py3-none-any.whl', command: 'python -m pip install', runtime: 'Python 3.10+' },
  'Node SDK': { file: 'smallpdf-us-sdk-0.6.0.tgz', command: 'npm install', runtime: 'Node.js 20+' },
}
export const languages = ['cURL', 'Node.js', 'Python', 'PHP', 'Laravel', ...Object.keys(sdkDownloads)]
export const apiBase = 'https://smallpdf.us/api/v1'
export const setup = {
  cURL: 'Run in a POSIX shell with curl installed.',
  'Node.js': 'Use Node.js 20+ and save as request.mjs.',
  Python: 'Install requests with python -m pip install requests.',
  PHP: 'Run composer require guzzlehttp/guzzle:^7.5. Save as request.php beside vendor/ and run php request.php.',
  Laravel: 'Use inside a controller method. In config/services.php add the smallpdf configuration below. Place inputs in storage/app/private/.',
  'Python SDK': 'Install the wheel from the SDK downloads section. Set SMALLPDF_API_KEY in the server environment.',
  'Node SDK': 'Install the .tgz from the SDK downloads section. Set SMALLPDF_API_KEY and save as request.mjs.',
}
export const laravelConfig = [
  "'smallpdf' => [",
  "    'key' => env('SMALLPDF_API_KEY'),",
  "    'password' => env('PDF_PASSWORD'),",
  "],",
].join('\n')

export const operations = [
  ['compress', 'Compress PDF'],
  ['html-to-pdf', 'HTML to PDF', '.html,.htm'],
  ['pdf-to-excel', 'PDF to Excel'],
  ['ocr-pdf', 'OCR PDF'],
  ['pdf-to-text', 'PDF to text'],
  ['resize-image', 'Resize image', '.jpg,.jpeg,.png,.webp'],
  ['watermark-pdf', 'Watermark PDF'],
  ['compress-image', 'Compress image', '.jpg,.jpeg,.png,.webp'],
  ['merge', 'Merge PDFs', '.pdf', true],
  ['split', 'Split PDF'],
  ['rotate', 'Rotate PDF'],
  ['protect', 'Protect PDF'],
  ['word-to-pdf', 'Word to PDF', '.docx,.doc,.odt,.rtf'],
  ['pdf-to-word', 'PDF to Word'],
  ['pdf-to-jpg', 'PDF to JPG'],
  ['pdf-to-png', 'PDF to PNG'],
  ['jpg-to-pdf', 'JPG to PDF', '.jpg,.jpeg', true],
  ['png-to-pdf', 'PNG to PDF', '.png', true],
  ['pdf-info', 'PDF metadata'],
  ['thumbnail', 'PDF thumbnail'],
  ['extract-pages', 'Extract pages'],
  ['delete-pages', 'Delete pages'],
  ['reorder-pages', 'Reorder pages'],
  ['page-numbers', 'Add page numbers'],
  ['excel-to-pdf', 'Excel to PDF', '.xlsx,.xls,.ods'],
  ['ppt-to-pdf', 'PowerPoint to PDF', '.pptx,.ppt,.odp'],
  ['convert-image', 'Convert image', '.jpg,.jpeg,.png,.webp'],
].map(([id, title, accept = '.pdf', multi = false]) => ({ id, title, accept, multi }))

export function optionsFor(id, values) {
  if (id === 'thumbnail') return { page: values.page || '1', size: values.size || '320' }
  if (id === 'page-numbers') return { start: values.start || '1', position: values.position || 'bottom-center' }
  if (['extract-pages', 'delete-pages', 'reorder-pages'].includes(id)) return { pages: (values.pages || '').replace(/\s/g, '') }
  if (id === 'convert-image') {
    const output_format = values.output_format || 'webp'
    return output_format === 'png' ? { output_format } : { output_format, quality: values.quality || '85' }
  }
  if (id === 'html-to-pdf') return { page_size: values.page_size || 'a4' }
  if (id === 'ocr-pdf') return { language: values.language || 'eng' }
  if (id === 'resize-image') return {
    ...(values.width || !values.height ? { width: values.width || '800' } : {}),
    ...(values.height ? { height: values.height } : {}),
  }
  if (id === 'watermark-pdf') return { text: values.text || 'CONFIDENTIAL', opacity: values.opacity || '25' }
  if (id === 'rotate') return { angle: values.angle || '90' }
  if (id === 'protect') return { password: values.password || '' }
  if (id === 'split' && values.pages?.trim()) return { pages: values.pages.replace(/\s/g, '') }
  if (id === 'pdf-to-jpg' || id === 'pdf-to-png') return { quality: values.quality || 'standard' }
  if (id.startsWith('compress') && values.target_kb) return { target_kb: values.target_kb,
    ...(values.target_mode === 'strict' ? { target_mode: 'strict' } : {}) }
  if (id === 'compress-image') return { quality: values.quality || '75' }
  return {}
}

export function fileExtension(op, file) {
  const allowed = op.accept.split(',')
  const ext = file?.name.match(/\.[^.]+$/)?.[0].toLowerCase()
  return allowed.includes(ext) ? ext : null
}

export function outputName(id, options, type) {
  if (id === 'pdf-info') return 'info.json'
  if (id === 'thumbnail') return 'thumbnail.png'
  if (id === 'convert-image') return 'result.' + ({ jpg: 'jpg', png: 'png', webp: 'webp' }[options.output_format] || 'webp')
  if (id === 'pdf-to-text') return 'result.txt'
  if (id === 'pdf-to-excel') return 'result.xlsx'
  if (id === 'resize-image' || id === 'compress-image') return 'result.' + ({ 'image/png': 'png', 'image/webp': 'webp' }[type] || 'jpg')
  if (id === 'pdf-to-word') return 'result.docx'
  if (id === 'pdf-to-jpg' || id === 'pdf-to-png' || (id === 'split' && !options.pages)) return 'result.zip'
  return 'result.pdf'
}

// Only use predictable example paths and validated literals in executable snippets.
export function example(op, options, files, language, suffix = '') {
  const url = apiBase + '/' + op.id + suffix
  const field = op.multi ? 'files' : 'file'
  const extensions = files.length ? files.map(f => fileExtension(op, f)) :
    Array(op.multi ? 2 : 1).fill(op.accept.split(',')[0])
  const names = extensions.map((ext, i) => 'input' + (op.multi ? i + 1 : '') + ext)
  const output = outputName(op.id, options, 'image/' + extensions[0].slice(1))
  // Use a harmless example in executable snippets, never interpolate custom watermark text.
  const params = Object.entries(options).map(([k,v]) => [k, k === 'text' ? 'CONFIDENTIAL' : v])
  if (params.some(([k, v]) => k !== 'password' && !/^[a-zA-Z0-9,+-]+$/.test(v))) return 'Check your parameters.'
  if (language === 'Python SDK') {
    const method = op.id.replaceAll('-', '_')
    return [
      ...(op.id === 'protect' ? ['import os'] : []),
      'from smallpdf_us import SmallPDF',
      '',
      'client = SmallPDF()',
      'result = client.' + method + '(',
      '    ' + field + '=' + JSON.stringify(op.multi ? names : names[0]) + ',',
      ...params.map(([k, v]) => '    ' + k + '=' + (k === 'password' ? 'os.environ["PDF_PASSWORD"]' :
        /^\d+$/.test(v) && k !== 'pages' ? String(Number(v)) : JSON.stringify(v)) + ','),
      '    output="' + output + '",',
      ')',
      'print(result.size, result.content_type' + (options.target_kb ? ', result.target_reached' : '') + ')',
    ].join('\n')
  }
  if (language === 'Node SDK') {
    const method = op.id.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
    return [
      "import { SmallPDF } from '@smallpdf-us/sdk'",
      '',
      'const client = new SmallPDF()',
      'const result = await client.' + method + '({',
      '  ' + field + ': ' + JSON.stringify(op.multi ? names : names[0]) + ',',
      ...params.map(([k,v]) => '  ' + k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()) + ': ' +
        (k === 'password' ? 'process.env.PDF_PASSWORD' : /^\d+$/.test(v) && k !== 'pages' ? String(Number(v)) : JSON.stringify(v)) + ','),
      '  output: "' + output + '",',
      '})',
      'console.log(result.size, result.contentType' + (options.target_kb ? ', result.targetReached' : '') + ')',
    ].join('\n')
  }
  // Guzzle multipart lists preserve duplicate field names (files, not files[]).
  if (language === 'PHP') return [
    '<?php',
    "require __DIR__ . '/vendor/autoload.php';",
    "$key = getenv('SMALLPDF_API_KEY');",
    "if (!$key) throw new RuntimeException('Missing API key');",
    ...(op.id === 'protect' ? [
      "$password = getenv('PDF_PASSWORD');",
      "if ($password === false || $password === '') throw new RuntimeException('Missing PDF password');",
    ] : []),
    "$response = (new GuzzleHttp\\Client())->post('" + url + "', [",
    "    'headers' => ['X-API-Key' => $key],",
    "    'timeout' => 300, 'allow_redirects' => false, 'http_errors' => false,",
    "    'multipart' => [",
    ...names.map(n => "        ['name' => '" + field + "', 'contents' => GuzzleHttp\\Psr7\\Utils::tryFopen(__DIR__ . '/" + n + "', 'rb'), 'filename' => '" + n + "'],"),
    ...params.map(([k,v]) => "        ['name' => '" + k + "', 'contents' => " + (k === 'password' ? '$password' : "'" + v + "'") + "],"),
    '    ],',
    ']);',
    'if ($response->getStatusCode() !== 200) {',
    '    $error = json_decode((string) $response->getBody(), true);',
    "    throw new RuntimeException('HTTP ' . $response->getStatusCode() . ' ' . ($error['code'] ?? 'Conversion failed'));",
    '}',
    "if (file_put_contents(__DIR__ . '/" + output + "', (string) $response->getBody()) === false) {",
    "    throw new RuntimeException('Cannot write output');",
    '}',
  ].join('\n')
  if (language === 'Laravel') return [
    "// Inside a controller method",
    "$key = config('services.smallpdf.key');",
    "throw_unless($key, new \\RuntimeException('Missing API key'));",
    ...(op.id === 'protect' ? [
      "$password = config('services.smallpdf.password');",
      "throw_unless(filled($password), new \\RuntimeException('Missing PDF password'));",
    ] : []),
    "$response = \\Illuminate\\Support\\Facades\\Http::withHeaders(['X-API-Key' => $key])",
    "    ->withoutRedirecting()->timeout(300)",
    ...names.map(n => "    ->attach('" + field + "', fopen(storage_path('app/private/" + n + "'), 'rb'), '" + n + "')"),
    "    ->post('" + url + "', [",
    ...params.map(([k,v]) => "        '" + k + "' => " + (k === 'password' ? '$password' : "'" + v + "'") + ","),
    "    ]);",
    "if (!$response->ok()) {",
    "    return response()->json(['error' => $response->json('code') ?? 'Conversion failed'], 502);",
    "}",
    "return response($response->body(), 200, [",
    "    'Content-Type' => $response->header('Content-Type'),",
    "    'Content-Disposition' => 'attachment; filename=\"" + output + "\"',",
    "]);",
  ].join('\n')
  if (language === 'Python') return [
    'import os, requests',
    'from contextlib import ExitStack',
    '',
    'with ExitStack() as stack:',
    '    files = [',
    ...names.map(n => '        ("' + field + '", stack.enter_context(open("' + n + '", "rb"))),'),
    '    ]',
    '    response = requests.post("' + url + '",',
    '        headers={"X-API-Key": os.environ["SMALLPDF_API_KEY"]},',
    '        files=files, data={' + params.map(([k,v]) => '"' + k + '": ' +
      (k === 'password' ? 'os.environ["PDF_PASSWORD"]' : JSON.stringify(v))).join(', ') + '}, timeout=300)',
    '    response.raise_for_status()',
    '    with open("' + output + '", "wb") as out:',
    '        out.write(response.content)',
  ].join('\n')
  if (language === 'Node.js') return [
    '// Node.js 20+ · save as request.mjs',
    'import { readFile, writeFile } from "node:fs/promises"',
    'const form = new FormData()',
    ...names.map(n => 'form.append("' + field + '", new Blob([await readFile("' + n + '")]), "' + n + '")'),
    ...params.map(([k,v]) => 'form.append("' + k + '", ' +
      (k === 'password' ? 'process.env.PDF_PASSWORD' : JSON.stringify(v)) + ')'),
    'const response = await fetch("' + url + '", {',
    '  method: "POST", body: form,',
    '  headers: { "X-API-Key": process.env.SMALLPDF_API_KEY }',
    '})',
    'if (!response.ok) throw new Error(await response.text())',
    'await writeFile("' + output + '", new Uint8Array(await response.arrayBuffer()))',
  ].join('\n')
  return [
    'curl --fail --show-error "' + url + '"',
    '  -H "X-API-Key: $SMALLPDF_API_KEY"',
    ...names.map(n => '  -F "' + field + '=@' + n + '"'),
    ...params.map(([k,v]) => '  --form-string "' + k + '=' + (k === 'password' ? '$PDF_PASSWORD' : v) + '"'),
    '  -o ' + (suffix ? 'job.json' : output),
  ].join(' \\\n')
}
