import type { DocRecord } from './types'

export type EvidenceMatch = {
  page?: number
  line: number
  text: string
  matchedText: string
  exactPhrase: boolean
}
export type EvidenceResult = {
  documentId: string
  documentName: string
  category: string
  matches: EvidenceMatch[]
  score: number
}

const STOP_WORDS = new Set(['the','and','for','with','from','that','this','what','when','where','which','who','how','does','did','are','was','were','is','in','on','at','to','of','a','an','as','by','or','be','it','its','about','into','than','then','their','there','these','those','can','could','would','should','tell','show','find','give','explain','please','document','documents','file','files','search','look','up'])
const termsOf = (query:string) => [...new Set(query.toLowerCase().match(/[a-z0-9][a-z0-9'-]*/g) ?? [])].filter(t=>t.length>1&&!STOP_WORDS.has(t))
const normalize = (s:string) => s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ')

function pagesOf(text:string):Array<{page?:number;text:string}> {
  const marker=/\[Page\s+(\d+)\]/ig
  const matches=[...text.matchAll(marker)]
  if(!matches.length) return [{text}]
  return matches.map((m,i)=>({page:Number(m[1]),text:text.slice((m.index??0)+m[0].length,matches[i+1]?.index??text.length)}))
}

/** Exact, line-oriented offline search. It returns source locations, not generated answers. */
export function findEvidence(query:string,documents:DocRecord[],limit=12):EvidenceResult[] {
  const terms=termsOf(query)
  if(!terms.length) return []
  const phrase=normalize(query)
  const results:EvidenceResult[]=[]
  for(const doc of documents){
    if(!doc.text||doc.text.startsWith('[Image imported.')) continue
    const matches:EvidenceMatch[]=[]
    for(const pageBlock of pagesOf(doc.text)){
      const lines=pageBlock.text.split(/\r?\n/)
      lines.forEach((raw,index)=>{
        const line=raw.replace(/\s+/g,' ').trim()
        if(!line) return
        const normalized=normalize(line)
        const found=terms.filter(term=>new RegExp(`(^| )${term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}($| )`,'i').test(normalized))
        // Multi-word queries must have every meaningful term on the same source line.
        if(found.length!==terms.length) return
        const exactPhrase=normalized.includes(phrase)
        const term=terms.join(' ')
        const at=line.toLowerCase().indexOf(term)
        const excerpt=line.length>260?`${line.slice(Math.max(0,(at<0?0:at)-105),Math.max(0,(at<0?0:at)-105)+230).trim()}…`:line
        matches.push({page:pageBlock.page,line:index+1,text:excerpt,matchedText:line,exactPhrase})
      })
    }
    if(matches.length){
      matches.sort((a,b)=>Number(b.exactPhrase)-Number(a.exactPhrase))
      results.push({documentId:doc.id,documentName:doc.name,category:doc.category,matches:matches.slice(0,4),score:(matches[0].exactPhrase?100:80)+Math.min(matches.length,10)})
    }
  }
  return results.sort((a,b)=>b.score-a.score||a.documentName.localeCompare(b.documentName)).slice(0,limit)
}
