// checkcif — reflection (FCF) data analysis.
//
// Parses the embedded SHELX reflection list (_shelx_hkl_file) and computes the
// quantities the _9xx reflection tests need. All of this runs client-side and
// is memoized on the StructureModel so repeated tests share one parse.
//
// The SHELX hkl list is a CIF multi-line text block of "h k l F² σ(F²) [flag]"
// records (some files carry a trailing 6th column, some a 0,0,0 placeholder).
// We keep the raw rows and derive:
//   - unique (h,k,l) reflections and Friedel families (h,k,l ~ -h,-k,-l)
//   - observed counts (F² > 2σ)
//   - average measurement multiplicity
//
// Browser-safe: no node: imports.

import { getTag } from './tests/helpers.js';

const MEMO_KEY = Symbol.for('xrdspace.checkcif.reflections');

/**
 * Parse the raw _shelx_hkl_file text into an array of {h,k,l,f2,sig} rows.
 * Blank lines, '#' comments and the trailing 0,0,0 placeholder are skipped.
 * Returns [] if there is no hkl block.
 */
export function parseHklRows(raw) {
    if (typeof raw !== 'string') return [];
    const rows = [];
    for (const line of raw.split(/\r?\n/)) {
        const t = line.trim();
        if (t === '' || t.startsWith('#')) continue;
        const cols = t.split(/\s+/);
        if (cols.length < 5) continue;
        const h = parseInt(cols[0], 10);
        const k = parseInt(cols[1], 10);
        const l = parseInt(cols[2], 10);
        const f2 = parseFloat(cols[3]);
        const sig = parseFloat(cols[4]);
        if (!Number.isFinite(h) || !Number.isFinite(k) || !Number.isFinite(l)) continue;
        if (!Number.isFinite(f2) || !Number.isFinite(sig)) continue;
        rows.push({ h, k, l, f2, sig });
    }
    return rows;
}

/** Canonical Friedel key for a reflection (merges h,k,l with -h,-k,-l). */
function friedelKey(h, k, l) {
    const a = `${h},${k},${l}`;
    const b = `${-h},${-k},${-l}`;
    return a < b ? a + '|' + b : b + '|' + a;
}

/**
 * Compute reflection statistics from a StructureModel. Memoized on the model.
 * Returns an object with counts and per-reflection maps, or null if no hkl
 * data is present.
 */
export function getReflections(model) {
    if (!model) return null;
    if (model[MEMO_KEY] !== undefined) return model[MEMO_KEY];

    const rows = parseHklRows(getTag(model, '_shelx_hkl_file'));
    if (rows.length === 0) {
        model[MEMO_KEY] = null;
        return null;
    }

    // Group by (h,k,l); track observed status and Friedel families.
    const byHkl = new Map();        // "h,k,l" -> rows[]
    const friedelFamilies = new Set();
    let observedUnique = 0;         // unique (h,k,l) with F² > 2σ (any row)
    let observedRows = 0;

    for (const r of rows) {
        const key = `${r.h},${r.k},${r.l}`;
        if (!byHkl.has(key)) byHkl.set(key, []);
        byHkl.get(key).push(r);
        friedelFamilies.add(friedelKey(r.h, r.k, r.l));
        if (r.f2 > 2 * r.sig && r.f2 > 0) observedRows++;
    }
    for (const [, arr] of byHkl) {
        if (arr.some(r => r.f2 > 2 * r.sig && r.f2 > 0)) observedUnique++;
    }

    const stats = {
        totalRows: rows.length,
        uniqueCount: byHkl.size,
        friedelFamilyCount: friedelFamilies.size,
        observedUnique,
        observedRows,
        // Average measurement multiplicity: total rows / Friedel families
        // (PLATON merges h,k,l with -h,-k,-l before counting).
        multiplicity: friedelFamilies.size > 0 ? rows.length / friedelFamilies.size : 0,
        byHkl,
        rows,
    };

    model[MEMO_KEY] = stats;
    return stats;
}