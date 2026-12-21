# PDF Form Filler

A lightweight, browser-based PDF editor for filling in forms. Add text, tick
checkboxes and sign documents — then download the filled-in PDF. There is no
build step and no server: everything runs locally in your browser tab.

## Run with Docker (recommended)

The project ships with a `Dockerfile` and `docker-compose.yml` that serve the
static files through nginx. No build step is needed — the image just copies
`index.html`, `app.js` and `styles.css` into nginx and adds compression,
basic security headers and a health endpoint.

### Using Docker Compose

Copy `docker-compose.yml` to any folder (no source checkout needed) and run:

```sh
docker compose up -d
```

The compose file pulls the published image
`ghcr.io/sodoffbaldrick/pdfeditor:latest`. Then open
<http://localhost:9094> in your browser.

- Publish on a different port by setting `PDF_EDITOR_PORT` (for example
  `PDF_EDITOR_PORT=3000 docker compose up -d`, or a `.env` file containing
  `PDF_EDITOR_PORT=3000`).
- View logs: `docker compose logs -f pdf-editor`.
- Stop and remove: `docker compose down`.
- Update to the latest image: `docker compose pull && docker compose up -d`.

### Building the image locally

If you are working from a source checkout and want to build the image yourself
instead of pulling it:

```sh
docker build -t pdf-editor .
docker run -d --name pdf-editor -p 9094:80 --restart unless-stopped pdf-editor
```

The container listens on port 80 internally; map it to whatever host port you
prefer. All PDF processing happens in the browser, so there are no volumes or
database to manage.

> **Note:** Docker is optional. The container serves the same static site you
> get from `python -m http.server`, and the browser still fetches PDF.js,
> pdf-lib and the signature handwriting font from public CDNs, so clients need
> outbound internet access (or you can self-host those assets and update the
> import map in `index.html`).

## How to run without Docker

Any static file server works. For example, from this folder:

```sh
python -m http.server 8000
```

Then open <http://localhost:8000> in your browser. (Opening `index.html`
directly from disk also works in most browsers, but serving it locally is the
reliable option — ES modules and the PDF.js web worker need http.)

You can also just open the page and click **"Try with a sample form"** to get a
ready-made two-page application form to practise on — no file needed.

## What it does

- **Open** a PDF by file picker or by dragging & dropping it onto the page.
  The same picker and drag-&-drop also accept a saved project
  (`.pdfedit.json`, see below) to carry on editing where you left off.
- **View** pages rendered with PDF.js, stacked in a scroll area, with zoom
  (`−`, `+`, percentage, and Fit-width) and a page indicator. Pages render
  lazily as you scroll, so large files stay responsive.
- **Tools** (left palette):
  - **Move** — drag items around; drag corner handles to resize.
  - **Text** — drag on the page to draw a text box the size you want, then
    type (or just click for a standard box). Double-click to edit again. The
    small panel on the right offers font (sans / serif / mono), size,
    bold / italic, alignment and colour for the selected box.
  - **Tick box** — click the page to place a tick; click it to tick/untick.
    Only the tick itself is added — no box is drawn around it, since the
    form already has its own printed boxes.
  - **Entries** (top bar) — a list of everything you've added, sorted by
    page. Fix text typos there, toggle ticks, or jump back to any item on
    the page with "Show on page".
  - **Sign** — click the page, then either draw your signature or type your
    name to have it set in a handwriting font. Typed signatures are turned
    into an image so what you see is exactly what gets exported.
- **Keyboard** — `Del` removes the selected item, `Esc` deselects (and closes
  the signature dialog), `Ctrl/Cmd+D` duplicates. Duplicate and Delete buttons
  are also in the side panel. **Clear all** (left palette) removes everything
  you've added, after confirmation.
- **Download filled PDF** — exports a new PDF with your entries baked in:
  text is wrapped to its box using standard PDF fonts, ticked boxes get a
  ✓ drawn over the form's printed box (no square is added), and signatures
  are embedded as images.
  The file is named `<original>_filled.pdf`, with page sizes preserved.
  This is the *finished* copy for sending or printing — its text is baked
  into the page and can't be edited afterwards.

## Saving your work-in-progress (the difference matters)

Closing the tool after downloading a filled PDF means starting again from
scratch on the original — the baked-in text can't be corrected. To pause
mid-edit instead, use **Save project** (top bar):

- **Save project** downloads `<original>.pdfedit.json` — one file containing
  your original PDF plus every entry (text, ticks, signature) in editable
  form. Reopen it later with **Open PDF / project** (or drag & drop it onto
  the page) and everything comes back exactly as you left it: keep typing,
  move things, fix that typo. Saving a restored project again keeps the
  same name — no accumulating suffixes.
- **Download filled PDF** is the opposite: a finished copy with everything
  flattened in, ready to send or print.

Rule of thumb: *Save project* when you're not finished; *Download filled
PDF* when you are. A damaged or wrong-format project file is rejected with
a friendly message and leaves whatever you currently have open untouched.

## Privacy

Your files are **never uploaded anywhere**. PDF.js renders the document on a
canvas and pdf-lib builds the download — entirely on your device. The only
network requests are the libraries/fonts loaded from public CDNs
(jsDelivr for PDF.js and pdf-lib, Google Fonts for the signature handwriting).

## Layout

| File | Purpose |
| --- | --- |
| `index.html` | The tool UI: top bar, tool palette, viewer, properties panel, signature dialog |
| `styles.css` | All styling (no framework) |
| `app.js` | ES module with all logic: rendering, annotations, signature pad, sample form, export |
| `Dockerfile` | Builds a minimal nginx image serving the static site |
| `docker-compose.yml` | One-command deployment (`docker compose up -d`) with health check and restart policy |
| `nginx.conf` | nginx site config: gzip, security headers, cache rules and `/healthz` endpoint |
| `.dockerignore` | Keeps dev/editor files out of the Docker build context |
| `.github/workflows/docker-publish.yml` | Builds and publishes `ghcr.io/sodoffbaldrick/pdfeditor:latest` on every push to `main` |
| `README.md` | This file |

Libraries are loaded from CDNs pinned to specific versions
(PDF.js 4.2.67, pdf-lib 1.17.1), so there's nothing to install.

## Limitations (by design — kept simple)

- Page **rotation is assumed to be 0°** on export. Rotated pages will show
  correctly on screen but exported items may be misplaced. Most form PDFs are
  unrotated.
- Export uses the 14 standard PDF fonts (Helvetica, Times, Courier), so text
  styles map to those families rather than embedding custom fonts.
- Form fields already built into a PDF (AcroForm widgets) are shown as part of
  the page image but aren't edited directly — overlay your own text, tick
  boxes and signature instead, which works on any PDF, scanned or not.
- No undo history, layers, or freehand drawing on the page — just the basics
  for filling in forms.
- Project files (`.pdfedit.json`) embed the whole PDF in base64, so they are
  roughly a third larger than the PDF itself — fine for typical form PDFs,
  worth knowing before emailing one attached to a very large document.
  There is no autosave: if you close the tab without saving a project or
  downloading, the in-progress edits go with it.
