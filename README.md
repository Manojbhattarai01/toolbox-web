# Toolbox — web version (10-in-1 private utility app)

A phone-first web app (installable PWA) with all 10 tools from the PRD. Every file is processed in the browser — nothing is uploaded.

## Run it

ES modules and the camera need a web server (not `file://`):

```bash
cd toolbox-web
python3 -m http.server 8080      # or: npx serve .
```

Open http://localhost:8080. To use the **live camera on a phone**, the site must be on **HTTPS** — deploy it (below) or use a tunnel.

## Deploy (free, static)

No build step. Upload the folder as-is to any static host:
- **Netlify**: drag the folder onto app.netlify.com/drop
- **Vercel**: `npx vercel` inside the folder
- **GitHub Pages**: push the folder and enable Pages
- **Cloudflare Pages**: connect the repo, output folder `/`

After the first visit the app works offline. On a phone, use “Add to Home Screen” to install it.

## Structure

```
index.html                 home screen shell (fast first paint)
css/app.css                Material 3-style theme, light + dark
js/app.js                  home grid, search, quick access, routing, recent files, settings/Pro
js/lib.js                  shared helpers: files, downloads, IndexedDB, camera, UI pieces, PDF helpers
js/image-worker.js         heavy pixel work off the UI thread (edge detection, warp, filters, flood fill)
js/tools.js                tool registry (names, colours, search keywords, categories)
js/tools/*.js              one module per tool, loaded on demand
sw.js                      offline cache (app shell + libraries + models)
manifest.webmanifest       install metadata, shortcuts
```

## Tools and engines

| # | Tool | How it works |
|---|------|--------------|
| 1 | Document Scanner | Live camera with edge detection + auto-capture, or import. 4-corner crop with magnifier, perspective correction, filters (Original / Magic color / Grayscale / B&W), multi-page, reorder, PDF (A4/Letter/fit) or JPG/ZIP |
| 2 | Background Remover | AI cut-out via `@imgly/background-removal` (model ~40 MB, downloaded once). Quick mode for plain backgrounds. Erase/restore brush, backdrop colour, PNG/JPG |
| 3 | Image to Text | Tesseract.js OCR, 16 languages, two at once. Copy all, edit, save .txt |
| 4 | PDF Merge & Split | pdf-lib + pdf.js. Merge PDFs + images with drag order; select by tap or range (`1-3, 5`), extract, remove, reorder, split every page (ZIP) |
| 5 | Compressor | Light / Balanced / Strong or a target size in KB, before → after sizes. PDFs: lossless re-save or page re-render |
| 6 | Format Converter | HEIC/JPG/PNG/WebP/GIF/BMP → JPG/PNG/WebP, or bundle into PDF. Resize option. Orientation kept, EXIF removed |
| 7 | E-Signature | Draw (speed/pressure-sensitive), type, or reuse a saved signature; date/text/initials; drag + resize on any page; rotated pages handled |
| 8 | Watermark & Blur | Text or logo watermark (opacity, size, angle, 9 positions, drag, tile). Brush or box blur / pixelate with undo |
| 9 | QR & Barcode | Live scan (BarcodeDetector where available, jsQR fallback), scan from image, Wi-Fi/link/contact actions, history. Create: link, text, Wi-Fi, contact, email, phone; error correction L–H; colours; PNG |
| 10 | Voice to Note | Web Speech API with live text, pause/resume, notes saved on device, optional audio clip. Uses on-device recognition where the browser supports it (download button appears) |

Libraries load from jsDelivr on first use and are cached by the service worker. Settings → “Download all tools for offline” fetches them up front.

## Free vs Pro

Free: all 10 tools, single files. Pro (toggle in Settings, preview — not wired to billing): batch compression/conversion, more saved signatures.

## Honest limits of the web version

- **Voice to Note** is fully offline only where the browser has on-device speech (recent Chrome on desktop/Android). Otherwise Chrome uses its online speech service; Firefox has no speech recognition (audio + typing still work).
- **Barcodes (1D)** need BarcodeDetector (Chrome/Edge/Android, Safari 17+). QR works everywhere.
- **Compressed PDFs** in page re-render mode lose selectable text — tick “keep text selectable” to avoid that.
- iOS Safari saves files through the share sheet / Files app.

## Path to the Flutter app

The module split mirrors the planned Flutter screens. Native equivalents:
scanner → `google_mlkit_document_scanner` / VisionKit, background → ML Kit Subject Segmentation, OCR → ML Kit Text Recognition,
PDF → `pdf` + `syncfusion_flutter_pdf`, QR → `mobile_scanner`, voice → `speech_to_text` (on-device), heavy work → `Isolate.run`.
