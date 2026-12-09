# xrdspace portal

A web portal for **xrdspace** crystallography — checkCIF/PLATON validation,
space-group determination and merging statistics — where **all heavy
computation runs client-side in the browser**. The Express server is a thin
static file server: it never sees your data files.

```
┌────────────────────────────┐        ┌─────────────────────────────┐
│  browser (the compute)     │        │  Express server (static)    │
│                            │  HTTP  │                             │
│  Web Workers import the    │ ◄────► │  /            portal UI     │
│  engine ES modules from    │        │  /engine/      xrdspace src │
│  /engine/… and process     │        │  /samples/     sample data   │
│  your files in-memory      │        │  /api/health   status JSON   │
│  (File API — no uploads)   │        │                             │
└────────────────────────────┘        └─────────────────────────────┘
```

## Tools

| Tool | What it does |
|------|--------------|
| **checkCIF validation** | Validates CIF files against the 545-test checkCIF/PLATON suite; IUCr-style reports (summary page, A/B/C/G ALERTS, click-to-expand explanations) as text and self-contained HTML, downloadable |
| **Space-group determination** | From HKL/MTZ data: metric crystal system, Laue class (R(sym)), systematic absences, centering, centricity and ranked candidates over all 530 space groups |
| **Merging statistics** | Rmerge / Rmeas / Rpim, completeness, redundancy, resolution limits under the determined Laue class |

## Running

```sh
cd portal
npm install        # installs express + links xrdspace (file:..)
npm start          # → http://localhost:3000/
node server.js 9000   # custom port
```

In development, `"xrdspace": "file:.."` links the local checkout, so engine
changes are picked up immediately (the server sends `Cache-Control: no-cache`).

## Independence from the xrdspace checkout

The portal is a **separate package** with its own `package.json`. It resolves
the *installed* `xrdspace` package at runtime and serves that package's
`src/` as `/engine/` — it does not depend on the repository layout.

- **xrdspace alone**: `npm install xrdspace` gives the CLI/library; the portal
  is not part of that package (the `files` field in xrdspace's package.json
  ships only `src/`, `README.md`, `LICENSE`).
- **Portal release**: for publishing, change the dependency from
  `"xrdspace": "file:.."` to a registry version, e.g. `"xrdspace": "^1.1.0"`,
  then `npm install && npm publish`.

## Sample data

`portal/samples/` ships with the portal (no external fetches needed):

- `taurine_unmerged.hkl` — synthetic taurine XDS scan (802 kB)
- `sample.cif` — small synthetic CIF for the validation demo

## Architecture notes

- **No build step.** The portal UI is plain ES modules; the engine modules are
  served as-is and imported directly by the workers.
- **Web Workers** (`js/workers/*.worker.js`, module workers) keep the UI
  responsive on multi-megabyte files; they import `/engine/checkcif/index.js`
  and `/engine/index.js` (`analyzeParsed`).
- **Privacy by construction:** files are read with the File API and processed
  in the worker; there is no upload endpoint on the server.
