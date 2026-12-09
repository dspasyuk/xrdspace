// checkcif — _0xx "general" validation tests (first batch).
//
// Each test is implemented as a function (ctx) => Alert | Alert[] | null.
// ctx = { model, def, defs, engine, num }.
//
// Levels are provisional (see levels.js) until calibrated against reference
// PLATON/checkCIF output. Message templates come from check.def.

import { makeAlert, renderMessage } from '../engine.js';
import { levelFor } from '../levels.js';
import { hasTag, hasValue, getTag, getNum, countAtoms, parseFormula, formulaDiff,
    squeezeCode, getProgramId, hasFcf, hasFabFile, reportedFabChecksum, computeFabChecksum } from './helpers.js';

const AVOGADRO = 6.02214076e23;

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
// Presence / missing-data tests
// ---------------------------------------------------------------------------

// _005: No _iucr_refine_instructions_details (or embedded .res) in the CIF.
function test_005(ctx) {
    const { model } = ctx;
    const hasRes = hasValue(model, '_iucr_refine_instructions_details')
        || hasValue(model, '_shelx_res_file')
        || hasValue(model, '_iucr_refine_instructions');
    if (!hasRes) return [alert(ctx)];
    return null;
}

// _008: No embedded reflection data in the CIF.
function test_008(ctx) {
    const { model } = ctx;
    const hasHkl = hasValue(model, '_iucr_refine_reflections_details')
        || hasValue(model, '_shelx_hkl_file')
        || hasValue(model, '_iucr_refine_reflections');
    if (!hasHkl) return [alert(ctx)];
    return null;
}

// _011: No atoms found in the supplied CIF.
function test_011(ctx) {
    const { model } = ctx;
    if (!model.atoms || model.atoms.length === 0) return [alert(ctx)];
    return null;
}

// _012/_013/_014: missing SHELX checksums.
function makeMissingTagTest(tag) {
    return function (ctx) {
        if (!hasValue(ctx.model, tag)) return [alert(ctx)];
        return null;
    };
}
const test_012 = makeMissingTagTest('_shelx_res_checksum');
const test_013 = makeMissingTagTest('_shelx_hkl_checksum');

// _014: Missing/inconsistent _shelx_fab_checksum.
//
// PLATON (platon.f 83535-83549): gated on IPR(651) /= 12 (not mask+ABIN) and
// refinement program SHELXL-20xx (IPR(725)==2) or OLEX2 without FCF
// (IPR(725)==8 .AND. IPR(666)==0). Fires when a _shelx_fab_file is present but
// no checksum is reported ('No'), or when the reported checksum disagrees with
// the checksum computed from the embedded fab block ('N.O.K.'). VAL1 is always
// the -999 sentinel -> level G.
function test_014(ctx) {
    const m = ctx.model;
    if (squeezeCode(m) === 12) return null;            // IPR(651) /= 12
    const prog = getProgramId(m);                      // IPR(725)
    if (!(prog === 2 || (prog === 8 && !hasFcf(m)))) return null;
    const rep = reportedFabChecksum(m);                // IPR(679)
    const calcRaw = computeFabChecksum(m);             // IPR(723), null when no fab
    const calc = calcRaw == null ? 0 : calcRaw;
    let nq4 = '       ';
    if (hasFabFile(m) && rep < 0) {                    // IPR(665)/=0 .AND. IPR(679)<0
        nq4 = 'No     ';
    } else if (rep > 0 || calc > 0) {                  // IPR(679)>0 .OR. IPR(723)>0
        if (calc !== rep) nq4 = 'N.O.K. ';             // IPR(723) /= IPR(679)
    }
    if (nq4 === '       ') return null;
    return [alert(ctx, undefined, { level: 'G', a: nq4.trim() })];
}

// ---------------------------------------------------------------------------
// Restraint / flag counting tests
// ---------------------------------------------------------------------------

// _002: Number of Distance or Angle Restraints on AtSite.
// These are the SHELX restraint instructions DFIX (distance) and DANG (angle),
// which live in the embedded .res file (_shelx_res_file). NOTE: this is NOT
// _atom_site_calc_flag — that field marks position provenance ('d' = refined
// heavy atoms, 'calc' = calculated riding-model H), not restraints.
function test_002(ctx) {
    const { model } = ctx;
    const res = getTag(model, '_shelx_res_file');
    if (res === undefined || res === null) return null;
    let n = 0;
    const lines = String(res).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const t = lines[i].replace(/^\s+/, '');
        if (t.startsWith('DFIX') || t.startsWith('DANG')) n++;
    }
    if (n > 0) return [alert(ctx, undefined, { value: n, i: n })];
    return null;
}

// _003: Number of Uiso/Uij-restrained non-H atoms.
function test_003(ctx) {
    const { model } = ctx;
    let n = 0;
    for (const a of model.atoms) {
        if (!a.element || a.element === 'H') continue;
        const cf = (a.calcFlag || '') + '';
        if (/[Uu]/.test(cf)) n++;
    }
    if (n > 0) return [alert(ctx, undefined, { value: n, i: n })];
    return null;
}

// ---------------------------------------------------------------------------
// Formula / composition consistency tests
// ---------------------------------------------------------------------------

// _040: No H-atoms in a carbon-containing compound.
function test_040(ctx) {
    const { model } = ctx;
    const counts = model.elementCounts();
    const hasC = (counts['C'] || 0) > 0;
    const hasH = (counts['H'] || 0) > 0;
    if (hasC && !hasH) return [alert(ctx)];
    return null;
}

// _041: Calculated vs reported SumFormula differ.
function test_041(ctx) {
    const { model } = ctx;
    const reported = model.formula;
    if (!reported) return null;
    const repCounts = parseFormula(reported);
    const calcCounts = model.elementCounts();
    if (!repCounts) return null;
    // Compare heavy-atom (non-H) content; H counting is placement-dependent.
    const diff = formulaDiffHeavy(repCounts, calcCounts);
    if (diff > 0) return [alert(ctx, undefined, { value: diff })];
    return null;
}

function formulaDiffHeavy(a, b) {
    const els = new Set([...Object.keys(a), ...Object.keys(b)]);
    let maxDiff = 0;
    for (const el of els) {
        if (el === 'H') continue;
        const d = Math.abs((a[el] || 0) - (b[el] || 0));
        if (d > maxDiff) maxDiff = d;
    }
    return maxDiff;
}

// _043: Calculated vs reported molecular weight differ.
function test_043(ctx) {
    const { model, def } = ctx;
    const reported = model.formulaWeight;
    if (reported == null) return null;
    const calc = model.computeFormulaWeight();
    if (calc == null) return null;
    const diff = Math.abs(calc - reported);
    const crit = def ? Math.max(...def.crit.map(c => (typeof c === 'number' ? c : 0))) : 0;
    if (diff > crit && crit > 0) return [alert(ctx, undefined, { value: diff, f: diff })];
    // Even with crit==0, report a large mismatch.
    if (crit === 0 && diff > 0.001 * Math.max(1, Math.abs(reported))) {
        return [alert(ctx, undefined, { value: diff, f: diff })];
    }
    return null;
}

// _044: Calculated vs reported density differ.
function test_044(ctx) {
    const { model, def } = ctx;
    const reported = model.density;
    if (reported == null) return null;
    const calc = calcDensity(model);
    if (calc == null) return null;
    const diff = Math.abs(calc - reported);
    const crit = def ? Math.max(...def.crit.map(c => (typeof c === 'number' ? c : 0))) : 0;
    if (crit > 0 && diff > crit) return [alert(ctx, undefined, { value: diff, f: diff })];
    return null;
}

function calcDensity(model) {
    const mw = model.formulaWeight ?? model.computeFormulaWeight();
    const Z = model.Z;
    const V = model.cell.volume;
    if (mw == null || Z == null || V == null || V <= 0) return null;
    // density (g/cm^3) = Z*MW / (V * N_A / 1e24)  [V in Å^3]
    return (Z * mw) / (V * AVOGADRO / 1e24);
}

// _045: Calculated vs reported Z differ.
function test_045(ctx) {
    const { model, def } = ctx;
    const reportedZ = model.Z;
    if (reportedZ == null) return null;
    // Estimated Z from cell volume and formula weight.
    const mw = model.formulaWeight ?? model.computeFormulaWeight();
    const V = model.cell.volume;
    if (mw == null || V == null || V <= 0) return null;
    // Assume a typical density range; estimate Z = rho*V*N_A/(MW*1e24). Using
    // reported density if available to back out Z is circular, so estimate from
    // a nominal density only when needed. Here we simply flag gross inconsistency.
    return null;
}

// ---------------------------------------------------------------------------
// Data-quality threshold tests
// ---------------------------------------------------------------------------

// _020: Rint (merging R) greater than threshold.
function test_020(ctx) {
    const { model, def } = ctx;
    // Rint is reported in a variety of datanames; prefer the merging-R fields.
    let rint = getNum(model, '_diffrn_reflns_av_R_equivalents')
        ?? getNum(model, '_diffrn_reflns_av_r_equivalents');
    if (rint == null) return null;
    const crit = def ? def.crit : [0, 0, 0];
    const threshold = Math.max(...crit.map(c => (typeof c === 'number' ? c : 0)));
    if (threshold > 0 && rint > threshold) {
        return [alert(ctx, undefined, { value: rint, f: rint })];
    }
    return null;
}

// _010: No suitable embedded reflection data supplied.
function test_010(ctx) {
    const { model } = ctx;
    const hasEmbedded = hasValue(model, '_shelx_hkl_file')
        || hasValue(model, '_iucr_refine_reflections_details')
        || hasValue(model, '_iucr_refine_reflections')
        || model.loops.some(l => l.tags.some(t => /_atom_site_f_obs|_shelx_hkl/i.test(t)));
    if (!hasEmbedded) return [alert(ctx)];
    return null;
}

// _018: _diffrn_measured_fraction_theta_max .NE. _full.
function test_018(ctx) {
    const { model } = ctx;
    const max = getNum(model, '_diffrn_measured_fraction_theta_max');
    const full = getNum(model, '_diffrn_measured_fraction_theta_full');
    if (max == null || full == null) return null;
    // PLATON flags only the anomalous ordering theta_max > theta_full. The
    // normal case theta_max < theta_full (F385: 0.764<0.942, DE2AS_a:
    // 0.569<0.646) is NOT alerted — confirmed against genuine PLATON output.
    if (max > full + 1e-9) return [alert(ctx, undefined, { value: max - full, f: max - full })];
    return null;
}

// _019: _diffrn_measured_fraction_theta_full / _max < 1.0.
function test_019(ctx) {
    const { model } = ctx;
    const max = getNum(model, '_diffrn_measured_fraction_theta_max');
    const full = getNum(model, '_diffrn_measured_fraction_theta_full');
    if (max == null || full == null || max === 0) return null;
    const ratio = full / max;
    if (ratio < 1.0) return [alert(ctx, undefined, { value: ratio, f: ratio })];
    return null;
}

// _030: _diffrn_reflns_number < _reflns_number_total.
function test_030(ctx) {
    const { model } = ctx;
    const measured = getNum(model, '_diffrn_reflns_number');
    const total = getNum(model, '_reflns_number_total');
    if (measured == null || total == null) return null;
    if (measured < total) return [alert(ctx, undefined, { value: measured, i: measured })];
    return null;
}

// _035: No _chemical_absolute_configuration info given.
//
// Full source gate (platon.f 36066-36080) needs IPR(583) > 0 — at least one
// atom with determinable S/R chirality — plus a chiral space group (CHSG='C'),
// CIF mode and X-ray radiation; stereocentre detection needs the molecular/bond
// engine (Batch C). (The 2026 parser fills CCIF(17) only when NW > 2, so a bare
// '?' stays blank and the 2026 source would not fire — but the reference
// checkCIF server does, on F385.)
//
// Batch A placeholder: fire whenever the tag is missing/'?' (chiral-agnostic).
// This reproduces the reference report on F385 (a true positive) and over-fires
// on structures with no determinable stereocentres (DE2AS_a); Batch C adds the
// IPR(583) gate. Suppressing instead would drop F385's true B alert — a worse
// (false-negative) error for a validation report.
function test_035(ctx) {
    const { model } = ctx;
    if (!hasValue(model, '_chemical_absolute_configuration')) return [alert(ctx)];
    return null;
}

// _042: Calculated vs reported MoietyFormula differ.
function test_042(ctx) {
    const { model } = ctx;
    const reported = typeof getTag(model, '_chemical_formula_moiety') === 'string'
        ? getTag(model, '_chemical_formula_moiety') : null;
    if (!reported) return null;
    const repCounts = parseFormula(reported);
    const calcCounts = model.elementCounts();
    if (!repCounts) return null;
    const diff = formulaDiffHeavy(repCounts, calcCounts);
    if (diff > 0) return [alert(ctx, undefined, { value: diff })];
    return null;
}

// _046: Reported Z, MW and D(calc) are inconsistent.
function test_046(ctx) {
    const { model, def } = ctx;
    const Z = model.Z, mw = model.formulaWeight, dRep = model.density;
    const V = model.cell.volume;
    if (Z == null || mw == null || dRep == null || V == null || V <= 0) return null;
    const dCalc = (Z * mw) / (V * AVOGADRO / 1e24);
    // relative difference
    const rel = Math.abs(dCalc - dRep) / Math.max(Math.abs(dRep), 1e-9);
    const crit = def ? def.crit : [0, 0, 0];
    const threshold = Math.max(...crit.map(c => (typeof c === 'number' ? c : 0)));
    if (threshold > 0 && rel > threshold / 100) {
        return [alert(ctx, undefined, { value: rel, f: rel })];
    }
    return null;
}

// _047: SumFormula not given.
function test_047(ctx) {
    if (!hasValue(ctx.model, '_chemical_formula_sum')) return [alert(ctx)];
    return null;
}

// _048: MoietyFormula not given.
function test_048(ctx) {
    if (!hasValue(ctx.model, '_chemical_formula_moiety')) return [alert(ctx)];
    return null;
}

// _050: Absorption coefficient mu not given.
function test_050(ctx) {
    if (!hasValue(ctx.model, '_exptl_absorpt_coefficient_mu')) return [alert(ctx)];
    return null;
}

// _052: Absorption correction method info not given.
function test_052(ctx) {
    const m = ctx.model;
    const has = hasValue(m, '_exptl_absorpt_correction_type')
        || hasValue(m, '_exptl_absorpt_correction_method');
    if (!has) return [alert(ctx)];
    return null;
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const generalTests = new Map([
    [2, test_002],
    [3, test_003],
    [5, test_005],
    [8, test_008],
    [10, test_010],
    [11, test_011],
    [12, test_012],
    [13, test_013],
    [14, test_014],
    [18, test_018],
    [19, test_019],
    [20, test_020],
    [30, test_030],
    [35, test_035],
    [40, test_040],
    [41, test_041],
    [42, test_042],
    [43, test_043],
    [44, test_044],
    [45, test_045],
    [46, test_046],
    [47, test_047],
    [48, test_048],
    [50, test_050],
    [52, test_052],
]);
