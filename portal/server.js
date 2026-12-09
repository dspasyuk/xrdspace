#!/usr/bin/env node
// xrdspace portal — Express server.
//
// The portal is a *thin* static file server: every crystallographic
// computation (checkCIF validation, space-group determination, merging
// statistics) runs client-side in the browser via Web Workers that import
// the xrdspace engine's ES modules directly. Uploaded files are read with
// the File API and never leave the machine — the server never sees them.
//
// Independence from the xrdspace checkout: the engine is served from the
// *installed* xrdspace package (resolved at runtime), so this portal works
// with any published xrdspace version. In development, "xrdspace": "file:.."
// in package.json links the local checkout; for a release, switch that
// dependency to a registry version (e.g. "^1.1.0").
//
// Usage:
//   npm start            # http://localhost:3000/
//   node server.js 9000  # custom port

import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

// Resolve the installed xrdspace package (the engine we serve to browsers).
let XRDS;
try {
    XRDS = path.dirname(require.resolve('xrdspace/package.json'));
} catch {
    console.error('xrdspace portal: the "xrdspace" package is not installed.');
    console.error('  Run:  npm install   (in development this links the local');
    console.error('        checkout via "xrdspace": "file:.." in package.json)');
    process.exit(1);
}
const xrPkg = JSON.parse(fs.readFileSync(path.join(XRDS, 'package.json'), 'utf8'));

const PORT = Number(process.argv[2]) || Number(process.env.PORT) || 3000;
// Repo root when running from a checkout (used for the optional /demo route).
const ROOT = path.resolve(__dirname, '..');

const app = express();
app.disable('x-powered-by');

// Dev-friendly caching: browsers must revalidate every module, so edits to
// the engine or the portal UI are picked up without hard reloads.
const noCache = { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') };

// Portal UI (this package).
app.use(express.static(path.join(__dirname, 'public'), noCache));

// The xrdspace engine: browser-safe ES modules from the installed package.
// Browsers import them as /engine/index.js, /engine/checkcif/index.js, ...
app.use('/engine', express.static(path.join(XRDS, 'src'), noCache));

// Portal sample data (bundled with this package, always available).
app.use('/samples', express.static(path.join(__dirname, 'samples'), noCache));

// Optional: the interactive 3D demo, when running from an xrdspace checkout.
const hasDemo = fs.existsSync(path.join(ROOT, 'demo', 'index.html'));
if (hasDemo) {
    app.use('/demo', express.static(path.join(ROOT, 'demo'), noCache));
    // The demo imports the engine through relative `../src/...` specifiers and
    // fetches its dataset from `../tests/test/taurine/...`. From the repository
    // root those resolve natively; under the portal we mirror the same paths so
    // the demo works identically in both places. /src comes from the installed
    // package (identical to /engine); /tests comes from the checkout.
    app.use('/src', express.static(path.join(XRDS, 'src'), noCache));
    app.use('/tests', express.static(path.join(ROOT, 'tests'), noCache));
}

app.get('/api/health', (_req, res) => {
    res.json({
        ok: true,
        xrdspace: xrPkg.version,
        demo: hasDemo,
    });
});

app.listen(PORT, () => {
    console.log(`xrdspace portal — http://localhost:${PORT}/`);
    console.log(`  engine: xrdspace v${xrPkg.version} (${XRDS})`);
    console.log('  all computation runs client-side in the browser; files are never uploaded');
});
