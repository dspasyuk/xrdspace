// checkcif — _0xx "general" validation tests (second batch).
//
// Continues the _0xx category: presence checks, consistency checks, and
// threshold tests. Threshold semantics are provisional (see notes below) and
// will be calibrated against reference PLATON/checkCIF output.
//
// Threshold convention (provisional): each check.def criteria line carries three
// numeric thresholds [t1, t2, t3]. We fire when the measured value crosses the
// middle threshold (t2) in the test's "bad" direction (above for high-is-bad
// tests, below for low-is-bad tests). This mirrors PLATON's apparent use of the
// three thresholds as severity gradations; exact mapping pending calibration.

import { makeAlert, renderMessage } from '../engine.js';
import { levelFor } from '../levels.js';
import { atomicNumber } from '../model.js';
import { hasValue, getTag, getNum, parseFormula,
    absorptMethodCode, getTransmissionMax, getTransmissionMin, squeezeCode, hasFabFile,
    hasSqueezeContext } from './helpers.js';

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
// Shared constants / tables
// ---------------------------------------------------------------------------

// Characteristic X-ray wavelengths (Å) for common sealed-tube sources.
const STD_WAVELENGTHS = {
    cu: 1.5418,   // Cu Kα (weighted)
    mo: 0.71073,  // Mo Kα (weighted)
    ag: 0.5608,   // Ag Kα (approx.; Kα1 = 0.5594)
    ga: 1.1032,   // Ga Kα (approx.)
    cr: 2.291,    // Cr Kα
    fe: 1.936,    // Fe Kα
    co: 1.789,    // Co Kα
};

// Atomic numbers (for F000 = sum of electrons in a neutral formula).
const ATOMIC_NUMBER = {
    H: 1, He: 2, Li: 3, Be: 4, B: 5, C: 6, N: 7, O: 8, F: 9, Ne: 10,
    Na: 11, Mg: 12, Al: 13, Si: 14, P: 15, S: 16, Cl: 17, Ar: 18, K: 19,
    Ca: 20, Sc: 21, Ti: 22, V: 23, Cr: 24, Mn: 25, Fe: 26, Co: 27, Ni: 28,
    Cu: 29, Zn: 30, Ga: 31, Ge: 32, As: 33, Se: 34, Br: 35, Kr: 36, Rb: 37,
    Sr: 38, Y: 39, Zr: 40, Nb: 41, Mo: 42, Tc: 43, Ru: 44, Rh: 45, Pd: 46,
    Ag: 47, Cd: 48, In: 49, Sn: 50, Sb: 51, Te: 52, I: 53, Xe: 54, Cs: 55,
    Ba: 56, La: 57, Ce: 58, Pr: 59, Nd: 60, Sm: 61, Eu: 62, Gd: 63, Tb: 64,
    Dy: 65, Ho: 66, Er: 67, Tm: 68, Yb: 69, Lu: 70, Hf: 71, Ta: 72, W: 73,
    Re: 75, Os: 76, Ir: 77, Pt: 78, Au: 79, Hg: 80, Tl: 81, Pb: 82, Bi: 83,
    Po: 84, At: 85, Rn: 86, Fr: 87, Ra: 88, Ac: 89, Th: 90, Pa: 91, U: 92,
    Np: 93, Pu: 94, Am: 95, Cm: 96, Bk: 97, Cf: 98, Es: 99, Fm: 100,
    Md: 101, No: 102, Lr: 103,
};

/** True if any of the given tags has a defined value. */
function hasAny(model, tags) {
    for (const t of tags) if (hasValue(model, t)) return true;
    return false;
}

/** Is the space group centrosymmetric (inversion present in its ops)? */
export function isCentrosymmetric(model) {
    const ops = model.spaceGroup?.ops;
    if (!ops) return model.spaceGroup?.number != null && model.spaceGroup.number !== 1 && model.spaceGroup.number !== 2 ? true : false;
    for (const op of ops) {
        const s = String(op).replace(/\s+/g, '');
        if (s === '-x,-y,-z') return true;
    }
    return false;
}

/** True if the structure contains an element heavier than Si (Z > 14). */
function hasHeavyAtom(model) {
    for (const a of model.atoms) {
        const z = a.element ? ATOMIC_NUMBER[a.element] : null;
        if (z != null && z > 14) return true;
    }
    return false;
}

/** Parse an esd-bearing number token like "0.03(7)" -> {value, esd}. */
function parseEsdToken(tok) {
    if (tok === undefined || tok === null) return null;
    const s = String(tok).trim();
    if (s === '' || s === '.' || s === '?') return null;
    const m = s.match(/^([+-]?[\d.]+)(?:\((\d+)\))?$/);
    if (!m) return null;
    const value = Number(m[1]);
    if (!Number.isFinite(value)) return null;
    let esd = null;
    if (m[2] !== undefined) {
        const decimals = (m[1].split('.')[1] || '').length;
        esd = Number(m[2]) * Math.pow(10, -decimals);
    }
    return { value, esd };
}

/**
 * Expected number of UNIQUE reflections, PLATON-style:
 *   N_all = (32π/3)·V·(sinθmax/λ)³   (reciprocal-lattice points in sphere)
 *   N_unique = N_all / NSYM
 * (PLA086: CONST = 16·RGBL(5)·V/3 with RGBL(5) = 2π.)
 */
function expectedReflections(model) {
    const V = model.cell.volume;
    const wl = model.experimental.wavelength;
    const thetaMaxDeg = getNum(model, '_diffrn_reflns_theta_max');
    if (V == null || wl == null || thetaMaxDeg == null) return null;
    const thetaMax = thetaMaxDeg * Math.PI / 180;
    const s = Math.sin(thetaMax) / wl;          // sinθ/λ
    const nAll = (32 * Math.PI / 3) * V * s * s * s;
    const nsym = model.spaceGroup?.ops?.length || 1;
    return nAll / nsym;
}

// ---------------------------------------------------------------------------
// Presence checks
// ---------------------------------------------------------------------------

// _015: no F-record in the embedded SHELX hkl file.
function test_015(ctx) {
    const { model } = ctx;
    const hklRaw = getTag(model, '_shelx_hkl_file');
    if (hklRaw === undefined || hklRaw === null || String(hklRaw).trim() === '') {
        return [alert(ctx)];
    }
    // Embedded hkl present: check whether F-values (non-integer 4th column)
    // are recorded, i.e. the file is an F-record rather than an I-record.
    const lines = String(hklRaw).split(/\r?\n/);
    let nData = 0, nF = 0;
    for (const ln of lines) {
        const t = ln.trim();
        if (t === '' || t.startsWith('#') || t.startsWith(';')) continue;
        const cols = t.split(/\s+/);
        if (cols.length < 4) continue;
        const v4 = Number(cols[3]);
        if (!Number.isFinite(v4)) continue;
        nData++;
        if (!Number.isInteger(v4)) nF++;
    }
    if (nData > 0 && nF / nData < 0.5) return [alert(ctx)];
    return null;
}

// _016: No _shelx_fab_file record in a SHELXL20xy CIF.
//
// PLATON (platon.f 83550-83552): fires only when there is no _shelx_fab_file
// (IPR(665)==0) AND a SQUEEZE/MASK+ABIN context is present (IPR(651) > 10,
// i.e. code 11 or 12). Normal (non-solvent) refinements stay silent.
function test_016(ctx) {
    const m = ctx.model;
    if (!hasFabFile(m) && squeezeCode(m) > 10) return [alert(ctx)];
    return null;
}

// _025: Hmin..Lmax data incomplete or missing.
function test_025(ctx) {
    const { model } = ctx;
    const tags = [
        '_diffrn_reflns_limit_h_min', '_diffrn_reflns_limit_h_max',
        '_diffrn_reflns_limit_k_min', '_diffrn_reflns_limit_k_max',
        '_diffrn_reflns_limit_l_min', '_diffrn_reflns_limit_l_max',
    ];
    const missing = tags.filter(t => !hasValue(model, t));
    if (missing.length > 0) return [alert(ctx)];
    return null;
}

// _037/_038/_039: theta_full / measured-fraction tags not given.
function makePresenceTest(tag) {
    return function (ctx) {
        if (!hasValue(ctx.model, tag)) return [alert(ctx)];
        return null;
    };
}
const test_037 = makePresenceTest('_diffrn_reflns_theta_full');
const test_038 = makePresenceTest('_diffrn_measured_fraction_theta_max');
const test_039 = makePresenceTest('_diffrn_measured_fraction_theta_full');

// _053/_054/_055: crystal dimensions missing (or error).
function crystalSizeAlert(ctx, which) {
    const tag = `_exptl_crystal_size_${which}`;
    if (!hasValue(ctx.model, tag)) return [alert(ctx)];
    const v = getNum(ctx.model, tag);
    if (v != null && v <= 0) return [alert(ctx)];
    return null;
}
const test_053 = (ctx) => crystalSizeAlert(ctx, 'min');
const test_054 = (ctx) => crystalSizeAlert(ctx, 'mid');
const test_055 = (ctx) => {
    const a = crystalSizeAlert(ctx, 'max');
    if (a) return a;
    const mn = getNum(ctx.model, '_exptl_crystal_size_min');
    const mx = getNum(ctx.model, '_exptl_crystal_size_max');
    if (mn != null && mx != null && mx < mn) return [alert(ctx)];
    return null;
};

// _058/_059: transmission factor max/min missing.
//
// PLATON (platon.f 83108-83117): these are checked only when a real
// absorption-correction method is reported (IPR(485) > 0). When the method is
// '?' or absent (IPR(485) < 0) PLAT052 fires instead, so 058/059 stay silent.
// PAR(306)/PAR(307) default to the 999999 sentinel meaning "not reported".
function test_058(ctx) {
    const m = ctx.model;
    if (absorptMethodCode(m) <= 0) return null;   // IPR(485) > 0 required
    if (getTransmissionMax(m) == null) return [alert(ctx)];
    return null;
}
function test_059(ctx) {
    const m = ctx.model;
    if (absorptMethodCode(m) <= 0) return null;
    if (getTransmissionMin(m) == null) return [alert(ctx)];
    return null;
}

// _066: predicted (SHELX-estimated) and reported T-min/T-max identical.
function test_066(ctx) {
    const m = ctx.model;
    const predMin = getNum(m, '_shelx_estimated_absorpt_t_min');
    const predMax = getNum(m, '_shelx_estimated_absorpt_t_max');
    const repMin = getNum(m, '_exptl_absorpt_correction_t_min');
    const repMax = getNum(m, '_exptl_absorpt_correction_t_max');
    if (predMin == null || predMax == null || repMin == null || repMax == null) return null;
    if (Math.abs(predMin - repMin) < 1e-9 && Math.abs(predMax - repMax) < 1e-9) {
        return [alert(ctx)];
    }
    return null;
}

// _069: atom label without numerical part.
function test_069(ctx) {
    const bad = [];
    for (const a of ctx.model.atoms) {
        if (!a.label) continue;
        if (!/\d/.test(String(a.label))) bad.push(String(a.label));
    }
    if (bad.length > 0) return [alert(ctx, undefined, { a: bad.join(', ') })];
    return null;
}

// _070: duplicate atomic label.
function test_070(ctx) {
    const seen = new Map();
    const dups = [];
    for (const a of ctx.model.atoms) {
        if (!a.label) continue;
        const k = String(a.label);
        if (seen.has(k)) {
            if (!dups.includes(k)) dups.push(k);
        } else {
            seen.set(k, true);
        }
    }
    if (dups.length > 0) return [alert(ctx, undefined, { a: dups.join(', ') })];
    return null;
}

// _071: uninterpretable atom label (does not begin with an element symbol).
function test_071(ctx) {
    const bad = [];
    for (const a of ctx.model.atoms) {
        const lab = a.label ? String(a.label) : '';
        if (lab === '') continue;
        if (!/^[A-Za-z]/.test(lab)) bad.push(lab);
    }
    if (bad.length > 0) return [alert(ctx, undefined, { a: bad.join(', ') })];
    return null;
}

// _081: no maximum shift/error given.
function test_081(ctx) {
    const m = ctx.model;
    const has = hasValue(m, '_refine_ls_shift/su_max') || hasValue(m, '_refine_ls_shift_su_max');
    if (!has) return [alert(ctx)];
    return null;
}

// _095/_096: residual density max/min not given.
const test_095 = makePresenceTest('_refine_diff_density_max');
const test_096 = makePresenceTest('_refine_diff_density_min');

// ---------------------------------------------------------------------------
// Consistency checks
// ---------------------------------------------------------------------------

// _009: reported radiation_type and wavelength differ (inconsistent).
function test_009(ctx) {
    const { model } = ctx;
    const type = getTag(model, '_diffrn_radiation_type');
    const wl = getNum(model, '_diffrn_radiation_wavelength');
    if (type == null || wl == null) return null;
    const t = String(type).toLowerCase();
    if (/synchrotron/.test(t)) return null;   // arbitrary wavelength expected
    // look for a chemical-element source in the type string
    for (const [el, std] of Object.entries(STD_WAVELENGTHS)) {
        if (el.length <= 2 && t.includes(el)) {
            const rel = Math.abs(wl - std) / std;
            if (rel > 0.02) return [alert(ctx, undefined, { f: wl })];
        }
    }
    return null;
}

// _034: no Flack parameter given; Z > Si, non-centrosymmetric.
function test_034(ctx) {
    const { model } = ctx;
    if (hasValue(model, '_refine_ls_abs_structure_flack')) return null;
    if (isCentrosymmetric(model)) return null;
    if (!hasHeavyAtom(model)) return null;
    return [alert(ctx)];
}

// _036: no s.u. given for the Flack parameter.
function test_036(ctx) {
    const tok = getTag(ctx.model, '_refine_ls_abs_structure_flack');
    if (tok === undefined || tok === null) return null;
    const s = String(tok).trim();
    if (s === '' || s === '.' || s === '?') return null;
    if (!/\(\d+\)/.test(s)) return [alert(ctx)];
    return null;
}

// _032: std. uncertainty on Flack value high.
function test_032(ctx) {
    const parsed = parseEsdToken(getTag(ctx.model, '_refine_ls_abs_structure_flack'));
    if (!parsed || parsed.esd == null) return null;
    if (parsed.esd > 0.2) return [alert(ctx, undefined, { f: parsed.esd })];
    return null;
}

// _033: Flack x deviates > 2σ from zero.
function test_033(ctx) {
    const parsed = parseEsdToken(getTag(ctx.model, '_refine_ls_abs_structure_flack'));
    if (!parsed || parsed.esd == null || parsed.esd <= 0) return null;
    if (Math.abs(parsed.value) > 2 * parsed.esd) return [alert(ctx, undefined, { f: parsed.value })];
    return null;
}

// _049: calculated density less than 1.0 g cm-3.
//
// Source gate (platon.f 35916-35924): fire when the calculated density
// PAR(160) < 1.0 (suppressed under SQUEEZE, IPR(651)). We compute
// rho = Z*MW/V, which reproduces the reported _exptl_crystal_density_diffrn
// exactly on the references.
//
// WARNING — do not "fix" this to match the checkcif.iucr.org GT: the GT for
// PLAT049 is INVERTED. It is silent on F385 (rho = 0.852 < 1.0, should fire)
// and fires on DE2AS_a (rho = 1.635 >= 1.0, should not). Our computed densities
// match the CIF-reported values to 3 decimals, so the source-faithful behaviour
// here is correct and the web GT entry is wrong.
function test_049(ctx) {
    const { model } = ctx;
    const mw = model.formulaWeight ?? model.computeFormulaWeight();
    const Z = model.Z;
    const V = model.cell.volume;
    if (mw == null || Z == null || V == null || V <= 0) return null;
    const rho = (Z * mw) / (V * AVOGADRO / 1e24);
    if (rho < 1.0) return [alert(ctx, undefined, { f: rho })];
    return null;
}

// _064: reported T(min) greater than reported T(max).
function test_064(ctx) {
    const m = ctx.model;
    const tmin = getNum(m, '_exptl_absorpt_correction_t_min')
        ?? getNum(m, '_exptl_transmission_factor_min');
    const tmax = getNum(m, '_exptl_absorpt_correction_t_max')
        ?? getNum(m, '_exptl_transmission_factor_max');
    if (tmin == null || tmax == null) return null;
    if (tmin > tmax) return [alert(ctx)];
    return null;
}

// _067: maximum crystal dimension less than minimum.
function test_067(ctx) {
    const m = ctx.model;
    const mn = getNum(m, '_exptl_crystal_size_min');
    const mx = getNum(m, '_exptl_crystal_size_max');
    if (mn == null || mx == null) return null;
    if (mx < mn) return [alert(ctx)];
    return null;
}

// _068: reported F000 differs from calculated (or missing).
//
// PLATON (platon.f 83123-83136) compares the reported _exptl_crystal_F_000
// (PAR(324)) against the calculated F000 summed over the *atom list*:
//     PAR(157) = SUM_i(occ_i * Z_i)            (platon.f 35864, electrons/atom)
//     PAR(426) = SQRT(F000A^2 + F000B^2)       (alternative F000 from the
//                                                scattering-factor sums incl.
//                                                anomalous dispersion, 35839-35844)
// and fires when BOTH |PAR(157)-PAR(324)| > 0.1 AND |PAR(426)-PAR(324)| > 0.1
// (YUNK1/YUNK2). PAR(426) needs the full anomalous-scattering tables; because
// f(0) = Z, F000A ~= PAR(157), so YUNK2 is approximated by YUNK1. Suppressed in
// SQUEEZE/MASK contexts (IPR(651) > 0, platon.f 83127). Level: G when the
// difference is < 1.0, else C (platon.f 83129-83133; C calibrated on both refs).
// A missing reported F000 is treated as PAR(324) = 0 (the "(or Missing)" case).
function test_068(ctx) {
    const { model } = ctx;
    if (hasSqueezeContext(model)) return null;
    // PAR(157) = sum of occupancy * Z over the atom list.
    let sumZ = 0;
    for (const a of model.atoms) {
        const el = a.element ? String(a.element).replace(/^\d+/, '') : '';
        if (!el) continue;
        const z = el.toUpperCase() === 'D' ? 1 : (atomicNumber(el) ?? 0);
        const occ = a.occupancy != null ? a.occupancy : 1;
        sumZ += z * occ;
    }
    const rep = getNum(model, '_exptl_crystal_f_000') ?? 0;
    if (sumZ <= 0 && rep <= 0) return null;
    const diff = Math.abs(sumZ - rep);
    if (diff > 0.1) {
        const extra = {};
        if (diff < 1.0) extra.level = 'G';   // platon.f 83129-83131
        return [alert(ctx, undefined, extra)];
    }
    return null;
}

// _073: H-atoms refined, but hydrogen treatment reported as missing/'none'.
function test_073(ctx) {
    const { model } = ctx;
    const nH = (model.elementCounts()['H'] || 0);
    if (nH === 0) return null;
    const treat = getTag(model, '_refine_ls_hydrogen_treatment');
    if (treat === undefined || treat === null) return [alert(ctx)];
    const t = String(treat).trim().toLowerCase();
    if (t === 'none' || t === 'no' || t === '.') return [alert(ctx)];
    return null;
}

// _079: No H-atoms, but _hydrogen_treatment reported as 'mixed'.
//
// PLATON (platon.f 83266-83271): fires only when the structure contains no
// H-atoms (IPR(484) <= 0) AND _refine_ls_hydrogen_treatment is exactly 'mixed'
// (CCIF(13)). Other treatment values (e.g. 'undef') stay silent.
function test_079(ctx) {
    const { model } = ctx;
    const nH = (model.elementCounts()['H'] || 0);
    if (nH > 0) return null;                       // IPR(484) > 0 -> skip
    const treat = getTag(model, '_refine_ls_hydrogen_treatment');
    if (treat === undefined || treat === null) return null;
    if (String(treat).trim().toLowerCase() !== 'mixed') return null;
    return [alert(ctx, undefined, { a: 'mixed' })];
}

// _074: occupancy = 0.0 for some atoms.
function test_074(ctx) {
    const bad = [];
    for (const a of ctx.model.atoms) {
        if (a.occ != null && a.occ === 0) bad.push(a.label || '?');
    }
    if (bad.length > 0) return [alert(ctx, undefined, { a: bad.join(', ') })];
    return null;
}

// _075: occupancy greater than 1.0.
function test_075(ctx) {
    const bad = [];
    for (const a of ctx.model.atoms) {
        if (a.occ != null && a.occ > 1.0) bad.push(a.label || '?');
    }
    if (bad.length > 0) return [alert(ctx, undefined, { a: bad.join(', ') })];
    return null;
}

// _076: occupancy less than 1.0 for special-position atoms.
function test_076(ctx) {
    const bad = [];
    for (const a of ctx.model.atoms) {
        if (a.occ != null && a.occ > 0 && a.occ < 1.0) {
            const onSpecial = a.symOrder != null && a.symOrder > 1;
            if (onSpecial) bad.push(a.label || '?');
        }
    }
    if (bad.length > 0) return [alert(ctx, undefined, { a: bad.join(', ') })];
    return null;
}

// _077: unit cell contains a non-integer number of atoms.
// The atom_site list represents the unit-cell contents; the sum of occupancies
// per element must therefore be (close to) an integer.
function test_077(ctx) {
    const { model } = ctx;
    const occSum = Object.create(null);
    for (const a of model.atoms) {
        if (!a.element) continue;
        occSum[a.element] = (occSum[a.element] || 0) + (a.occ != null ? a.occ : 1);
    }
    for (const [el, n] of Object.entries(occSum)) {
        const nearest = Math.round(n);
        if (Math.abs(n - nearest) > 0.25) return [alert(ctx)];
    }
    return null;
}

// _091: no wavelength found (0.71073 assumed).
function test_091(ctx) {
    if (ctx.model.experimental.wavelength == null) return [alert(ctx)];
    return null;
}

// _092: wavelength given is not a common characteristic line.
function test_092(ctx) {
    const { model } = ctx;
    const wl = model.experimental.wavelength;
    if (wl == null) return null;
    const type = getTag(model, '_diffrn_radiation_type');
    if (type != null && /synchrotron/i.test(String(type))) return null;
    for (const std of Object.values(STD_WAVELENGTHS)) {
        if (Math.abs(wl - std) / std < 0.01) return null;
    }
    return [alert(ctx, undefined, { f: wl })];
}

// _099: minimum (negative) residual density >= 0 (suspicious).
function test_099(ctx) {
    const v = getNum(ctx.model, '_refine_diff_density_min');
    if (v == null) return null;
    if (v >= 0) return [alert(ctx, undefined, { f: v })];
    return null;
}

// ---------------------------------------------------------------------------
// Threshold tests (provisional thresholds — see file header)
// ---------------------------------------------------------------------------

// _021: ratio unique/expected reflections too high.
function test_021(ctx) {
    const { model } = ctx;
    const unique = getNum(model, '_reflns_number_total');
    const exp = expectedReflections(model);
    if (unique == null || exp == null || exp <= 0) return null;
    const ratio = unique / exp;
    if (ratio > 1.5) return [alert(ctx, undefined, { f: ratio })];
    return null;
}

// _022: ratio unique/expected reflections too low.
//
// DISABLED: PLATON-2026 contains no `CALL PLA236 (22, ...)` — the completeness
// block (platon.f 83640-83660) computes RTEST but never records an alert, so
// PLAT022 can never fire (the check.def entry is vestigial). The reference
// checkCIF server is likewise silent. Kept as a no-op for documentation.
function test_022(ctx) {
    return null;
}

// _023: resolution (too) low: sinθ/λ < 0.6.
function test_023(ctx) {
    const { model } = ctx;
    const wl = model.experimental.wavelength;
    const thetaMax = getNum(model, '_diffrn_reflns_theta_max');
    if (wl == null || thetaMax == null) return null;
    const s = Math.sin(thetaMax * Math.PI / 180) / wl;
    if (s < 0.6) return [alert(ctx, undefined, { f: s })];
    return null;
}

// _026: ratio observed/unique reflections too low (%).
function test_026(ctx) {
    const { model, def } = ctx;
    const gt = getNum(model, '_reflns_number_gt');
    const total = getNum(model, '_reflns_number_total');
    if (gt == null || total == null || total <= 0) return null;
    const pct = 100 * gt / total;
    const crit = def ? def.crit.map(c => (typeof c === 'number' ? c : 0)) : [0, 0, 0];
    const threshold = Math.max(...crit);
    if (threshold > 0 && pct < threshold) return [alert(ctx, undefined, { i: Math.round(pct), f: pct })];
    return null;
}

// _027: _diffrn_reflns_theta_full (too) low.
// NOTE: provisional — crit values [0.06,0.07,0.08] do not obviously match the
// degrees-scaled theta_full; treated as sinθ/λ-style thresholds pending calibration.
function test_027(ctx) {
    const { model, def } = ctx;
    const thetaFull = getNum(model, '_diffrn_reflns_theta_full');
    const wl = model.experimental.wavelength;
    if (thetaFull == null || wl == null) return null;
    const s = Math.sin(thetaFull * Math.PI / 180) / wl;
    const crit = def ? def.crit.map(c => (typeof c === 'number' ? c : 0)) : [0, 0, 0];
    const threshold = Math.max(...crit);
    if (threshold > 0 && s < threshold) return [alert(ctx, undefined, { f: s })];
    return null;
}

// _028/_029: measured fraction theta max/full low.
// crit values are thresholds on (1 - fraction), i.e. the MISSING fraction.
// PLATON compares right-to-left: missing > crit3 -> A, > crit2 -> B, > crit1 -> C.
// The level is therefore data-dependent (not a fixed per-test calibration):
// PLAT029 is B for F385 (missing 0.058) but A for DE2AS_a (missing 0.354),
// both confirmed against genuine PLATON output.
function makeFractionTest(tag) {
    return function (ctx) {
        const { model, def } = ctx;
        const frac = getNum(model, tag);
        if (frac == null) return null;
        const crit = def ? def.crit.map(c => (typeof c === 'number' ? c : 0)) : [0, 0, 0];
        const missing = 1 - frac;
        let level = null;
        if (crit[2] > 0 && missing > crit[2]) level = 'A';
        else if (crit[1] > 0 && missing > crit[1]) level = 'B';
        else if (crit[0] > 0 && missing > crit[0]) level = 'C';
        if (level) return [alert(ctx, undefined, { f: frac, level })];
        return null;
    };
}
// _028: measured fraction theta_max low.
// NOTE: genuine PLATON (F385, DE2AS_a) does NOT report PLAT028 even when
// theta_max completeness is poor (0.764 / 0.569), because completeness is
// reported via theta_full (PLAT029). We mirror that: PLAT028 fires only when
// theta_full is not itself flagged, i.e. theta_max is the binding issue.
function test_028(ctx) {
    const { model, defs } = ctx;
    const fracFull = getNum(model, '_diffrn_measured_fraction_theta_full');
    if (fracFull != null) {
        const def29 = defs ? defs.get(29) : null;
        const crit29 = def29 ? def29.crit.map(c => (typeof c === 'number' ? c : 0)) : [0.02, 0.04, 0.06];
        if (crit29[0] > 0 && (1 - fracFull) > crit29[0]) return null;
    }
    return makeFractionTest('_diffrn_measured_fraction_theta_max')(ctx);
}
const test_029 = makeFractionTest('_diffrn_measured_fraction_theta_full');

// _031: refined extinction parameter within range.
function test_031(ctx) {
    const { model } = ctx;
    const ext = getNum(model, '_refine_ls_extinction_coef');
    if (ext == null) return null;
    // Report the refined value; flag if unusually large (provisional: > 1).
    if (Math.abs(ext) > 1) return [alert(ctx, undefined, { f: ext })];
    return null;
}

// _057: correction for absorption required (mu·R large).
function test_057(ctx) {
    const { model } = ctx;
    const mu = getNum(model, '_exptl_absorpt_coefficient_mu');
    const r = getNum(model, '_exptl_crystal_size_max');
    if (mu == null || r == null) return null;
    const muR = mu * r;
    const crit = [1.1, 1.2, 1.3];
    if (muR > 1.1) return [alert(ctx, undefined, { f: muR })];
    return null;
}

// _060: ratio Tmax/Tmin (exp-to-rep) too large.
function test_060(ctx) {
    const { model } = ctx;
    const tmin = getNum(model, '_exptl_absorpt_correction_t_min')
        ?? getNum(model, '_exptl_transmission_factor_min');
    const tmax = getNum(model, '_exptl_absorpt_correction_t_max')
        ?? getNum(model, '_exptl_transmission_factor_max');
    if (tmin == null || tmax == null || tmin <= 0) return null;
    const ratio = tmax / tmin;
    if (ratio > 2) return [alert(ctx, undefined, { f: ratio })];
    return null;
}

// _061: Tmax/Tmin range test RR' too large.
function test_061(ctx) {
    const { model } = ctx;
    const tmin = getNum(model, '_exptl_absorpt_correction_t_min');
    const tmax = getNum(model, '_exptl_absorpt_correction_t_max');
    if (tmin == null || tmax == null || tmin <= 0) return null;
    const rr = tmax / tmin;
    if (rr > 4) return [alert(ctx, undefined, { f: rr })];
    return null;
}

// _062: rescale T(min) & T(max).
function test_062(ctx) {
    const { model } = ctx;
    const tmin = getNum(model, '_exptl_absorpt_correction_t_min');
    const tmax = getNum(model, '_exptl_absorpt_correction_t_max');
    if (tmin == null || tmax == null) return null;
    // Flag when the transmission range is very narrow (suspect rescaling).
    if (tmax - tmin < 0.01 && tmin > 0) return [alert(ctx, undefined, { f: tmin })];
    return null;
}

// _063: crystal size likely too large for beam size.
function test_063(ctx) {
    const { model } = ctx;
    const mx = getNum(model, '_exptl_crystal_size_max');
    if (mx == null) return null;
    // Sizes are reported in mm; > 0.6 mm is large for most beams (provisional).
    if (mx > 0.6) return [alert(ctx, undefined, { f: mx })];
    return null;
}

// _065: numerical correction might be beneficial (mu·mid large).
function test_065(ctx) {
    const { model } = ctx;
    const mu = getNum(model, '_exptl_absorpt_coefficient_mu');
    const mid = getNum(model, '_exptl_crystal_size_mid');
    if (mu == null || mid == null) return null;
    if (mu * mid > 3) return [alert(ctx, undefined, { f: mu * mid })];
    return null;
}

// _072: SHELXL first parameter in WGHT unusually large.
function test_072(ctx) {
    const g = parseWghtParam(ctx.model, 0);
    if (g == null) return null;
    if (g > 0.1) return [alert(ctx, undefined, { f: g })];
    return null;
}

// _083: SHELXL second parameter in WGHT unusually large.
function test_083(ctx) {
    const p = parseWghtParam(ctx.model, 1);
    if (p == null) return null;
    if (p > 5) return [alert(ctx, undefined, { f: p })];
    return null;
}

/**
 * Parse the SHELXL weighting scheme from _refine_ls_weighting_details, e.g.
 * "w=1/[σ²(Fo²)+(gFo)²]" or "w=1/(σ²+0.0005F²)". The leading "w=<c>/"
 * coefficient is stripped so the actual weighting parameters (g, etc.) come
 * first. Returns the n-th numeric parameter (0-based), or null.
 */
function parseWghtParam(model, n) {
    const det = getTag(model, '_refine_ls_weighting_details');
    if (det === undefined || det === null) return null;
    let s = String(det);
    // Strip a leading "w=1/" or "w=0.5/" coefficient.
    s = s.replace(/^\s*w\s*=\s*[\d.]+\s*\/?\s*/i, '');
    // Weighting coefficients are decimal numbers (e.g. 0.1000, 0.0005); the
    // bare integers in the string are structure-factor exponents (^2^), so we
    // require a decimal point to avoid picking those up (PLAT072/083 bug).
    const nums = s.match(/\d*\.\d+/g);
    if (!nums) return null;
    const vals = nums.map(Number).filter(v => Number.isFinite(v));
    return vals.length > n ? vals[n] : null;
}

// _080: maximum shift/error high.
function test_080(ctx) {
    const { model, def } = ctx;
    const v = getNum(model, '_refine_ls_shift/su_max')
        ?? getNum(model, '_refine_ls_shift_su_max');
    if (v == null) return null;
    const crit = def ? def.crit.map(c => (typeof c === 'number' ? c : 0)) : [0, 0, 0];
    const threshold = Math.max(...crit);
    if (threshold > 0 && v > threshold) return [alert(ctx, undefined, { f: v })];
    return null;
}

// _082: high R1 value.
function test_082(ctx) {
    const { model } = ctx;
    const r1 = getNum(model, '_refine_ls_r_factor_all')
        ?? getNum(model, '_refine_ls_r_factor_gt');
    if (r1 == null) return null;
    if (r1 > 0.1) return [alert(ctx, undefined, { f: r1 })];
    return null;
}

// _084: high wR2 value.
function test_084(ctx) {
    const { model } = ctx;
    const wr = getNum(model, '_refine_ls_wr_factor_ref')
        ?? getNum(model, '_refine_ls_wr_factor_gt');
    if (wr == null) return null;
    if (wr > 0.25) return [alert(ctx, undefined, { f: wr })];
    return null;
}

// _085: SHELXL default weighting scheme is not optimized.
//
// PLATON (platon.f 72108-72110 and 72215-72217) fires when the SHELXL weight
// scheme is the unoptimized default: first parameter A = 0.1 and second
// parameter B = 0  (platon.f: IF (PAR(493) == 0.1 .AND. PAR(494) == 0.0)).
// PAR(493)/PAR(494) are parsed from _refine_ls_weighting_details, e.g.
//   "w=1/[\s^2^(Fo^2^)+(0.1000P)^2^] where P=(Fo^2^+2Fc^2^)/3"  ->  A = 0.1,
//   B absent (= 0). Both reference CIFs carry exactly this default, so the test
//   fires on both (level C, calibrated). A missing/!parsed scheme stays silent
//   (PLATON leaves PAR(493) at its sentinel, so the == 0.1 test fails).
function test_085(ctx) {
    const { model } = ctx;
    const a = parseWghtParam(model, 0);
    if (a == null) return null;
    const b = parseWghtParam(model, 1);
    if (Math.abs(a - 0.1) < 1e-9 && (b == null || Math.abs(b) < 1e-9)) {
        return [alert(ctx)];
    }
    return null;
}

// _086: unsatisfactory S value (too low or not given).
function test_086(ctx) {
    const { model } = ctx;
    const s = getNum(model, '_refine_ls_goodness_of_fit_ref');
    if (s == null) return [alert(ctx)];
    if (s < 0.4) return [alert(ctx, undefined, { f: s })];
    return null;
}

// _087: unsatisfactory S value (too high).
function test_087(ctx) {
    const { model } = ctx;
    const s = getNum(model, '_refine_ls_goodness_of_fit_ref');
    if (s == null) return null;
    if (s > 2) return [alert(ctx, undefined, { f: s })];
    return null;
}

// _089/_090: poor data/parameter ratio.
function makeRatioTest(maxGood) {
    return function (ctx) {
        const { model } = ctx;
        const nRefls = getNum(model, '_refine_ls_number_reflns')
            ?? getNum(model, '_reflns_number_total');
        const nPar = getNum(model, '_refine_ls_number_parameters');
        if (nRefls == null || nPar == null || nPar <= 0) return null;
        const ratio = nRefls / nPar;
        if (ratio < maxGood) return [alert(ctx, undefined, { f: ratio })];
        return null;
    };
}
const test_089 = makeRatioTest(13.5);
const test_090 = makeRatioTest(10);

// _094: ratio of maximum/minimum residual density.
function test_094(ctx) {
    const { model } = ctx;
    const mx = getNum(model, '_refine_diff_density_max');
    const mn = getNum(model, '_refine_diff_density_min');
    if (mx == null || mn == null || mn >= 0) return null;
    const ratio = mx / Math.abs(mn);
    if (ratio > 2) return [alert(ctx, undefined, { f: ratio })];
    return null;
}

// _097/_098: large reported max/min residual density.
function test_097(ctx) {
    const v = getNum(ctx.model, '_refine_diff_density_max');
    if (v == null) return null;
    if (v > 0.75) return [alert(ctx, undefined, { f: v })];
    return null;
}
function test_098(ctx) {
    const v = getNum(ctx.model, '_refine_diff_density_min');
    if (v == null) return null;
    if (v < -0.75) return [alert(ctx, undefined, { f: v })];
    return null;
}

// _006: extinction parameter refined (informative note).
function test_006(ctx) {
    const { model } = ctx;
    const ext = getNum(model, '_refine_ls_extinction_coef');
    if (ext == null) return null;
    // Informational: report the refined extinction parameter.
    return [alert(ctx, undefined, { a: ext, f: ext })];
}

// _056: crystal radius missing for spherical correction.
// PROVISIONAL: fires when the absorption correction is spherical/numerical but
// no crystal size/radius information is available.
function test_056(ctx) {
    const { model } = ctx;
    const ctype = getTag(model, '_exptl_absorpt_correction_type');
    if (ctype == null) return null;
    const t = String(ctype).toLowerCase();
    if (!/spherical|semi-empirical|numerical|absorption/.test(t)) return null;
    const hasSize = hasValue(model, '_exptl_crystal_size_max')
        || hasValue(model, '_exptl_crystal_size_min')
        || hasValue(model, '_exptl_crystal_description');
    if (!hasSize) return [alert(ctx)];
    return null;
}

// ---------------------------------------------------------------------------
// Registry (second batch)
// ---------------------------------------------------------------------------

export const general2Tests = new Map([
    [6, test_006],
    [9, test_009],
    [15, test_015],
    [16, test_016],
    [21, test_021],
    [22, test_022],
    [23, test_023],
    [25, test_025],
    [26, test_026],
    [27, test_027],
    [28, test_028],
    [29, test_029],
    [31, test_031],
    [32, test_032],
    [33, test_033],
    [34, test_034],
    [36, test_036],
    [37, test_037],
    [38, test_038],
    [39, test_039],
    [49, test_049],
    [53, test_053],
    [54, test_054],
    [55, test_055],
    [56, test_056],
    [57, test_057],
    [58, test_058],
    [59, test_059],
    [60, test_060],
    [61, test_061],
    [62, test_062],
    [63, test_063],
    [64, test_064],
    [65, test_065],
    [66, test_066],
    [67, test_067],
    [68, test_068],
    [69, test_069],
    [70, test_070],
    [71, test_071],
    [72, test_072],
    [73, test_073],
    [74, test_074],
    [75, test_075],
    [76, test_076],
    [77, test_077],
    [79, test_079],
    [80, test_080],
    [81, test_081],
    [82, test_082],
    [83, test_083],
    [84, test_084],
    [85, test_085],
    [86, test_086],
    [87, test_087],
    [89, test_089],
    [90, test_090],
    [91, test_091],
    [92, test_092],
    [94, test_094],
    [95, test_095],
    [96, test_096],
    [97, test_097],
    [98, test_098],
    [99, test_099],
]);
