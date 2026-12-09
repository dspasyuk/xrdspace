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

// ---------------------------------------------------------------------------
// PLATON state equivalents (from platon.f, PLATON-2026)
// ---------------------------------------------------------------------------

/**
 * Refinement-program ID, equivalent to PLATON's IPR(725)
 * (platon.f CASE 72, _audit_creation_method, line ~69711):
 *   0 unknown, 1 SHELXL-97/APEX, 2 SHELXL-20xx, 3 PLATON, 4 CRYSTALSTRUCTURE,
 *   5 CRYSTALS, 6 JANA, 7 WINGX, 8 OLEX2, 9 MOPRO.
 * Match order follows the source: SHELXL-97 before SHELXL-20xx, etc.
 */
export function getProgramId(model) {
    const v = getTag(model, '_audit_creation_method');
    if (v === undefined || v === null) return 0;
    const s = String(v);
    if (s.includes('SHELXL-97') || s.includes('SHELXL97')) return 1;
    if (s.includes('APEX')) return 1;
    if (s.includes('SHELXL-20')) return 2;
    if (s.includes('PLATON')) return 3;
    if (s.includes('CRYSTALSTRUCTURE')) return 4;
    if (s.includes('CRYSTALS')) return 5;
    if (s.includes('JANA')) return 6;
    if (s.includes('WINGX')) return 7;
    if (s.includes('OLEX2')) return 8;
    if (s.includes('MOPRO')) return 9;
    return 0;
}

/**
 * Absorption-correction method code, equivalent to PLATON's IPR(485)
 * (platon.f CASE 232, _exptl_absorpt_correction_type, line ~69806):
 *   -2 tag absent or unrecognised, -1 '?' (unknown),
 *    0 NONE, 1 ANALYTICAL, 2 GAUSSIAN/IN, 3 NUMERICAL, 4 PSI-SCAN/EM,
 *    5 MULTI-SCAN, 6 REFINE, 7 SPHERICAL, 8 CYLINDER.
 * Only codes > 0 count as a "real" method for the transmission-factor tests.
 */
export function absorptMethodCode(model) {
    const v = getTag(model, '_exptl_absorpt_correction_type');
    if (v === undefined || v === null) return -2;
    const s = String(v).trim();
    if (s === '' || s === '?' || s === '.') return -1;
    const p = s.slice(0, 2).toUpperCase();
    const map = {
        NO: 0, AN: 1, IN: 2, GA: 2, NU: 3, EM: 4, PS: 4,
        MU: 5, RE: 6, SP: 7, CY: 8,
    };
    return p in map ? map[p] : -2;
}

/**
 * Transmission factor max/min, equivalent to PLATON's PAR(306)/PAR(307)
 * (platon.f lines 71153-71157 and 74072): CIF tags
 * _exptl_absorpt_correction_T_max / _exptl_transmission_factor_max (PAR 306)
 * and ..._T_min / ..._min (PAR 307), optionally overridden by TMAX/TMIN
 * records in the embedded .res file. Returns null when not available
 * (PLATON sentinel 999999).
 */
export function getTransmissionMax(model) {
    let v = getNum(model, '_exptl_absorpt_correction_T_max');
    if (v == null) v = getNum(model, '_exptl_transmission_factor_max');
    if (v == null) {
        const recs = parseResFile(model);
        if (recs.TMAX && recs.TMAX.length) {
            const m = /TMAX\s+([0-9.eE+-]+)/.exec(recs.TMAX[0]);
            if (m) v = parseFloat(m[1]);
        }
    }
    return v;
}
export function getTransmissionMin(model) {
    let v = getNum(model, '_exptl_absorpt_correction_T_min');
    if (v == null) v = getNum(model, '_exptl_transmission_factor_min');
    if (v == null) {
        const recs = parseResFile(model);
        if (recs.TMIN && recs.TMIN.length) {
            const m = /TMIN\s+([0-9.eE+-]+)/.exec(recs.TMIN[0]);
            if (m) v = parseFloat(m[1]);
        }
    }
    return v;
}

/**
 * Checksum of the embedded _shelx_fab_file block, equivalent to PLATON's
 * IPR(723) via GEN155 (platon.f line 155335): sum the character codes of all
 * non-blank characters of each content line (trailing blanks trimmed), then
 *     ICKS = MOD(MOD(MOD(M, 714025) * 1366 + 150889, 714025), 100000).
 * Returns null when there is no _shelx_fab_file block.
 */
export function computeFabChecksum(model) {
    const v = getTag(model, '_shelx_fab_file');
    if (v === undefined || v === null) return null;
    let m = 0;
    for (const rawLine of String(v).split(/\r?\n/)) {
        const line = rawLine.replace(/\s+$/, '');
        for (let i = 0; i < line.length; i++) {
            const ich = line.charCodeAt(i);
            if (ich > 32) m += ich;
        }
    }
    return (((m % 714025) * 1366 + 150889) % 714025) % 100000;
}

/**
 * SQUEEZE/MASK (solvent) context code, equivalent to PLATON's IPR(651)
 * (platon.f CASE 503 line ~69919, CASE 614 line ~70316, res '# SQUEEZE'
 * line ~69325, ABIN line ~71670):
 *   0 = none, 1 = PLATON/SQUEEZE (_platon_squeeze_void_nr == 1),
 *   2 = OLEX2 mask (_smtbx_masks_void_nr == 1), +10 when the embedded .res
 *   carries an ABIN instruction (so 11/12 = squeeze/mask + ABIN, 12 = mask+ABIN).
 */
export function squeezeCode(model) {
    let code = 0;
    // CASE 503: _platon_squeeze_void_nr == 1 -> code 1 (when not already set)
    if (getNum(model, '_platon_squeeze_void_nr') === 1 && code === 0) code = 1;
    // CASE 614: _smtbx_masks_void_nr == 1 -> code 2 (OLEX2 mask, takes precedence)
    if (getNum(model, '_smtbx_masks_void_nr') === 1) code = 2;
    // '# SQUEEZE' section in the embedded .res file (with a fab file present)
    const res = getTag(model, '_shelx_res_file');
    if (res !== undefined && res !== null && /#\s*SQUEEZE/.test(String(res))
            && hasFabFile(model) && code % 10 !== 1) {
        code += 1;
    }
    // ABIN instruction in the embedded .res file -> +10
    if (hasAbinRecord(model) && code < 10) code += 10;
    return code;
}

/** True when a SQUEEZE/MASK (solvent) context is present (IPR(651) > 0). */
export function hasSqueezeContext(model) {
    return squeezeCode(model) > 0;
}

/** True when the embedded .res file carries an ABIN instruction (IPR(766)). */
export function hasAbinRecord(model) {
    return countResRecords(model, 'ABIN') > 0;
}

/** True when a _shelx_fab_file block is present (IPR(665) >= 1). */
export function hasFabFile(model) {
    return getTag(model, '_shelx_fab_file') !== undefined;
}

/**
 * Reported _shelx_fab_checksum, equivalent to PLATON's IPR(679). Returns -1
 * when the fab file is present but no checksum tag is given (platon.f
 * 69543-69544), 0 when there is no fab file, otherwise the tag value.
 */
export function reportedFabChecksum(model) {
    const v = getNum(model, '_shelx_fab_checksum');
    if (v != null) return v;
    return hasFabFile(model) ? -1 : 0;
}

/** True when an FCF file/details block is present (IPR(666), tags 761/905). */
export function hasFcf(model) {
    return getTag(model, '_iucr_refine_fcf_details') !== undefined
        || getTag(model, '_shelx_fcf_file') !== undefined;
}
