// portal/public/js/workers/engine.worker.js
//
// Runs the xrdspace reflection engine in a Web Worker (module worker):
// HKL/MTZ parsing, space-group determination and merging statistics — the
// same analyzeParsed() pipeline the CLI uses. One worker serves both the
// "Space group" and "Merging statistics" tools.

import { parseHkl } from '/engine/hkl-parser.js';
import { analyzeParsed, analyzeMtz } from '/engine/index.js';

self.onmessage = (e) => {
    const { id, kind, text, buffer, options } = e.data;
    try {
        const t0 = performance.now();
        let out;
        if (kind === 'mtz') {
            out = analyzeMtz(new Uint8Array(buffer), options || {});
        } else {
            const parsed = parseHkl(text);
            out = analyzeParsed(parsed, options || {});
        }
        self.postMessage({ id, ok: true, out, ms: Math.round(performance.now() - t0) });
    } catch (err) {
        self.postMessage({ id, ok: false, error: String((err && err.message) || err) });
    }
};
