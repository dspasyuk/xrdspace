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
import { getGeometry } from '../geometry.js';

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
// PLATON (platon.f 83272-83276) fires when IPR(658) > 0: the count of H atoms
// that are (a) bonded to a donor/acceptor hetero atom and (b) unrefined (riding
// model, position s.u. zero). The donor-H bit (GEN048 field 20, assigned in
// PLA070, platon.f 30426-30436) is set on an H atom when it is bonded to an atom
// carrying the donor/acceptor bit (field 23: N/O/S) within the main residue.
//
// We reproduce (a) with the bond engine (src/checkcif/geometry.js): the nearest
// heavy neighbour of each H is a donor-H when that neighbour is N/O/S. Criterion
// (b) maps to PLATON's ISU == 0 ("no refined position s.u."): SHELX calc_flag
// 'calc' (riding), or an absent calc_flag combined with missing coordinate esds.
//
// CAVEAT: PLATON additionally restricts the count to the main residue
// (KAT <= IPR(37)) and one disorder pass (NDLP == 1); we count every unrefined
// donor-H in the model. Equivalent for single-residue, non-disordered structures
// (the reference cases). Level G (F385: 2 riding N-H fire; DE2AS_a has no H).
// ---------------------------------------------------------------------------
const DONOR_ELEMENTS = new Set(['N', 'O', 'S']);

// PLATON ISU == 0: the H position s.u. is zero (riding model). In CIF terms a
// riding H carries no refined positional esd; calc_flag 'calc' states it directly.
function isUnrefinedH(a) {
    if (a.calcFlag === 'd') return false;            // explicitly refined
    if (a.calcFlag === 'calc') return true;          // explicitly riding
    // calc_flag absent/'.': infer from coordinate esds (riding H carry none).
    return a.xStd == null && a.yStd == null && a.zStd == null;
}

function test_007(ctx) {
    const { model } = ctx;
    // Quick exit when the structure has no H/D atoms at all.
    let hasH = false;
    for (const a of model.atoms) {
        if (a.element === 'H' || a.element === 'D') { hasH = true; break; }
    }
    if (!hasH) return null;
    const g = getGeometry(model);
    if (!g || !g.atoms || !g.neighbours) return null;
    const atoms = g.atoms;
    let n = 0;
    for (let i = 0; i < atoms.length; i++) {
        const a = atoms[i];
        if (a.element !== 'H' && a.element !== 'D') continue;
        if (a.x == null || a.y == null || a.z == null) continue; // no position
        if (!isUnrefinedH(a)) continue;
        // Nearest heavy neighbour (neighbours are sorted by distance): a donor-H
        // when that neighbour is N/O/S. Only the nearest heavy neighbour counts,
        // so a C-H (nearest heavy = C) is correctly not counted.
        const nbs = g.neighbours.get(i) || [];
        for (const nb of nbs) {
            const pel = atoms[nb.j] ? atoms[nb.j].element : null;
            if (pel === 'H' || pel === 'D') continue;
            if (pel && DONOR_ELEMENTS.has(pel)) n++;
            break;
        }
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
