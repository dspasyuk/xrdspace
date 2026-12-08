// checkcif — ALERT level calibration.
//
// PLATON assigns each ALERT a level: A (serious), B (potentially serious),
// C (check & explain), G (general info). The level is not a plain field of the
// check.def criteria line; it is determined by the test logic. This module
// provides a calibration table (test number -> level) that can be refined
// against reference checkCIF/PLATON output.
//
// Until calibrated, levels fall back to a heuristic derived from the test type
// (criteria-line field [4]) and, failing that, a neutral default.

// Explicit per-test level overrides (populated by calibration).
const LEVEL_OVERRIDES = Object.create(null);

// Per-test levels CALIBRATED from a reference checkCIF report
// (checkcif.iucr.org, publish (1).cif / D963_a, 2026-12).
//
// The level is assigned by each test's own logic in PLATON — it is NOT a field
// of check.def and does NOT follow from the "type" field. Evidence from the
// reference report: _410 and _414 share identical crit values [0.4,0.5,0.6]
// and type 2, yet _410 fires at C and _414 at G; _410 even fires as both C and
// G depending on the contact. So levels must be calibrated per test.
//
// This table grows as more reference reports are collected. Tests marked
// "(data-dependent)" can fire at more than one level.
const CALIBRATED_LEVELS = {
    // --- level C (check) ---
    222: 'C', 245: 'C', 340: 'C', 410: 'C', 906: 'C', 911: 'C',
    // --- level G (general info) ---
    2: 'G', 3: 'G', 154: 'G', 173: 'G', 178: 'G', 300: 'G', 301: 'G',
    302: 'G', 414: 'G', 793: 'G', 860: 'G', 899: 'G', 909: 'G', 960: 'G',
    // (data-dependent) 410 fires as both C and G in the reference report
};

// Heuristic fallback for tests NOT yet calibrated. NOTE: this is a rough guess
// only — the reference report shows level does not track "type" cleanly
// (type-2 tests are mostly G, not B). CALIBRATED_LEVELS takes precedence.
const TYPE_TO_LEVEL = { 1: 'C', 2: 'B', 3: 'C', 4: 'G', 5: 'G' };

export function setLevel(num, level) {
    LEVEL_OVERRIDES[num] = level;
}

export function loadLevelOverrides(obj) {
    for (const [k, v] of Object.entries(obj || {})) {
        LEVEL_OVERRIDES[parseInt(k, 10)] = v;
    }
}

/**
 * Resolve the ALERT level for a test.
 * @param {number} num test number
 * @param {object} def TestDef (may carry .type)
 * @returns {'A'|'B'|'C'|'G'}
 */
export function levelFor(num, def) {
    if (LEVEL_OVERRIDES[num]) return LEVEL_OVERRIDES[num];
    if (CALIBRATED_LEVELS[num]) return CALIBRATED_LEVELS[num];
    if (def && def.type != null && TYPE_TO_LEVEL[def.type]) return TYPE_TO_LEVEL[def.type];
    return 'C';
}

export { LEVEL_OVERRIDES, TYPE_TO_LEVEL, CALIBRATED_LEVELS };
