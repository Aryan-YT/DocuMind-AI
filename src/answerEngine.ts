import type { DocRecord } from './types'
import { conceptScore, findFieldConcept } from './semantic'
import { detectDocumentType } from './documentIntelligence'

export type AnswerSource = {
  documentId: string
  documentName: string
  category: string
  page?: number
  line: number
  excerpt: string
}
export type AnswerFact = {
  label: string
  value: string
  confidence: 'High' | 'Medium'
  sources: AnswerSource[]
}
export type LocalAnswer = {
  mode: 'field' | 'evidence' | 'documents' | 'not-found'
  heading: string
  answer: string
  facts: AnswerFact[]
  sources: AnswerSource[]
  confidence: 'High' | 'Medium' | 'Low'
  searchedDocuments: number
}

type SourceLine = AnswerSource & { raw: string }

const STOP = new Set([
  'the','and','for','with','from','that','this','what','when','where','which','who','whom','whose','how','does','did','are','was','were','is','in','on','at','to','of','a','an','as','by','or','be','it','its','about','into','than','then','their','there','these','those','can','could','would','should','please','tell','show','find','give','explain','me','my','i','mine','document','documents','file','files','according','mentioned','listed','written','stated','details','detail','information','tellme','have','has','had','do'
])
const clean = (value: string) => value.replace(/\s+/g, ' ').trim()
const normalize = (value: string) => clean(value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9@/+\-]+/g, ' '))
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function validAadhaarChecksum(value: string): boolean {
  const digits = value.replace(/\D/g, '')
  if (!/^\d{12}$/.test(digits)) return false
  const d = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]]
  const p = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]]
  let checksum = 0
  for (let index = 0; index < digits.length; index++) checksum = d[checksum][p[index % 8][Number(digits[digits.length - 1 - index])]]
  return checksum === 0
}

const FIELD_INTENTS: Array<{ key: string; label: string; question: RegExp; labels: RegExp }> = [
  { key: 'name', label: 'Name', question: /\b(name|who am i|applicant|student|candidate|whose document|person named|document holder|author|submitted by|prepared by|who submitted|who wrote)\b/i, labels: /^(?:full\s+name|student\s+name|applicant\s+name|candidate\s+name|employee\s+name|submitted\s+by|prepared\s+by|author|name)\b/i },
  { key: 'application', label: 'Application number', question: /\b(application\s*(?:no|number|id)|app\s*id|registration\s*(?:no|number|id)|form\s*(?:no|number)|reference number|tracking number)\b/i, labels: /^(?:application\s*(?:no\.?|number|id)|app\s*id|registration\s*(?:no\.?|number|id)|form\s*(?:no\.?|number)|reference\s*(?:no\.?|number)|tracking\s*(?:no\.?|number))\b/i },
  { key: 'roll', label: 'Roll number', question: /\b(roll\s*(?:no|number)|seat\s*(?:no|number)|enrol(?:l)?ment\s*(?:no|number)|student id|exam number)\b/i, labels: /^(?:roll\s*(?:no\.?|number)|seat\s*(?:no\.?|number)|enrol(?:l)?ment\s*(?:no\.?|number)|student\s*id|exam\s*(?:no\.?|number))\b/i },
  { key: 'dob', label: 'Date of birth', question: /\b(date of birth|dob|birth date|birthday|born on|when was i born)\b/i, labels: /^(?:date\s+of\s+birth|dob|birth\s+date|birthday)\b/i },
  { key: 'phone', label: 'Phone number', question: /\b(phone|mobile|contact|telephone)\s*(?:number|no|details)?\b/i, labels: /^(?:phone|mobile|contact|telephone)\s*(?:number|no\.?|details)?\b/i },
  { key: 'email', label: 'Email address', question: /\b(e-?mail|email address|mail id)\b/i, labels: /^(?:e-?mail(?:\s+address)?|mail\s*id)\b/i },
  { key: 'address', label: 'Address', question: /\b(address|residential address|permanent address|residence|where do i live|home address)\b/i, labels: /^(?:residential\s+address|permanent\s+address|home\s+address|address)\b/i },
  { key: 'percentage', label: 'Percentage / score', question: /\b(percentage|percent|score|marks|cgpa|sgpa|grade|result|how much did i score)\b/i, labels: /^(?:percentage|percent|total\s+marks|marks\s+obtained|score|cgpa|sgpa|grade|result)\b/i },
  { key: 'date', label: 'Date', question: /\b(when|date|dated|issued on|date of issue|valid until|expiry|when does it expire|validity)\b/i, labels: /^(?:date|dated|issue\s+date|date\s+of\s+issue|issued\s+on|valid\s+until|expiry\s+date|validity)\b/i },
  { key: 'amount', label: 'Amount', question: /\b(amount|fee|fees|salary|income|paid|payment|price|cost|how much did i pay)\b/i, labels: /^(?:amount|total\s+fee|fees?|salary|income|paid|payment|price|cost)\b/i },
  { key: 'college', label: 'College / university', question: /\b(college|university|institute|institution|school)\b/i, labels: /^(?:college(?:\s+name)?|university|institute|institution|school(?:\s+name)?)\b/i },
  { key: 'course', label: 'Course / qualification', question: /\b(course|degree|qualification|program|programme|branch|specialization)\b/i, labels: /^(?:course|degree|qualification|program(?:me)?|branch|specialization)\b/i },
  { key: 'licence', label: 'Licence number', question: /\b(licen[cs]e|driving permit)\b.*\b(number|no|id)\b|\b(dl|ll)\s*(?:no|number)\b/i, labels: /^(?:driving\s+licen[cs]e\s*(?:no\.?|number)|licen[cs]e\s*(?:no\.?|number)|(?:dl|ll)\s*(?:no\.?|number))\b/i },
  { key: 'aadhaar', label: 'Aadhaar number', question: /\b(aadhaar|aadhar|uidai)\b.*\b(number|no|id)\b/i, labels: /^(?:aadhaar|aadhar|uidai)(?:\s+(?:card|no\.?|number|id))*\b/i },
  { key: 'pan', label: 'PAN number', question: /\b(pan\s*(?:card)?|permanent account number)\b.*\b(number|no|id)\b/i, labels: /^(?:pan(?:\s+card)?|permanent\s+account\s+number)(?:\s+(?:no\.?|number|id))*\b/i },
]

function collectLines(documents: DocRecord[]): SourceLine[] {
  const output: SourceLine[] = []
  for (const doc of documents) {
    if (!doc.text || doc.text.startsWith('[Image imported.')) continue
    const pagePattern = /\[Page\s+(\d+)\]/ig
    const markers = [...doc.text.matchAll(pagePattern)]
    const blocks = markers.length
      ? markers.map((marker, index) => ({ page: Number(marker[1]), text: doc.text.slice((marker.index ?? 0) + marker[0].length, markers[index + 1]?.index ?? doc.text.length) }))
      : [{ page: undefined as number | undefined, text: doc.text }]
    for (const block of blocks) {
      const labelBreaks = block.text.replace(/\s+(?=(?:full\s+name|student\s+name|applicant\s+name|candidate\s+name|father'?s\s+name|mother'?s\s+name|(?<!father's )(?<!mother's )name|application\s+(?:no|number|id)|registration\s+(?:no|number|id)|roll\s+(?:no|number)|seat\s+(?:no|number)|date\s+of\s+birth|dob|phone|mobile|email|address|author|submitted\s+by|prepared\s+by|licen[cs]e\s+(?:no|number)|(?:dl|ll)\s*(?:no|number)|doi|date\s+of\s+issue|valid\s+until)\s*[:：=])/gi, '\n')
      labelBreaks.split(/\r?\n/).forEach((raw, index) => {
        const line = clean(raw)
        if (!line) return
        output.push({ documentId: doc.id, documentName: doc.name, category: doc.category, page: block.page, line: index + 1, excerpt: line.slice(0, 360), raw: line })
      })
    }
  }
  return output
}

function uniqueSources(sources: AnswerSource[]): AnswerSource[] {
  const seen = new Set<string>()
  return sources.filter(source => {
    const key = `${source.documentId}:${normalize(source.excerpt)}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function parseLabelValue(lines: SourceLine[], intent: (typeof FIELD_INTENTS)[number]): AnswerFact[] {
  const grouped = new Map<string, { value: string; sources: AnswerSource[] }>()
  for (let i = 0; i < lines.length; i++) {
    const current = lines[i]
    if (intent.key === 'name' && /^(?:father'?s|mother'?s)\s+name\b/i.test(current.raw)) continue
    const match = current.raw.match(new RegExp(`^(${intent.labels.source})\\s*(?:[:：=|–—-]\\s*|\\s{2,})(.+)$`, 'i'))
      || current.raw.match(new RegExp(`^(${intent.labels.source})\\s+(.{2,})$`, 'i'))
    let value = match?.[2]?.trim() ?? ''
    if (!value || /^(?:n\/?a|not applicable|none|nil|unknown|enter|write|select|choose|details)$/i.test(value)) {
      const next = lines[i + 1]
      if (match && next && next.documentId === current.documentId && (next.page === current.page || !current.page)) value = next.raw
    }
    value = clean(value.replace(/\s+(?=(?:father'?s\s+name|mother'?s\s+name|date\s+of\s+birth|dob|address|licen[cs]e|ll\s*no|dl\s*no|doi|date\s+of\s+issue|valid\s+until)\b.*$)/i, '').replace(/^[\s:：=|–—-]+/, '').replace(/[|;]+$/, ''))
    if (!value || value.length > 180 || value.toLowerCase() === current.raw.toLowerCase()) continue
    if (/^(?:please|enter|write|select|choose|upload|attach)\b/i.test(value)) continue
    const key = normalize(value)
    const source: AnswerSource = { documentId: current.documentId, documentName: current.documentName, category: current.category, page: current.page, line: current.line, excerpt: current.raw }
    const existing = grouped.get(key)
    if (existing) existing.sources.push(source)
    else grouped.set(key, { value, sources: [source] })
  }
  return [...grouped.values()].map(({ value, sources }) => ({ label: intent.label, value, confidence: 'High' as const, sources: uniqueSources(sources).slice(0, 5) }))
}

function lineRelevance(question: string, line: string): number {
  const terms = [...new Set(normalize(question).split(' ').filter(term => term.length > 2 && !STOP.has(term)))]
  const normalizedLine = normalize(line)
  const matched = terms.filter(term => new RegExp(`(^| )${escapeRegExp(term)}($| )`).test(normalizedLine))
  const lexical = terms.length ? (matched.length / terms.length) * 5 + (matched.length / Math.max(1, normalizedLine.split(' ').length)) * 2 : 0
  return Math.max(lexical, conceptScore(question, line)) + (normalizedLine.includes(normalize(question)) ? 3 : 0)
}

function documentExcerpt(doc: DocRecord, query: string): AnswerSource {
  const lines = collectLines([doc])
  const type = detectDocumentType(doc).type
  const hints = /learner'?s?\s+licen[cs]e|driving\s+licen[cs]e|\b(?:ll|dl)\s*no\b|form\s+3|aadhaar|passport|permanent account number|mark\s*sheet|admit card/i
  const preferred = lines.find(line => /learner'?s?\s+licen[cs]e/i.test(line.raw)) ??
    lines.find(line => /driving\s+licen[cs]e|\b(?:ll|dl)\s*no\b|form\s+3|aadhaar|passport|permanent account number|mark\s*sheet|admit card/i.test(line.raw)) ??
    lines.find(line => line.raw.length > 35) ?? lines[0]
  let excerpt = preferred?.excerpt ?? `${type} identified from the document filename.`
  if (preferred && excerpt.length > 230) {
    const match = /learner'?s?\s+licen[cs]e|driving\s+licen[cs]e|\b(?:ll|dl)\s*no\b|form\s+3|aadhaar|passport|permanent account number|mark\s*sheet|admit card/i.exec(preferred.raw)
    const at = match?.index ?? 0
    const start = Math.max(0, at - 55)
    excerpt = `${start > 0 ? '…' : ''}${preferred.raw.slice(start, start + 230).trim()}${preferred.raw.length > start + 230 ? '…' : ''}`
  }
  return { documentId: doc.id, documentName: doc.name, category: doc.category, page: preferred?.page, line: preferred?.line ?? 1, excerpt }
}


function requestedDocumentKind(question: string): string | null {
  const q = normalize(question)
  if (/\b(resume|résumé|cv|curriculum vitae|biodata|bio data)\b/.test(q)) return 'resume'
  if (/\b(assignment|coursework|practical work|data mining assignment)\b/.test(q)) return 'assignment'
  if (/\b(learner'?s? licen[cs]e|learner permit|ll)\b/.test(q)) return 'learner'
  if (/\b(driving licen[cs]e|driver licen[cs]e|\b(dl)\b|motor vehicle licen[cs]e)\b/.test(q)) return 'licence'
  if (/\b(passport)\b/.test(q)) return 'passport'
  if (/\b(aadhaar|aadhar|uidai)\b/.test(q)) return 'aadhaar'
  if (/\b(pan\s*(?:card)?|permanent account number)\b/.test(q)) return 'pan'
  if (/\b(marksheet|mark sheet|grade sheet|statement of marks)\b/.test(q)) return 'marksheet'
  if (/\b(admit card|hall ticket)\b/.test(q)) return 'admit card'
  if (/\b(bank statement|account statement)\b/.test(q)) return 'bank statement'
  if (/\b(invoice|tax invoice)\b/.test(q)) return 'invoice'
  return null
}

function documentMatchesKind(doc: DocRecord, kind: string): boolean {
  const profile = detectDocumentType(doc)
  const name = normalize(doc.name)
  const body = normalize(doc.text.slice(0, 24000))
  const exact = (value: string) => new RegExp(`(^| )${escapeRegExp(normalize(value))}($| )`).test(`${body} ${name}`)
  if (kind === 'resume') return profile.type === 'Resume' || /\b(resume|curriculum vitae|biodata)\b/.test(`${name} ${body}`) || /\bcv\b/.test(name)
  if (kind === 'assignment') return profile.type === 'College assignment' || /\b(assignment|coursework|practical no|submitted by|submitted to)\b/.test(body) || /\b(assignment|practical)\b/.test(name)
  if (kind === 'learner') return /learner/.test(normalize(profile.type)) || /\b(learner licence|learner license|learner permit|form 3)\b/.test(body)
  if (kind === 'licence') return /licen[cs]e/.test(normalize(profile.type)) || /\b(driving licence|driving license|driver licence|driver license)\b/.test(body)
  if (kind === 'aadhaar') return profile.type === 'Aadhaar card' || /\b(aadhaar|aadhar|uidai|unique identification authority of india)\b/.test(body) || /\b(aadhaar|aadhar)\b/.test(name)
  if (kind === 'pan') return profile.type === 'PAN card' || /\b(permanent account number|pan\s*(?:card|no\.?|number|:)|income tax department)\b/.test(body) || /\bpan(?:\s+card)?\b/.test(name)
  if (kind === 'marksheet') return profile.type === 'Marksheet' || /\b(marksheet|mark sheet|statement of marks|grade sheet)\b/.test(body) || /\b(marksheet|mark sheet|grade sheet)\b/.test(name)
  if (kind === 'passport') return profile.type === 'Passport' || /\b(passport)\b/.test(body) || /\bpassport\b/.test(name)
  return exact(kind)
}

function extractPhoneFacts(documents: DocRecord[], allowResumeHeader = false): AnswerFact[] {
  const grouped = new Map<string, { sources: AnswerSource[]; documentNames: Set<string> }>()
  const phonePattern = /(?:\+?91[\s().-]*)?[6-9](?:[\s().-]*\d){9}/g
  for (const doc of documents) {
    const lines = collectLines([doc])
    const profileIsResume = detectDocumentType(doc).type === 'Resume'
    lines.forEach((line, index) => {
      const labelled = /\b(phone|mobile|mob\.?|contact|telephone|call|whatsapp)\b/i.test(line.raw)
      const headerCandidate = allowResumeHeader && profileIsResume && index < 10
      if (!labelled && !headerCandidate) return
      for (const match of line.raw.matchAll(phonePattern)) {
        const digits = match[0].replace(/\D/g, '')
        const number = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits
        if (!/^[6-9]\d{9}$/.test(number)) continue
        const source: AnswerSource = {
          documentId: line.documentId, documentName: line.documentName, category: line.category,
          page: line.page, line: line.line, excerpt: line.raw.slice(0, 300),
        }
        const entry = grouped.get(number) ?? { sources: [], documentNames: new Set<string>() }
        entry.sources.push(source); entry.documentNames.add(doc.name); grouped.set(number, entry)
      }
    })
  }
  return [...grouped.entries()].map(([number, entry]) => ({
    label: 'Phone number', value: number,
    confidence: entry.sources.some(source => /phone|mobile|contact|telephone|whatsapp/i.test(source.excerpt)) ? 'High' as const : 'Medium' as const,
    sources: uniqueSources(entry.sources).slice(0, 5),
  }))
}

function extractIdentityNameFacts(documents: DocRecord[]): AnswerFact[] {
  const facts: AnswerFact[] = []
  const stopLabels = String.raw`(?:father'?s\s+name|mother'?s\s+name|guardian'?s?\s+name|date\s+of\s+birth|dob|gender|address|aadhaar|aadhar|uidai|pan\s*(?:no|number)|signature|photo|mobile|phone|email|enrol(?:l)?ment)`
  for (const doc of documents) {
    const lines = collectLines([doc])
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      if (/^(?:father'?s|mother'?s|guardian'?s?)\s+name\b/i.test(line.raw)) continue
      let value = line.raw.match(new RegExp(String.raw`(?:^|\b)(?:full\s+name|holder'?s?\s+name|name)\s*[:：=|\-]?\s*([A-Z][A-Z .'-]{2,65}?)(?=\s+${stopLabels}\b|$)`, 'i'))?.[1]?.trim()
      let sourceLine = line
      if (!value && /(?:^(?:full\s+name|holder'?s?\s+name|name)\s*[:：=|\-]?|[/:|]\s*name\s*[:：=|\-]?)$/i.test(line.raw)) {
        const next = lines[i + 1]
        if (next && next.documentId === line.documentId && next.page === line.page && !/^(?:father'?s|mother'?s)\s+name\b/i.test(next.raw)) {
          value = next.raw.match(new RegExp(String.raw`^([A-Z][A-Z .'-]{2,65}?)(?=\s+${stopLabels}\b|$)`, 'i'))?.[1]?.trim()
          sourceLine = next
        }
      }
      // Common card layouts put the holder immediately after a standalone "To"
      // line (Aadhaar) or after a standalone Name label (PAN). Resume headers
      // often place the candidate name on the first line without a label.
      if (!value && /^(?:to|name\s*[/|:]?\s*name)$/i.test(line.raw)) {
        const next = lines[i + 1]
        if (next && next.documentId === line.documentId && next.page === line.page) {
          const candidate = next.raw.match(/^([A-Z][A-Z .'-]{2,65})$/i)?.[1]?.trim()
          if (candidate && !/^(?:government of india|income tax department|male|female)$/i.test(candidate)) { value = candidate; sourceLine = next }
        }
      }
      if (!value && /resume|curriculum vitae|cv/i.test(doc.name) && i <= 2) {
        const candidate = line.raw.match(/^([A-Z][A-Z .'-]{4,65})$/i)?.[1]?.trim()
        if (candidate && !/^(?:resume|curriculum vitae|admin coordinator|professional summary)$/i.test(candidate)) value = candidate
      }
      if (!value) continue
      value = clean(value.replace(/[|;,]+$/, ''))
      if (value.length < 3 || value.length > 65 || /^(?:male|female|unknown|not available)$/i.test(value)) continue
      facts.push({ label: 'Name', value, confidence: 'Medium', sources: [{ documentId: sourceLine.documentId, documentName: sourceLine.documentName, category: sourceLine.category, page: sourceLine.page, line: sourceLine.line, excerpt: sourceLine.raw.slice(0, 320) }] })
    }
  }
  const seen = new Set<string>()
  return facts.filter(f => { const key = normalize(f.value); if (seen.has(key)) return false; seen.add(key); return true })
}

function extractTypedField(kind: string, intentKey: string, documents: DocRecord[]): AnswerFact[] {
  const facts: AnswerFact[] = []
  for (const doc of documents) {
    const lines = collectLines([doc])
    const add = (value: string, line: SourceLine, confidence: 'High' | 'Medium' = 'Medium', customLabel?: string) => {
      const cleanValue = value.trim()
      if (!cleanValue) return
      const label = customLabel ?? (intentKey === 'pan' ? 'PAN number' : intentKey === 'aadhaar' ? 'Aadhaar number' : 'Percentage / score')
      facts.push({ label, value: cleanValue, confidence, sources: [{ documentId: line.documentId, documentName: line.documentName, category: line.category, page: line.page, line: line.line, excerpt: line.raw.slice(0, 320) }] })
    }
    if (kind === 'aadhaar' && intentKey === 'aadhaar') {
      // Aadhaar OCR may place the label and number on separate lines or split digits.
      const pageText = doc.text.replace(/\[Page\s+\d+\]/gi, '\n')
      const candidates = [...pageText.matchAll(/(?<![A-Z0-9])(?:[0-9OQIDLSB][\s-]*){12}(?![A-Z0-9])/gi)]
      for (const candidate of candidates) {
        const digits = candidate[0].toUpperCase().replace(/[OQD]/g, '0').replace(/[IL|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/\D/g, '')
        if (digits.length !== 12 || /^(\d)\1+$/.test(digits) || !validAadhaarChecksum(digits)) continue
        const line = lines.find(item => item.raw.replace(/\D/g, '').includes(digits))
          ?? lines.find(item => /aadhaar|aadhar|uidai/i.test(item.raw))
          ?? lines[0]
        if (line) add(digits, line, 'Medium')
      }
    }
    if (kind === 'pan' && intentKey === 'pan') {
      // Scan the complete document text so OCR line-wraps between PAN characters
      // do not hide a valid 5-letter / 4-digit / 1-letter identifier.
      const matches = [...doc.text.matchAll(/(?<![A-Z0-9])((?:[A-Z]\s*){5}(?:\d\s*){4}[A-Z])(?![A-Z0-9])/ig)]
      for (const match of matches) {
        const value = match[1].replace(/\s/g, '').toUpperCase()
        if (!/^[A-Z]{3}[PCHFABTLJG][A-Z]\d{4}[A-Z]$/.test(value)) continue
        const line = lines.find(item => item.raw.replace(/\s/g, '').toUpperCase().includes(value)) ?? lines[0]
        if (line) add(value, line, 'High')
      }
    }
    if (kind === 'marksheet' && intentKey === 'percentage') {
      const fullText = doc.text.replace(/\[Page\s+\d+\]/gi, '\n')
      const numeric = (value: string) => Number(value.replace(/,/g, ''))
      const markTotals = [...fullText.matchAll(/(?:total\s+marks|marks\s+obtained|obtained\s+marks)\s*[:：=|\-]?\s*(\d{1,5})\s*(?:\/|out\s+of)\s*(\d{1,5})/gi)]
      const totalOnly = fullText.match(/total\s+marks\s*[:：=|\-]?\s*(\d{1,5})\s*(?:\/|out\s+of)\s*(\d{1,5})/i)
      const explicitMatches = [...fullText.matchAll(/(?:overall\s+)?(?:percentage|aggregate)\s*[:：=|\-]?\s*(\d{1,3}(?:\.\d{1,2})?)\s*%?/gi)]
      const explicitCandidates = explicitMatches.map(match => ({ value: numeric(match[1]), precision: (match[1].split('.')[1] ?? '').length }))
        .filter(item => Number.isFinite(item.value) && item.value > 0 && item.value <= 100)
        .sort((a, b) => b.precision - a.precision)
      const explicitValue = explicitCandidates[0]?.value
      const totalsMatch = totalOnly ?? markTotals[0]
      const tablePair = fullText.match(/total\s+marks\s*[:：=|\-]?\s*(\d{1,5})\s+(\d{1,5})/i)
      let verifiedPercentage: number | null = null
      let verifiedMarks: { obtained: number; maximum: number } | null = null
      if (totalsMatch) {
        const obtained = numeric(totalsMatch[1]), maximum = numeric(totalsMatch[2])
        if (maximum > 0 && obtained > 0 && obtained <= maximum) { verifiedPercentage = obtained / maximum * 100; verifiedMarks = { obtained, maximum } }
      } else if (tablePair) {
        const first = numeric(tablePair[1]), second = numeric(tablePair[2])
        const maximum = Math.max(first, second), obtained = Math.min(first, second)
        if (maximum > 0 && obtained > 0 && maximum <= 2000) { verifiedPercentage = obtained / maximum * 100; verifiedMarks = { obtained, maximum } }
      }
      if (verifiedMarks) {
        const line = lines.find(item => /total\s+marks/i.test(item.raw)) ?? lines[0]
        if (line) add(`${verifiedMarks.obtained} / ${verifiedMarks.maximum} marks`, line, 'High', 'Marks obtained')
      }
      // Reject zero/obviously contradictory OCR values when the same page shows
      // non-zero obtained marks. Prefer the document's explicit printed percentage;
      // otherwise calculate only from a clearly labelled obtained/maximum pair.
      const selected = explicitValue && (verifiedPercentage === null || Math.abs(explicitValue - verifiedPercentage) <= 1.5)
        ? explicitValue
        : verifiedPercentage
      if (selected !== null) {
        const line = lines.find(item => /percentage|aggregate|total\s+marks|marks\s+obtained/i.test(item.raw)) ?? lines[0]
        if (line) add(`${selected.toFixed(2)}%`, line, verifiedPercentage !== null && Math.abs(selected - verifiedPercentage) <= 1.5 ? 'High' : 'Medium', 'Percentage')
      }
    }
  }
  const seen = new Set<string>()
  return facts.filter(fact => { const key = `${fact.label}:${normalize(fact.value)}`; if (seen.has(key)) return false; seen.add(key); return true })
}

function answerCompositeDocumentField(question: string, documents: DocRecord[]): LocalAnswer | null {
  const kind = requestedDocumentKind(question)
  if (!kind) return null
  const intent = FIELD_INTENTS.find(item => item.question.test(question))
  if (!intent) return null
  const matchingDocs = documents.filter(doc => documentMatchesKind(doc, kind))
  if (!matchingDocs.length) return {
    mode: 'not-found', heading: `No ${kind === 'resume' ? 'resume' : kind} found`,
    answer: `I couldn't identify a ${kind === 'resume' ? 'resume' : kind} in your saved documents, so I can't safely extract that detail. Check the document text or filename.`,
    facts: [], sources: [], confidence: 'Low', searchedDocuments: documents.length,
  }
  let facts = ['aadhaar', 'pan'].includes(intent.key) || (kind === 'marksheet' && intent.key === 'percentage')
    ? extractTypedField(kind, intent.key, matchingDocs)
    : intent.key === 'name' && ['aadhaar', 'pan', 'passport'].includes(kind)
      ? extractIdentityNameFacts(matchingDocs)
    : intent.key === 'phone'
      ? extractPhoneFacts(matchingDocs, kind === 'resume')
      : parseLabelValue(collectLines(matchingDocs), intent)
  const documentFacts: AnswerFact[] = matchingDocs.map(doc => ({
    label: kind === 'resume' ? 'Resume document' : detectDocumentType(doc).type,
    value: doc.name,
    confidence: detectDocumentType(doc).confidence === 'High' ? 'High' : 'Medium',
    sources: [documentExcerpt(doc, question)],
  }))
  if (!facts.length) {
    const names = matchingDocs.map(doc => doc.name).join(', ')
    return {
      mode: 'field', heading: `${intent.label} not found in matching document${matchingDocs.length === 1 ? '' : 's'}`,
      answer: `I identified ${matchingDocs.length} matching ${kind === 'resume' ? 'resume' : kind} ${matchingDocs.length === 1 ? 'document' : 'documents'} (${names}), but couldn't confidently extract a ${intent.label.toLowerCase()}. I won't guess. Open the source document to verify it.`,
      facts: documentFacts, sources: uniqueSources(documentFacts.flatMap(fact => fact.sources)), confidence: 'Low', searchedDocuments: documents.length,
    }
  }
  const sources = uniqueSources([...documentFacts.flatMap(fact => fact.sources), ...facts.flatMap(fact => fact.sources)]).slice(0, 12)
  const values = facts.map(fact => fact.value)
  const kindLabel: Record<string, string> = { aadhaar: 'Aadhaar card', pan: 'PAN card', marksheet: 'marksheet', resume: 'resume', licence: 'driving licence', learner: 'learner licence', assignment: 'assignment', passport: 'passport' }
  const factSummary = facts.map(fact => `${fact.label}: ${fact.value}`).join('; ')
  const answer = `I found ${matchingDocs.length} matching ${kindLabel[kind] ?? kind} ${matchingDocs.length === 1 ? 'document' : 'documents'}. ${factSummary || `${intent.label}: ${values.join(', ')}`}.`
  return {
    mode: 'field', heading: `${intent.label} in ${kindLabel[kind] ?? kind}`,
    answer, facts: [...documentFacts, ...facts], sources,
    confidence: facts.every(fact => fact.confidence === 'High') ? 'High' : 'Medium', searchedDocuments: documents.length,
  }
}

function answerDocumentLookup(question: string, documents: DocRecord[]): LocalAnswer | null {
  const q = normalize(question)
  const asksForInventory = /\b(what|which|show|list|find|do i have|my)\b/.test(q) && /\b(documents?|files?|papers?)\b/.test(q)
  const asksForLicence = /\b(licen[cs]e|driving|learner|dl|ll|driver)\b/.test(q) && !/\b(number|no|id|expiry|valid|issue|date)\b/.test(q)
  const asksForOtherType = /\b(aadhaar|aadhar|pan|passport|marksheet|mark sheet|admit card|bank statement|invoice|birth certificate|caste certificate|domicile|resume|curriculum vitae|\bcv\b|biodata|assignment|coursework|practical)\b/.test(q)
  if (!asksForInventory && !asksForLicence && !asksForOtherType) return null

  const requestedType = requestedDocumentKind(question) ?? (asksForLicence ? 'licence' : '')
  const matches = documents.map(doc => {
    const profile = detectDocumentType(doc)
    const name = normalize(doc.name)
    const body = normalize(doc.text.slice(0, 18000))
    let score = 0
    if (requestedType === 'assignment') score += documentMatchesKind(doc, 'assignment') ? 12 : 0
    else if (requestedType === 'learner') score += profile.type.toLowerCase().includes('learner') ? 12 : 0
    else if (requestedType === 'licence') score += /licen[cs]e/i.test(profile.type) ? 10 : 0
    else if (requestedType === 'resume') score += documentMatchesKind(doc, 'resume') ? 12 : 0
    else if (requestedType) score += documentMatchesKind(doc, requestedType) ? 12 : 0
    else score = 1
    if (requestedType && profile.confidence === 'High' && score > 0) score += 2
    return { doc, profile, score }
  }).filter(item => requestedType ? item.score >= 10 : true)
    .sort((a, b) => b.score - a.score || b.doc.addedAt - a.doc.addedAt)

  if (!matches.length) return {
    mode: 'not-found', heading: 'No matching document found',
    answer: requestedType ? `I couldn't identify a ${requestedType === 'licence' ? 'licence' : requestedType} in the documents currently stored. Try searching by another name or check that the file has readable text.` : 'I could not identify documents in your library.',
    facts: [], sources: [], confidence: 'Low', searchedDocuments: documents.length,
  }

  const chosen = requestedType ? matches.slice(0, 6) : matches.slice(0, 12)
  const facts: AnswerFact[] = chosen.map(({ doc, profile }) => ({
    label: profile.type === 'Document' ? 'File' : profile.type,
    value: doc.name,
    confidence: profile.confidence === 'Low' ? 'Medium' : 'High',
    sources: [documentExcerpt(doc, question)],
  }))
  const sources = uniqueSources(facts.flatMap(fact => fact.sources))
  const typeNames = [...new Set(chosen.map(item => item.profile.type).filter(type => type !== 'Document'))]
  const summary = requestedType
    ? `I found ${chosen.length} likely matching ${chosen.length === 1 ? 'document' : 'documents'}${typeNames.length ? ` (${typeNames.join(', ')})` : ''} in your library.`
    : `Your library contains ${chosen.length} ${chosen.length === 1 ? 'document' : 'documents'}.`
  return {
    mode: 'documents', heading: requestedType ? 'Matching documents' : 'Your document library',
    answer: summary, facts, sources, confidence: chosen.every(item => item.profile.confidence === 'High') ? 'High' : 'Medium',
    searchedDocuments: documents.length,
  }
}

/** Fully local, evidence-grounded Q&A. It does not invent missing values or call a cloud model. */
export function answerFromDocuments(question: string, documents: DocRecord[]): LocalAnswer {
  const compositeAnswer = answerCompositeDocumentField(question, documents)
  if (compositeAnswer) return compositeAnswer
  const documentAnswer = answerDocumentLookup(question, documents)
  if (documentAnswer) return documentAnswer

  const lines = collectLines(documents)
  const asksForSomeoneElse = /\b(father|mother|guardian|spouse|husband|wife|parent)\b/i.test(question)
  const inferredConcept = findFieldConcept(question)
  const inferredIntentKey: Record<string, string> = { 'name':'name', 'application number':'application', 'roll number':'roll', 'date of birth':'dob', 'phone number':'phone', 'email address':'email', 'address':'address', 'percentage':'percentage', 'issue date':'date', 'amount':'amount', 'college':'college', 'course':'course', 'licence':'licence' }
  const intent = FIELD_INTENTS.find(item => (item.question.test(question) || item.key === inferredIntentKey[inferredConcept ?? '']) && !(item.key === 'name' && asksForSomeoneElse))
  if (intent) {
    const facts = parseLabelValue(lines, intent)
    if (facts.length) {
      const sources = uniqueSources(facts.flatMap(fact => fact.sources)).slice(0, 12)
      return {
        mode: 'field', heading: intent.label,
        answer: facts.length === 1 ? facts[0].value : `I found ${facts.length} different ${intent.label.toLowerCase()} values across your documents. Check the filenames and source pages to identify the right one.`,
        facts, sources, confidence: facts.length === 1 ? 'High' : 'Medium', searchedDocuments: documents.length,
      }
    }
    const licenceContext = intent.key === 'licence' && documents.some(doc => /licen[cs]e|\b(?:ll|dl)\s*no\b/i.test(doc.text))
    if (intent.key === 'licence' && licenceContext) return {
      mode: 'not-found', heading: 'Licence number not readable',
      answer: 'I found a licence document, but its licence-number field is blank or was not read clearly from the saved text. Open the original PDF to verify it, or reprocess the document to improve extraction.',
      facts: [], sources: [], confidence: 'Low', searchedDocuments: documents.length,
    }
    return {
      mode: 'not-found', heading: `${intent.label} not clearly identified`,
      answer: `I couldn't extract a clearly labelled ${intent.label.toLowerCase()} from the saved document text. I won't guess a value. Open the original file or reprocess it to improve text extraction.`,
      facts: [], sources: [], confidence: 'Low', searchedDocuments: documents.length,
    }
  }

  const ranked = lines.map(line => ({ line, score: lineRelevance(question, line.raw) + Math.min(lineRelevance(question, line.documentName) * 0.7, 2.5) }))
    .filter(item => item.score >= 3.2)
    .sort((a, b) => b.score - a.score)
  const unique: SourceLine[] = []
  const seen = new Set<string>()
  const perDocument = new Map<string, number>()
  for (const item of ranked) {
    const key = `${item.line.documentId}:${normalize(item.line.raw)}`
    const count = perDocument.get(item.line.documentId) ?? 0
    if (seen.has(key) || count >= 2) continue
    seen.add(key); unique.push(item.line); perDocument.set(item.line.documentId, count + 1)
    if (unique.length >= 8) break
  }
  const sources: AnswerSource[] = uniqueSources(unique.map(({ raw, ...source }) => source))
  if (!sources.length) return { mode: 'not-found', heading: 'No supported answer found', answer: 'I could not find a reliable matching detail in the text currently stored in your documents. Try a shorter question, a different wording, or check whether the document has readable text.', facts: [], sources: [], confidence: 'Low', searchedDocuments: documents.length }
  return {
    mode: 'evidence', heading: 'Relevant details from your documents',
    answer: `I found ${sources.length} relevant source ${sources.length === 1 ? 'passage' : 'passages'} across ${new Set(sources.map(source => source.documentId)).size} ${new Set(sources.map(source => source.documentId)).size === 1 ? 'document' : 'documents'}.`,
    facts: [], sources, confidence: 'Medium', searchedDocuments: documents.length,
  }
}
