/**
 * Extensible offline parser registry. Add a new adapter here to support another
 * format without changing classification, entity extraction or Ask AI.
 */
export type ParsedContent = { text: string; pageCount?: number }
export type ParserAdapter = {
  id: string
  extensions: string[]
  mimeTypes?: string[]
  matches?: (file: File) => boolean
  extract: (file: File, onProgress?: (message: string) => void) => Promise<ParsedContent>
}

const adapters: ParserAdapter[] = []
const extensionOf = (name: string) => name.split('.').pop()?.toLowerCase() ?? ''

export function registerParserAdapter(adapter: ParserAdapter): () => void {
  if (adapters.some(item => item.id === adapter.id)) throw new Error(`Parser adapter "${adapter.id}" is already registered.`)
  adapters.push(adapter)
  return () => {
    const index = adapters.findIndex(item => item.id === adapter.id)
    if (index >= 0) adapters.splice(index, 1)
  }
}

export function resolveParser(file: File): ParserAdapter | undefined {
  const ext = extensionOf(file.name)
  const mime = (file.type || '').toLowerCase()
  return adapters.find(adapter => adapter.matches?.(file)) ??
    adapters.find(adapter => adapter.extensions.includes(ext)) ??
    adapters.find(adapter => !!mime && adapter.mimeTypes?.includes(mime))
}

export function listSupportedFormats(): string[] {
  return [...new Set(adapters.flatMap(adapter => adapter.extensions))].sort()
}
