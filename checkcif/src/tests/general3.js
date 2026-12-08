// checkcif — _0xx "general" validation tests (third batch).
//
// Continues the _0xx category. Semantics below were cross-checked against the
// PLATON-2026 source (platon.f) where the
// check.def help text alone was ambiguous.
//
// Deferred (needs engines not yet built):
//   _004  Polymeric structure dimension  -> needs contact/network analysis
//   _051  Mu(calc) vs Mu(cif)            -> needs absorption-coefficient tables
//                                            (Brennan & Cowan 1992)

import { makeAlert, renderMessage } from '../engine.js';
import { levelFor } from '../levels.js';
import { hasValue, getTag, getNum, countAtoms } from './helpers.js';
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
// _001: No _shelx_res_file DataName Found in SHELXL CIF.
//
// PLATON reports this when a SHELX-derived CIF lacks the embedded '.res' file
// (_shelx_res_file). "SHELX-derived" is detected via the SHELX fingerprint
// tags (checksums, calc_flag, hydrogen treatment).
// ---------------------------------------------------------------------------
function test_001(ctx) {
    const { model } = ctx;
    if (hasValue(model, '_shelx_res_file')) return null;
    // Only complain for SHELX-derived CIFs (otherwise _005 covers it).
    const shelxLike = hasValue(model, '_shelx_res_checksum')
        || hasValue(model, '_shelx_hkl_checksum')
        || hasValue(model, '_atom_site_calc_flag')
        || hasValue(model, '_refine_ls_hydrogen_treatment');
    if (!shelxLike) return null;
    return [alert(ctx)];
}

// ---------------------------------------------------------------------------
// _007: Number of Unrefined Donor-H Atoms.
//
// PLATON counts H atoms that are (a) bonded to a donor/acceptor hetero atom
// (N/O/S), (b) unrefined (riding model, no position s.u.), and (c) part of the
// main residue. The parent of a SHELX-style H label (H1N, H12A, H3N ...) is
// indicated by its trailing characters, which is how we identify donor-H atoms
// without a bond list.
//
// NOTE: the reference checkCIF report for publish (1).cif did NOT fire this test
// even though it contains riding H atoms on N/O (H3N, H1O/H2O/H3O). PLATON's
// exact gate (bit 20 "potential H-bond H" + residue-membership IPR(37)) is
// stricter than label-suffix inference; semantics here are provisional.
// ---------------------------------------------------------------------------
const DONOR_ELEMENTS = new Set(['N', 'O', 'S']);

function hParentElement(label) {
    // SHELX convention: H label = 'H' + digits + parent suffix (e.g. H1N -> N,
    // H12A -> A (carbon), H1O -> O). Return the first letter of the suffix,
    // uppercased, or '' when there is no suffix.
    if (!label) return '';
    const m = /^H\d+([A-Za-z].*)?$/.exec(label.trim());
    if (!m || !m[1]) return '';
    return m[1][0].toUpperCase();
}

function test_007(ctx) {
    const { model } = ctx;
    let n = 0;
    for (const a of model.atoms) {
        if (!a.element || (a.element !== 'H' && a.element !== 'D')) continue;
        // Unrefined riding H: calc_flag 'calc' (or absent esd on position).
        const refined = a.calcFlag === 'd';
        if (refined) continue;
        const parent = hParentElement(a.label);
        if (parent && DONOR_ELEMENTS.has(parent)) n++;
    }
    if (n > 0) return [alert(ctx, null, { i: n })];
    return null;
}

// ---------------------------------------------------------------------------
// _017: Check Scattering Type Consistency of $A as $B Error?
//
// PLATON (PLA454): for atoms whose _atom_site_type_symbol is 1-2 characters
// long, check that the label contains the type symbol; fire when it does not.
// We compare case-insensitively (Fortran INDEX is case-sensitive, but SHELX
// label/type casing is consistent in practice; case-insensitive avoids spurious
// alerts on e.g. type 'Cl' vs label 'CL1').
// ---------------------------------------------------------------------------
function test_017(ctx) {
    const { model } = ctx;
    const bad = [];
    for (const a of model.atoms) {
        const type = a.typeSymbol ? String(a.typeSymbol).trim() : '';
        const label = a.label ? String(a.label).trim() : '';
        if (!type || !label) continue;
        if (type === '.' || type === '?') continue;
        // Only 1-2 character type symbols are checked by PLATON.
        if (type.length > 2) continue;
        if (label.toUpperCase().includes(type.toUpperCase())) continue;
        bad.push(a);
    }
    if (bad.length === 0) return null;
    // Fire once per inconsistent atom (PLATON fires per atom via PLA236).
    const out = [];
    for (const a of bad) {
        out.push(alert(ctx, null, { a: a.label, b: a.typeSymbol, atoms: [a] }));
    }
    return out;
}

// ---------------------------------------------------------------------------
// _078: No H's, but _atom_sites_solution_hydrogens Reptd.
//
// PLATON: fires when the structure contains no H atoms (IPR(484) <= 0) and
// _atom_sites_solution_hydrogens == 'geom' (the SHELXL default that should be
// replaced by '.').
// ---------------------------------------------------------------------------
function test_078(ctx) {
    const { model } = ctx;
    const nH = countAtoms(model, 'element', (el) => el === 'H' || el === 'D');
    if (nH > 0) return null;
    const v = getTag(model, '_atom_sites_solution_hydrogens');
    if (typeof v === 'string' && v.trim().toLowerCase() === 'geom') {
        return [alert(ctx, null, { a: v.trim() })];
    }
    return null;
}

// ---------------------------------------------------------------------------
// _088: Poor Data / Parameter Ratio.
//
// PLATON fires this for centrosymmetric structures when the data/parameter ratio
// is poor. The check.def criteria are [10, 12.5, 16.7]; the reference report
// (P-1, ratio 4625/414 = 11.2) did NOT fire, consistent with a threshold of 10
// for centrosymmetric groups. We fire when ratio < 10.
// (isCentrosymmetric is shared with general2.js.)

function test_088(ctx) {
    const { model } = ctx;
    const nref = getNum(model, '_refine_ls_number_reflns')
        ?? getNum(model, '_reflns_number_total');
    const npar = getNum(model, '_refine_ls_number_parameters')
        ?? getNum(model, '_refine_ls_number_restraints');
    if (nref == null || npar == null || npar <= 0) return null;
    if (!isCentrosymmetric(model)) return null;
    const ratio = nref / npar;
    const crit = ctx.def ? ctx.def.crit : [10, 12.5, 16.7];
    if (ratio < crit[0]) {
        return [alert(ctx, null, { f: ratio })];
    }
    return null;
}

// ---------------------------------------------------------------------------
// _093: No s.u.'s on H-positions, Refinement Reported as $A.
//
// PLATON (PLA236 call site): fires when _refine_ls_hydrogen_treatment == 'mixed'
// but no H atom carries a position s.u. (IPR(564) == 0; ISU = position-esd flag,
// set only for disorder-averaged / explicitly-supplied-esd atoms).
//
// NOTE: the reference checkCIF report for publish (1).cif (treatment 'mixed',
// all H riding, no esd columns) did NOT fire this test — the server build may
// differ from the PLATON-2026 source. Implemented per the source; calibration
// pending.
// ---------------------------------------------------------------------------
function test_093(ctx) {
    const { model } = ctx;
    const v = getTag(model, '_refine_ls_hydrogen_treatment');
    if (typeof v !== 'string' || v.trim().toLowerCase() !== 'mixed') return null;
    // PLATON's ISU flag (position s.u. present) is only set for atoms with
    // explicit position esds or disorder-averaged esds. extractAtoms does not
    // capture position-esd columns, so treat every H atom as unrefined (ISU=0),
    // matching PLATON's behaviour for CIFs without _atom_site esd columns.
    return [alert(ctx, null, { a: v.trim() })];
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const general3Tests = new Map([
    [1, test_001],
    [7, test_007],
    [17, test_017],
    [78, test_078],
    [88, test_088],
    [93, test_093],
]);
