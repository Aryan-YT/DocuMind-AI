# DocuMind AI

**An Offline-First Intelligent Document Management and Retrieval System**

DocuMind AI is an Android-first document library for importing, organizing, searching, viewing and retrieving information from personal documents. The project is designed to keep document processing and storage on the user's device, without a mandatory account or central cloud document database.

> **Current implementation status:** The source in this repository represents the working pre-generative-AI application (Milestone 11.2). It includes document import, local storage, text extraction/OCR, categorization, search, retrieval-based Ask AI, document viewing and backup/restore. A fully generative on-device language model is planned and is **not included in this version**.

## Project information

| Item | Details |
|---|---|
| Project | DocuMind AI |
| Programme | Master of Computer Applications (MCA) |
| Semester | I |
| Batch | 2026–2028 |
| Academic year | 2026–2027 |
| Development started | Around mid-November 2026 |
| Guide | Prof. Sunita Pachpute |
| Technical domain | Artificial Intelligence — document processing, OCR and information retrieval |
| Application domain | Education and personal productivity |

## Project team

| Name | Roll number | Responsibility |
|---|---:|---|
| Aryan Gamre | 60 | Lead developer; overall application design, coding, integration and implementation |
| Rohan Gadikopula | 58 | Testing, project support and validation assistance |
| Sudhanshu Funde | 57 | Project documentation, presentation support and coordination |

## Current features

- Import supported documents into a personal library.
- Extract text from supported digital documents.
- Perform OCR on scanned pages and images using Tesseract.js.
- Organize documents with categories and suggested tags.
- Search filenames, metadata and available extracted text.
- Ask questions against locally stored document text using the current retrieval-based Ask AI engine.
- Show matching source documents and available page/text evidence for verification.
- Preview PDF documents in the application with PDF.js.
- Export a library backup and restore a previously created backup.
- Use a mobile-first interface with Android packaging through Capacitor.

Supported formats and the depth of extraction depend on the parser and the source file. OCR quality can vary with scan quality, orientation, contrast, language and page layout.

## Technology stack

| Technology | Use |
|---|---|
| React | User interface |
| TypeScript | Application logic and type safety |
| Vite | Development server and production build |
| IndexedDB | Local browser-side document persistence |
| Capacitor | Android application packaging and native integration |
| Tesseract.js | Optical character recognition |
| PDF.js | PDF processing and rendering |

## Architecture overview

1. **Import:** The user selects a document from the device.
2. **Processing:** The app identifies the file type and extracts text; OCR is used for scanned/image-based content where supported.
3. **Organization:** The app stores document data and metadata locally and makes category information available for browsing.
4. **Retrieval:** Search and the current Ask AI engine look for relevant text in the local library.
5. **Verification:** Results identify matching documents and available source evidence so the user can open the original document.
6. **Portability:** User-controlled backup and restore support moving a library between devices.

The current browser-side persistence uses IndexedDB. This is a local database, not a hosted/cloud database. Local libraries are separate on each device/browser origin unless transferred by backup and restore.

## Run locally on Windows

Requirements: a current Node.js LTS release, npm and (for Android builds) Android Studio with the Android SDK installed.

```bash
npm ci
npm run dev -- --host 0.0.0.0
```

Open the local URL printed by Vite. To create a production web build:

```bash
npm run build
```

## Build the Android project

From the project root:

```bash
npm ci
npm run build
npx cap sync android
npx cap open android
```

Then wait for Gradle Sync in Android Studio and build the debug APK from the Android project. Build output and APK size depend on the installed Android toolchain and build configuration. This repository does not include a prebuilt APK.

## Privacy and security notes

- The application does not require a user login for its local-library features.
- The current design does not depend on a central cloud document database.
- Local storage is device/browser-specific; it is not cross-device synchronization.
- Export backups can contain the user's original documents and must be stored and shared carefully.
- **Local-first does not automatically mean app-level encryption.** The current IndexedDB implementation does not add a separate encryption layer for stored documents. Users should secure their device, protect exported backups and avoid importing or sharing sensitive sample documents in public repositories.
- Never commit real identity documents, personal PDFs, backups, local databases, signing keys, passwords, API tokens or other private information.

## Ask AI: current capability vs. planned work

The current Ask AI feature is **retrieval-based**. It searches extracted local document text and returns matching documents or source passages. It is not yet a full generative language model.

Planned enhancements include:

- A compact on-device language model for offline natural-language question answering.
- Improved document-layout analysis and structured field extraction.
- More robust automatic classification across document layouts.
- Local semantic search using on-device embeddings.
- Stronger evidence validation and clearer answer presentation.

These planned features must not be described as completed until they are implemented and tested on the Android application.

## Testing notes

The project has been exercised on an Android device during development. Reported working areas include document import, PDF viewing, categories, search, Ask AI retrieval and backup/restore. OCR and field extraction can still fail on particular layouts and should be validated against additional sanitized test documents. No universal OCR accuracy percentage or performance benchmark is claimed in this repository.

For a bug report, include the device model, Android version, steps to reproduce, expected result and actual result. Remove names, phone numbers, ID numbers and document contents from screenshots or logs before sharing them.

## Repository contents

- `src/` — React/TypeScript application source.
- `android/` — Capacitor Android project.
- `android-native/` — custom Android bridge source and integration notes.
- `public/tesseract/` — bundled OCR worker and local OCR runtime assets.
- `scripts/` — project build helper scripts.

## Academic use

Developed as an MCA Semester I capstone project for academic year 2026–2027, batch 2026–2028.
