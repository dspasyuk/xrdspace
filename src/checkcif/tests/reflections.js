// checkcif — _9xx reflection (FCF) validation tests.
//
// These operate on the embedded SHELX reflection list (_shelx_hkl_file) via
// the shared getReflections() analyser (src/checkcif/reflections.js), plus a
// few CIF refinement tags. Only tests whose firing logic is pinned down by
// genuine PLATON reference output are implemented here; the calculated-
// structure-factor tests (PLAT918/934/921-928/…) need a structure-factor
// engine and are deferred.
//
// Each test is (ctx) => Alert | Alert[] | null. Levels come from levels.js
// (calibrated against checkcif.iucr.org reports).

import { makeAlert, renderMessage } from '../engine.js';
import { levelFor } from '../levels.js';
import { getTag, getNum, hasValue } from './helpers.js';
import { getReflections } from '../reflections.js';

function alert(ctx, extra = {}) {
    const { def, num } = ctx;
    const template = def ? def.message : '';
    const rendered = renderMessage(template, extra);
    return makeAlert(def, {
        level: extra.level ?? levelFor(num ?? def?.num, def),
        msg: rendered,
        num: num ?? def?.num,
        ...extra,
    });
}

// ---------------------------------------------------------------------------
// _907: Flack x > 0.5 — structure may need to be inverted.
//
// Uses the CIF tag _refine_ls_abs_structure_Flack (NOT the REM line in the
// embedded .res file, which can disagree). Fires when the refined Flack
// parameter exceeds 0.5. Calibrated level C (DE2AS_a reference: 0.70 -> C).
// ---------------------------------------------------------------------------
function test_907(ctx) {
    const v = getNum(ctx.model, '_refine_ls_abs_structure_Flack');
    if (v == null) return null;
    if (v > 0.5) return [alert(ctx, { f: v })];
    return null;
}

// ---------------------------------------------------------------------------
// _941: Average HKL measurement multiplicity is low.
//
// PLATON merges h,k,l with -h,-k,-l (Friedel families) and reports
// total-measurements / families. Fires when the average is below the check.def
// thresholds (crit [0,5,5] -> fires at G here; calibrated G on both references:
// F385 3.3, DE2AS_a 1.3).
// ---------------------------------------------------------------------------
function test_941(ctx) {
    const refl = getReflections(ctx.model);
    if (!refl || refl.friedelFamilyCount === 0) return null;
    const mult = refl.multiplicity;
    // Fires as a general note when multiplicity is low (< 5 per the crit line).
    // PLATON reports the multiplicity to one decimal (e.g. 3.3, 1.3).
    if (mult < 5) return [alert(ctx, { f: Math.round(mult * 10) / 10 })];
    return null;
}

// ---------------------------------------------------------------------------
// _992: Reported _reflns_number_gt differs from the actual observed count.
//
// Compares the CIF-reported _reflns_number_gt against the count of unique
// reflections with F² > 2σ derived from the embedded hkl list. Fires when the
// absolute difference exceeds the check.def thresholds (crit [10,100,999]).
// Calibrated G (F385 diff 2, DE2AS_a diff 31 — both G in reference reports).
// ---------------------------------------------------------------------------
function test_992(ctx) {
    const refl = getReflections(ctx.model);
    if (!refl) return null;
    const reported = getNum(ctx.model, '_reflns_number_gt');
    if (reported == null) return null;
    const diff = Math.abs(reported - refl.observedUnique);
    // crit [10,100,999]: value > 10 -> A, > 100 -> B, else fires (G here).
    // Both references fire at G (diffs 2 and 31), so we emit at the calibrated
    // level whenever there is a non-trivial discrepancy.
    if (diff > 0) return [alert(ctx, { i: Math.round(diff) })];
    return null;
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const reflectionTests = new Map([
    [907, test_907],
    [941, test_941],
    [992, test_992],
]);