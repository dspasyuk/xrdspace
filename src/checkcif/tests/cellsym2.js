// checkcif — _1xx "cell/symmetry" validation tests (second batch).
//
// Semantics were cross-checked against the PLATON-2026 source
// (platon.f). Where the server's reference
// report disagrees with the 2026 source (observed for _007/_093/_167/_195),
// this port follows the 2026 source and the discrepancy is noted in comments.
//
// Deferred (needs engines/semantics not yet available):
//   _101/_102/_103  limited-precision coordinates (IPR(606) atom-class gate)
//   _104             reported vs derived crystal system (KRSYST pair)
//   _107.._109       twinning-matrix tests (need twin law input)
//   _110.._116       ADDSYM tests (need the ADDSYM engine)
//   _119.._129       symmetry-syntax tests (need CCIF field mapping)
//   _152/_155/_156/_158  cell-reduction tests (need Niggli reduction)
//   _161/_162/_163   no PLA236 call sites in PLATON-2026 (vestigial)
//   _170             insufficient coordinate loop (KN semantics unclear)

import { makeAlert, renderMessage } from '../engine.js';
import { levelFor } from '../levels.js';
import { hasValue, getTag, getNum, countAtoms, parseResFile, crystalSystemFromIt } from './helpers.js';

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

/** Leading numeric fields of a SHELX res record (Fortran list-directed READ). */
function leadingNumerics(line) {
    const tokens = String(line).trim().split(/\s+/);
    const nums = [];
    for (let i = 1; i < tokens.length; i++) {
        const t = tokens[i].replace(/,/g, '');
        if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) nums.push(parseFloat(t));
        else break;
    }
    return nums;
}

/** Crystal system of the model (from the IT number), or null. */
function crystalSystem(model) {
    return crystalSystemFromIt(model.spaceGroup?.number ?? null);
}

// ---------------------------------------------------------------------------
// Embedded .res file record counters — fire when count > 0, $I = count.
// ---------------------------------------------------------------------------

function makeResCounterTest(keyword, opts = {}) {
    return function (ctx) {
        const recs = parseResFile(ctx.model);
        const lines = recs[keyword] || [];
        let n = 0;
        if (opts.filter) {
            for (let i = 0; i < lines.length; i++) {
                if (opts.filter(lines[i])) n++;
            }
        } else {
            n = lines.length;
        }
        if (n > 0) return [alert(ctx, null, { i: n })];
        return null;
    };
}

// _169: AFIX records with mode 1 specifically ("AFIX 1 Recds").
function test_169(ctx) {
    const recs = parseResFile(ctx.model);
    const lines = recs['AFIX'] || [];
    let n = 0;
    for (let i = 0; i < lines.length; i++) {
        const nums = leadingNumerics(lines[i]);
        if (nums.length > 0 && nums[0] === 1) n++;
    }
    if (n > 0) return [alert(ctx, null, { i: n })];
    return null;
}

const test_168 = makeResCounterTest('EXYZ');
const test_171 = makeResCounterTest('EADP');
const test_172 = makeResCounterTest('DFIX');
const test_173 = makeResCounterTest('DANG');
const test_174 = makeResCounterTest('FLAT');
const test_175 = makeResCounterTest('SAME');
const test_176 = makeResCounterTest('SADI');
const test_177 = makeResCounterTest('DELU');
const test_178 = makeResCounterTest('SIMU');
const test_179 = makeResCounterTest('CHIV');
const test_186 = makeResCounterTest('ISOR');
const test_187 = makeResCounterTest('RIGU');

// ---------------------------------------------------------------------------
// Non-default restraint values — PLATON fires per record per offending field.
// Defaults (from platon.f): DFIX/DANG sigma 0.02; SIMU 0.04; SAME 0.02/0.04;
// RIGU 0.004; SADI 0.02; DELU 0.01; DEFS 0.02/0.1/0.01/0.04/1.0.
// A field of 0 means "absent" (never fires).
// ---------------------------------------------------------------------------

function makeNonDefaultTest(keyword, fieldDefaults) {
    // fieldDefaults: array indexed by field number (1-based via [i-1]);
    // null => field not checked.
    return function (ctx) {
        const recs = parseResFile(ctx.model);
        const lines = recs[keyword] || [];
        const out = [];
        for (let i = 0; i < lines.length; i++) {
            const nums = leadingNumerics(lines[i]);
            for (let f = 1; f <= fieldDefaults.length; f++) {
                const def = fieldDefaults[f - 1];
                if (def === null) continue;
                const v = nums.length >= f ? nums[f - 1] : 0;
                if (v !== 0 && v !== def) {
                    out.push(alert(ctx, null, { f: v }));
                }
            }
        }
        return out.length > 0 ? out : null;
    };
}

const test_167 = makeNonDefaultTest('DANG', [null, 0.02]);   // DANG: checks field 2
const test_195 = makeNonDefaultTest('DFIX', [null, 0.02]);   // DFIX: checks field 2
const test_188 = makeNonDefaultTest('SIMU', [0.04]);
const test_189 = makeNonDefaultTest('SAME', [0.02, 0.04]);
const test_190 = makeNonDefaultTest('RIGU', [0.004, 0.004]);
const test_191 = makeNonDefaultTest('SADI', [0.02]);
const test_192 = makeNonDefaultTest('DELU', [0.01, 0.01]);
const test_194 = makeNonDefaultTest('DEFS', [0.02, 0.1, 0.01, 0.04, 1.0]);

// _196: No TEMP record in the embedded .res and CIF temperature NE 293 K.
// PLATON: IF (ITEMP == -2 .AND. IPR(310) /= 293) — ITEMP=-2 means no TEMP
// record; IPR(310) is the CIF-reported temperature.
function test_196(ctx) {
    const { model } = ctx;
    const recs = parseResFile(model);
    const hasTemp = (recs['TEMP'] || []).length > 0;
    if (hasTemp) return null;
    const temp = model.experimental?.temperature;
    if (temp == null || temp !== 293) {
        return [alert(ctx, null, { i: 293 })];
    }
    return null;
}

// ---------------------------------------------------------------------------
// Cell / symmetry tests
// ---------------------------------------------------------------------------

// _100: Non-Integer Z value Reported in the CIF.
function test_100(ctx) {
    const z = getNum(ctx.model, '_cell_formula_units_Z');
    if (z == null) return null;
    if (!Number.isInteger(z)) {
        return [alert(ctx, null, { f: z })];
    }
    return null;
}

// _105: CIF and RES reported wavelengths inconsistent.
// PLATON: first number of the res CELL line vs the CIF wavelength; fires when
// |difference| > 0.0001.
function test_105(ctx) {
    const { model } = ctx;
    const recs = parseResFile(model);
    const cellLines = recs['CELL'] || [];
    if (cellLines.length === 0) return null;
    const cifWl = model.experimental?.wavelength;
    if (cifWl == null || cifWl <= 0) return null;
    const nums = leadingNumerics(cellLines[0]);
    if (nums.length === 0) return null;
    if (Math.abs(cifWl - nums[0]) > 0.0001) {
        return [alert(ctx)];
    }
    return null;
}

// Cell esd accessor: parse "7.4010(15)" -> {value, esd, decimals}.
function cellParamEsds(model) {
    const tags = ['_cell_length_a', '_cell_length_b', '_cell_length_c',
        '_cell_angle_alpha', '_cell_angle_beta', '_cell_angle_gamma'];
    const out = [];
    for (const tag of tags) {
        const raw = getTag(model, tag);
        if (raw === undefined || raw === null) { out.push(null); continue; }
        const s = String(raw).trim();
        const m = /^([+-]?[\d.]+)\s*\(\s*(\d+)\s*\)/.exec(s);
        if (!m) { out.push(null); continue; }
        const value = parseFloat(m[1]);
        const esd = parseInt(m[2], 10) / Math.pow(10, (m[1].split('.')[1] || '').length);
        out.push({ value, esd, decimals: (m[1].split('.')[1] || '').length });
    }
    return out;
}

// _147: s.u. on symmetry-constrained cell angle(s).
// PLATON (monoclinic branch): cell is monoclinic (alpha==90, gamma==90,
// beta!=90) and esd reported on alpha or gamma. (Orthorhombic/tetragonal/
// cubic branches: any angle esd != 0.)
function test_147(ctx) {
    const { model } = ctx;
    const sys = crystalSystem(model);
    if (sys !== 'monoclinic' && sys !== 'orthorhombic' && sys !== 'tetragonal' && sys !== 'cubic') return null;
    const p = cellParamEsds(model);
    const al = p[3], be = p[4], ga = p[5];
    if (sys === 'monoclinic') {
        // require the monoclinic cell condition alpha==90, gamma==90, beta!=90
        const cond = al && be && ga
            && al.value === 90 && ga.value === 90 && be.value !== 90;
        if (!cond) return null;
        if ((al.esd !== 0) || (ga.esd !== 0)) return [alert(ctx)];
        return null;
    }
    // orthorhombic/tetragonal/cubic: any angle esd != 0
    if ((al && al.esd !== 0) || (be && be.esd !== 0) || (ga && ga.esd !== 0)) {
        return [alert(ctx)];
    }
    return null;
}

// _153: the s.u.'s on the cell axes are equal (triclinic/monoclinic/
// orthorhombic branches; PLATON also gates on AXISRAT=(max-min)/min > 0.5).
function test_153(ctx) {
    const { model } = ctx;
    const sys = crystalSystem(model);
    if (sys !== 'triclinic' && sys !== 'monoclinic' && sys !== 'orthorhombic') return null;
    const p = cellParamEsds(model);
    const a = p[0], b = p[1], c = p[2];
    if (!a || !b || !c) return null;
    if (a.esd <= 0.00001) return null;
    // AXISRAT gate (platon.f line 42791): (AXISMAX-AXISMIN)/AXISMIN > 0.5
    const lengths = [model.cell.a, model.cell.b, model.cell.c].filter((v) => v != null && v > 0);
    if (lengths.length === 3) {
        const mx = Math.max(...lengths), mn = Math.min(...lengths);
        if ((mx - mn) / mn <= 0.5) return null;
    }
    if (a.esd === b.esd && b.esd === c.esd) {
        return [alert(ctx, null, { f: a.esd })];
    }
    return null;
}

// _154: the s.u.'s on the cell angles are equal (PLATON checks this in the
// triclinic branch). Reference report (P-1, angle esds all 0.03) fires it.
function test_154(ctx) {
    const { model } = ctx;
    const sys = crystalSystem(model);
    if (sys !== 'triclinic') return null;
    const p = cellParamEsds(model);
    const al = p[3], be = p[4], ga = p[5];
    if (!al || !be || !ga) return null;
    if (al.esd <= 0) return null;
    if (al.esd === be.esd && be.esd === ga.esd) {
        return [alert(ctx, null, { f: al.esd })];
    }
    return null;
}

// _157: Non-standard monoclinic beta angle less than 90 degrees.
function test_157(ctx) {
    const { model } = ctx;
    if (crystalSystem(model) !== 'monoclinic') return null;
    const beta = model.cell.beta;
    if (beta != null && beta < 90) {
        return [alert(ctx, null, { f: beta })];
    }
    return null;
}

// _159: The beta angle deviates from 90 for monoclinic (unique axis not b).
// PLATON: monoclinic branch, N90==1 (exactly one angle != 90), beta != 90 and
// the Hall symbol contains no 'y' (IYUNK==0). Unique-axis-b Hall symbols
// ("P 2y", "P 2yb", "-C 2yc" ...) contain 'y' and do not fire.
function test_159(ctx) {
    const { model } = ctx;
    if (crystalSystem(model) !== 'monoclinic') return null;
    const cell = model.cell;
    const angles = [cell.alpha, cell.beta, cell.gamma];
    let n90 = 0, mset = 0;
    for (let i = 0; i < 3; i++) {
        if (angles[i] != null && angles[i] !== 90) { n90++; mset = i + 1; }
    }
    if (n90 !== 1) return null;
    if (cell.beta == null || cell.beta === 90) return null;
    // Hall symbol check: fire only when no 'y' (unique axis not b).
    const hall = getTag(model, '_symmetry_space_group_name_hall')
        ?? model.spaceGroup?.entry?.hs;
    if (typeof hall === 'string') {
        if (hall.toLowerCase().includes('y')) return null;
    }
    // Hall symbol unknown -> do not fire (conservative; avoids mass false
    // positives on standard unique-axis-b settings).
    if (hall === undefined || hall === null) return null;
    void mset;
    return [alert(ctx)];
}

// _180: Check cell rounding: # of values ending with 0.
// PLATON: per cell parameter, when esd > 0 and the value (scaled to its
// reported decimals) is divisible by 10, count it; fires when count > 2.
// Special case: esd == 10 is not counted.
function test_180(ctx) {
    const { model } = ctx;
    const tags = ['_cell_length_a', '_cell_length_b', '_cell_length_c',
        '_cell_angle_alpha', '_cell_angle_beta', '_cell_angle_gamma'];
    let nzero = 0;
    for (const tag of tags) {
        const raw = getTag(model, tag);
        if (raw === undefined || raw === null) continue;
        const s = String(raw).trim();
        const m = /^([+-]?[\d.]+)\s*\(\s*(\d+)\s*\)/.exec(s);
        if (!m) continue;
        const esd = parseInt(m[2], 10);
        if (esd === 10) continue; // PLATON special case
        if (esd <= 0) continue;
        const valueStr = m[1];
        const decimals = (valueStr.split('.')[1] || '').length;
        const value = parseFloat(valueStr);
        const scaled = Math.round(value * Math.pow(10, decimals));
        if (scaled % 10 === 0) nzero++;
    }
    if (nzero > 2) {
        return [alert(ctx, null, { i: nzero })];
    }
    return null;
}

// ---------------------------------------------------------------------------
// Coordinate-esd tests
// ---------------------------------------------------------------------------

// _160: max(sig)/min(sig) ratio of x,y,z coordinate s.u.'s > 3 (non-H atoms).
// PLATON scales the fractional esds by the cell lengths (esd_x*a etc.) before
// taking the ratio.
function test_160(ctx) {
    const { model } = ctx;
    const a = model.cell.a, b = model.cell.b, c = model.cell.c;
    const out = [];
    for (const atom of model.atoms) {
        if (!atom.element || atom.element === 'H' || atom.element === 'D') continue;
        const xs = atom.xStd, ys = atom.yStd, zs = atom.zStd;
        if (xs == null || ys == null || zs == null) continue;
        const ex = xs * (a ?? 1), ey = ys * (b ?? 1), ez = zs * (c ?? 1);
        const vals = [ex, ey, ez];
        let mn = Infinity, mx = -Infinity;
        for (const v of vals) { if (v < mn) mn = v; if (v > mx) mx = v; }
        if (mn <= 0) continue;
        const ratio = mx / mn;
        if (ratio > 3.0) {
            out.push(alert(ctx, null, { a: atom.label, f: ratio, atoms: [atom] }));
        }
    }
    return out.length > 0 ? out : null;
}

// _164: Nr. of refined C-H H-atoms in a heavy-atom structure.
// PLATON: fires when IPR(474) > 0 (refined C-H H atoms) and NHEAVY > 18.
// "Refined" H atoms are taken as calc_flag='d'; the C parent is inferred from
// the SHELX label suffix. Provisional.
function test_164(ctx) {
    const { model } = ctx;
    let nRefinedCH = 0;
    for (const atom of model.atoms) {
        if (!atom.element || (atom.element !== 'H' && atom.element !== 'D')) continue;
        if (atom.calcFlag !== 'd') continue;
        const m = /^H\d+([A-Za-z])/.exec(atom.label || '');
        const parent = m ? m[1].toUpperCase() : '';
        if (parent === 'C') nRefinedCH++;
    }
    const nHeavy = countAtoms(model, 'element', (el) => el != null && el !== 'H' && el !== 'D');
    if (nRefinedCH > 0 && nHeavy > 18) {
        return [alert(ctx, null, { i: nRefinedCH })];
    }
    return null;
}

// _165: Nr. of status R-flagged non-hydrogen atoms.
// PLATON: fires when IPR(164) > 0 — non-H atoms whose refinement-flag status
// is 'R'. Taken as _atom_site_refinement_flags_posn == 'R'. Provisional.
function test_165(ctx) {
    const { model } = ctx;
    let n = 0;
    for (const atom of model.atoms) {
        if (!atom.element || atom.element === 'H' || atom.element === 'D') continue;
        if (atom.posFlag === 'R') n++;
    }
    if (n > 0) {
        return [alert(ctx, null, { i: n })];
    }
    return null;
}

// _166: s.u.'s given on coordinates for calc-flagged atoms.
// "Calc-flagged" means _atom_site_calc_flag = 'calc' (position CALCULATED,
// e.g. riding-model H), NOT merely "calc_flag present". Refined atoms carry
// calc_flag = 'd' and normally have coordinate s.u.'s, so counting them made
// this fire on every structure (over-fire on F385 & DE2AS_a, confirmed against
// genuine PLATON which stays silent). Only 'calc' atoms with coordinate s.u.'s
// are inconsistent and worth a note.
function test_166(ctx) {
    const { model } = ctx;
    let n = 0;
    for (const atom of model.atoms) {
        if (atom.calcFlag !== 'calc') continue;
        if (atom.xStd != null || atom.yStd != null || atom.zStd != null) n++;
    }
    if (n > 0) {
        return [alert(ctx, null, { i: n })];
    }
    return null;
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const cellsym2Tests = new Map([
    [100, test_100],
    [105, test_105],
    [147, test_147],
    [153, test_153],
    [154, test_154],
    [157, test_157],
    [159, test_159],
    [160, test_160],
    [164, test_164],
    [165, test_165],
    [166, test_166],
    [167, test_167],
    [168, test_168],
    [169, test_169],
    [171, test_171],
    [172, test_172],
    [173, test_173],
    [174, test_174],
    [175, test_175],
    [176, test_176],
    [177, test_177],
    [178, test_178],
    [179, test_179],
    [180, test_180],
    [186, test_186],
    [187, test_187],
    [188, test_188],
    [189, test_189],
    [190, test_190],
    [191, test_191],
    [192, test_192],
    [194, test_194],
    [195, test_195],
    [196, test_196],
]);
