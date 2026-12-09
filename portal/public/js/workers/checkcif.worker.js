// portal/public/js/workers/checkcif.worker.js
//
// Runs the checkCIF/PLATON validation suite in a Web Worker (module worker),
// importing the engine straight from the installed xrdspace package. The UI
// thread stays responsive even for multi-megabyte CIFs.

import { CheckCIF } from '/engine/checkcif/index.js';

let checker = null;

self.onmessage = (e) => {
    const { id, cif, fileName } = e.data;
    try {
        if (!checker) checker = new CheckCIF();
        const t0 = performance.now();
        const result = checker.validate(cif);
        const counts = result.alerts.countByLevel();
        const text = checker.renderReport(result, { fileName });
        const html = checker.renderHtmlReport(result, { fileName });
        self.postMessage({
            id,
            ok: true,
            counts,
            nAlerts: result.alerts.length,
            nDefs: checker.testDefCount,
            nImpl: checker.implementedTestCount,
            ms: Math.round(performance.now() - t0),
            text,
            html,
        });
    } catch (err) {
        self.postMessage({ id, ok: false, error: String((err && err.message) || err) });
    }
};
