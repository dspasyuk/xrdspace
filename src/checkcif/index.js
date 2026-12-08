// checkcif — main entry point.
//
// CheckCIF is the primary API: a browser-safe class that validates a CIF
// against the checkCIF/PLATON test suite (driven by check.def).
//
//   import { CheckCIF } from './src/checkcif/index.js';
//   const checker = new CheckCIF();
//   const result = checker.validate(cifText);
//   console.log(checker.renderReport(result, { fileName: 'structure.cif' }));
//   // or the alert-only view:  console.log(result.alerts.renderText());
//
// The test suite metadata (test numbers, thresholds, message templates) is
// embedded (see check-def-text.js), so this module works in the browser with
// no filesystem access. Space-group data is imported from the xrdspace source
// tree (see space-groups.js) and can be overridden via options.

import { parseCif } from './cif-parser.js';
import { parseCheckDef, indexTests } from './checkdef.js';
import { CHECK_DEF_TEXT } from './check-def-text.js';
import { buildModel } from './model.js';
import { ValidationEngine } from './engine.js';
import { buildRegistry } from './tests/index.js';
import { resolveSpaceGroup, loadSpaceGroups } from './space-groups.js';
import { AlertList } from './alerts.js';
import { loadLevelOverrides } from './levels.js';
import { renderReport, renderSummaryPage, renderResultsSummary } from './report.js';
import { renderHtmlReport } from './html-report.js';

export class CheckCIF {
    /**
     * @param {object} [options]
     * @param {string} [options.checkDefText] — override the embedded check.def
     * @param {Map<number,Function>} [options.registry] — override test implementations
     * @param {Function} [options.spaceGroupProvider] — (spec)->sg entry
     * @param {object} [options.levelOverrides] — {testNumber: 'A'|'B'|'C'|'G'}
     */
    constructor(options = {}) {
        this.checkDefText = options.checkDefText ?? CHECK_DEF_TEXT;
        this.testDefs = indexTests(parseCheckDef(this.checkDefText));
        this.registry = options.registry ?? buildRegistry();
        this.spaceGroupProvider = options.spaceGroupProvider ?? resolveSpaceGroup;
        if (options.levelOverrides) {
            loadLevelOverrides(options.levelOverrides);
        }
        this._lastModel = null;
        this._lastAlerts = null;
    }

    /** Number of implemented tests currently registered. */
    get implementedTestCount() { return this.registry.size; }

    /** Number of test definitions loaded from check.def. */
    get testDefCount() { return this.testDefs.size; }

    /**
     * Validate a CIF given as text.
     * @param {string} cifText
     * @returns {{ alerts: AlertList, model: object, parseResult: object }}
     */
    validate(cifText) {
        const parseResult = parseCif(cifText);
        const model = buildModel(parseResult, this.spaceGroupProvider);
        this._lastModel = model;
        const engine = new ValidationEngine({
            testDefs: this.testDefs,
            implementations: this.registry,
            model,
        });
        const alerts = engine.run();
        this._lastAlerts = alerts;
        return { alerts, model, parseResult, engine };
    }

    /** Validate a CIF loaded from a URL (browser) — convenience wrapper. */
    static async fromUrl(url, options = {}) {
        const res = await fetch(url);
        const text = await res.text();
        const checker = new CheckCIF(options);
        return checker.validate(text);
    }

    /**
     * Render the full checkCIF/PLATON-style report (summary page + alerts +
     * results summary) for a previous validate() result.
     * @param {{alerts: AlertList, model: object, engine?: object}} result
     * @param {object} [options] — {title, fileName, showType, summary, resultsSummary}
     */
    renderReport(result, options = {}) {
        const { alerts, model, engine } = result;
        return renderReport({ model, alerts, engine, ...options });
    }

    /**
     * Render the self-contained HTML report (summary table + click-to-expand
     * alert explanations) for a previous validate() result.
     * @param {{alerts: AlertList, model: object, engine?: object}} result
     * @param {object} [options] — {title, fileName}
     */
    renderHtmlReport(result, options = {}) {
        const { alerts, model, engine } = result;
        return renderHtmlReport({ model, alerts, engine, testDefs: this.testDefs, ...options });
    }
}

export { AlertList, parseCif, buildModel, ValidationEngine };
export { resolveSpaceGroup, loadSpaceGroups };
export { renderReport, renderSummaryPage, renderResultsSummary };
export { renderHtmlReport } from './html-report.js';
export { parseCheckDef, indexTests } from './checkdef.js';
export { CHECK_DEF_TEXT } from './check-def-text.js';

export default CheckCIF;
