// checkcif — validation engine.
//
// The engine is data-driven: test metadata (numbers, thresholds, message
// templates, types) comes from check.def (see checkdef.js); the actual
// computation for each test lives in a "test implementation" function registered
// by test number.
//
// A test implementation is a function (ctx) => Alert | Alert[] | null where ctx
// provides:
//   ctx.model   — StructureModel (atoms, cell, spaceGroup, experimental)
//   ctx.def     — the TestDef for the test being run (crit, message, ...)
//   ctx.defs    — Map<number, TestDef> (all test definitions)
//   ctx.engine  — the ValidationEngine (for helpers / cross-test access)
//
// Browser-safe: no node: imports.

import { Alert, AlertList } from './alerts.js';

/**
 * Format a value for substitution into a message template. Numbers are rounded
 * to a sensible precision and trailing zeros stripped; this is a provisional
 * formatter to be calibrated against PLATON's own output.
 */
function formatVal(v) {
    if (v === undefined || v === null) return '';
    if (typeof v === 'number') {
        if (Number.isInteger(v)) return String(v);
        // round to 6 decimal places, strip trailing zeros
        let s = v.toFixed(6);
        if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
        return s;
    }
    return String(v);
}

/**
 * Render a check.def message template, substituting placeholders:
 *   $I integer value, $F real value, $A/$B atom labels, $X/$Y geom values.
 * `vals` = { i, f, a, b, x, y, ... } (missing values render as empty).
 */
export function renderMessage(template, vals = {}) {
    if (!template) return '';
    let s = template;
    const sub = (key, val) => {
        const re = new RegExp('\\$' + key, 'g');
        s = s.replace(re, formatVal(val));
    };
    sub('I', vals.i);
    sub('F', vals.f);
    sub('A', vals.a);
    sub('B', vals.b);
    sub('X', vals.x);
    sub('Y', vals.y);
    // collapse runs of spaces left by empty substitutions, trim
    return s.replace(/\s{2,}/g, ' ').trim();
}

export class ValidationEngine {
    /**
     * @param {object} opts
     * @param {Map<number, object>} opts.testDefs — test number -> TestDef (from check.def)
     * @param {Map<number, Function>} opts.implementations — test number -> impl fn
     * @param {object} opts.model — StructureModel
     */
    constructor({ testDefs, implementations, model }) {
        this.testDefs = testDefs;
        this.implementations = implementations;
        this.model = model;
        this.alerts = new AlertList();
        this.runLog = [];
    }

    /** Run all registered tests that have an implementation. */
    run() {
        this.alerts = new AlertList();
        this.runLog = [];
        const ctxBase = {
            model: this.model,
            defs: this.testDefs,
            engine: this,
        };
        // Run in ascending test-number order for a deterministic report.
        const nums = [...this.implementations.keys()].sort((a, b) => a - b);
        for (const num of nums) {
            const impl = this.implementations.get(num);
            const def = this.testDefs.get(num);
            const ctx = { ...ctxBase, def, num };
            let result;
            try {
                result = impl(ctx);
            } catch (e) {
                this.runLog.push({ num, error: String(e && e.message || e) });
                continue;
            }
            if (result == null) continue;
            const list = Array.isArray(result) ? result : [result];
            for (const a of list) {
                if (a) {
                    // attach the test number for sorting
                    if (a.num === undefined) a.num = num;
                    this.alerts.add(a);
                }
            }
        }
        return this.alerts;
    }
}

/**
 * Convenience: build an Alert with level/type from a TestDef + overrides.
 */
export function makeAlert(def, { level, type, msg, value, crit, atoms, num } = {}) {
    return new Alert({
        level: level ?? defLevel(def),
        type: type ?? def?.type,
        id: def ? def.id : (num != null ? '_' + String(num).padStart(3, '0') : null),
        msg,
        value,
        crit,
        atoms,
        num: num ?? def?.num,
    });
}

// Placeholder level resolver — refine by calibration against reference reports.
function defLevel(def) {
    return def && def.level ? def.level : 'C';
}
