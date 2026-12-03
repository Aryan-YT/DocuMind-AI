import type { DocRecord } from './types'
import { analyzeUniversalDocument } from './universalIntelligence'

export type DocumentCategory = 'Education' | 'Government & Exams' | 'Research' | 'Work & Business' | 'Personal Documents' | 'Finance' | 'Technology' | 'Uncategorized'
export type DocumentProfile = {
  type: string
  confidence: 'High' | 'Medium' | 'Low'
  category: DocumentCategory
  tags: string[]
  fields: Array<{ label: string; value: string }>
  summary: string
}

const compact = (value: string) => value.replace(/\u00a0/g, ' ').replace(/[\t ]+/g, ' ').trim()
export const normalizeDocumentText = (value: string) => compact(value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' '))
const titleCase = (value: string) => value.replace(/\b[a-z]/g, letter => letter.toUpperCase())

type TypeRule = { type: string; category: DocumentCategory; tags: string[]; signals: Array<[string, number]>; threshold: number }
const RULES: TypeRule[] = [
  { type: "Learner's driving licence", category: 'Personal Documents', tags: ['driving-licence', 'government-id', 'learner-permit'], threshold: 5, signals: [['learner licence', 5], ['learner license', 5], ['learners licence', 5], ['form 3', 2], ['motor vehicles rules', 2], ['ll no', 2]] },
  { type: 'Driving licence', category: 'Personal Documents', tags: ['driving-licence', 'government-id'], threshold: 5, signals: [['driving licence', 5], ['driving license', 5], ['driver licence', 4], ['dl no', 3], ['motor vehicle', 1]] },
  { type: 'Aadhaar card', category: 'Personal Documents', tags: ['aadhaar', 'government-id'], threshold: 5, signals: [['aadhaar', 5], ['aadhar', 5], ['uidai', 4], ['unique identification authority of india', 5], ['government of india', 1]] },
  { type: 'PAN card', category: 'Personal Documents', tags: ['pan-card', 'government-id'], threshold: 5, signals: [['permanent account number', 5], ['income tax department', 4], ['pan card', 5]] },
  { type: 'Passport', category: 'Personal Documents', tags: ['passport', 'government-id'], threshold: 5, signals: [['passport', 5], ['passport no', 3], ['place of issue', 1], ['nationality', 1]] },
  { type: 'Marksheet', category: 'Education', tags: ['marksheet', 'academic-record'], threshold: 4, signals: [['marksheet', 4], ['mark sheet', 4], ['statement of marks', 5], ['grade sheet', 4], ['marks obtained', 2], ['cgpa', 1]] },
  { type: 'Admit card', category: 'Government & Exams', tags: ['admit-card', 'examination'], threshold: 4, signals: [['admit card', 5], ['hall ticket', 5], ['examination centre', 2], ['candidate signature', 1], ['roll number', 1]] },
  { type: 'Caste certificate', category: 'Government & Exams', tags: ['caste-certificate', 'government-certificate'], threshold: 4, signals: [['caste certificate', 5], ['caste validity', 5], ['scheduled caste', 2], ['social justice', 1]] },
  { type: 'Domicile certificate', category: 'Government & Exams', tags: ['domicile', 'government-certificate'], threshold: 4, signals: [['domicile certificate', 5], ['residence certificate', 3], ['competent authority', 1]] },
  { type: 'Birth certificate', category: 'Personal Documents', tags: ['birth-certificate', 'government-certificate'], threshold: 4, signals: [['birth certificate', 5], ['date of birth', 1], ['place of birth', 2], ['registration of birth', 3]] },
  { type: 'Bank statement', category: 'Finance', tags: ['bank-statement', 'financial-record'], threshold: 4, signals: [['bank statement', 5], ['account statement', 5], ['ifsc code', 2], ['opening balance', 1], ['closing balance', 1]] },
  { type: 'Invoice', category: 'Finance', tags: ['invoice', 'payment-record'], threshold: 4, signals: [['tax invoice', 5], ['invoice number', 4], ['invoice no', 4], ['gstin', 2], ['bill to', 1]] },
  { type: 'Receipt', category: 'Finance', tags: ['receipt', 'payment-record'], threshold: 4, signals: [['payment receipt', 5], ['receipt no', 4], ['transaction receipt', 4], ['amount paid', 2]] },
  { type: 'Resume', category: 'Work & Business', tags: ['resume', 'profile'], threshold: 4, signals: [['curriculum vitae', 5], ['professional experience', 3], ['work experience', 3], ['career objective', 3], ['technical skills', 2], ['resume', 4]] },
  { type: 'Research paper', category: 'Research', tags: ['research-paper', 'academic'], threshold: 5, signals: [['abstract', 2], ['methodology', 2], ['literature review', 3], ['references', 1], ['doi', 2], ['research paper', 5]] },
  { type: 'College assignment', category: 'Education', tags: ['assignment', 'coursework'], threshold: 4, signals: [['assignment', 4], ['subject', 1], ['submitted by', 3], ['submitted to', 2], ['practical no', 2], ['question no', 1]] },
  { type: 'Study notes', category: 'Education', tags: ['study-notes', 'learning'], threshold: 4, signals: [['lecture notes', 4], ['class notes', 4], ['unit i', 1], ['unit ii', 1], ['chapter', 1], ['important questions', 2]] },
  { type: 'Presentation', category: 'Education', tags: ['presentation', 'slides'], threshold: 4, signals: [['presentation', 3], ['agenda', 1], ['objectives', 1], ['conclusion', 1], ['slide', 2]] },
  { type: 'Project report', category: 'Education', tags: ['project-report', 'coursework'], threshold: 4, signals: [['project report', 5], ['certificate', 1], ['acknowledgement', 2], ['abstract', 1], ['system design', 1]] },
  { type: 'Spreadsheet', category: 'Work & Business', tags: ['spreadsheet', 'table-data'], threshold: 4, signals: [['total', 1], ['subtotal', 2], ['quantity', 1], ['unit price', 2], ['grand total', 2]] },
  { type: 'Contract', category: 'Work & Business', tags: ['contract', 'agreement'], threshold: 4, signals: [['agreement', 3], ['terms and conditions', 2], ['hereby agree', 3], ['parties hereto', 3], ['contract', 4]] },
  { type: 'Technology document', category: 'Technology', tags: ['technology', 'technical'], threshold: 4, signals: [['api reference', 4], ['source code', 2], ['database schema', 3], ['programming', 2], ['software architecture', 3], ['technical documentation', 4]] },
]

function extractFields(text: string, type: string): Array<{ label: string; value: string }> {
  const source = text.replace(/\[Page\s+\d+\]/gi, '\n').replace(/[\t ]+/g, ' ').replace(/\r/g, '\n')
  const fields: Array<{ label: string; value: string }> = []
  const add = (label: string, regex: RegExp, max = 110) => {
    const match = source.match(regex)
    const value = compact(match?.[1] ?? '').replace(/^[\s:：=|–—-]+|[\s|;,]+$/g, '')
    if (!value || value.length < 2 || value.length > max || /^(?:n\/?a|nil|none|not applicable|unknown|enter|write|select|choose)$/i.test(value)) return
    if (!fields.some(field => field.label === label && normalizeDocumentText(field.value) === normalizeDocumentText(value))) fields.push({ label, value })
  }
  const nameLabel = /(?:^|\n)\s*(?:student\s+name|applicant\s+name|candidate\s+name|employee\s+name|holder'?s?\s+name|full\s+name|name)\s*[:：=]\s*([A-Z][A-Z .'-]{2,65}?)(?=\s+(?:father'?s\s+name|mother'?s\s+name|dob|date\s+of\s+birth|address|phone|mobile|email|roll\s+no|course|class|licen[cs]e)\b|[,;|\n]|$)/im
  if (type === 'Resume' || type === 'College assignment' || type === 'Marksheet' || /licen[cs]e|card|certificate|Passport/.test(type)) add(type === 'Resume' ? 'Candidate name' : type === 'College assignment' ? 'Student name' : 'Name', nameLabel)
  if (type === 'Resume' && !fields.some(field => /name/i.test(field.label))) {
    const header = source.split(/\n/).map(compact).find(line => /^[A-Z][A-Z .'-]{4,65}$/.test(line))
    if (header) fields.push({ label: 'Candidate name', value: header })
  }
  if (type === 'College assignment' && !fields.some(field => field.label === 'Student name')) add('Student name', /(?:submitted\s+by|prepared\s+by)\s*[:：=]?\s*([A-Z][A-Z .'-]{2,65}?)(?=\s+(?:roll\s+no|student\s+id|subject|course|date)\b|[,;|\n]|$)/i)
  if (type === 'Resume' || type === 'College assignment') {
    add('Phone number', /(?:phone|mobile|contact|telephone)\s*(?:number|no\.?|#)?\s*[:：=\-]?\s*((?:\+?91[\s().-]*)?[6-9](?:[\s().-]*\d){9})/i)
    add('Email address', /(?:e-?mail|mail\s*id)\s*[:：=\-]?\s*([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i)
  }
  add('Date of birth', /(?:date\s+of\s+birth|birth\s+date|dob)\s*[:：=]?\s*(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})/i)
  add('Application number', /(?:application|registration|reference)\s*(?:no\.?|number|id)\s*[:：=]?\s*([A-Z0-9/-]{4,30})/i)
  add('Roll number', /(?:roll|seat|enrol(?:l)?ment)\s*(?:no\.?|number)\s*[:：=]?\s*([A-Z0-9/-]{2,24})/i)
  add('Licence number', /(?:driving\s+licen[cs]e\s*(?:no\.?|number)|licen[cs]e\s*(?:no\.?|number)|\b(?:dl|ll)\s*(?:no\.?|number))\s*[:：=]?\s*([A-Z0-9][A-Z0-9/-]{4,24})/i)
  add('Issue date', /(?:date\s+of\s+issue|issued\s+on|\bdoi)\s*[:：=]?\s*(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})/i)
  add('Valid until', /(?:valid\s+until|validity\s+upto|expiry\s+date|expiration\s+date)\s*[:：=]?\s*(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})/i)
  add('Percentage', /(?:percentage|aggregate|overall\s+percentage)\s*[:：=]?\s*((?:100(?:\.0{1,2})?|[1-9]\d?(?:\.\d{1,2})?)\s*%?)/i)
  add('CGPA', /\b(?:cgpa|sgpa)\s*[:：=]?\s*([0-9](?:\.\d{1,2})?)/i)
  add('University', /(?:university|board)\s*[:：=]?\s*([^\n,;]{4,100})/i)
  add('Assignment subject', /(?:subject|course|paper)\s*[:：=]?\s*([^\n,;]{3,90})/i)
  add('Author', /(?:author|written\s+by|prepared\s+by)\s*[:：=]?\s*([^\n,;]{3,90})/i)
  add('Invoice number', /invoice\s*(?:no\.?|number)\s*[:：=]?\s*([A-Z0-9/-]{3,30})/i)
  add('Total amount', /(?:grand\s+total|total\s+amount|amount\s+due)\s*[:：=]?\s*(?:₹|rs\.?\s*)?([0-9,]+(?:\.\d{1,2})?)/i)
  // Identity values are only extracted from a document whose content supports that identity type.
  if (/aadhaar/i.test(type)) add('Aadhaar number', /(?:your\s+)?(?:aadhaar|aadhar|uidai)(?:\s+(?:no\.?|number))?[^\d]{0,80}((?:\d[\s-]*){11}\d)/i, 28)
  if (/PAN card/i.test(type)) add('PAN number', /(?:permanent\s+account\s+number\s+card|permanent\s+account\s+number|pan(?:\s+card)?)[\s\S]{0,180}?([A-Z]{5}\s*\d{4}\s*[A-Z])/i, 20)
  // A percentage is accepted only when explicitly labelled and numeric; never infer it from nearby OCR words.
  if (/marksheet/i.test(type)) {
    add('Percentage', /(?:percentage|overall\s+percentage|aggregate\s+percentage)\s*[:：=]?\s*((?:100(?:\.0{1,2})?|[1-9]\d?(?:\.\d{1,2})?)\s*%?)/i, 12)
    add('Marks obtained', /(?:marks\s+obtained|total\s+marks\s+obtained)\s*[:：=]?\s*(\d{1,5})/i, 12)
    add('Maximum marks', /(?:maximum\s+marks|max\.?\s+marks|out\s+of)\s*[:：=]?\s*(\d{1,5})/i, 12)
  }
  return fields.slice(0, 16)
}

export function detectDocumentType(doc: Pick<DocRecord, 'name' | 'text'>): DocumentProfile {
  const universal = analyzeUniversalDocument(doc)
  const legacyName = normalizeDocumentText(doc.name)
  const legacyText = normalizeDocumentText(doc.text.slice(0, 26000))
  const combined = `${legacyName} ${legacyText}`
  const scored = RULES.map(rule => ({ rule, score: rule.signals.reduce((sum, [signal, weight]) => sum + (combined.includes(normalizeDocumentText(signal)) ? weight : 0), 0), matched: rule.signals.filter(([signal]) => combined.includes(normalizeDocumentText(signal))).length }))
    .sort((a, b) => b.score - a.score || b.matched - a.matched)
  const best = scored[0]
  const second = scored[1]
  // The universal engine is the primary classifier. Legacy rules are a cautious fallback
  // only when there is one clearly separated winner; filename alone cannot produce High confidence.
  let type = universal.documentKind
  let category: DocumentCategory = universal.category as DocumentCategory
  let tags: string[] = []
  let confidence: DocumentProfile['confidence'] = universal.confidence
  if (type === 'Document' && best && best.score >= best.rule.threshold && (!second || best.score - second.score >= 2)) {
    type = best.rule.type
    category = best.rule.category
    tags = [...best.rule.tags]
    confidence = best.score >= best.rule.threshold + 4 && legacyText.length > 80 ? 'Medium' : 'Low'
  }
  const fields = extractFields(doc.text, type)
  const name = fields.find(field => /name/i.test(field.label))?.value
  const summary = type === 'Document'
    ? 'Document type is not clear yet. Review the original file or improve its text extraction.'
    : `${type}${name ? ` for ${name}` : ''}. ${fields.length ? `${fields.length} structured detail${fields.length === 1 ? '' : 's'} extracted.` : 'No confidently labelled details extracted yet.'}`
  return { type, confidence, category, tags: [...new Set([...tags, ...universal.entities.slice(0, 4).map(item => item.type.toLowerCase().replace(/\s+/g, '-'))])], fields, summary }
}

/** Presentation-only cleanup. The original OCR/PDF text is retained for evidence and reprocessing. */
export function formatExtractedText(text: string): string {
  if (!text.trim()) return 'No readable text was extracted from this document.'
  let value = text.replace(/\r/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
  value = value.replace(/[\t ]+/g, ' ')
  value = value.replace(/\\n/g, '\n')
  value = value.replace(/\s+(?=(?:Learner'?s?\s+licen[cs]e|Driving\s+licen[cs]e|Form\s+\d+|Father'?s\s+Name|Mother'?s\s+Name|Date\s+of\s+Birth|DOB|Address|Temporary\s+Address|Permanent\s+Address|LL\s+No\.?|DL\s+No\.?|DOI|Date\s+of\s+Issue|Valid\s+Until|University|Application\s+(?:No|Number)|Registration\s+(?:No|Number)|Roll\s+(?:No|Number)|Submitted\s+By|Subject|Course|Phone|Mobile|Email)\s*[:：=]?)/gi, '\n')
  value = value.replace(/\s+(?=(?:This\s+licen[cs]e\s+is\s+valid|The\s+holder\s+of\s+the\s+licen[cs]e|Issued\s+by|Government\s+of\s+India)\b)/gi, '\n\n')
  value = value.replace(/([.!?])\s+(?=[A-Z][a-z])/g, '$1\n')
  const lines = value.split('\n').map(compact)
  const output: string[] = []
  let previous = ''
  for (const line of lines) {
    if (!line) { if (output.length && output[output.length - 1] !== '') output.push(''); continue }
    if (/^\[Page\s+\d+\]$/i.test(line)) { if (output.length && output[output.length - 1] !== '') output.push(''); output.push(line.toUpperCase(), ''); previous = ''; continue }
    if (normalizeDocumentText(line) === normalizeDocumentText(previous)) continue
    output.push(line); previous = line
  }
  return output.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

export function getDocumentSearchText(doc: Pick<DocRecord, 'name' | 'text' | 'category' | 'tags'>): string {
  const profile = detectDocumentType(doc)
  const aliases: Record<string, string> = {
    "Learner's driving licence": 'learner licence learner license learners licence learners license driving licence driving license ll permit',
    'Driving licence': 'driving licence driving license driver licence driver license dl permit',
    'Marksheet': 'marksheet mark sheet grade sheet statement of marks results',
    'Resume': 'resume résumé cv curriculum vitae biodata',
    'College assignment': 'assignment coursework practical submission project',
    'Research paper': 'research paper journal article academic publication',
    'Admit card': 'admit card hall ticket examination call letter',
    'Aadhaar card': 'aadhaar aadhar uidai identity card',
  }
  return normalizeDocumentText([doc.name, doc.category, ...doc.tags, profile.type, aliases[profile.type] ?? '', doc.text].join(' '))
}
