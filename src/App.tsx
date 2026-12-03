import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import JSZip from 'jszip'
import {
  Archive, ArrowDownToLine, BookOpen, Check, ChevronRight, FileText,
  Folder, FolderOpen, HardDrive, Home, Menu, Moon, MoreHorizontal,
  Plus, Search, Settings, ShieldCheck, Sparkles, Sun, Tag, Trash2,
  Upload, WifiOff, X, BrainCircuit, FileUp, RefreshCw, AlertCircle, FolderPlus, Pencil, Share2,
} from 'lucide-react'
import { clearDocs, deleteDoc, getAllDocs, putDoc } from './db'
import { categorize, checksum, extractText, formatBytes, makeId } from './processing'
import type { DocRecord } from './types'
import { answerFromDocuments, type LocalAnswer, type AnswerSource } from './answerEngine'
import { detectDocumentType, formatExtractedText, getDocumentSearchText } from './documentIntelligence'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { App as CapacitorApp } from '@capacitor/app'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

type NativeFileOpenerPlugin = { openFile(options: { fileName: string; mimeType: string; base64Data: string }): Promise<{ opened: boolean }> }
type NativeBackupExporterPlugin = { saveBackup(options: { fileName: string; base64Data: string }): Promise<{ saved: boolean; location: string }> }
const NativeFileOpener = registerPlugin<NativeFileOpenerPlugin>('NativeFileOpener')
const NativeBackupExporter = registerPlugin<NativeBackupExporterPlugin>('NativeBackupExporter')

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error || new Error('Could not prepare this file for Android sharing.'))
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const comma = result.indexOf(',')
      if (comma < 0) reject(new Error('Could not encode the original file.'))
      else resolve(result.slice(comma + 1))
    }
    reader.readAsDataURL(blob)
  })
}

const defaultCategories: string[] = ['Education','Government & Exams','Research','Work & Business','Personal Documents','Finance','Technology','Uncategorized']
const categoryIcons: Record<string,string> = {
  'Education':'🎓','Government & Exams':'🏛️','Research':'🔬','Work & Business':'💼',
  'Personal Documents':'📁','Finance':'🧾','Technology':'💻','Uncategorized':'📄'
}
type Tab = 'home' | 'assistant' | 'settings'
type Theme = 'light' | 'dark'

export default function App() {
  const [docs,setDocs] = useState<DocRecord[]>([])
  const [query,setQuery] = useState('')
  const [activeCategory,setActiveCategory] = useState('All documents')
  const [categories,setCategories] = useState<string[]>(() => { try { const saved=JSON.parse(localStorage.getItem('documind-categories')||'null'); return Array.isArray(saved)&&saved.length ? Array.from(new Set([...defaultCategories,...saved.filter((x):x is string=>typeof x==='string'&&!!x.trim())])) : defaultCategories } catch { return defaultCategories } })
  const [newCategory,setNewCategory] = useState('')
  const [selected,setSelected] = useState<DocRecord|null>(null)
  const [viewerDoc,setViewerDoc] = useState<DocRecord|null>(null)
  const [busy,setBusy] = useState(false)
  const [status,setStatus] = useState('Your library is saved on this device.')
  const [tab,setTab] = useState<Tab>('home')
  const [toast,setToast] = useState('')
  const [importErrors,setImportErrors] = useState<string[]>([])
  const [askQuery,setAskQuery] = useState('')
  const [answerResult,setAnswerResult] = useState<LocalAnswer|null>(null)
  const [assistantSearched,setAssistantSearched] = useState(false)
  const [theme,setTheme] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem('documind-theme')
      if (saved === 'light' || saved === 'dark') return saved
    } catch { /* storage can be unavailable in private browsing */ }
    // DocuMind defaults to light mode for a clean, welcoming first-run experience.
    // A user's explicit choice is saved and takes priority on later visits.
    return 'light'
  })
  const fileRef = useRef<HTMLInputElement>(null)
  const backupRef = useRef<HTMLInputElement>(null)
  const lastHomeBackPress = useRef(0)

  const refresh = async () => setDocs((await getAllDocs()).sort((a,b)=>b.addedAt-a.addedAt))
  useEffect(()=>{ refresh().catch(()=>setToast('Could not open local storage. Try a recent version of Chrome.')) },[])
  useEffect(()=>{ try { localStorage.setItem('documind-categories',JSON.stringify(categories)) } catch { /* category edits remain available for this session */ } },[categories])
  useEffect(()=>{
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f7f8fb' : '#111827')
    try { localStorage.setItem('documind-theme',theme) } catch { /* theme still works for this session */ }
  },[theme])
  useEffect(()=>{ if(!toast) return; const t=setTimeout(()=>setToast(''),4200); return ()=>clearTimeout(t) },[toast])

  // Native Android system Back is emitted for both edge-swipe gestures and the
  // three-button navigation bar. Close the deepest open surface first.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let removeListener: (() => void) | undefined
    let cancelled = false
    CapacitorApp.addListener('backButton', () => {
      // Always close the deepest in-app surface before considering app exit.
      if (viewerDoc) { lastHomeBackPress.current = 0; setViewerDoc(null); return }
      if (selected) { lastHomeBackPress.current = 0; setSelected(null); return }
      if (tab !== 'home') { lastHomeBackPress.current = 0; setTab('home'); return }

      // At the Home root, require a deliberate second Back press within 2 seconds.
      // This works with both Android edge-swipe and three-button navigation.
      const now = Date.now()
      if (now - lastHomeBackPress.current < 2000) {
        lastHomeBackPress.current = 0
        void CapacitorApp.exitApp()
        return
      }
      lastHomeBackPress.current = now
      setToast('Press Back again to exit DocuMind')
    }).then(listener => {
      const remove = () => { void listener.remove() }
      if (cancelled) remove()
      else removeListener = remove
    }).catch(() => undefined)
    return () => { cancelled = true; removeListener?.() }
  }, [viewerDoc, selected, tab])

  const filtered = useMemo(()=>docs.filter(d=>{
    const matchCat = activeCategory==='All documents' || d.category===activeCategory
    const q=query.toLowerCase().trim()
    const normalizedQuery=q.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ')
     const matchQuery=!q || getDocumentSearchText(d).includes(normalizedQuery)
    return matchCat&&matchQuery
  }),[docs,activeCategory,query])
  const totalSize = docs.reduce((n,d)=>n+d.size,0)
  const countFor = (cat:string) => cat==='All documents'?docs.length:docs.filter(d=>d.category===cat).length

  async function importFiles(fileList: FileList|null) {
    if(!fileList?.length) return
    const files = Array.from(fileList)
    setBusy(true); setImportErrors([]); setStatus(`Adding ${files.length} ${files.length===1?'file':'files'}…`)
    let ok=0, duplicate=0
    const errors:string[]=[]
    const knownHashes = new Set(docs.map(d=>d.checksum).filter(Boolean))
    for (let index=0; index<files.length; index++) {
      const file=files[index]
      try {
        if(file.size===0) throw new Error('This file is empty.')
        const {text,pageCount}=await extractText(file, message=>setStatus(`${file.name}: ${message}`))
        const hash=await checksum(file)
        if(knownHashes.has(hash)) { duplicate++; continue }
        const {category,tags}=categorize(file.name,text)
        const record:DocRecord={id:makeId(),name:file.name,type:file.type||'application/octet-stream',size:file.size,category,tags,text,addedAt:Date.now()+index,modifiedAt:file.lastModified||Date.now(),pageCount,checksum:hash,blob:file}
        await putDoc(record); knownHashes.add(hash); ok++
        setStatus(`Added ${ok} of ${files.length}…`)
      } catch(error) {
        const reason = error instanceof Error ? error.message : 'Could not read this file.'
        errors.push(`${file.name}: ${reason}`)
      }
    }
    await refresh()
    setBusy(false)
    setStatus(`${ok} added${duplicate?`, ${duplicate} duplicate${duplicate===1?'':'s'} skipped`:''}${errors.length?`, ${errors.length} failed`:''}.`)
    setImportErrors(errors)
    if(ok) setToast(`${ok} ${ok===1?'document':'documents'} added to this phone.`)
    else if(duplicate && !errors.length) setToast('Those files are already in this library.')
    else if(errors.length) setToast('Import did not complete. See the details below.')
    if(fileRef.current) fileRef.current.value=''
  }

  async function reprocessAllDocuments() {
    if (busy || docs.length === 0) return
    if (!confirm(`Rebuild text and search indexes for all ${docs.length} documents? This keeps your original files and existing categories.`)) return
    setBusy(true)
    let updatedCount = 0
    const failures: string[] = []
    try {
      for (let index = 0; index < docs.length; index++) {
        const doc = docs[index]
        setStatus(`Reprocessing ${index + 1}/${docs.length}: ${doc.name}`)
        try {
          const file = new File([doc.blob], doc.name, { type: doc.type || 'application/octet-stream', lastModified: doc.modifiedAt })
          const result = await extractText(file, message => setStatus(`${doc.name}: ${message}`))
          const suggested = categorize(doc.name, result.text)
          const updated = {
            ...doc,
            text: result.text,
            pageCount: result.pageCount ?? doc.pageCount,
            category: doc.category === 'Uncategorized' ? suggested.category : doc.category,
            tags: [...new Set([...doc.tags, ...suggested.tags])].slice(0, 8),
          }
          await putDoc(updated)
          updatedCount++
        } catch (error) {
          failures.push(`${doc.name}: ${error instanceof Error ? error.message : 'Could not reprocess this document.'}`)
        }
      }
      await refresh()
      setStatus(`Reprocessed ${updatedCount}/${docs.length} documents${failures.length ? `; ${failures.length} failed` : ''}.`)
      setToast(failures.length ? `Updated ${updatedCount} documents. ${failures.length} need attention.` : `Successfully refreshed all ${updatedCount} documents.`)
      setImportErrors(failures)
    } finally {
      setBusy(false)
    }
  }

  async function reprocessDocument(doc: DocRecord) {
    if (busy) return
    setBusy(true)
    setStatus(`Rebuilding text for ${doc.name}…`)
    try {
      const file = new File([doc.blob], doc.name, { type: doc.type || 'application/octet-stream', lastModified: doc.modifiedAt })
      const result = await extractText(file, message => setStatus(`${doc.name}: ${message}`))
      const suggested = categorize(doc.name, result.text)
      const updated = { ...doc, text: result.text, pageCount: result.pageCount ?? doc.pageCount, category: doc.category === 'Uncategorized' ? suggested.category : doc.category, tags: [...new Set([...doc.tags, ...suggested.tags])].slice(0, 8) }
      await putDoc(updated)
      await refresh()
      setSelected(updated)
      if (viewerDoc?.id === doc.id) setViewerDoc(updated)
      setToast('Text extraction rebuilt. Ask AI and search will use the refreshed text.')
      setStatus(`Updated text for ${doc.name}.`)
    } catch (error) {
      setToast(error instanceof Error ? `Could not reprocess this document: ${error.message}` : 'Could not reprocess this document.')
    } finally {
      setBusy(false)
    }
  }

  function downloadBlob(blob:Blob, filename:string) {
    const url=URL.createObjectURL(blob)
    const a=document.createElement('a'); a.href=url; a.download=filename; a.rel='noopener'
    document.body.appendChild(a); a.click(); a.remove()
    // Keep the object URL alive briefly: immediate revocation can cancel downloads on mobile browsers.
    window.setTimeout(()=>URL.revokeObjectURL(url),1500)
  }
  async function exportOne(doc:DocRecord) { downloadBlob(doc.blob,doc.name); setToast('Original file is ready to save.') }
  async function openExternal(doc:DocRecord) {
    const mime = doc.type || (doc.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream')
    if (Capacitor.isNativePlatform()) {
      try {
        const base64Data = await blobToBase64(doc.blob)
        await NativeFileOpener.openFile({ fileName: doc.name, mimeType: mime, base64Data })
        setToast('Choose an installed app to open the original file.')
      } catch (error) {
        setToast(error instanceof Error ? `Android could not open this file: ${error.message}` : 'Android could not open this file. Try Save original.')
      }
      return
    }
    try {
      const file = new File([doc.blob], doc.name, { type: mime })
      if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: doc.name })
        setToast('Choose Google Drive, Acrobat or another available app from the share sheet.')
        return
      }
      downloadBlob(doc.blob, doc.name)
      setToast('This browser cannot open another app directly. The original was downloaded.')
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return
      downloadBlob(doc.blob, doc.name)
      setToast('The share sheet was unavailable. The original was downloaded.')
    }
  }
  async function exportBackup() {
    setBusy(true); setStatus('Preparing your backup…')
    try {
      const zip=new JSZip()
      const manifest={app:'DocuMind AI',formatVersion:2,createdAt:new Date().toISOString(),documentCount:docs.length,categories,documents:docs.map(({blob,...meta})=>meta)}
      zip.file('manifest.json',JSON.stringify(manifest,null,2))
      const folder=zip.folder('documents')!
      for(const d of docs) folder.file(`${d.id}__${d.name}`,d.blob)
      const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:3}})
      const fileName=`DocuMind_Backup_${new Date().toISOString().slice(0,10)}.zip`
      if (Capacitor.isNativePlatform()) {
        setStatus('Saving backup to your Downloads folder…')
        const base64Data=await blobToBase64(blob)
        const result=await NativeBackupExporter.saveBackup({fileName,base64Data})
        if (!result.saved) throw new Error('Android did not confirm that the backup was saved.')
        setToast(`Backup saved: ${result.location}`)
        setStatus(`Backup saved successfully to ${result.location}.`)
      } else {
        downloadBlob(blob,fileName)
        setToast('Backup download started. Check your browser Downloads.')
        setStatus('Backup download started.')
      }
    } catch(error) { setToast(error instanceof Error?error.message:'Backup could not be created.') }
    finally { setBusy(false) }
  }
  async function restoreBackup(file?:File) {
    if(!file) return
    setBusy(true); setStatus('Reading backup…')
    try {
      const zip=await JSZip.loadAsync(file); const manifestFile=zip.file('manifest.json')
      if(!manifestFile) throw new Error('This ZIP does not contain a DocuMind backup manifest.')
      const manifest=JSON.parse(await manifestFile.async('text'))
      if(manifest.app!=='DocuMind AI'||!Array.isArray(manifest.documents)) throw new Error('This is not a valid DocuMind backup.')
      let restored=0
      for(const meta of manifest.documents) {
        const entry=Object.values(zip.files).find(f=>!f.dir&&f.name.startsWith(`documents/${meta.id}__`))
        if(!entry) continue
        const blob=await entry.async('blob')
        await putDoc({...meta,blob}); restored++
      }
      if(Array.isArray(manifest.categories)) setCategories(current=>Array.from(new Set([...defaultCategories,...current,...manifest.categories.filter((x:string)=>typeof x==='string')])));
      await refresh(); setToast(`${restored} documents restored on this device.`); setStatus('Backup restored successfully.')
    } catch(error) { setToast(error instanceof Error?error.message:'Could not restore this backup.') }
    finally { setBusy(false); if(backupRef.current) backupRef.current.value='' }
  }
  async function removeDoc(doc:DocRecord) {
    if(!confirm(`Delete “${doc.name}” from this device?`)) return
    await deleteDoc(doc.id); setSelected(null); await refresh(); setToast('Document deleted from this device.')
  }
  async function updateCategory(doc:DocRecord,category:string) {
    await putDoc({...doc,category}); await refresh(); setSelected({...doc,category})
  }

  async function addCategory() {
    const name=newCategory.trim().replace(/\s+/g,' ')
    if(!name) return
    if(categories.some(c=>c.toLowerCase()===name.toLowerCase())) { setToast('That category already exists.'); return }
    setCategories(current=>[...current.filter(c=>c!=='Uncategorized'),name,'Uncategorized'])
    setNewCategory(''); setToast(`Category “${name}” added.`)
  }
  async function renameCategory(oldName:string) {
    if(oldName==='Uncategorized') { setToast('Uncategorized is a protected fallback category.'); return }
    const proposed=prompt('Enter the new category name:',oldName)
    if(proposed===null) return
    const name=proposed.trim().replace(/\s+/g,' ')
    if(!name) { setToast('Category name cannot be empty.'); return }
    if(categories.some(c=>c.toLowerCase()===name.toLowerCase()&&c!==oldName)) { setToast('A category with that name already exists.'); return }
    const affected=docs.filter(d=>d.category===oldName)
    for(const doc of affected) await putDoc({...doc,category:name})
    setCategories(current=>current.map(c=>c===oldName?name:c))
    if(activeCategory===oldName) setActiveCategory(name)
    if(selected?.category===oldName) setSelected({...selected,category:name})
    await refresh(); setToast(`Renamed “${oldName}” to “${name}”.`)
  }
  async function deleteCategory(name:string) {
    if(name==='Uncategorized') { setToast('Uncategorized is a protected fallback category.'); return }
    const affected=docs.filter(d=>d.category===name)
    const message=affected.length ? `Move ${affected.length} ${affected.length===1?'document':'documents'} to Uncategorized and delete “${name}”?` : `Delete the empty category “${name}”?`
    if(!confirm(message)) return
    for(const doc of affected) await putDoc({...doc,category:'Uncategorized'})
    setCategories(current=>current.filter(c=>c!==name))
    if(activeCategory===name) setActiveCategory('All documents')
    if(selected?.category===name) setSelected({...selected,category:'Uncategorized'})
    await refresh(); setToast(`Category “${name}” deleted.`)
  }

  function answerQuestion(event?: FormEvent) {
    event?.preventDefault()
    const question = askQuery.trim()
    if (!question) return
    setAnswerResult(answerFromDocuments(question, docs))
    setAssistantSearched(true)
  }
  function openAnswerSource(source: AnswerSource) {
    const doc = docs.find(item => item.id === source.documentId)
    if (doc) setSelected(doc)
  }

  const openPicker = () => { if(!busy) fileRef.current?.click() }
  const goHome = () => {
    setViewerDoc(null)
    setSelected(null)
    setTab('home')
    setActiveCategory('All documents')
    setQuery('')
    lastHomeBackPress.current = 0
  }
  const title = tab==='home' ? 'My library' : tab==='assistant' ? 'Ask AI' : 'Settings'
  const selectedProfile = selected ? detectDocumentType(selected) : null

  return <div className="app-shell" data-theme={theme}>
    <aside className="sidebar">
      <button className="brand" onClick={goHome} aria-label="DocuMind home"><span className="brand-mark"><FileText size={21}/></span><span><b>DocuMind</b><small>YOUR PRIVATE LIBRARY</small></span></button>
      <button className={`side-link ${tab==='home'?'active':''}`} onClick={()=>setTab('home')}><Home size={18}/> Home <span className="side-count">{docs.length}</span></button>
      <button className={`side-link ${tab==='assistant'?'active':''}`} onClick={()=>setTab('assistant')}><BrainCircuit size={18}/> Ask AI</button>
      <div className="side-caption">YOUR CATEGORIES</div>
      <button className={`side-link ${activeCategory==='All documents'?'active':''}`} onClick={()=>{setActiveCategory('All documents');setTab('home')}}><FolderOpen size={17}/> All documents <span className="side-count">{docs.length}</span></button>
      {categories.filter(c=>countFor(c)>0).map(c=><button key={c} className={`side-link category-side ${activeCategory===c?'active':''}`} onClick={()=>{setActiveCategory(c);setTab('home')}}><span>{categoryIcons[c]}</span>{c}<span className="side-count">{countFor(c)}</span></button>)}
      <div className="sidebar-foot"><div className="privacy-note"><ShieldCheck size={16}/><span><b>Saved on this device</b><small>No account needed</small></span></div><button className="side-link" onClick={()=>setTab('settings')}><Settings size={18}/> Settings</button></div>
    </aside>

    <main className="main-area">
      <header className="topbar">
        <button type="button" className="mobile-brand mobile-brand-home" onClick={goHome} aria-label="Return to DocuMind home"><span className="brand-mark"><FileText size={19}/></span><span><b>DocuMind</b><small>YOUR PRIVATE LIBRARY</small></span></button>
        <div className="desktop-page-title">{title}</div>
        <div className="top-actions"><span className="local-label"><i/> Works on this device</span><button className="theme-button" onClick={()=>setTheme(theme==='dark'?'light':'dark')} aria-label={`Switch to ${theme==='dark'?'light':'dark'} mode`} title={`Switch to ${theme==='dark'?'light':'dark'} mode`}>{theme==='dark'?<Sun size={18}/>:<Moon size={18}/>}<span>{theme==='dark'?'Light':'Dark'} mode</span></button></div>
      </header>

      {tab==='home'&&<>
        <section className="welcome-block">
          <div><p className="eyebrow">A LITTLE MORE ORGANIZED</p><h1>Your documents,<br/><em>all in one place.</em></h1><p className="welcome-copy">Add your files. DocuMind sorts them so you can find them later.</p></div>
          <button className="add-main-button" onClick={openPicker} disabled={busy}><span><Plus size={22}/></span><b>{busy?'Adding files…':'Add documents'}</b></button>
        </section>

        <section className="quick-stats" aria-label="Library overview">
          <div><span className="stat-icon"><FileText size={17}/></span><span className="stat-copy"><b>{docs.length}</b><small>Documents</small></span></div>
          <div><span className="stat-icon"><Folder size={17}/></span><span className="stat-copy"><b>{new Set(docs.map(d=>d.category)).size}</b><small>Categories</small></span></div>
          <div><span className="stat-icon"><HardDrive size={17}/></span><span className="stat-copy"><b>{formatBytes(totalSize)}</b><small>On this device</small></span></div>
        </section>

        <section className="library-section">
          <div className="section-title-row"><div><h2>{activeCategory==='All documents'?'Your documents':activeCategory}</h2><p>{filtered.length} {filtered.length===1?'file':'files'} · Sorted automatically</p></div><button className="text-button" onClick={()=>setActiveCategory('All documents')}>See all</button></div>
          <label className="search-field"><Search size={19}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Find a document by name, tag or text inside it…"/><kbd>/</kbd>{query&&<button onClick={()=>setQuery('')} aria-label="Clear search"><X size={16}/></button>}</label>
          <div className="category-scroller"><button className={activeCategory==='All documents'?'chosen':''} onClick={()=>setActiveCategory('All documents')}>All <span>{docs.length}</span></button>{categories.filter(c=>countFor(c)>0).map(c=><button key={c} className={activeCategory===c?'chosen':''} onClick={()=>setActiveCategory(c)}>{categoryIcons[c]} {c} <span>{countFor(c)}</span></button>)}</div>
          <div className="status-line"><span className={busy?'loading-dot':''}/>{status}</div>
          <p className="ocr-hint">Text PDFs, scanned PDFs, mixed PDFs and photos are analysed page by page. DOCX, PPTX, XLSX, CSV, HTML, RTF and text files are also indexed locally. English OCR language data is downloaded on first use and cached; after setup, OCR can work offline on this device.</p>
          {importErrors.length>0&&<div className="error-panel"><AlertCircle size={18}/><div><b>Some files couldn't be added</b>{importErrors.map((e,i)=><p key={i}>{e}</p>)}<small>Supported formats include PDF, DOCX, PPTX, XLSX, TXT, CSV, Markdown, HTML, RTF and common images. Scanned pages are processed with OCR.</small></div><button onClick={()=>setImportErrors([])} aria-label="Dismiss errors"><X size={16}/></button></div>}
          {filtered.length===0 ? <div className="empty-state"><div className="empty-icon"><FolderOpen size={29}/></div><h3>{docs.length===0?'Start with your first document':'Nothing found'}</h3><p>{docs.length===0?'Choose a PDF, Word, PowerPoint, Excel, text file or image. It will be processed and stored privately on this device.':'Try a different search or category.'}</p>{docs.length===0&&<button className="primary-button" onClick={openPicker}><FileUp size={18}/> Choose a file</button>}</div> : <div className="document-list">{filtered.map(doc=><button className="document-row" key={doc.id} onClick={()=>setSelected(doc)}><span className="file-badge"><FileText size={21}/><small>{doc.name.split('.').pop()?.slice(0,4).toUpperCase()}</small></span><span className="document-info"><b>{doc.name}</b><small>{doc.category} · {formatBytes(doc.size)}</small><span>{doc.text.replace(/\s+/g,' ').slice(0,88)||'No text preview available yet.'}</span></span><ChevronRight size={18} className="row-chevron"/></button>)}</div>}
        </section>
      </>}

      {tab==='assistant'&&<section className="assistant-page">
        <div className="assistant-heading"><span className="large-feature-icon"><Sparkles size={25}/></span><p className="eyebrow">100% LOCAL · OFFLINE · PRIVATE</p><h1>Ask your documents.</h1><p>Ask in plain language. DocuMind recognises common wording variations, finds matching details across your saved files, and shows exactly where the information came from.</p></div>
        <form className="ask-form" onSubmit={answerQuestion}>
          <label htmlFor="ask-documents">What would you like to know?</label>
          <textarea id="ask-documents" value={askQuery} onChange={e=>setAskQuery(e.target.value)} placeholder="e.g. What is my name? What is my application number?" rows={3}/>
          <button className="primary-button" type="submit" disabled={!askQuery.trim()||docs.length===0}><Sparkles size={17}/> Get answer</button>
          <div className="ask-suggestions"><span>Try:</span><button type="button" onClick={()=>setAskQuery('What is my name?')}>My name</button><button type="button" onClick={()=>setAskQuery('What is my application number?')}>Application number</button><button type="button" onClick={()=>setAskQuery('What is my date of birth?')}>Date of birth</button><button type="button" onClick={()=>setAskQuery('Who is this document about?')}>Document owner</button><button type="button" onClick={()=>setAskQuery('Which university is mentioned?')}>University</button></div>
        </form>
        <div className="assistant-note"><ShieldCheck size={17}/><span><b>Offline smart retrieval · Private on this device.</b><small>Understands common wording variations such as registration ID vs application number and licence vs license. No API calls, cloud uploads or internet connection. Every answer is tied to original document text and its page/line reference.</small></span></div>
        {docs.length===0&&<div className="empty-state assistant-empty"><div className="empty-icon"><FolderOpen size={27}/></div><h3>Your library is empty</h3><p>Add some documents first. Then you can ask questions across their contents.</p><button className="primary-button" onClick={openPicker}><FileUp size={17}/> Add documents</button></div>}
        {assistantSearched&&answerResult&&<div className="answer-section">
          <div className="section-title-row"><div><h2>Your answer</h2><p>Checked {answerResult.searchedDocuments} documents in your local library</p></div><button className="text-button" onClick={()=>{setAskQuery('');setAnswerResult(null);setAssistantSearched(false)}}>Clear</button></div>
          <article className={`answer-card answer-${answerResult.mode}`}>
            <div className="answer-card-heading"><span className="answer-spark"><Sparkles size={18}/></span><div><b>{answerResult.heading}</b><small>{answerResult.mode==='field'?'Extracted field with source evidence':answerResult.mode==='documents'?'Matched against document type and filename':answerResult.mode==='evidence'?'Relevant source passages':'No matching source found'}</small></div><span className={`confidence confidence-${answerResult.confidence.toLowerCase()}`}>{answerResult.confidence} confidence</span></div>
            <p className="answer-main">{answerResult.answer}</p>
            {answerResult.facts.length>0&&<div className="answer-facts">{answerResult.facts.map((fact,index)=>{const source=fact.sources[0];return <div className="answer-fact answer-fact-detailed" key={`${fact.label}-${fact.value}-${index}`}><div><span>{fact.label}</span><b>{fact.value}</b>{source&&<small>{source.page?`Page ${source.page} · `:''}{source.excerpt}</small>}</div><div className="answer-fact-actions"><span className="fact-confidence">{fact.confidence}</span>{source&&<button className="evidence-open-button" onClick={()=>openAnswerSource(source)}>Open <ChevronRight size={13}/></button>}</div></div>})}</div>}
            {answerResult.mode==='evidence'&&answerResult.sources.length>0&&<div className="answer-sources"><div className="answer-sources-title"><b>Sources</b><span>{answerResult.sources.length} reference{answerResult.sources.length===1?'':'s'}</span></div>{answerResult.sources.map((source,index)=><div className="answer-source" key={`${source.documentId}-${source.page}-${source.line}-${index}`}><div className="answer-source-top"><FileText size={16}/><b>{source.documentName}</b><button className="evidence-open-button" onClick={()=>openAnswerSource(source)}>Open file <ChevronRight size={14}/></button></div><div className="answer-source-location"><span>{source.category}</span><span>{source.page?`Page ${source.page}`:'Page unavailable'}</span><span>Line {source.line}</span></div><p>{source.excerpt}</p></div>)}</div>}
            {answerResult.mode!=='not-found'&&<p className="answer-disclaimer">Private, on-device retrieval. Answers are limited to information found in your files; this version does not use a generative language model.</p>}
            </article>
        </div>}
      </section>}
      {tab==='settings'&&<section className="settings-page"><p className="eyebrow">MAKE IT YOURS</p><h1>Settings</h1><p className="settings-intro">Simple controls for your app and your files.</p>
        <div className="category-manager settings-card">
          <div className="category-manager-heading"><span className="settings-icon"><FolderPlus size={19}/></span><div><b>Manage categories</b><p>Create your own folders, rename them or remove ones you no longer need.</p></div></div>
          <form className="category-create" onSubmit={e=>{e.preventDefault();void addCategory()}}><input value={newCategory} onChange={e=>setNewCategory(e.target.value)} placeholder="New category name" maxLength={40}/><button className="primary-button" type="submit" disabled={!newCategory.trim()}><Plus size={16}/> Add</button></form>
          <div className="category-manage-list">{categories.map(category=><div className="category-manage-row" key={category}><span><b>{categoryIcons[category]||'📁'} {category}</b><small>{countFor(category)} {countFor(category)===1?'document':'documents'}</small></span><div><button className="icon-action" onClick={()=>void renameCategory(category)} disabled={category==='Uncategorized'} aria-label={`Rename ${category}`} title="Rename"><Pencil size={15}/></button><button className="icon-action danger" onClick={()=>void deleteCategory(category)} disabled={category==='Uncategorized'} aria-label={`Delete ${category}`} title="Delete"><Trash2 size={15}/></button></div></div>)}</div>
          <p className="category-manager-footnote">Deleting a category moves its documents to Uncategorized. Your files are not deleted.</p>
        </div>
        <div className="settings-card"><div className="settings-row"><span className="settings-icon"><Sun size={19}/></span><div className="settings-copy"><b>Appearance</b><p>Choose the look that's comfortable for you.</p></div><div className="theme-switch"><button className={theme==='light'?'selected':''} onClick={()=>setTheme('light')}><Sun size={16}/> Light</button><button className={theme==='dark'?'selected':''} onClick={()=>setTheme('dark')}><Moon size={16}/> Dark</button></div></div>
        <div className="settings-row"><span className="settings-icon"><RefreshCw size={19}/></span><div className="settings-copy"><b>Refresh all document intelligence</b><p>Rebuild OCR text, extracted fields, categories for uncategorized files and search indexes using the latest engine. Original files are preserved.</p></div><button className="secondary-button" disabled={busy||docs.length===0} onClick={()=>void reprocessAllDocuments()}><RefreshCw size={16}/> Refresh all</button></div>
        <div className="settings-row"><span className="settings-icon"><Archive size={19}/></span><div className="settings-copy"><b>Back up your library</b><p>Save your documents and categories in one ZIP file.</p></div><button className="secondary-button" disabled={busy||docs.length===0} onClick={exportBackup}><ArrowDownToLine size={16}/> Export</button></div>
        <div className="settings-row"><span className="settings-icon"><Upload size={19}/></span><div className="settings-copy"><b>Restore a backup</b><p>Bring a DocuMind backup onto this device.</p></div><input ref={backupRef} type="file" accept=".zip,application/zip" hidden onChange={e=>restoreBackup(e.target.files?.[0])}/><button className="secondary-button" disabled={busy} onClick={()=>backupRef.current?.click()}><RefreshCw size={16}/> Restore</button></div>
        <div className="settings-row"><span className="settings-icon"><HardDrive size={19}/></span><div className="settings-copy"><b>Storage used</b><p>{docs.length} documents · {formatBytes(totalSize)} of original files.</p></div><span className="small-status">ON DEVICE</span></div>
        <div className="settings-row"><span className="settings-icon"><ChevronRight size={19}/></span><div className="settings-copy"><b>Android back navigation</b><p>Swipe inward from either screen edge or press the system Back button. DocuMind closes an open PDF or document panel first, then returns to Home. At Home, press Back twice within 2 seconds to exit. Gesture and three-button modes are both supported; choose your preferred mode in Android system settings.</p></div></div>
        <div className="settings-row"><span className="settings-icon"><ShieldCheck size={19}/></span><div className="settings-copy"><b>Private by default</b><p>No account and no automatic cloud upload. Your library belongs to this browser on this device.</p></div></div>
        <div className="settings-row danger-setting"><span className="settings-icon"><Trash2 size={19}/></span><div className="settings-copy"><b>Clear this library</b><p>Delete all documents stored in this browser.</p></div><button className="danger-button" disabled={busy||docs.length===0} onClick={async()=>{if(confirm('Delete every document saved in this browser? Export a backup first if needed.')){await clearDocs();await refresh();setToast('This device library has been cleared.')}}}>Clear</button></div></div>
        <p className="settings-footnote"><ShieldCheck size={16}/> Files are stored separately on each device and browser. Use Export and Restore to move your library between your laptop and phone.</p>
      </section>}

      <footer className="app-footer"><span>DOCUMIND AI · PRIVATE BY DESIGN</span><span><WifiOff size={14}/> Core library works offline after app files are cached.</span></footer>
    </main>

    <nav className="bottom-nav" aria-label="Main navigation"><button className={tab==='home'?'active':''} onClick={()=>setTab('home')}><Home size={20}/><span>Home</span></button><button className={tab==='assistant'?'active':''} onClick={()=>setTab('assistant')}><BrainCircuit size={20}/><span>Ask AI</span></button><button className="nav-add" onClick={openPicker} disabled={busy}><span><Plus size={24}/></span><small>Add</small></button><button className={tab==='settings'?'active':''} onClick={()=>setTab('settings')}><Settings size={20}/><span>Settings</span></button></nav>

    <input ref={fileRef} className="hidden-file-input" type="file" multiple accept=".pdf,.docx,.pptx,.xlsx,.txt,.md,.csv,.html,.htm,.rtf,.png,.jpg,.jpeg,.webp,.bmp,application/pdf,text/plain,text/csv,image/*" onChange={e=>importFiles(e.target.files)}/>

    {selected&&<div className="modal-backdrop" onClick={()=>setSelected(null)}><section className="document-modal" onClick={e=>e.stopPropagation()}><div className="sheet-handle"/><div className="modal-top"><span className="file-badge large"><FileText size={24}/></span><button className="close-button" onClick={()=>setSelected(null)} aria-label="Close details"><X size={20}/></button></div><h2>{selected.name}</h2><p className="modal-meta">{formatBytes(selected.size)}{selected.pageCount?` · ${selected.pageCount} pages`:''} · Added {new Date(selected.addedAt).toLocaleDateString()}</p><div className="document-open-actions"><button className="primary-button open-in-app-button" onClick={()=>setViewerDoc(selected)}><BookOpen size={18}/> Open in DocuMind</button><button className="secondary-button open-external-button" onClick={()=>openExternal(selected)}><Share2 size={17}/> Open with another app</button></div><label className="field-label">CATEGORY</label><select value={selected.category} onChange={e=>updateCategory(selected,e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select>{selectedProfile && selectedProfile.category !== 'Uncategorized' && selected.category !== selectedProfile.category && <button className="secondary-button reprocess-button" onClick={()=>void updateCategory(selected,selectedProfile.category)}>Use suggested category: {selectedProfile.category}</button>}<label className="field-label">SUGGESTED TAGS</label><div className="tag-list">{selected.tags.length?selected.tags.map(t=><span key={t}><Tag size={13}/>{t}</span>):<small>No tags yet</small>}</div><label className="field-label">DOCUMENT SUMMARY</label><div className="document-summary"><div className="document-summary-type"><b>{selectedProfile?.type ?? 'Document'}</b><span>{selectedProfile?.confidence ?? 'Low'} confidence</span></div><p>{selectedProfile?.summary ?? 'DocuMind has not confidently extracted labelled details from this file yet.'} The original document remains unchanged.</p>{selectedProfile?.fields.length ? <div className="document-summary-fields">{selectedProfile.fields.map(field=><div key={`${field.label}-${field.value}`}><span>{field.label}</span><b>{field.value}</b></div>)}</div> : null}</div><details className="extracted-details"><summary>View extracted text <span>{selected.text.length.toLocaleString()} characters</span></summary><div className="extracted-text">{formatExtractedText(selected.text)}</div></details><button className="secondary-button reprocess-button" disabled={busy} onClick={()=>void reprocessDocument(selected)}><RefreshCw size={15}/>{busy?'Processing…':'Reprocess text & search index'}</button><div className="modal-actions"><button className="secondary-button" onClick={()=>exportOne(selected)}><ArrowDownToLine size={17}/> Save original</button><button className="danger-button" onClick={()=>removeDoc(selected)}><Trash2 size={17}/> Delete</button></div></section></div>}
    {viewerDoc&&<DocumentPreview doc={viewerDoc} onClose={()=>setViewerDoc(null)} onDownload={()=>exportOne(viewerDoc)} onOpenExternal={()=>openExternal(viewerDoc)}/>}
    {toast&&<div className="toast">{toast.startsWith('Press Back again')?<AlertCircle size={17}/>:<Check size={17}/>}{toast}</div>}
  </div>
}


function DocumentPreview({doc,onClose,onDownload,onOpenExternal}:{doc:DocRecord;onClose:()=>void;onDownload:()=>void;onOpenExternal:()=>void}) {
  const [url,setUrl] = useState('')
  const extension=doc.name.split('.').pop()?.toLowerCase()||''
  const isPdf=doc.type==='application/pdf'||extension==='pdf'
  const isImage=doc.type.startsWith('image/')||['png','jpg','jpeg','webp','bmp','gif'].includes(extension)
  const isText=['txt','md','csv','json','xml'].includes(extension)||doc.type.startsWith('text/')
  useEffect(()=>{
    if(isPdf) { setUrl(''); return }
    const objectUrl=URL.createObjectURL(doc.blob)
    setUrl(objectUrl)
    return ()=>URL.revokeObjectURL(objectUrl)
  },[doc,isPdf])
  return <div className="document-viewer" role="dialog" aria-modal="true" aria-label={`Viewing ${doc.name}`}>
    <header className="document-viewer-toolbar"><button className="viewer-back" onClick={onClose}><X size={19}/><span>Close</span></button><div className="viewer-file-name"><FileText size={17}/><b>{doc.name}</b></div><div className="viewer-toolbar-actions"><button className="viewer-share" onClick={onOpenExternal}><Share2 size={17}/><span>Other app</span></button><button className="viewer-download" onClick={onDownload}><ArrowDownToLine size={17}/><span>Save original</span></button></div></header>
    <div className="document-viewer-content">
      {isPdf&&<PdfDocument doc={doc}/>}
      {!isPdf&&!url&&<div className="viewer-loading">Preparing document…</div>}
      {url&&isImage&&<div className="image-preview-wrap"><img src={url} alt={doc.name}/></div>}
      {url&&isText&&<pre className="text-preview">{formatExtractedText(doc.text)}</pre>}
      {url&&!isImage&&!isText&&<div className="unsupported-preview"><BookOpen size={36}/><h2>Readable preview</h2><p>This file type cannot be rendered in its original layout by the browser. DocuMind can still show the text it extracted from the document.</p><pre className="text-preview">{formatExtractedText(doc.text)}</pre><small>For Word documents, this is a text preview rather than the original page formatting.</small></div>}
    </div>
  </div>
}

function PdfDocument({doc}:{doc:DocRecord}) {
  const [pdf,setPdf]=useState<any>(null)
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [pageNumber,setPageNumber]=useState(1)
  const [zoom,setZoom]=useState(1)
  useEffect(()=>{
    let cancelled=false
    let task:any=null
    setLoading(true);setError('');setPdf(null);setPageNumber(1);setZoom(1)
    ;(async()=>{
      try {
        const bytes=new Uint8Array(await doc.blob.arrayBuffer())
        if(!bytes.length) throw new Error('The stored PDF is empty.')
        task=pdfjsLib.getDocument({data:bytes, isEvalSupported:false})
        const loaded=await task.promise
        if(cancelled){await loaded.destroy();return}
        setPdf(loaded)
      } catch(e) {
        if(!cancelled) setError(e instanceof Error?e.message:'This PDF could not be opened.')
      } finally { if(!cancelled) setLoading(false) }
    })()
    return ()=>{cancelled=true; if(task) task.destroy().catch(()=>{})}
  },[doc])
  return <div className="pdf-reader">
    <div className="pdf-reader-controls">
      <button disabled={!pdf||pageNumber<=1} onClick={()=>setPageNumber(p=>Math.max(1,p-1))}>Previous</button>
      <span>{pdf?`Page ${pageNumber} of ${pdf.numPages}`:'PDF document'}</span>
      <button disabled={!pdf||pageNumber>=pdf.numPages} onClick={()=>setPageNumber(p=>Math.min(pdf.numPages,p+1))}>Next</button>
      <span className="pdf-control-spacer"/>
      <button disabled={!pdf} aria-label="Zoom out" onClick={()=>setZoom(z=>Math.max(.65,Number((z-.15).toFixed(2))))}>−</button>
      <b>{Math.round(zoom*100)}%</b>
      <button disabled={!pdf} aria-label="Zoom in" onClick={()=>setZoom(z=>Math.min(2,Number((z+.15).toFixed(2))))}>+</button>
    </div>
    {loading&&<div className="pdf-reader-message">Loading PDF pages…</div>}
    {error&&<div className="pdf-reader-message pdf-reader-error"><AlertCircle size={22}/><b>Couldn't open this PDF</b><p>{error}</p><small>Try importing the original PDF again. The saved copy may be damaged or incomplete.</small></div>}
    {pdf&&!loading&&!error&&<PdfPage pdf={pdf} pageNumber={pageNumber} zoom={zoom}/>}
  </div>
}

function PdfPage({pdf,pageNumber,zoom}:{pdf:any;pageNumber:number;zoom:number}) {
  const canvasRef=useRef<HTMLCanvasElement|null>(null)
  const [error,setError]=useState('')
  useEffect(()=>{
    let cancelled=false
    let renderTask:any=null
    ;(async()=>{
      try {
        setError('')
        const page=await pdf.getPage(pageNumber)
        const canvas=canvasRef.current
        const context=canvas?.getContext('2d')
        if(!canvas||!context) throw new Error('The browser could not create a PDF canvas.')
        const base=page.getViewport({scale:1})
        const availableWidth=Math.max(260,Math.min(1100,(canvas.parentElement?.clientWidth||window.innerWidth)-28))
        const cssScale=Math.min(1.8,availableWidth/base.width)*zoom
        const pixelRatio=Math.min(window.devicePixelRatio||1,1.5)
        const viewport=page.getViewport({scale:cssScale*pixelRatio})
        canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height)
        canvas.style.width=`${base.width*cssScale}px`;canvas.style.height=`${base.height*cssScale}px`
        renderTask=page.render({canvasContext:context,viewport})
        await renderTask.promise
      } catch(e) { if(!cancelled) setError(e instanceof Error?e.message:'Unable to render this PDF page.') }
    })()
    return ()=>{cancelled=true;try{renderTask?.cancel()}catch{}}
  },[pdf,pageNumber,zoom])
  return <div className="pdf-page-wrap">{error?<div className="pdf-reader-message pdf-reader-error">{error}</div>:<canvas ref={canvasRef} className="pdf-page-canvas" aria-label={`PDF page ${pageNumber}`}/>}</div>
}
