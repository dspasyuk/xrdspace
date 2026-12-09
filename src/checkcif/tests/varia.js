// checkcif — _6xx.._8xx "varia" validation tests.
//
// Each test is implemented as a function (ctx) => Alert | Alert[] | null.
// ctx = { model, def, defs, engine, num }.
//
// These cover the high-numbered check.def tests (void/varia, software-error and
// reflection-data ranges) that the _0xx.._3xx files do not. Levels are
// calibrated against reference PLATON output (see levels.js).
//
// Browser-safe: no node: imports.

import { makeAlert, renderMessage } from '../engine.js';
import { levelFor } from '../levels.js';
import { hasValue, getTag, parseResFile } from './helpers.js';

function alert(ctx, msg, extra = {}) {
    const { def, num } = ctx;
    const template = msg ?? (def ? def.message : '');
    const rendered = renderMessage(template, extra);
    return makeAlert(def, {
        level: extra.level ?? levelFor(num ?? def?.num, def),
        msg: rendered,
        num: num ?? def?.num,
        ...extra,
    });
}

// ---------------------------------------------------------------------------
// _699: Missing _exptl_crystal_description Value.
//
// PLATON fires when the tag is absent or undefined ('?') — the crystal habit /
// description was never supplied. Level A in the F385 reference report.
// ---------------------------------------------------------------------------
function test_699(ctx) {
    const { model } = ctx;
    if (!hasValue(model, '_exptl_crystal_description')) return [alert(ctx)];
    return null;
}

// ---------------------------------------------------------------------------
// _767: INS Embedded LIST 6 Instruction Should be LIST 4.
//
// The embedded SHELX instruction file (.res / .ins) carries a "LIST 6" record;
// PLATON expects LIST 4. Fires when such a record is present. Level C in the
// F385 reference report.
// ---------------------------------------------------------------------------
function test_767(ctx) {
    const { model } = ctx;
    const recs = parseResFile(model);
    for (const line of (recs.LIST || [])) {
        if (/^LIST\s+6\b/.test(line)) return [alert(ctx)];
    }
    return null;
}

// ---------------------------------------------------------------------------
// _883: Absent Datum for _atom_sites_solution_primary.
//
// PLATON fires when the tag is absent or undefined ('?') — the primary solution
// method (e.g. "Direct") was never recorded. Level G in the F385 reference.
// ---------------------------------------------------------------------------
function test_883(ctx) {
    const { model } = ctx;
    if (!hasValue(model, '_atom_sites_solution_primary')) return [alert(ctx)];
    return null;
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const variaTests = new Map([
    [699, test_699],
    [767, test_767],
    [883, test_883],
]);
