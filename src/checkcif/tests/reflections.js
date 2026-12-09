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
import { getTag, getNum, hasValue, parseResFile, getProgramId } from './helpers.js';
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
// PLATON (platon.f line 57315-57322) computes
//     YUNK = reported _reflns_number_gt  -  FCF-actual observed count
// and fires only when |YUNK| > 1.0 (strictly). The FCF-actual count is the
// number of merged reflections with I > n·σ(I); we approximate it with the
// unique-reflection count having F² > 2σ from the embedded hkl list.
// Calibrated G (F385 diff 2, DE2AS_a diff 31 — both G in reference reports).
// ---------------------------------------------------------------------------
function test_992(ctx) {
    const refl = getReflections(ctx.model);
    if (!refl) return null;
    const reported = getNum(ctx.model, '_reflns_number_gt');
    if (reported == null) return null;
    const diff = reported - refl.observedUnique;
    // PLATON fires only when |diff| > 1 (platon.f: IF (ABS(YUNK) > 1.0 ...)).
    if (Math.abs(diff) > 1) return [alert(ctx, { i: Math.round(diff) })];
    return null;
}

// ---------------------------------------------------------------------------
// _965: SHELXL weight optimisation has not converged.
//
// PLATON (platon.f 82945-82959, WGHT parse 71627-71639) compares the SHELXL
// weight parameters archived in the CIF-embedded '.res' WGHT records against
// the values suggested at the end of the file:
//   - IPR(725) == 2 (SHELXL-20xx refinement) is required.
//   - The FIRST WGHT record sets PAR(559)/PAR(560) = FN(1)/FN(2); every later
//     WGHT record overwrites PAR(561)/PAR(562), so the comparison is
//     first-record vs LAST-record.
//   - PAR(563) = |FN3|+|FN4|+|FN5|+|FN6| - 1/3 is computed once from the FIRST
//     record (FN(6) presets to 1/3; absent FN(3..5) count as 0). A simple
//     (<=2-parameter) scheme gives PAR(563) = 0; the test only applies then.
//   - Fires when |PAR(563)| < 0.001 AND (|PAR(559)-PAR(561)| > 0.01 OR
//     |PAR(560)-PAR(562)| > 0.01).
// Two WGHT records are required (nothing to compare with a single record).
// Both references fire at G: F385 0.100000 -> 0.0677 (|dA|=0.032), DE2AS_a
// 0.100000 -> 0.2000 (|dA|=0.10).
// ---------------------------------------------------------------------------
function test_965(ctx) {
    const { model } = ctx;
    if (getProgramId(model) !== 2) return null;   // IPR(725) == 2
    const wght = parseResFile(model).WGHT || [];
    if (wght.length < 2) return null;
    const nums = (line) => (line.match(/[-+]?\d+(?:\.\d*)?(?:[eE][-+]?\d+)?/g) || []).map(Number);
    const first = nums(wght[0]);
    const last = nums(wght[wght.length - 1]);
    // FN array for the PAR(563) computation: FN(6) presets to 1/3, absent
    // FN(3..5) count as 0 (platon.f 71628-71632).
    const fn = [0, 0, 0, 0, 0, 1 / 3];
    for (let i = 0; i < Math.min(6, first.length); i++) fn[i] = first[i];
    const par563 = Math.abs(fn[2]) + Math.abs(fn[3]) + Math.abs(fn[4]) + Math.abs(fn[5]) - 1 / 3;
    if (Math.abs(par563) >= 0.001) return null;   // not a simple 2-param scheme
    const par559 = first[0] ?? 0, par560 = first[1] ?? 0;
    const par561 = last[0] ?? 0, par562 = last[1] ?? 0;
    if (Math.abs(par559 - par561) > 0.01 || Math.abs(par560 - par562) > 0.01) {
        return [alert(ctx)];
    }
    return null;
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const reflectionTests = new Map([
    [907, test_907],
    [941, test_941],
    [965, test_965],
    [992, test_992],
]);