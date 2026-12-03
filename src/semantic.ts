/**
 * Deterministic offline vocabulary expansion. This is lexical intent matching,
 * not a neural embedding model or a generative LLM.
 */
const CONCEPT_GROUPS: string[][] = [
  ['name','full name','student name','applicant name','candidate name','who am i','whose document','person named','document holder','who is this document about','who does this belong to','who is mentioned'],
  ['application number','application no','application id','app id','form number','form no','registration number','registration id','registration no','reference number','tracking number'],
  ['roll number','roll no','seat number','seat no','enrollment number','enrolment number','student id','exam number'],
  ['date of birth','dob','birth date','birthday','born on','when was i born'],
  ['phone number','mobile number','contact number','telephone','phone','mobile','contact details'],
  ['email address','email','e-mail','mail id'],
  ['address','home address','residential address','permanent address','residence','where do i live','location'],
  ['percentage','percent','marks','score','cgpa','sgpa','grade','result','academic performance'],
  ['issue date','issued on','date of issue','valid until','expiry date','expiration date','validity','when does it expire'],
  ['amount','total fee','fees','salary','income','payment','paid','price','cost','how much did i pay'],
  ['college','university','institute','institution','school','educational institution'],
  ['course','degree','qualification','program','programme','subject','branch','specialization'],
  ['experience','employment','job','work history','company','employer'],
  ['licence','license','driving licence','driving license','learner licence','learner license','learners licence','learners license','dl','ll','driver permit','motor vehicle licence'],
  ['document type','what document is this','identify this document','document category','type of file'],
]

const normalize = (value: string) => value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9@.+/-]+/g, ' ').trim().replace(/\s+/g, ' ')
const phrasePresent = (text: string, phrase: string) => (` ${normalize(text)} `).includes(` ${normalize(phrase)} `)
const STOP = new Set(['what','when','where','which','who','how','does','did','are','was','were','is','the','and','for','with','from','that','this','you','your','my','me','tell','show','find','give','please','documents','document','files','file','mentioned','listed','written','stated','about','have','has','had','do','can','could','would','should','a','an','of','in','on','to','it','its'])

export type ExpandedQuery = { terms: string[]; concepts: string[]; normalized: string }

export function expandQuery(question: string): ExpandedQuery {
  const normalized = normalize(question)
  const concepts: string[] = []
  const expanded = new Set(normalized.split(' ').filter(token => token.length > 1))
  for (const group of CONCEPT_GROUPS) {
    const matched = group.some(phrase => phrasePresent(normalized, phrase))
    if (!matched) continue
    concepts.push(group[0])
    for (const phrase of group) for (const token of normalize(phrase).split(' ')) if (token.length > 1) expanded.add(token)
  }
  // UK/US spelling and common abbreviation normalization.
  if (/\blicen[cs]e?s?\b/.test(normalized) || /\b(dl|ll)\b/.test(normalized)) {
    concepts.push('licence')
    for (const token of ['licence','license','driving','learner','learners','dl','ll','permit']) expanded.add(token)
  }
  return { terms: [...expanded], concepts: [...new Set(concepts)], normalized }
}

export function conceptScore(question: string, text: string): number {
  const query = expandQuery(question)
  const target = normalize(text)
  if (!target) return 0
  const meaningful = query.terms.filter(term => term.length > 2 && !STOP.has(term))
  const matched = meaningful.filter(term => (` ${target} `).includes(` ${term} `))
  let score = meaningful.length ? (matched.length / meaningful.length) * 5 : 0
  score += Math.min(matched.length / Math.max(1, target.split(' ').length) * 2, 1.5)
  if (query.normalized.length > 3 && target.includes(query.normalized)) score += 3
  for (const concept of query.concepts) {
    const group = CONCEPT_GROUPS.find(items => items[0] === concept) ?? [concept]
    if (group.some(phrase => phrasePresent(target, phrase))) score += 3.5
  }
  return score
}

export function findFieldConcept(question: string): string | undefined {
  return expandQuery(question).concepts[0]
}
