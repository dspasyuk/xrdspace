// checkcif — _3xx "intra geometry" validation tests (first batch).
//
// These tests are coordination/connectivity based and use the bond engine
// (src/geometry.js): neighbour lists, coordination numbers, bond distances.
//
// Deferred (needs the disorder/residue engine or further semantics):
//   _300/_301/_302/_304  occupancy & residue-disorder tests (PLATON gates on
//       IPR(37) main-residue membership, fixed-population bit 29, NDLP passes)
//   _310  short-contact deletion (threshold semantics unclear)
//   _312/_314/_316.._329/_380  chemical-sense checks (hybridisation, missing
//       H, orientation) — need bond/angle statistics + residue context
//   _330.._336/_338  ring statistics (phenyl/benzene/cyclohexane)
//   _340.._344/_350.._375  bond-length/precision/angle tests. DEFERRED: the
//       fire/suppress threshold semantics are server-side and could not be
//       fully reverse-engineered from platon.f. Evidence: the reference report
//       fires _340 (value 0.00606, crit[0]=0.004) but NOT _351 (C-H deviation
//       0.1437, crit[0]=0.14) — inconsistent with any single (value vs crit)
//       rule, and the server's check.def crit values may differ from the local
//       260619 file. Calibrate against reference reports that FIRE these tests.
//   _390.._398  specific angle tests (same threshold question)

import { makeAlert, renderMessage } from '../engine.js';
import { levelFor } from '../levels.js';
import { getGeometry, isMetal } from '../geometry.js';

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

/** Count an atom's bonded neighbours by element class. */
function neighbourStats(geo, i) {
    const arr = geo.neighbours.get(i) || [];
    let nonH = 0, h = 0;
    for (const nb of arr) {
        const el = geo.atoms[nb.j].element;
        if (el === 'H' || el === 'D') h++;
        else nonH++;
    }
    return { total: arr.length, nonH, h, list: arr };
}

// ---------------------------------------------------------------------------
// _303: Full Occupancy Atom $A with # Connections $F.
//
// PLATON reports H atoms with more than one connection, gated on FULL
// occupancy (IDS1 == 10000): disordered (partial-occupancy) H atoms — whose
// apparent extra connections come from disorder-component overlap — are
// excluded. We count connections to NON-H atoms (the reference report does not
// fire for the H12A/H12C disorder overlap pair).
// ---------------------------------------------------------------------------
function isFullOccupancy(a) {
    return a.occ == null || a.occ >= 1 - 1e-9;
}

function test_303(ctx) {
    const geo = getGeometry(ctx.model);
    const out = [];
    for (let i = 0; i < geo.atoms.length; i++) {
        const a = geo.atoms[i];
        if (!a.element || (a.element !== 'H' && a.element !== 'D')) continue;
        if (!isFullOccupancy(a)) continue;
        const st = neighbourStats(geo, i);
        if (st.nonH >= 2) {
            out.push(alert(ctx, null, { a: a.label, f: st.nonH, atoms: [a] }));
        }
    }
    return out.length > 0 ? out : null;
}

// ---------------------------------------------------------------------------
// _305: Isolated Hydrogen Atom (outside bond range). Per atom.
// ---------------------------------------------------------------------------
function test_305(ctx) {
    const geo = getGeometry(ctx.model);
    const out = [];
    for (let i = 0; i < geo.atoms.length; i++) {
        const a = geo.atoms[i];
        if (!a.element || (a.element !== 'H' && a.element !== 'D')) continue;
        const st = neighbourStats(geo, i);
        if (st.total === 0) {
            out.push(alert(ctx, null, { a: a.label, atoms: [a] }));
        }
    }
    return out.length > 0 ? out : null;
}

// ---------------------------------------------------------------------------
// _306: Isolated Oxygen Atom(s) (H-atoms missing?). Fires once, $I = count.
// ---------------------------------------------------------------------------
function test_306(ctx) {
    const geo = getGeometry(ctx.model);
    let n = 0;
    for (let i = 0; i < geo.atoms.length; i++) {
        if (geo.atoms[i].element !== 'O') continue;
        if (neighbourStats(geo, i).total === 0) n++;
    }
    if (n > 0) return [alert(ctx, null, { i: n })];
    return null;
}

// ---------------------------------------------------------------------------
// _307/_308: isolated / single-bonded metal atoms. Per atom.
// ---------------------------------------------------------------------------
function makeMetalTest(wantCoord) {
    return function (ctx) {
        const geo = getGeometry(ctx.model);
        const out = [];
        for (let i = 0; i < geo.atoms.length; i++) {
            const a = geo.atoms[i];
            if (!isMetal(a.element)) continue;
            const st = neighbourStats(geo, i);
            if (st.total === wantCoord) {
                out.push(alert(ctx, null, { a: a.label, atoms: [a] }));
            }
        }
        return out.length > 0 ? out : null;
    };
}
const test_307 = makeMetalTest(0);
const test_308 = makeMetalTest(1);

// ---------------------------------------------------------------------------
// _309: Single Bonded Oxygen (C-O > 1.3 Ang). Per atom: O with exactly one
// connection, where that connection is to carbon and the distance > 1.3 Å.
// ---------------------------------------------------------------------------
function test_309(ctx) {
    const geo = getGeometry(ctx.model);
    const out = [];
    for (let i = 0; i < geo.atoms.length; i++) {
        if (geo.atoms[i].element !== 'O') continue;
        const st = neighbourStats(geo, i);
        if (st.total !== 1) continue;
        const nb = st.list[0];
        if (geo.atoms[nb.j].element === 'C' && nb.dist > 1.3) {
            out.push(alert(ctx, null, { a: geo.atoms[i].label, atoms: [geo.atoms[i]] }));
        }
    }
    return out.length > 0 ? out : null;
}

// ---------------------------------------------------------------------------
// _311: Isolated Disordered Oxygen Atom (occ < 1, no connections). Per atom.
// ---------------------------------------------------------------------------
function test_311(ctx) {
    const geo = getGeometry(ctx.model);
    const out = [];
    for (let i = 0; i < geo.atoms.length; i++) {
        const a = geo.atoms[i];
        if (a.element !== 'O') continue;
        if (a.occ == null || a.occ >= 1) continue;
        if (neighbourStats(geo, i).total === 0) {
            out.push(alert(ctx, null, { a: a.label, atoms: [a] }));
        }
    }
    return out.length > 0 ? out : null;
}

// ---------------------------------------------------------------------------
// _313: Oxygen with three covalent bonds (rare). Per atom.
// PLATON (platon.f 32523-32560): the O-atom block fires only for EXACTLY three
// connections (INC == 3; there is no INC >= 4 branch), gated on full occupancy
// (IDS1 == 10000) and max bond distance < 1.6 Å (DISTM). PLATON diverts the
// metal-O-H2 (water-ligand) case to PLAT314 instead; we keep the calibrated
// H3O+ (oxonium) exclusion from the publish (1).cif reference report. Refine
// the M-O-H2 diversion in Batch C (needs metal detection).
// ---------------------------------------------------------------------------
function test_313(ctx) {
    const geo = getGeometry(ctx.model);
    const out = [];
    for (let i = 0; i < geo.atoms.length; i++) {
        const a = geo.atoms[i];
        if (a.element !== 'O') continue;
        if (!isFullOccupancy(a)) continue;
        const st = neighbourStats(geo, i);
        if (st.total !== 3) continue;            // PLATON INC == 3 (exactly)
        // max bond distance must be < 1.6 Å (PLATON DISTM gate)
        let distMax = 0;
        for (const nb of st.list) if (nb.dist > distMax) distMax = nb.dist;
        if (distMax >= 1.6) continue;
        // H3O+ exception: all connections are hydrogens
        let allH = true;
        for (const nb of st.list) {
            const el = geo.atoms[nb.j].element;
            if (el !== 'H' && el !== 'D') { allH = false; break; }
        }
        if (allH) continue;
        out.push(alert(ctx, null, { a: a.label, atoms: [a] }));
    }
    return out.length > 0 ? out : null;
}

// ---------------------------------------------------------------------------
// _315: Singly Bonded Carbon Detected (H-atoms missing). Per atom: C with
// exactly one connection. PLATON (platon.f 32410-32420) gates on IPR(484) > 0
// — the structure must contain H-atoms — so a H-free CIF never fires this.
// ---------------------------------------------------------------------------
function test_315(ctx) {
    const geo = getGeometry(ctx.model);
    const nH = (ctx.model.elementCounts()['H'] || 0);
    if (nH === 0) return null;                   // IPR(484) > 0 required
    const out = [];
    for (let i = 0; i < geo.atoms.length; i++) {
        if (geo.atoms[i].element !== 'C') continue;
        const st = neighbourStats(geo, i);
        if (st.total === 1) {
            out.push(alert(ctx, null, { a: geo.atoms[i].label, atoms: [geo.atoms[i]] }));
        }
    }
    return out.length > 0 ? out : null;
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const intraGeomTests = new Map([
    [303, test_303],
    [305, test_305],
    [306, test_306],
    [307, test_307],
    [308, test_308],
    [309, test_309],
    [311, test_311],
    [313, test_313],
    [315, test_315],
]);
