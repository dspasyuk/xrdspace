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
    // --- level A (serious problem) ---
    // Calibrated from DE2AS_a.cif run through checkcif.iucr.org (genuine
    // PLATON), 2026-12. These tests fire at level A in the reference report;
    // before calibration NO test could ever resolve to A (the type heuristic
    // and default only yield B/C/G), so the suite silently reported "A 0".
    20: 'A', 26: 'A', 29: 'A', 43: 'A', 80: 'A', 82: 'A', 84: 'A',
    183: 'A', 184: 'A', 185: 'A', 203: 'A',
    // From F385.cif via checkcif.iucr.org (genuine PLATON), 2026-12:
    699: 'A',
    // --- level B (potentially serious) ---
    // From DE2AS_a.cif via checkcif.iucr.org (genuine PLATON), 2026-12:
    306: 'B',
    // From F385.cif via checkcif.iucr.org (genuine PLATON), 2026-12 — single
    // data point (PLAT035_ALERT_1_B, _chemical_absolute_configuration '?'):
    35: 'B',
    // --- level C (check & explain) ---
    // From publish (1).cif / D963_a reference report (2026-12):
    222: 'C', 245: 'C', 340: 'C', 410: 'C', 906: 'C', 911: 'C',
    // From DE2AS_a.cif via checkcif.iucr.org (genuine PLATON), 2026-12:
    41: 'C', 52: 'C', 53: 'C', 54: 'C', 55: 'C', 68: 'C', 85: 'C',
    87: 'C', 97: 'C', 98: 'C', 309: 'C',
    // Reflection tests (DE2AS_a via checkcif.iucr.org, 2026-12): PLAT907
    // (Flack x > 0.5) fires at C there even though its check.def type is 2
    // (which the heuristic would map to B).
    907: 'C',
    // From F385.cif via checkcif.iucr.org (genuine PLATON), 2026-12:
    767: 'C',
    // --- level G (general info) ---
    // From publish (1).cif / D963_a reference report (2026-12):
    2: 'G', 3: 'G', 154: 'G', 173: 'G', 178: 'G', 300: 'G', 301: 'G',
    302: 'G', 414: 'G', 793: 'G', 860: 'G', 899: 'G', 909: 'G', 960: 'G',
    // From DE2AS_a.cif via checkcif.iucr.org (genuine PLATON), 2026-12:
    32: 'G', 40: 'G', 45: 'G', 49: 'G', 92: 'G', 180: 'G', 199: 'G', 200: 'G',
    // Reflection tests: PLAT941 (average HKL multiplicity) fires at G on both
    // F385 (3.3) and DE2AS_a (1.3) despite its check.def type 3 (heuristic C).
    941: 'G',
    // From F385.cif via checkcif.iucr.org (genuine PLATON), 2026-12:
    883: 'G',
    // Batch B (F385 + DE2AS_a via checkcif.iucr.org, genuine PLATON), 2026-12:
    // PLAT965 (SHELXL weight optimisation not converged) fires at G on both.
    965: 'G',
    // PLAT152 (supplied vs calc volume s.u. differ) fires at G on F385.
    152: 'G',
    // PLAT007 (unrefined donor-H count) fires at G on F385 (2 riding N-H);
    // DE2AS_a has no H and stays silent.
    7: 'G',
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
