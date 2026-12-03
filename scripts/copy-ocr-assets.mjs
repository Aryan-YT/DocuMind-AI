import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { existsSync, mkdirSync, readdirSync, copyFileSync, statSync } from 'node:fs'

const require = createRequire(import.meta.url)
function packageRoot(entry, packageName) {
  let current = dirname(entry)
  while (current !== dirname(current)) {
    const manifest = join(current, 'package.json')
    if (existsSync(manifest)) {
      try { if (JSON.parse(require('node:fs').readFileSync(manifest, 'utf8')).name === packageName) return current } catch { /* keep walking */ }
    }
    current = dirname(current)
  }
  throw new Error(`Could not locate ${packageName}. Run npm install first.`)
}
function copyFiles(source, destination) {
  mkdirSync(destination, { recursive: true })
  for (const name of readdirSync(source)) {
    const from = join(source, name), to = join(destination, name)
    if (statSync(from).isDirectory()) copyFiles(from, to)
    else copyFileSync(from, to)
  }
}

const tesseractRoot = packageRoot(require.resolve('tesseract.js'), 'tesseract.js')
const coreRoot = packageRoot(require.resolve('tesseract.js-core'), 'tesseract.js-core')
const destination = resolve('public/tesseract')
mkdirSync(destination, { recursive: true })
copyFileSync(join(tesseractRoot, 'dist', 'worker.min.js'), join(destination, 'worker.min.js'))
copyFiles(coreRoot, destination)
const languageSource = join(destination, 'lang-data')
if (!existsSync(join(languageSource, 'eng.traineddata.gz'))) {
  throw new Error('Bundled English OCR language data is missing from public/tesseract/lang-data/eng.traineddata.gz.')
}
console.log('Prepared local Tesseract worker, WASM assets and bundled English language data.')
