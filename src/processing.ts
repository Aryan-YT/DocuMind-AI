import mammoth from 'mammoth/mammoth.browser'
import JSZip from 'jszip'
import type { Category, DocRecord } from './types'
import { extractWithOcr } from './ocr'
import { detectDocumentType } from './documentIntelligence'
import { registerParserAdapter, resolveParser, type ParsedContent } from './parserRegistry'

const officeText = async (file: File, kind: 'pptx' | 'xlsx'): Promise<string> => {
  const zip = await JSZip.loadAsync(file)
  const parser = new DOMParser()
  const readXml = async (path: string) => {
    const entry = zip.file(path)
    if (!entry) return null
    const xml = parser.parseFromString(await entry.async('text'), 'application/xml')
    if (xml.querySelector('parsererror')) throw new Error(`Could not read ${path} inside this Office document.`)
    return xml
  }
  if (kind === 'pptx') {
    const slidePaths = Object.keys(zip.files).filter(path => /^ppt\/slides\/slide\d+\.xml$/.test(path)).sort((a, b) => Number(a.match(/slide(\d+)/)?.[1]) - Number(b.match(/slide(\d+)/)?.[1]))
    const slides: string[] = []
    for (let index = 0; index < slidePaths.length; index++) {
      const xml = await readXml(slidePaths[index])
      const text = xml ? Array.from(xml.getElementsByTagNameNS('*', 't')).map(node => node.textContent?.trim() ?? '').filter(Boolean).join(' ') : ''
      if (text) slides.push(`[Slide ${index + 1}]\n${text}`)
    }
    return slides.join('\n\n')
  }
  const sharedXml = await readXml('xl/sharedStrings.xml')
  const shared = sharedXml ? Array.from(sharedXml.getElementsByTagNameNS('*', 'si')).map(item => Array.from(item.getElementsByTagNameNS('*', 't')).map(node => node.textContent ?? '').join('')) : []
  const sheetPaths = Object.keys(zip.files).filter(path => /^xl\/worksheets\/sheet\d+\.xml$/.test(path)).sort((a, b) => Number(a.match(/sheet(\d+)/)?.[1]) - Number(b.match(/sheet(\d+)/)?.[1]))
  const sheets: string[] = []
  for (let index = 0; index < sheetPaths.length; index++) {
    const xml = await readXml(sheetPaths[index])
    if (!xml) continue
    const rows = Array.from(xml.getElementsByTagNameNS('*', 'row')).map(row => {
      const cells = Array.from(row.getElementsByTagNameNS('*', 'c')).map(cell => {
        const value = cell.getElementsByTagNameNS('*', 'v')[0]?.textContent ?? ''
        if (cell.getAttribute('t') === 's') return shared[Number(value)] ?? ''
        if (cell.getAttribute('t') === 'inlineStr') return Array.from(cell.getElementsByTagNameNS('*', 't')).map(node => node.textContent ?? '').join('')
        return value
      }).filter(Boolean)
      return cells.join(' | ')
    }).filter(Boolean)
    if (rows.length) sheets.push(`[Sheet ${index + 1}]\n${rows.join('\n')}`)
  }
  return sheets.join('\n\n')
}

export function categorize(name: string, text: string): { category: Category; tags: string[] } {
  const profile = detectDocumentType({ name, text })
  // Keep uncertain documents Uncategorized instead of forcing a weak keyword guess.
  const tags = profile.tags.filter(tag => tag.length > 2)
  return { category: profile.category, tags: [...new Set([...tags, ...(profile.type !== 'Document' ? [profile.type.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-')] : [])])].slice(0, 8) }
}

async function readPlainText(file: File): Promise<ParsedContent> { return { text: await file.text() } }
async function readDocx(file: File): Promise<ParsedContent> {
  const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })
  return { text: result.value }
}
async function readOffice(file: File, kind: 'pptx' | 'xlsx', onProgress?: (message: string) => void): Promise<ParsedContent> {
  onProgress?.(`Reading ${kind.toUpperCase()} content…`)
  return { text: await officeText(file, kind) }
}
async function readHtml(file: File): Promise<ParsedContent> {
  const parsed = new DOMParser().parseFromString(await file.text(), 'text/html')
  parsed.querySelectorAll('script,style,noscript,svg').forEach(node => node.remove())
  return { text: parsed.body.innerText || parsed.body.textContent || '' }
}
async function readRtf(file: File): Promise<ParsedContent> {
  const raw = await file.text()
  return { text: raw.replace(/\\'[0-9a-f]{2}/gi, ' ').replace(/\\[a-z]+-?\d* ?/gi, ' ').replace(/[{}]/g, ' ').replace(/\\\\/g, '\\').replace(/\s+/g, ' ').trim() }
}

registerParserAdapter({ id: 'plain-text', extensions: ['txt','md','csv'], mimeTypes: ['text/plain','text/csv','text/markdown'], extract: readPlainText })
registerParserAdapter({ id: 'pdf-hybrid', extensions: ['pdf'], mimeTypes: ['application/pdf'], extract: extractWithOcr })
registerParserAdapter({ id: 'docx', extensions: ['docx'], mimeTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'], extract: readDocx })
registerParserAdapter({ id: 'pptx', extensions: ['pptx'], mimeTypes: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'], extract: (file, progress) => readOffice(file, 'pptx', progress) })
registerParserAdapter({ id: 'xlsx', extensions: ['xlsx'], mimeTypes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], extract: (file, progress) => readOffice(file, 'xlsx', progress) })
registerParserAdapter({ id: 'html', extensions: ['html','htm'], mimeTypes: ['text/html'], extract: readHtml })
registerParserAdapter({ id: 'rtf', extensions: ['rtf'], mimeTypes: ['application/rtf','text/rtf'], extract: readRtf })
registerParserAdapter({ id: 'image-ocr', extensions: ['png','jpg','jpeg','webp','bmp','tif','tiff'], mimeTypes: ['image/png','image/jpeg','image/webp','image/bmp','image/tiff'], matches: file => file.type.startsWith('image/'), extract: extractWithOcr })

export async function extractText(file: File, onProgress?: (message: string) => void): Promise<ParsedContent> {
  const parser = resolveParser(file)
  if (!parser) throw new Error(`No offline parser is installed for this file type (.${file.name.split('.').pop() || 'unknown'}). The original file is preserved; add a parser adapter to support it.`)
  onProgress?.(`Using ${parser.id} parser…`)
  return parser.extract(file, onProgress)
}

export async function checksum(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer()
  if (globalThis.crypto?.subtle?.digest) {
    const hash = await globalThis.crypto.subtle.digest('SHA-256', buf)
    return `sha256:${[...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, '0')).join('')}`
  }
  const bytes = new Uint8Array(buf)
  let h1 = 0x811c9dc5, h2 = 0x9e3779b9
  for (let i = 0; i < bytes.length; i++) { h1 = Math.imul(h1 ^ bytes[i], 0x01000193); h2 = Math.imul(h2 ^ (bytes[i] + i), 0x85ebca6b) }
  return `fallback:${(h1 >>> 0).toString(16)}${(h2 >>> 0).toString(16)}:${bytes.length}`
}
export function makeId(): string { return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}` }
export function formatBytes(bytes: number): string { if (bytes < 1024) return `${bytes} B`; const units = ['KB', 'MB', 'GB']; let n = bytes / 1024, i = 0; while (n >= 1024 && i < 2) { n /= 1024; i++ } return `${n.toFixed(1)} ${units[i]}` }
