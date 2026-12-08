// checkcif — _2xx "ADP-related" validation tests (first batch).
//
// Semantics cross-checked against the PLATON-2026 source where possible.
//
// Deferred (needs engines not yet built):
//   _201/_202/_211/_212/_220.._223/_260  residue grouping (main residue vs
//       anion/solvent) — needs the connectivity/residue engine
//   _213.._218/_224/_250  U(i,j) tensor analysis — needs anisotropic ADP
//       parsing (_atom_site_anisotrop) in the model
//   _230.._234  Hirshfeld test — needs geometry (H-atom placement)
//   _241.._245  neighbour comparison / H-to-parent bonding — needs connectivity

import { makeAlert, renderMessage } from '../engine.js';
import { levelFor } from '../levels.js';
import { getNum, countAtoms } from './helpers.js';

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
// _200: Reported _diffrn_ambient_temperature (K).
//
// PLATON: fires when the data-collection temperature is < 2 K (near absolute
// zero), exactly 293 K (the SHELXL97 room-temperature default, likely not
// refined) or exactly 273 K (0 °C, a likely error).
// ---------------------------------------------------------------------------
function test_200(ctx) {
    const temp = ctx.model.experimental?.temperature;
    if (temp == null) return null;
    if (temp < 2 || temp === 293 || temp === 273) {
        return [alert(ctx, null, { i: temp })];
    }
    return null;
}

// ---------------------------------------------------------------------------
// _203: Negative isotropic ADP for $A (per atom).
// ---------------------------------------------------------------------------
function test_203(ctx) {
    const { model } = ctx;
    const out = [];
    for (const a of model.atoms) {
        if (a.uiso != null && a.uiso < 0) {
            out.push(alert(ctx, null, { a: a.label, f: a.uiso, atoms: [a] }));
        }
    }
    return out.length > 0 ? out : null;
}

// ---------------------------------------------------------------------------
// _210: No anisotropic ADPs found in CIF.
//
// PLATON: IF (IPR(32) == 0 .AND. IGBL(22) /= -1) — fires when no atom carries
// anisotropic displacement parameters. (The IGBL(22) gate is an internal
// processing-mode flag; we fire on the plain condition.) NOTE: the reference
// server report for publish (1).cif (all-Uiso) did NOT fire this test — the
// server build may differ; implemented per the 2026 source.
// ---------------------------------------------------------------------------
function test_210(ctx) {
    const { model } = ctx;
    // Anisotropic ADPs are not captured by extractAtoms yet; detect via the
    // adpType field ('Uani'/'Uij' markers) when present.
    let nAni = 0;
    for (const a of model.atoms) {
        const t = a.adpType ? String(a.adpType).toLowerCase() : '';
        if (t.includes('ani') || t.includes('ij') || t.includes('tensor')) { nAni++; }
    }
    if (nAni === 0 && model.atoms.length > 0) {
        return [alert(ctx)];
    }
    return null;
}

// ---------------------------------------------------------------------------
// _299: Atom Site Occupancy Constrained at $F.
//
// PLATON: counts main-residue atoms with occupancy exactly 0.5 and zero
// occupancy s.u. (IPR(784)); fires once when any exist. The main-residue gate
// (I <= IPR(37)) is not applied here (needs the residue engine).
// ---------------------------------------------------------------------------
function test_299(ctx) {
    const { model } = ctx;
    let n = 0;
    for (const a of model.atoms) {
        if (a.occ === 0.5) n++;
    }
    if (n > 0) {
        return [alert(ctx, null, { f: 0.5 })];
    }
    return null;
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const adpTests = new Map([
    [200, test_200],
    [203, test_203],
    [210, test_210],
    [299, test_299],
]);
