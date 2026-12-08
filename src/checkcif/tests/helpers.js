// checkcif — shared helpers for test implementations.
// Browser-safe: no node: imports.

import { toNum, parseNumEsd } from '../model.js';
import { CIF_UNDEFINED } from '../cif-parser.js';

/** True if a tag is present in the CIF block (value may be '.'/'?'). */
export function hasTag(model, tag) {
    if (!model || !model.raw) return false;
    const k = tag.toLowerCase();
    return k in model.raw;
}

/** Fetch a tag value (case-insensitive), or undefined if absent. */
export function getTag(model, tag) {
    if (!model || !model.raw) return undefined;
    return model.raw[tag.toLowerCase()];
}

/** Fetch a tag as a plain number, or null. */
export function getNum(model, tag) {
    return toNum(getTag(model, tag));
}

/** Fetch a tag as {value,esd}, or null. */
export function getEsd(model, tag) {
    return parseNumEsd(getTag(model, tag));
}

/** True if a tag is present AND has a defined (non '.'/'?') value. */
export function hasValue(model, tag) {
    const v = getTag(model, tag);
    return v !== undefined && v !== CIF_UNDEFINED && v !== null && String(v).trim() !== '';
}

/**
 * Count atoms whose `field` matches `predicate`.
 * field: key of the atom object (e.g. 'calcFlag', 'element', 'adpFlag').
 */
export function countAtoms(model, field, predicate) {
    let n = 0;
    for (const a of model.atoms) {
        const v = a[field];
        if (predicate(v, a)) n++;
    }
    return n;
}

/** Normalise a chemical formula string for comparison: element->count map. */
export function parseFormula(formula) {
    if (!formula || typeof formula !== 'string') return null;
    const s = formula.replace(/\s+/g, '');
    const re = /([A-Z][a-z]?)(\*?(\d*\.?\d*))?/g;
    const counts = Object.create(null);
    let m;
    let matched = false;
    while ((m = re.exec(s)) !== null) {
        if (m[0] === '') { re.lastIndex++; continue; }
        matched = true;
        const el = m[1];
        let n = 1;
        if (m[3] !== undefined && m[3] !== '') n = parseFloat(m[3]);
        counts[el] = (counts[el] || 0) + n;
    }
    return matched ? counts : null;
}

/** Compare two element-count maps; returns max relative difference or 0. */
export function formulaDiff(a, b) {
    if (!a || !b) return null;
    const els = new Set([...Object.keys(a), ...Object.keys(b)]);
    let maxDiff = 0;
    for (const el of els) {
        const ca = a[el] || 0, cb = b[el] || 0;
        const d = Math.abs(ca - cb);
        if (d > maxDiff) maxDiff = d;
    }
    return maxDiff;
}

/**
 * Crystal system from the International Tables space-group number.
 * Returns null when the number is missing/unknown.
 */
export function crystalSystemFromIt(n) {
    if (n == null || !(n >= 1 && n <= 230)) return null;
    if (n <= 2) return 'triclinic';
    if (n <= 15) return 'monoclinic';
    if (n <= 74) return 'orthorhombic';
    if (n <= 142) return 'tetragonal';
    if (n <= 167) return 'trigonal';
    if (n <= 194) return 'hexagonal';
    return 'cubic';
}

/**
 * Count SHELX instruction records of a given keyword in the embedded
 * _shelx_res_file (e.g. 'DFIX', 'SIMU'). Returns 0 when no res file is
 * embedded. A record line starts with the keyword (after optional whitespace).
 */
export function countResRecords(model, keyword) {
    const res = getTag(model, '_shelx_res_file');
    if (res === undefined || res === null) return 0;
    const kw = keyword.toUpperCase();
    let n = 0;
    const lines = String(res).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const t = lines[i].replace(/^\s+/, '');
        if (t.startsWith(kw)) {
            // require a word boundary: next char is end-of-line or non-letter
            const next = t.charAt(kw.length);
            if (next === '' || !/[A-Z0-9]/i.test(next)) n++;
        }
    }
    return n;
}

/**
 * Parse the embedded _shelx_res_file into { keyword: [lines...] } record lists.
 * Keys are uppercased instruction names (TITL, CELL, DFIX, ...). Lines keep
 * their original text (leading whitespace stripped).
 */
export function parseResFile(model) {
    const res = getTag(model, '_shelx_res_file');
    const recs = Object.create(null);
    if (res === undefined || res === null) return recs;
    const lines = String(res).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const t = lines[i].replace(/^\s+/, '');
        const m = /^([A-Z][A-Z0-9]*)\b/.exec(t);
        if (!m) continue;
        const kw = m[1];
        if (!recs[kw]) recs[kw] = [];
        recs[kw].push(t);
    }
    return recs;
}
