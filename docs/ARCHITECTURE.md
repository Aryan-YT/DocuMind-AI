# DocuMind AI architecture (current snapshot)

```text
User
  |
  v
React + TypeScript interface
  |
  v
Application services
  |-- Import and file parsing
  |-- OCR processing (Tesseract.js)
  |-- Categorization and metadata
  |-- Search and retrieval-based Ask AI
  |-- Document preview (PDF.js)
  |
  v
Local persistence (IndexedDB in the web application environment)
  |
  v
User-facing results
  |-- Document library and categories
  |-- Matching documents / source passages
  |-- In-app document viewer
  |-- Backup export and restore

Capacitor packages the web application for Android and connects native Android capabilities.
```

## Data flow

1. A user imports a file from the device.
2. The application identifies the supported file type and extracts text where possible.
3. Scanned or image-based content is passed through OCR when supported.
4. Metadata and extracted content are stored locally and made available to search.
5. The retrieval-based Ask AI engine searches local extracted text and presents matches and available evidence.
6. The user can open the original document to verify a result.

The diagram describes the current implementation at a high level. It does not imply a remote database, cloud inference service or generative LLM.
