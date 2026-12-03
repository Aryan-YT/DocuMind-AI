import { createWorker } from 'tesseract.js'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

let workerPromise: ReturnType<typeof createWorker> | null = null

// The English traineddata is shipped with the app, so a fresh install does not
// need a network request before its first scan.

async function getWorker(onProgress?: (message: string) => void) {
  if (!workerPromise) {
    workerPromise = createWorker('eng', 1, {
      workerPath: '/tesseract/worker.min.js',
      corePath: '/tesseract/',
      langPath: '/tesseract/lang-data/',
      gzip: true,
      logger: (message: { status: string; progress?: number }) => {
        if (message.status === 'loading language traineddata') onProgress?.('Loading bundled English OCR language data…')
        else if (message.status === 'recognizing text') onProgress?.(`Recognising text… ${Math.round((message.progress ?? 0) * 100)}%`)
        else if (message.status === 'loading tesseract core') onProgress?.('Preparing the local OCR engine…')
      }
    }).catch((error: unknown) => { workerPromise = null; throw error })
  }
  return workerPromise
}

function canvasFor(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  const maxDimension = 3200
  const scale = Math.min(1, maxDimension / Math.max(width, height))
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  return canvas
}


/** Remove large blank page margins before OCR. Scanned cards are often embedded
 * as a small image in a mostly-white PDF page; recognising the whole page makes
 * Tesseract miss the actual card text. */
function cropToContent(source: HTMLCanvasElement): HTMLCanvasElement {
  const context = source.getContext('2d', { willReadFrequently: true })
  if (!context) return source
  try {
    const { data, width, height } = context.getImageData(0, 0, source.width, source.height)
    let minX = width, minY = height, maxX = -1, maxY = -1
    // Sample every second pixel to keep this inexpensive on mobile devices.
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const i = (y * width + x) * 4
        const luminance = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
        if (luminance < 247) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }
    if (maxX < 0 || maxY < 0) return source
    const padX = Math.round((maxX - minX + 1) * 0.025)
    const padY = Math.round((maxY - minY + 1) * 0.025)
    const left = Math.max(0, minX - padX), top = Math.max(0, minY - padY)
    const right = Math.min(width, maxX + padX + 1), bottom = Math.min(height, maxY + padY + 1)
    // Avoid cropping normal full-page scans for tiny noise differences.
    if ((right - left) * (bottom - top) > width * height * 0.94) return source
    const cropped = document.createElement('canvas')
    cropped.width = right - left; cropped.height = bottom - top
    cropped.getContext('2d')?.drawImage(source, left, top, cropped.width, cropped.height, 0, 0, cropped.width, cropped.height)
    return cropped
  } catch { return source }
}

/** Gentle grayscale/contrast enhancement. Keeps a copy of the source pixels in the original Blob. */
function enhanceForOcr(canvas: HTMLCanvasElement): void {
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return
  try {
    const image = context.getImageData(0, 0, canvas.width, canvas.height)
    const pixels = image.data
    const contrast = 1.18
    for (let i = 0; i < pixels.length; i += 4) {
      const gray = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]
      const adjusted = Math.max(0, Math.min(255, (gray - 128) * contrast + 128))
      pixels[i] = adjusted; pixels[i + 1] = adjusted; pixels[i + 2] = adjusted
    }
    context.putImageData(image, 0, 0)
  } catch { /* OCR can continue with the unmodified rendered canvas. */ }
}

function ocrQuality(text: string): number {
  const value = text.replace(/\s+/g, ' ').trim()
  if (!value) return 0
  const words = value.match(/[A-Za-z]{2,}/g) ?? []
  const digits = value.match(/\d/g)?.length ?? 0
  const letters = value.match(/[A-Za-z]/g)?.length ?? 0
  const useful = words.filter(word => /[aeiouy]/i.test(word)).length
  // Identity cards and score tables can be number-heavy, so reward digits as well
  // as readable words rather than rejecting them for a low alphabetic ratio.
  return Math.min(words.length, 45) * 1.4 + Math.min(digits, 36) * 0.65 + useful * 0.8 + Math.min(value.length, 1200) / 1200 - Math.max(0, value.length - letters - digits) / Math.max(1, value.length)
}

async function recognizeCanvas(canvas: HTMLCanvasElement, onProgress?: (message: string) => void): Promise<string> {
  const worker = await getWorker(onProgress)
  // Sparse-text mode handles cards/forms; uniform-block mode is a useful second
  // pass for tables and paragraphs. Keep whichever produces more usable evidence.
  const candidates: string[] = []
  for (const mode of ['11', '6']) {
    await worker.setParameters({ tessedit_pageseg_mode: mode as never })
    const result = await worker.recognize(canvas)
    const text = result.data.text.replace(/\r/g, '\n').replace(/[\t ]+/g, ' ').trim()
    if (text) candidates.push(text)
  }
  candidates.sort((a, b) => ocrQuality(b) - ocrQuality(a))
  const best = candidates[0] ?? ''
  // If the page-level pass misses a key field, inspect three overlapping bands.
  // This is especially helpful for ID cards and certificates embedded inside
  // portrait PDFs, where small printed numbers disappear at whole-page scale.
  const identityLabelWithoutField = (/\b(?:aadhaar|aadhar|uidai)\b/i.test(best) && !/(?:\d[\s-]*){12}/.test(best)) || (/permanent\s+account\s+number|income\s+tax\s+department/i.test(best) && !/[A-Z]{5}\s*\d{4}\s*[A-Z]/i.test(best))
  const marksTableWithoutScore = /statement\s+of\s+marks|marksheet|marks\s+obtained|\bof\s+marks\b/i.test(best) && !/(?:percentage|aggregate)\s*[:：=]?\s*[1-9]\d?(?:\.\d{1,2})?/i.test(best)
  if ((ocrQuality(best) < 24 || identityLabelWithoutField || marksTableWithoutScore) && canvas.width > 900 && canvas.height > 900) {
    const tileTexts: string[] = []
    // Keep the full page width intact: IDs and score tables often print a field
    // across the page, so vertical quadrant splits can cut a number in half.
    const overlap = Math.round(canvas.height * 0.06)
    const first = Math.round(canvas.height / 3), second = Math.round(canvas.height * 2 / 3)
    const regions: Array<[number, number]> = [
      [0, Math.min(canvas.height, first + overlap)],
      [Math.max(0, first - overlap), Math.min(canvas.height, second + overlap)],
      [Math.max(0, second - overlap), canvas.height],
    ]
    for (let index = 0; index < regions.length; index++) {
      const [top, bottom] = regions[index]
      const height = bottom - top
      const tile = document.createElement('canvas')
      const upscale = Math.min(1.65, 3000 / Math.max(canvas.width, height))
      tile.width = Math.max(1, Math.round(canvas.width * upscale))
      tile.height = Math.max(1, Math.round(height * upscale))
      tile.getContext('2d')?.drawImage(canvas, 0, top, canvas.width, height, 0, 0, tile.width, tile.height)
      await worker.setParameters({ tessedit_pageseg_mode: '11' as never })
      const result = await worker.recognize(tile)
      const text = result.data.text.replace(/\r/g, '\n').replace(/[\t ]+/g, ' ').trim()
      if (text) tileTexts.push(text)
      tile.width = 0; tile.height = 0
      onProgress?.(`Checking document region ${index + 1}/3…`)
    }
    const tiled = tileTexts.join('\n')
    const regionFoundAadhaar = /\b(?:aadhaar|aadhar|uidai)\b/i.test(best) && /(?:\d[\s-]*){12}/.test(tiled)
    const regionFoundPan = /permanent\s+account\s+number|income\s+tax\s+department/i.test(best) && /[A-Z]{3}[PCHFABTLJG][A-Z]\s*\d{4}\s*[A-Z]/i.test(tiled)
    const regionFoundScore = /statement\s+of\s+marks|marksheet|marks\s+obtained|\bof\s+marks\b/i.test(best) && /(?:percentage|aggregate)\s*[:：=]?\s*[1-9]\d?\.\d{1,2}/i.test(tiled)
    if (regionFoundAadhaar || regionFoundPan || regionFoundScore || ocrQuality(tiled) > ocrQuality(best)) return `${best}\n${tiled}`
  }
  return best
}

function nativeTextQuality(text: string): { usable: boolean; score: number; words: number } {
  const clean = text.replace(/\s+/g, ' ').trim()
  const words = clean.match(/[A-Za-z0-9][A-Za-z0-9@.+/_-]*/g) ?? []
  const letters = (clean.match(/[A-Za-z]/g) ?? []).length
  const weird = (clean.match(/[\uFFFD\u0000-\u0008]/g) ?? []).length
  const alphaRatio = clean.length ? letters / clean.length : 0
  // Broken PDF text layers can contain plenty of characters but almost no readable
  // words (for example, glyph-mapped output such as 'TIT HTH HTH'). Penalise those
  // layers so scanned/garbled pages are sent through OCR instead of being trusted.
  const wordTokens = clean.match(/[A-Za-z]{3,}/g) ?? []
  const readableWordRatio = wordTokens.length
    ? wordTokens.filter(word => /[aeiouy]/i.test(word)).length / wordTokens.length
    : 0
  const score = Math.min(1, words.length / 18) * 0.35 + Math.min(1, alphaRatio / 0.42) * 0.25 + readableWordRatio * 0.25 + (weird === 0 ? 0.15 : 0)
  return { usable: clean.length >= 55 && words.length >= 8 && alphaRatio >= 0.22 && readableWordRatio >= 0.72 && weird < 2, score, words: words.length }
}

async function renderPageForOcr(page: pdfjsLib.PDFPageProxy, onProgress?: (message: string) => void): Promise<string> {
  const baseViewport = page.getViewport({ scale: 2.35 })
  const canvas = canvasFor(baseViewport.width, baseViewport.height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Could not prepare a PDF page for OCR.')
  const scale = canvas.width / page.getViewport({ scale: 1 }).width
  const viewport = page.getViewport({ scale })
  await page.render({ canvasContext: context, viewport }).promise
  const cropped = cropToContent(canvas)
  enhanceForOcr(cropped)
  const text = await recognizeCanvas(cropped, onProgress)
  if (cropped !== canvas) { cropped.width = 0; cropped.height = 0 }
  canvas.width = 0; canvas.height = 0
  return text
}

export async function extractWithOcr(file: File, onProgress?: (message: string) => void): Promise<{ text: string; pageCount?: number }> {
  const ext = file.name.split('.').pop()?.toLowerCase()
  if (ext === 'pdf' || file.type === 'application/pdf') {
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
    const pages: string[] = []
    const pageCount = pdf.numPages
    for (let pageNo = 1; pageNo <= pageCount; pageNo++) {
      onProgress?.(`Analysing page ${pageNo}/${pdf.numPages}…`)
      const page = await pdf.getPage(pageNo)
      const content = await page.getTextContent()
      const nativeLines: string[] = []
      let currentLine = ''
      let previousY: number | null = null
      for (const item of content.items as Array<{ str?: string; transform?: number[]; hasEOL?: boolean }>) {
        const fragment = String(item.str ?? '').trim()
        if (!fragment) continue
        const y = Number.isFinite(item.transform?.[5]) ? Number(item.transform?.[5]) : null
        if (currentLine && y !== null && previousY !== null && Math.abs(y - previousY) > 2.5) {
          nativeLines.push(currentLine.trim()); currentLine = ''
        }
        currentLine = `${currentLine}${currentLine ? ' ' : ''}${fragment}`.trim()
        if (item.hasEOL) { nativeLines.push(currentLine.trim()); currentLine = '' }
        if (y !== null) previousY = y
      }
      if (currentLine) nativeLines.push(currentLine.trim())
      const nativeText = nativeLines.join('\n').trim()
      const quality = nativeTextQuality(nativeText)
      if (quality.usable && quality.score >= 0.9) {
        pages.push(`[Page ${pageNo}]\n${nativeText}`)
      } else {
        onProgress?.(`Page ${pageNo}/${pdf.numPages}: scanned or unreliable text layer detected; running OCR…`)
        const ocrText = await renderPageForOcr(page, message => onProgress?.(`Page ${pageNo}/${pdf.numPages}: ${message}`))
        const ocrQuality = nativeTextQuality(ocrText)
        const chosen = ocrQuality.words > 0 && (ocrQuality.score >= quality.score + 0.02 || !nativeText.trim()) ? ocrText : (nativeText || ocrText)
        pages.push(`[Page ${pageNo}]\n${chosen}`)
      }
      page.cleanup()
    }
    const text = pages.join('\n\n')
    await pdf.destroy()
    return { text, pageCount }
  }

  if (file.type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'bmp'].includes(ext ?? '')) {
    onProgress?.('Preparing image for local OCR…')
    const bitmap = await createImageBitmap(file)
    const canvas = canvasFor(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) { bitmap.close(); throw new Error('Could not prepare this image for OCR.') }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const cropped = cropToContent(canvas)
    enhanceForOcr(cropped)
    const text = await recognizeCanvas(cropped, onProgress)
    if (cropped !== canvas) { cropped.width = 0; cropped.height = 0 }
    canvas.width = 0; canvas.height = 0
    if (!text.trim()) return { text: '[No readable text detected. The original image is preserved; try a clearer, well-lit scan.]' }
    return { text }
  }
  throw new Error('OCR supports scanned PDFs and image files.')
}
