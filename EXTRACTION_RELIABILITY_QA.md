# Milestone 11.2 — Extraction reliability update

## Changes

- Bundled the compressed English Tesseract traineddata so first-use OCR does not fetch a language model from the internet.
- Added the OCR worker, WASM cores and language pack to the PWA offline precache.
- Added content-bound cropping to remove large blank PDF margins before OCR.
- Added sparse-text and uniform-block OCR passes, followed by three overlapping full-width region passes when identity or marksheet fields are missing.
- Added Aadhaar Verhoeff checksum validation and PAN structural validation before returning identity numbers.
- Added name extraction fallbacks for Aadhaar holder blocks, PAN name labels and unlabelled resume headers.
- Prevented zero/contradictory percentage OCR values from being presented as a valid marksheet score.
- Added marksheet total-pair parsing so clearly labelled obtained/maximum marks can be shown alongside a verified percentage.

## Supplied-sample regression smoke checks

The four supplied samples were inspected without copying personal identifiers into this report. Local OCR/parser smoke checks passed for:

- Aadhaar: targeted number-region OCR and checksum validation
- PAN: targeted number-region OCR and PAN structure recognition
- Marksheet: percentage label/value recognition
- Resume: native PDF text extraction and candidate-name presence

## Verification boundary

These are OCR/parser smoke checks against the supplied sample pages, not a full Android runtime test. Dependency installation timed out in this environment, so `npm run build`, Capacitor sync and APK generation were not executed here. Run the project build on the development machine before installing the APK. The sample PDFs are intentionally not included in this source archive because they contain personal information.

## Build on Windows

1. Extract this ZIP into a new folder.
2. Run `npm ci`.
3. Run `npm run build`.
4. Run `npx cap sync android`.
5. Open the `android` folder in Android Studio and build the debug APK.

Existing IndexedDB documents remain on the device. Use **Settings → Refresh all document intelligence** after installing the update to reprocess previously imported files with the improved OCR and extraction pipeline. Export a backup first as a precaution.
