// checkcif — _1xx cell / symmetry validation tests (first batch).
//
// Covers: crystal-system vs cell-geometry consistency (_130–_140), symmetry
// tag presence (_122, _125), cell volume consistency (_150, _151), and
// measurement temperature / missing-datum checks (_193–_199).
//
// Tolerances for "exactly equal / exactly 90°" checks are PROVISIONAL and will
// be calibrated against reference PLATON output.

import { makeAlert, renderMessage } from '../engine.js';
import { levelFor } from '../levels.js';
import { hasValue, getTag, getNum, getProgramId } from './helpers.js';
import { parseNumEsd, cellVolume } from '../model.js';

function alert(ctx, msg, extra = {}) {
    const { def, num } = ctx;
    const template = msg ?? (def ? def.message : '');
    return makeAlert(def, {
        level: extra.level ?? levelFor(num ?? def?.num, def),
        msg: renderMessage(template, extra),
        num: num ?? def?.num,
        ...extra,
    });
}

// Provisional tolerances (calibration pending).
const ANG_TOL = 0.5;        // degrees, for "should be 90/120" and angle equality
const LEN_REL_TOL = 0.002;  // relative (0.2%), for length equality

/** Get the reported crystal system (lowercased), or null. */
function crystalSystem(model) {
    const v = getTag(model, '_space_group_crystal_system');
    if (v === undefined || v === null) return null;
    const s = String(v).trim().toLowerCase().replace(/^['"]|['"]$/g, '');
    return s === '' || s === '.' || s === '?' ? null : s;
}

/** True if two lengths are equal within tolerance. */
function lengthsEqual(a, b) {
    if (a == null || b == null) return true;
    const m = Math.max(Math.abs(a), Math.abs(b), 1e-9);
    return Math.abs(a - b) / m <= LEN_REL_TOL;
}

/** True if an angle equals the target within tolerance. */
function angleIs(v, target) {
    if (v == null) return true;
    return Math.abs(v - target) <= ANG_TOL;
}

// ---------------------------------------------------------------------------
// Crystal-system vs cell-geometry consistency (_130–_140)
// ---------------------------------------------------------------------------

// _130: cubic — a, b, c differ.
function test_130(ctx) {
    const { model } = ctx;
    if (crystalSystem(model) !== 'cubic') return null;
    const { a, b, c } = model.cell;
    if (!(lengthsEqual(a, b) && lengthsEqual(b, c))) return [alert(ctx)];
    return null;
}

// _131: cubic — alpha, beta, gamma should be 90°.
function test_131(ctx) {
    const { model } = ctx;
    if (crystalSystem(model) !== 'cubic') return null;
    const { alpha, beta, gamma } = model.cell;
    if (!(angleIs(alpha, 90) && angleIs(beta, 90) && angleIs(gamma, 90))) return [alert(ctx)];
    return null;
}

// _132: trigonal/hexagonal — a and b differ.
function test_132(ctx) {
    const { model } = ctx;
    const cs = crystalSystem(model);
    if (cs !== 'trigonal' && cs !== 'hexagonal' && cs !== 'rhombohedral') return null;
    const { a, b } = model.cell;
    if (!lengthsEqual(a, b)) return [alert(ctx)];
    return null;
}

// _133: trigonal/hexagonal — alpha and beta should be 90°.
function test_133(ctx) {
    const { model } = ctx;
    const cs = crystalSystem(model);
    if (cs !== 'trigonal' && cs !== 'hexagonal') return null;
    const { alpha, beta } = model.cell;
    if (!(angleIs(alpha, 90) && angleIs(beta, 90))) return [alert(ctx)];
    return null;
}

// _134: trigonal/hexagonal — gamma should be 120°.
function test_134(ctx) {
    const { model } = ctx;
    const cs = crystalSystem(model);
    if (cs !== 'trigonal' && cs !== 'hexagonal') return null;
    if (!angleIs(model.cell.gamma, 120)) return [alert(ctx)];
    return null;
}

// _135: tetragonal — a and b should be equal.
function test_135(ctx) {
    const { model } = ctx;
    if (crystalSystem(model) !== 'tetragonal') return null;
    if (!lengthsEqual(model.cell.a, model.cell.b)) return [alert(ctx)];
    return null;
}

// _136: tetragonal — alpha, beta, gamma should be 90°.
function test_136(ctx) {
    const { model } = ctx;
    if (crystalSystem(model) !== 'tetragonal') return null;
    const { alpha, beta, gamma } = model.cell;
    if (!(angleIs(alpha, 90) && angleIs(beta, 90) && angleIs(gamma, 90))) return [alert(ctx)];
    return null;
}

// _137: orthorhombic — alpha, beta, gamma should be 90°.
function test_137(ctx) {
    const { model } = ctx;
    if (crystalSystem(model) !== 'orthorhombic') return null;
    const { alpha, beta, gamma } = model.cell;
    if (!(angleIs(alpha, 90) && angleIs(beta, 90) && angleIs(gamma, 90))) return [alert(ctx)];
    return null;
}

// _138: monoclinic — more than one angle unequal to 90°.
function test_138(ctx) {
    const { model } = ctx;
    if (crystalSystem(model) !== 'monoclinic') return null;
    const { alpha, beta, gamma } = model.cell;
    let nNon90 = 0;
    if (!angleIs(alpha, 90)) nNon90++;
    if (!angleIs(beta, 90)) nNon90++;
    if (!angleIs(gamma, 90)) nNon90++;
    if (nNon90 > 1) return [alert(ctx)];
    return null;
}

// _139: rhombohedral — a, b, c not all exactly equal.
function test_139(ctx) {
    const { model } = ctx;
    if (crystalSystem(model) !== 'rhombohedral') return null;
    const { a, b, c } = model.cell;
    if (!(lengthsEqual(a, b) && lengthsEqual(b, c))) return [alert(ctx)];
    return null;
}

// _140: rhombohedral — alpha, beta, gamma not all equal.
function test_140(ctx) {
    const { model } = ctx;
    if (crystalSystem(model) !== 'rhombohedral') return null;
    const { alpha, beta, gamma } = model.cell;
    const vals = [alpha, beta, gamma].filter(v => v != null);
    if (vals.length < 2) return null;
    const ref = vals[0];
    for (const v of vals) {
        if (Math.abs(v - ref) > ANG_TOL) return [alert(ctx)];
    }
    return null;
}

// ---------------------------------------------------------------------------
// Symmetry-tag presence (_122, _125)
// ---------------------------------------------------------------------------

// _122: no _symmetry_space_group_name_H-M given.
function test_122(ctx) {
    const { model } = ctx;
    const has = hasValue(model, '_symmetry_space_group_name_h-m')
        || hasValue(model, '_space_group_name_h-m_alt')
        || hasValue(model, '_space_group_name_h-m');
    if (!has) return [alert(ctx)];
    return null;
}

// _125: no _symmetry_space_group_name_Hall given.
function test_125(ctx) {
    const { model } = ctx;
    const has = hasValue(model, '_symmetry_space_group_name_hall')
        || hasValue(model, '_space_group_name_hall');
    if (!has) return [alert(ctx)];
    return null;
}

// ---------------------------------------------------------------------------
// Cell volume consistency (_150, _151)
// ---------------------------------------------------------------------------

// _150: volume as calculated differs from that given.
function test_150(ctx) {
    const { model } = ctx;
    const repTok = getTag(model, '_cell_volume');
    const rep = getNum(model, '_cell_volume');
    if (rep == null) return null;
    const calc = cellVolume(model.cell.a, model.cell.b, model.cell.c,
        model.cell.alpha, model.cell.beta, model.cell.gamma);
    if (calc == null) return null;
    // Tolerance: allow the reported esd, else a small relative tolerance.
    const esd = parseNumEsd(repTok)?.esd ?? 0;
    const tol = Math.max(esd, 1e-3 * Math.abs(rep));
    if (Math.abs(calc - rep) > tol) return [alert(ctx, undefined, { f: calc - rep })];
    return null;
}

// _151: no su (esd) given on volume.
function test_151(ctx) {
    const parsed = parseNumEsd(getTag(ctx.model, '_cell_volume'));
    if (parsed && parsed.esd != null) return null;
    return [alert(ctx)];
}

// _152: the supplied (reported) volume s.u. differs from the calculated one.
//
// PLATON (platon.f 43232-43253) propagates the six cell-parameter s.u.'s into a
// volume s.u. (GEN068, platon.f 151616-151685: perturb each parameter by its
// s.u., accumulate the root-sum-of-squares of the volume deviations, sqrt), then
// rounds both the calculated and the reported volume s.u. to a
// mantissa/decimal-count form (GEN041, platon.f 149800-149866, round option
// IPR(68)=2, 3 relevant decimals) and fires when the scaled mantissa difference
// exceeds one unit:
//     IYUNK = MAX(calc_ndec, rep_ndec)
//     YUNK  = calc_mant·10^(IYUNK−calc_ndec) − rep_mant·10^(IYUNK−rep_ndec)
//     |YUNK| > 1  ->  ALERT.
// It requires a calculated s.u. > 0 and a reported volume s.u. > 0 (a missing
// reported s.u. is PLAT151's concern). The IPR(522)==0 guard is a run-once latch
// (set right after the check) and is always true for a single-pass validation.
// Level G (calibrated on F385: calc s.u. 0.66 -> mant 7 vs reported 0.5 -> mant
// 5, |YUNK| = 2 fires; DE2AS_a: calc 2.06 -> mant 2 vs reported 2 -> mant 2,
// YUNK = 0 silent).
// NOTE: the volume is evaluated with the general triclinic formula (GEN163 K=1),
// which reduces exactly to the crystal-system formula for constrained cells; only
// parameters carrying an s.u. are perturbed, so constrained angles (no s.u.) are
// left untouched. Exact for P1/P-1 (both references); a tetragonal cell that
// reports b = a with its own s.u. would perturb both and slightly overestimate.
function test_152(ctx) {
    const { model } = ctx;
    const rep = parseNumEsd(getTag(model, '_cell_volume'));
    if (!rep || rep.value == null || !(rep.esd > 0)) return null;
    const tags = ['_cell_length_a', '_cell_length_b', '_cell_length_c',
        '_cell_angle_alpha', '_cell_angle_beta', '_cell_angle_gamma'];
    const cell = [], esds = [];
    for (const t of tags) {
        const p = parseNumEsd(getTag(model, t));
        if (!p || p.value == null) return null;   // need a complete cell
        cell.push(p.value);
        esds.push(p.esd > 0 ? p.esd : 0);
    }
    // GEN068: volume s.u. by perturbing each parameter by its own s.u.
    const base = cellVolume(cell[0], cell[1], cell[2], cell[3], cell[4], cell[5]);
    if (base == null) return null;
    let sv = 0;
    for (let i = 0; i < 6; i++) {
        if (esds[i] > 0) {
            const pert = cell.slice();
            pert[i] += esds[i];
            const vp = cellVolume(pert[0], pert[1], pert[2], pert[3], pert[4], pert[5]);
            if (vp == null) return null;
            sv += (base - vp) ** 2;
        }
    }
    const calcSu = Math.sqrt(sv);
    if (!(calcSu > 0)) return null;
    // GEN041 rounding (round option IPR(68) = 2, 3 relevant decimals): scale the
    // s.u. until its leading digit is >= 2, then report mantissa + decimal count.
    const round = (sx) => {
        let n = 0, xm = 1.0;
        while (n < 3) {
            if (Math.trunc(sx * xm + 0.051) < 2) { xm *= 10; n += 1; } else break;
        }
        return { mant: Math.max(1, Math.round(sx * xm)), ndec: n };
    };
    const calc = round(calcSu);
    const rp = round(rep.esd);
    const iyunk = Math.max(calc.ndec, rp.ndec);
    const yunk = calc.mant * 10 ** (iyunk - calc.ndec)
        - rp.mant * 10 ** (iyunk - rp.ndec);
    if (Math.abs(yunk) > 1) {
        return [alert(ctx, undefined, { i: Math.abs(Math.round(yunk)) })];
    }
    return null;
}

// ---------------------------------------------------------------------------
// Temperature / missing-datum checks (_193–_199)
// ---------------------------------------------------------------------------

// _193: cell and diffraction temperatures differ.
function test_193(ctx) {
    const { model } = ctx;
    const tCell = getNum(model, '_cell_measurement_temperature');
    const tDifr = getNum(model, '_diffrn_ambient_temperature');
    if (tCell == null || tDifr == null) return null;
    if (Math.abs(tCell - tDifr) > 1.0) return [alert(ctx, undefined, { i: Math.round(Math.abs(tCell - tDifr)) })];
    return null;
}

// _183/_184/_185: missing cell-measurement data.
function makeMissingDatumTest(tag) {
    return function (ctx) {
        if (!hasValue(ctx.model, tag)) return [alert(ctx)];
        return null;
    };
}
const test_183 = makeMissingDatumTest('_cell_measurement_reflns_used');
const test_184 = makeMissingDatumTest('_cell_measurement_theta_min');
const test_185 = makeMissingDatumTest('_cell_measurement_theta_max');

// _197/_198: missing temperature.
const test_197 = makeMissingDatumTest('_cell_measurement_temperature');
const test_198 = makeMissingDatumTest('_diffrn_ambient_temperature');

// _199: reported _cell_measurement_temperature is a suspicious default.
//
// PLATON (platon.f 83054-83068): for non-CSD, non-powder data, fires when
// _cell_measurement_temperature (IPR(261); sentinel -999999 when absent) is
// present and equals a suspicious value — < 2 K, 293 K or 273 K. Level: G when
// the value is almost certainly a room-temperature default (ambient temperature
// missing/'?'/273 K, or a non-SHELXL-97 program reporting 293 K), otherwise C.
// The temperature is carried in the message via $I.
function test_199(ctx) {
    const m = ctx.model;
    const tempRaw = getNum(m, '_cell_measurement_temperature');   // IPR(261)
    const temp = tempRaw == null ? -999999 : Math.round(tempRaw);
    if (temp === -999999) return null;
    if (!(temp < 2 || temp === 293 || temp === 273)) return null;
    const ambRaw = getNum(m, '_diffrn_ambient_temperature');      // IPR(310)
    const amb = ambRaw == null ? -999999 : Math.round(ambRaw);
    let yunk = 0.5;
    if (Math.abs(amb) < 2 || amb === 273) yunk = -999;
    if (getProgramId(m) !== 1 && temp === 293) yunk = -999;       // IPR(725) /= 1
    const level = yunk === -999 ? 'G' : 'C';
    return [alert(ctx, undefined, { i: temp, level })];
}

// ---------------------------------------------------------------------------
// Cell-parameter esd (su) checks (_141–_149, _181–_182)
// ---------------------------------------------------------------------------

/** esd of a cell parameter tag, or null if absent/zero. */
function esdOf(model, tag) {
    const parsed = parseNumEsd(getTag(model, tag));
    return parsed ? parsed.esd : null;
}

// _141–_146: su on a cell parameter small or missing.
// PROVISIONAL: fires when the esd is absent (a parameter reported without an
// esd is suspect). "Small" thresholds pending calibration.
function makeCellEsdTest(tag) {
    return function (ctx) {
        const esd = esdOf(ctx.model, tag);
        if (esd == null) return [alert(ctx)];
        return null;
    };
}
const test_141 = makeCellEsdTest('_cell_length_a');
const test_142 = makeCellEsdTest('_cell_length_b');
const test_143 = makeCellEsdTest('_cell_length_c');
const test_144 = makeCellEsdTest('_cell_angle_alpha');
const test_145 = makeCellEsdTest('_cell_angle_beta');
const test_146 = makeCellEsdTest('_cell_angle_gamma');

// _148: su on the $A-axis is (too) large.
function test_148(ctx) {
    const { model } = ctx;
    // Report which axis has the largest relative esd; fire if it exceeds tol.
    const axes = [['a', '_cell_length_a'], ['b', '_cell_length_b'], ['c', '_cell_length_c']];
    let worst = null, worstName = '';
    for (const [name, tag] of axes) {
        const esd = esdOf(model, tag);
        const val = getNum(model, tag);
        if (esd == null || val == null) continue;
        const rel = esd / Math.abs(val);
        if (worst == null || rel > worst) { worst = rel; worstName = name; }
    }
    if (worst != null && worst > 0.02) return [alert(ctx, undefined, { a: worstName, f: worst })];
    return null;
}

// _149: su on the $A angle is too large.
function test_149(ctx) {
    const { model } = ctx;
    const angles = [['alpha', '_cell_angle_alpha'], ['beta', '_cell_angle_beta'], ['gamma', '_cell_angle_gamma']];
    let worst = null, worstName = '';
    for (const [name, tag] of angles) {
        const esd = esdOf(model, tag);
        if (esd == null) continue;
        if (worst == null || esd > worst) { worst = esd; worstName = name; }
    }
    if (worst != null && worst > 0.2) return [alert(ctx, undefined, { a: worstName, f: worst })];
    return null;
}

// _181: all angles exactly 90° in a monoclinic cell (suspect rounding / higher symmetry).
function test_181(ctx) {
    const { model } = ctx;
    if (crystalSystem(model) !== 'monoclinic') return null;
    const { alpha, beta, gamma } = model.cell;
    if (angleIs(alpha, 90) && angleIs(beta, 90) && angleIs(gamma, 90)) return [alert(ctx)];
    return null;
}

// _182: all angles with zero su in a monoclinic cell.
function test_182(ctx) {
    const { model } = ctx;
    if (crystalSystem(model) !== 'monoclinic') return null;
    const tags = ['_cell_angle_alpha', '_cell_angle_beta', '_cell_angle_gamma'];
    let allZero = true;
    for (const tag of tags) {
        const esd = esdOf(model, tag);
        if (esd != null && esd > 0) { allZero = false; break; }
    }
    if (allZero) return [alert(ctx)];
    return null;
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const cellSymTests = new Map([
    [122, test_122],
    [125, test_125],
    [130, test_130],
    [131, test_131],
    [132, test_132],
    [133, test_133],
    [134, test_134],
    [135, test_135],
    [136, test_136],
    [137, test_137],
    [138, test_138],
    [139, test_139],
    [140, test_140],
    [141, test_141],
    [142, test_142],
    [143, test_143],
    [144, test_144],
    [145, test_145],
    [146, test_146],
    [148, test_148],
    [149, test_149],
    [150, test_150],
    [151, test_151],
    [152, test_152],
    [181, test_181],
    [182, test_182],
    [183, test_183],
    [184, test_184],
    [185, test_185],
    [193, test_193],
    [197, test_197],
    [198, test_198],
    [199, test_199],
]);
