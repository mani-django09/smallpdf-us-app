const path = require('node:path')
const os = require('node:os')
const fs = require('node:fs/promises')
const gunzip = require('node:util').promisify(require('node:zlib').gunzip)
const { createWorker } = require('tesseract.js')
const { beginText, endText, setFontAndSize, rotateAndSkewTextDegreesAndTranslate, showText, PDFHexString } = require('pdf-lib')

function createHindiWorker(logger) {
  return createLocalWorker('eng+hin', logger)
}

async function createLocalWorker(model, logger = () => {}) {
  if (!/^(?:[a-z]{3}|chi_(?:tra|sim))(?:\+(?:[a-z]{3}|chi_(?:tra|sim)))?$/.test(model)) throw new Error('Invalid OCR model')
  // Verify each packaged gzip before starting a worker. A truncated stream
  // inside Tesseract's worker can otherwise leave initialization pending.
  const langPath = await fs.mkdtemp(path.join(os.tmpdir(), 'ocr-model-'))
  try {
    for (const code of model.split('+')) {
      // The compact Chinese model misreads dense Han glyphs such as 繁.
      const version = code.startsWith('chi_') ? '4.0.0' : '4.0.0_best_int'
      const file = require.resolve(`@tesseract.js-data/${code}/${version}/${code}.traineddata.gz`)
      const data = await gunzip(await fs.readFile(file))
      // These packaged horizontal models request optional files that are
      // absent in Tesseract.js. Comment only the directive in the temporary
      // config block, keeping the binary section offsets and weights intact.
      const optional = { chi_sim: 'tessedit_load_sublangs chi_sim_vert', chi_tra: 'tessedit_load_sublangs chi_tra_vert', jpn: 'tessedit_load_sublangs jpn_vert', ita: 'user_words_suffix special-words' }[code]
      if (optional) {
        const config = Number(data.readBigInt64LE(4))
        if (config >= 0 && data.toString('ascii', config, config + optional.length) === optional) {
          data[config] = 35 // '#'
        }
      }
      await fs.writeFile(path.join(langPath, code + '.traineddata'), data)
    }
    return await createWorker(model, 1, { langPath, gzip: false, logger, cacheMethod: 'none', errorHandler: console.error })
  } finally {
    await fs.rm(langPath, { recursive: true, force: true })
  }
}

// A blank Type 3 font per Unicode block keeps matras in logical order for
// copy/search. Shaping a visible font could reorder or merge characters.
// The original scan provides the visible glyphs.
function hindiTextLayer(doc) {
  const ctx = doc.context
  const blank = ctx.register(ctx.stream('500 0 d0'))
  const space = ctx.register(ctx.stream('100 0 d0'))
  const fonts = new Map()
  const keys = new WeakMap()
  function fontFor(block) {
    if (fonts.has(block)) return fonts.get(block)
    const names = Array.from({ length: 128 }, (_, i) => 'g' + i)
    const first = (block * 128).toString(16).padStart(4, '0')
    const cmap = ctx.register(ctx.stream(`/CIDInit /ProcSet findresource begin
12 dict begin begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /OCR${block} def /CMapType 2 def
1 begincodespacerange <00> <7F> endcodespacerange
1 beginbfrange <00> <7F> <${first}> endbfrange
endcmap CMapName currentdict /CMap defineresource pop end end`))
    const ref = ctx.register(ctx.obj({
      Type: 'Font', Subtype: 'Type3', FontBBox: [0, -200, 500, 800],
      FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
      FirstChar: 0, LastChar: 127, Widths: names.map((_, i) => block === 0 && i === 32 ? 100 : 500),
      Encoding: { Type: 'Encoding', Differences: [0, ...names] },
      CharProcs: Object.fromEntries(names.map((name, i) => [name, block === 0 && i === 32 ? space : blank])),
      ToUnicode: cmap, Resources: {},
    }))
    fonts.set(block, ref)
    return ref
  }
  return {
    widthOfTextAtSize: (text, size) => text.length * size / 2,
    draw(page, text, size, angle, x, y) {
      if (!keys.has(page)) keys.set(page, new Map())
      const pageKeys = keys.get(page)
      page.pushOperators(beginText(), rotateAndSkewTextDegreesAndTranslate(angle, 0, 0, x, y))
      // Some readers do not infer spaces from gaps between Devanagari words.
      text += ' '
      for (let i = 0; i < text.length;) {
        const block = text.charCodeAt(i) >> 7
        if (!pageKeys.has(block)) pageKeys.set(block, page.node.newFontDictionary('OCR', fontFor(block)))
        let encoded = ''
        while (i < text.length && (text.charCodeAt(i) >> 7) === block) {
          encoded += (text.charCodeAt(i++) & 127).toString(16).padStart(2, '0')
        }
        page.pushOperators(setFontAndSize(pageKeys.get(block), size), showText(PDFHexString.of(encoded)))
      }
      page.pushOperators(endText())
    },
  }
}

// OCR sometimes inserts a zero-width joiner in conjuncts such as दिल्ली.
// Normalize both the search layer and the Word/TXT export.
function cleanHindiText(text) {
  return text.replace(/\u094d[\u200c\u200d](?=[\u0900-\u097f])/g, '\u094d')
}

module.exports = { createLocalWorker, createHindiWorker, hindiTextLayer, cleanHindiText }
