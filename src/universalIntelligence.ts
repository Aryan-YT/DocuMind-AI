import type { DocRecord } from './types'

/** Format-neutral evidence model. All extracted values retain their source location. */
export type EvidenceSpan = { page?: number; line: number; start: number; end: number; text: string }
export type ExtractedEntity = { type: string; value: string; normalizedValue: string; confidence: 'high' | 'medium' | 'low'; evidence: EvidenceSpan }
export type UniversalDocumentAnalysis = {
  documentKind: string
  category: string
  confidence: 'High' | 'Medium' | 'Low'
  entities: ExtractedEntity[]
  warnings: string[]
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ')
const has = (text: string, phrase: string) => (` ${norm(text)} `).includes(` ${norm(phrase)} `)

// Broad semantic signals are used as evidence, never as proof on their own.
const KIND_SIGNALS: Array<{ kind: string; category: string; signals: Array<[string, number]>; min: number }> = [
  { kind: 'Aadhaar card', category: 'Personal Documents', min: 5, signals: [['aadhaar', 5], ['aadhar', 5], ['uidai', 5], ['unique identification authority of india', 6], ['government of india', 1]] },
  { kind: 'PAN card', category: 'Personal Documents', min: 5, signals: [['permanent account number', 6], ['income tax department', 4], ['pan card', 6], ['income tax', 2]] },
  { kind: 'Passport', category: 'Personal Documents', min: 5, signals: [['passport', 5], ['passport number', 4], ['place of issue', 1], ['nationality', 1]] },
  { kind: 'Driving licence', category: 'Personal Documents', min: 5, signals: [['driving licence', 6], ['driving license', 6], ['learner licence', 6], ['learner license', 6], ['motor vehicles rules', 3], ['transport department', 2]] },
  { kind: 'Marksheet', category: 'Education', min: 5, signals: [['marksheet', 6], ['mark sheet', 6], ['statement of marks', 6], ['grade sheet', 6], ['marks obtained', 3], ['maximum marks', 3], ['board examination', 2]] },
  { kind: 'Resume', category: 'Work & Business', min: 5, signals: [['curriculum vitae', 6], ['professional experience', 4], ['work experience', 3], ['career objective', 3], ['resume', 5], ['technical skills', 2]] },
  { kind: 'College assignment', category: 'Education', min: 5, signals: [['assignment', 5], ['submitted by', 4], ['submitted to', 3], ['practical no', 3], ['question no', 2], ['course code', 2]] },
  { kind: 'Invoice', category: 'Finance', min: 5, signals: [['tax invoice', 6], ['invoice number', 5], ['invoice no', 5], ['bill to', 2], ['gstin', 3], ['grand total', 2]] },
  { kind: 'Bank statement', category: 'Finance', min: 5, signals: [['bank statement', 6], ['account statement', 6], ['ifsc code', 3], ['opening balance', 2], ['closing balance', 2]] },
  { kind: 'Research paper', category: 'Research', min: 5, signals: [['research paper', 6], ['abstract', 2], ['methodology', 2], ['literature review', 3], ['doi', 2], ['references', 1]] },
]


const CATEGORY_SIGNALS: Array<{ category: string; signals: string[] }> = [
  { category: 'Education', signals: ['university', 'college', 'student', 'semester', 'course code', 'marksheet', 'assignment', 'examination', 'academic year', 'subject'] },
  { category: 'Government & Exams', signals: ['government of india', 'government of maharashtra', 'recruitment', 'admit card', 'hall ticket', 'application form', 'public service commission', 'exam centre'] },
  { category: 'Personal Documents', signals: ['identity card', 'date of birth', 'residential address', 'passport', 'aadhaar', 'aadhar', 'pan card', 'driving licence', 'driving license'] },
  { category: 'Finance', signals: ['invoice', 'gstin', 'bank statement', 'account number', 'amount due', 'grand total', 'transaction id', 'receipt'] },
  { category: 'Work & Business', signals: ['professional experience', 'work experience', 'business proposal', 'meeting minutes', 'client', 'quotation', 'employment'] },
  { category: 'Research', signals: ['abstract', 'methodology', 'literature review', 'doi', 'references', 'journal article', 'experiment'] },
  { category: 'Technology', signals: ['software architecture', 'api reference', 'database schema', 'source code', 'programming language', 'technical documentation'] },
]

function pages(text: string): EvidenceSpan[] {
  const out: EvidenceSpan[] = []
  const pageRe = /\[Page\s+(\d+)\]/ig
  const markers = [...text.matchAll(pageRe)]
  const chunks = markers.length ? markers.map((m, i) => ({ page: Number(m[1]), start: (m.index ?? 0) + m[0].length, end: markers[i + 1]?.index ?? text.length })) : [{ page: undefined, start: 0, end: text.length }]
  for (const chunk of chunks) {
    const body = text.slice(chunk.start, chunk.end)
    let offset = 0
    body.split(/\n+/).forEach((line, index) => {
      const trimmed = line.trim()
      const local = body.indexOf(line, offset)
      offset = Math.max(offset, local + line.length)
      if (trimmed) out.push({ page: chunk.page, line: index + 1, start: chunk.start + local, end: chunk.start + local + line.length, text: trimmed })
    })
  }
  return out
}

function entity(type: string, value: string, span: EvidenceSpan, confidence: ExtractedEntity['confidence'] = 'medium'): ExtractedEntity {
  return { type, value, normalizedValue: norm(value), confidence, evidence: span }
}

function extractEntities(text: string): ExtractedEntity[] {
  const spans = pages(text)
  const result: ExtractedEntity[] = []
  const addMatches = (type: string, regex: RegExp, validate: (value: string) => boolean = () => true, confidence: ExtractedEntity['confidence'] = 'medium') => {
    for (const span of spans) {
      for (const match of span.text.matchAll(regex)) {
        const value = (match[1] ?? match[0]).trim().replace(/[\s,;:.]+$/, '')
        if (value && validate(value)) result.push(entity(type, value, span, confidence))
      }
    }
  }
  addMatches('Email', /\b([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})\b/ig, () => true, 'high')
  addMatches('Phone', /(?:\+?91[\s().-]*)?([6-9](?:[\s().-]*\d){9})\b/g, v => v.replace(/\D/g, '').length >= 10, 'medium')
  addMatches('Date', /\b(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b/g)
  addMatches('PAN number', /\b([A-Z]{5}\s*\d{4}\s*[A-Z])\b/ig, v => /^[A-Z]{5}\d{4}[A-Z]$/i.test(v.replace(/\s/g, '')), 'high')
  addMatches('Aadhaar number', /\b(\d{4}[\s-]?\d{4}[\s-]?\d{4})\b/g, v => { const d = v.replace(/\D/g, ''); return d.length === 12 && !/^([0-9])\1+$/.test(d) }, 'medium')
  addMatches('URL', /\b(https?:\/\/[^\s<>]+)\b/ig, () => true, 'high')
  return result
}

export function analyzeUniversalDocument(doc: Pick<DocRecord, 'name' | 'text'>): UniversalDocumentAnalysis {
  const body = doc.text.slice(0, 50000)
  const combined = `${doc.name}\n${body}`
  const ranked = KIND_SIGNALS.map(rule => ({ rule, score: rule.signals.reduce((sum, [phrase, weight]) => sum + (has(combined, phrase) ? weight : 0), 0) }))
    .sort((a, b) => b.score - a.score)
  const first = ranked[0]
  const second = ranked[1]
  const clear = !!first && first.score >= first.rule.min && (!second || first.score - second.score >= 2)
  const categoryRanked = CATEGORY_SIGNALS.map(item => ({ ...item, score: item.signals.reduce((n, signal) => n + (has(body, signal) ? (signal.includes(' ') ? 2 : 1) : 0), 0) })).sort((a, b) => b.score - a.score)
  const categoryWinner = categoryRanked[0]
  const categoryRunnerUp = categoryRanked[1]
  const fallbackCategory = !clear && body.trim().length > 80 && categoryWinner && categoryWinner.score >= 3 && (!categoryRunnerUp || categoryWinner.score - categoryRunnerUp.score >= 2) ? categoryWinner.category : 'Uncategorized'
  const entities = extractEntities(body)
  const warnings: string[] = []
  if (!body.trim()) warnings.push('No text was extracted; OCR or another parser may be required.')
  if (first && first.score >= first.rule.min && !clear) warnings.push('More than one document type has similar evidence; classification is ambiguous.')
  if (body.length > 0 && body.trim().length < 40) warnings.push('Very little text was extracted; classification and field extraction may be incomplete.')
  return {
    documentKind: clear ? first.rule.kind : 'Document',
    category: clear ? first.rule.category : fallbackCategory,
    confidence: clear && first.score >= first.rule.min + 4 ? 'High' : clear ? 'Medium' : 'Low',
    entities,
    warnings,
  }
}

export function normalizeForMatching(value: string): string { return norm(value) }
