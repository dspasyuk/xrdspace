// checkcif — space-group data provider.
//
// The space-group dictionary is imported live from the host xrdspace
// repository (single source of truth): checkcif is a subpackage of xrdspace,
// so this reaches ../src/space-groups.js two levels up. xrdspace/src/
// space-groups.js is a pure data module (ES-module export), so this import
// works in Node and in any browser bundler.
//
// If the xrdspace source is not available (e.g. a standalone browser build),
// callers can inject their own table via setSpaceGroupProvider() / the
// CheckCIF `spaceGroups` option.

import SpaceGroupsData from '../../src/space-groups.js';

let _sgData = null;
let _byId = null;        // Map<number, sg[]>
let _byHm = null;        // Map<normalizedHm, sg>
let _byHs = null;        // Map<normalizedHall, sg>

// Unicode subscript digits -> ASCII (CIFs often write P2₁/c with subscripts).
const SUBSCRIPTS = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9' };

function norm(s) {
    let out = String(s == null ? '' : s).replace(/\s+/g, '').toLowerCase();
    let conv = false;
    for (const ch of out) {
        if (SUBSCRIPTS[ch]) { conv = true; break; }
    }
    if (conv) {
        out = out.replace(/[₀₁₂₃₄₅₆₇₈₉]/g, (c) => SUBSCRIPTS[c]);
    }
    return out;
}

/** The full space-group dictionary (array of {id,hm,hs,o,s}). */
export function loadSpaceGroups() {
    if (_sgData) return _sgData;
    _sgData = SpaceGroupsData;
    _byId = new Map();
    _byHm = new Map();
    _byHs = new Map();
    for (const g of _sgData) {
        if (!g || typeof g.id !== 'number') continue;
        if (!_byId.has(g.id)) _byId.set(g.id, []);
        _byId.get(g.id).push(g);
        if (g.hm) {
            const k = norm(g.hm);
            if (!_byHm.has(k)) _byHm.set(k, g);
        }
        if (g.hs) {
            const k = norm(g.hs);
            if (!_byHs.has(k)) _byHs.set(k, g);
        }
    }
    return _sgData;
}

/** Override the space-group table (e.g. for a standalone browser build). */
export function setSpaceGroupProvider(data) {
    _sgData = data;
    _byId = _byHm = _byHs = null;
    loadSpaceGroups();
}

/**
 * Resolve a space group from a specification: an IT number, a Hermann-Mauguin
 * symbol ("P 21/c", "P21/c", "P 1 21/c 1"), or a Hall symbol ("-P 2ybc").
 * Returns the dictionary entry {id,hm,hs,o,s} or null.
 *
 * Resolution order:
 *   1. numeric IT number (1..230)
 *   2. exact / space-insensitive Hermann-Mauguin match
 *   3. Hall symbol match
 */
export function resolveSpaceGroup(spec) {
    loadSpaceGroups();
    if (spec === undefined || spec === null || spec === '') return null;

    // 1. numeric IT number
    if (typeof spec === 'number' && Number.isFinite(spec)) {
        const arr = _byId.get(spec);
        return arr ? arr[0] : null;
    }
    const str = String(spec).trim();
    if (/^\d+$/.test(str)) {
        const arr = _byId.get(parseInt(str, 10));
        return arr ? arr[0] : null;
    }

    // 2. Hermann-Mauguin (space-insensitive)
    const hmKey = norm(str);
    if (_byHm.has(hmKey)) return _byHm.get(hmKey);

    // 3. Hall symbol
    if (_byHs.has(hmKey)) return _byHs.get(hmKey);

    // 4. last resort: strip leading '-' (Hall) and retry HM
    const stripped = str.replace(/^-\s*/, '');
    if (stripped !== str) {
        const k2 = norm(stripped);
        if (_byHm.has(k2)) return _byHm.get(k2);
    }
    return null;
}

/** Look up a space group by IT number. */
export function spaceGroupById(id) {
    loadSpaceGroups();
    const arr = _byId.get(id);
    return arr ? arr[0] : null;
}

/** All dictionary entries (for enumeration / symmetry tests). */
export function allSpaceGroups() {
    return loadSpaceGroups();
}

export { SpaceGroupsData };
