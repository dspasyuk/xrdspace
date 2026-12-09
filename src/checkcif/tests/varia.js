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
import { hasValue, getTag, getNum, parseResFile } from './helpers.js';
import { isCentrosymmetric } from './general2.js';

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
// _860: Number of Least-Squares Restraints exceeds the origin-fixation count.
//
// PLATON (platon.f 69895-69907) reads _refine_ls_number_restraints (IPR(273))
// and compares it against NORC, the number of nonzero origin-fixation
// components SGY(10..12) returned by SGSM(18)/SG13 (platon.f 146140-146148):
//     NORC = COUNT_i( NINT(SGY(9+i)) /= 0,  i = 1..3 )
// SG13 sets X(10..12) = 0 unless ICNTR == 1 (acentric); for acentric groups it
// accumulates 2^(I-1) over the nonzero rows of the origin-fixation matrix IORG.
// IORG starts as the identity matrix (SG22, platon.f 147173-147192), so for P1
// (acentric) X = (1, 2, 4), all nonzero -> NORC = 3. Centrosymmetric groups skip
// the accumulation -> NORC = 0. Fires when restraints > NORC; $I = restraint
// count. Level G (calibrated on F385: 4 restraints > 3 fires; DE2AS_a: 3 > 3
// silent). NOTE: the acentric -> NORC = 3 rule is exact for P1; space groups
// whose symmetry reduces the origin freedom (screw axes / fixed origin) can have
// a smaller IORG rank, so NORC may be lower there (documented approximation).
// ---------------------------------------------------------------------------
function test_860(ctx) {
    const { model } = ctx;
    const nRest = getNum(model, '_refine_ls_number_restraints');
    if (nRest == null) return null;
    const norc = isCentrosymmetric(model) ? 0 : 3;
    if (nRest > norc) {
        return [alert(ctx, undefined, { i: nRest })];
    }
    return null;
}

// ---------------------------------------------------------------------------
// _899: Outdated SHELXL version in _audit_creation_method.
//
// PLATON (platon.f 69711-69731) inspects _audit_creation_method:
//   - contains 'SHELXL-97' or 'SHELXL97'          -> $B = 'SHELXL-97 '
//   - contains 'SHELXL-20' and the two digits after
//     '-20' are '18' (i.e. SHELXL-2018)           -> $B = 'SHELXL2018'
// In both cases $A = '   2019/3' (the succeeding release). The message reads
// "$B is Outdated and Succeeded by SHELXL $A". Both reference CIFs are
// SHELXL-2018 (x/1 and x/3) -> fire. Level G (calibrated).
// ---------------------------------------------------------------------------
function test_899(ctx) {
    const { model } = ctx;
    const v = getTag(model, '_audit_creation_method');
    if (v === undefined || v === null) return null;
    const s = String(v);
    const NEW = '   2019/3';
    if (s.includes('SHELXL-97') || s.includes('SHELXL97')) {
        return [alert(ctx, undefined, { a: NEW, b: 'SHELXL-97 ' })];
    }
    const idx = s.indexOf('SHELXL-20');
    if (idx >= 0) {
        const start = idx + 'SHELXL-20'.length;
        if (s.slice(start, start + 2) === '18') {
            return [alert(ctx, undefined, { a: NEW, b: 'SHELXL2018' })];
        }
    }
    return null;
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const variaTests = new Map([
    [699, test_699],
    [767, test_767],
    [860, test_860],
    [883, test_883],
    [899, test_899],
]);
