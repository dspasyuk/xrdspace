// checkcif — structure model extracted from a parsed CIF.
//
// Provides the context object that validation tests operate on:
//   atoms[]        — from the _atom_site loop
//   cell           — {a,b,c,alpha,beta,gamma,volume}
//   spaceGroup     — {name, number, ops} (ops resolved via the SG provider)
//   experimental   — wavelength, temperature, etc.
//   formula        — chemical formula / Z / density
//
// Browser-safe: no node: imports.

import { CIF_UNDEFINED } from './cif-parser.js';

/**
 * Parse a CIF numeric token that may carry an esd in parentheses, e.g.
 * "32.486(7)" -> { value: 32.486, esd: 0.007, digits: 1 }
 * "0.0234(15)" -> { value: 0.0234, esd: 0.0015, digits: 2 }
 * Returns null for undefined/missing.
 */
export function parseNumEsd(tok) {
    if (tok === undefined || tok === null) return null;
    if (tok === CIF_UNDEFINED) return null;
    let s = String(tok).trim();
    if (s === '' || s === '.' || s === '?') return null;
    const m = s.match(/^([+-]?[\d.]+)(?:\((\d+)\))?$/);
    if (!m) {
        const n = Number(s);
        return Number.isFinite(n) ? { value: n, esd: null, digits: 0 } : null;
    }
    const valueStr = m[1];
    const value = Number(valueStr);
    let esd = null, digits = 0;
    if (m[2] !== undefined) {
        const esdStr = m[2];
        digits = esdStr.length;
        // The parenthesised esd is aligned with the value's last digit: its
        // scale is set by the number of decimal places in the value.
        // e.g. "32.486(7)" -> 32.486 ± 0.007 ; "0.0234(15)" -> ± 0.0015
        const dot = valueStr.indexOf('.');
        const decimals = dot === -1 ? 0 : valueStr.length - dot - 1;
        esd = Number(esdStr) * Math.pow(10, -decimals);
    }
    return { value, esd, digits };
}

/** Parse a token to a plain number or null. */
export function toNum(tok) {
    if (tok === undefined || tok === null || tok === CIF_UNDEFINED) return null;
    const s = String(tok).trim();
    if (s === '' || s === '.' || s === '?') return null;
    const n = Number(s.replace(/\(\d+\)$/, ''));
    return Number.isFinite(n) ? n : null;
}

// Common element -> atomic mass (for formula/density work). Extended on demand.
const ATOMIC_MASS = {
    H: 1.008, He: 4.003, Li: 6.94, Be: 9.012, B: 10.81, C: 12.011, N: 14.007,
    O: 15.999, F: 18.998, Ne: 20.180, Na: 22.990, Mg: 24.305, Al: 26.982,
    Si: 28.085, P: 30.974, S: 32.06, Cl: 35.45, Ar: 39.948, K: 39.098,
    Ca: 40.078, Sc: 44.956, Ti: 47.867, V: 50.942, Cr: 51.996, Mn: 54.938,
    Fe: 55.845, Co: 58.933, Ni: 58.693, Cu: 63.546, Zn: 65.38, Ga: 69.723,
    Ge: 72.63, As: 74.922, Se: 78.971, Br: 79.904, Kr: 83.798, Rb: 85.468,
    Sr: 87.62, Y: 88.906, Zr: 91.224, Nb: 92.906, Mo: 95.95, Tc: 98,
    Ru: 101.07, Rh: 102.91, Pd: 106.42, Ag: 107.87, Cd: 112.41, In: 114.82,
    Sn: 118.71, Sb: 121.76, Te: 127.60, I: 126.90, Xe: 131.29, Cs: 132.91,
    Ba: 137.33, La: 138.91, Ce: 140.12, Pr: 140.91, Nd: 144.24, Sm: 150.36,
    Eu: 151.96, Gd: 157.25, Tb: 158.93, Dy: 162.50, Ho: 164.93, Er: 167.26,
    Tm: 168.93, Yb: 173.05, Lu: 174.97, Hf: 178.49, Ta: 180.95, W: 183.84,
    Re: 186.21, Os: 190.23, Ir: 192.22, Pt: 195.08, Au: 196.97, Hg: 200.59,
    Tl: 204.38, Pb: 207.2, Bi: 208.98, Po: 209, At: 210, Rn: 222, Fr: 223,
    Ra: 226, Ac: 227, Th: 232.04, Pa: 231.04, U: 238.03, Np: 237, Pu: 244,
    Am: 243, Cm: 247, Bk: 247, Cf: 251, Es: 252, Fm: 257, Md: 258, No: 259,
    Lr: 266, Rf: 267, Db: 268, Sg: 269, Bh: 270, Hs: 269, Mt: 278,
};

export function atomicMass(element) {
    if (!element) return null;
    const e = element.charAt(0).toUpperCase() + element.slice(1).toLowerCase();
    return ATOMIC_MASS[e] ?? null;
}

// Common element -> atomic number (Z), for F000 / electron-count work.
const ATOMIC_NUMBER = {
    H: 1, He: 2, Li: 3, Be: 4, B: 5, C: 6, N: 7, O: 8, F: 9, Ne: 10,
    Na: 11, Mg: 12, Al: 13, Si: 14, P: 15, S: 16, Cl: 17, Ar: 18, K: 19,
    Ca: 20, Sc: 21, Ti: 22, V: 23, Cr: 24, Mn: 25, Fe: 26, Co: 27, Ni: 28,
    Cu: 29, Zn: 30, Ga: 31, Ge: 32, As: 33, Se: 34, Br: 35, Kr: 36, Rb: 37,
    Sr: 38, Y: 39, Zr: 40, Nb: 41, Mo: 42, Tc: 43, Ru: 44, Rh: 45, Pd: 46,
    Ag: 47, Cd: 48, In: 49, Sn: 50, Sb: 51, Te: 52, I: 53, Xe: 54, Cs: 55,
    Ba: 56, La: 57, Ce: 58, Pr: 59, Nd: 60, Pm: 61, Sm: 62, Eu: 63, Gd: 64,
    Tb: 65, Dy: 66, Ho: 67, Er: 68, Tm: 69, Yb: 70, Lu: 71, Hf: 72, Ta: 73,
    W: 74, Re: 75, Os: 76, Ir: 77, Pt: 78, Au: 79, Hg: 80, Tl: 81, Pb: 82,
    Bi: 83, Po: 84, At: 85, Rn: 86, Fr: 87, Ra: 88, Ac: 89, Th: 90, Pa: 91,
    U: 92, Np: 93, Pu: 94, Am: 95, Cm: 96, Bk: 97, Cf: 98, Es: 99, Fm: 100,
    Md: 101, No: 102, Lr: 103, Rf: 104, Db: 105, Sg: 106, Bh: 107, Hs: 108,
    Mt: 109, Ds: 110, Rg: 111, Cn: 112, Nh: 113, Fl: 114, Mc: 115, Lv: 116,
    Ts: 117, Og: 118,
};

export function atomicNumber(element) {
    if (!element) return null;
    const e = element.charAt(0).toUpperCase() + element.slice(1).toLowerCase();
    return ATOMIC_NUMBER[e] ?? null;
}

/** Determine an atom's element symbol from label / type_symbol. */
function elementOf(label, typeSymbol) {
    if (typeSymbol && typeSymbol !== '.') {
        const m = String(typeSymbol).match(/^([A-Za-z]{1,2})/);
        if (m) return m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
    }
    if (label) {
        const m = String(label).match(/^([A-Za-z]{1,2})/);
        if (m) return m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
    }
    return null;
}

class StructureModel {
    constructor() {
        this.atoms = [];
        this.cell = { a: null, b: null, c: null, alpha: null, beta: null, gamma: null, volume: null };
        this.spaceGroup = { name: null, number: null, ops: null, laue: null };
        this.experimental = {};
        this.formula = null;
        this.formulaWeight = null;
        this.Z = null;
        this.density = null;
        this.raw = null;          // lowercased tag -> value map
        this.rawTokens = null;    // lowercased tag -> original CIF token string
        this.loops = [];          // raw loops
        this.blockName = null;
    }

    /** Number of atoms of each element. */
    elementCounts() {
        const counts = Object.create(null);
        for (const a of this.atoms) {
            if (!a.element) continue;
            counts[a.element] = (counts[a.element] || 0) + 1;
        }
        return counts;
    }

    /** Total formula weight from element counts (approximate, using atomic masses). */
    computeFormulaWeight() {
        const counts = this.elementCounts();
        let mw = 0;
        for (const [el, n] of Object.entries(counts)) {
            const m = atomicMass(el);
            if (m) mw += m * n;
        }
        return mw || null;
    }
}

/**
 * Build a StructureModel from a parsed CIF result (first block with atom data,
 * or the first block). `sgProvider` is an optional function(nameOrNumber)->sg.
 */
export function buildModel(parseResult, sgProvider = null) {
    const model = new StructureModel();
    const blocks = parseResult.blocks || [];
    // Prefer the block that actually contains atom_site data.
    let block = null;
    for (const b of blocks) {
        if (b.loops.some(l => l.tags.some(t => /_atom_site_label/i.test(t)))) { block = b; break; }
    }
    if (!block) block = blocks[0];
    if (!block) return model;

    model.blockName = block.name;
    model.loops = block.loops;

    // Case-insensitive tag lookup: CIF datanames are case-insensitive by spec,
    // and files vary in capitalisation. model.raw exposes the lowercased view
    // so that helpers querying with any casing work uniformly.
    const lowerValues = Object.create(null);
    for (const k of block.order) lowerValues[k.toLowerCase()] = block.values[k];
    model.raw = lowerValues;
    // Original (unparsed) token strings, also lowercased by tag. Numeric tokens
    // are coerced to JS numbers in model.raw (e.g. "7.4010" -> 7.401, dropping
    // the trailing zero), so the report's summary page reads these to preserve
    // the exact CIF formatting (esds and significant figures).
    const lowerRawTokens = Object.create(null);
    for (const k of block.order) lowerRawTokens[k.toLowerCase()] = block.raw ? block.raw[k] : undefined;
    model.rawTokens = lowerRawTokens;
    const get = (tag) => lowerValues[tag.toLowerCase()];
    const getNum = (tag) => toNum(get(tag));

    // --- unit cell ---
    const a = getNum('_cell_length_a'), b = getNum('_cell_length_b'), c = getNum('_cell_length_c');
    const al = getNum('_cell_angle_alpha'), be = getNum('_cell_angle_beta'), ga = getNum('_cell_angle_gamma');
    model.cell = { a, b, c, alpha: al, beta: be, gamma: ga, volume: getNum('_cell_volume') };
    if (model.cell.volume == null && a && b && c) {
        model.cell.volume = cellVolume(a, b, c, al, be, ga);
    }

    // --- space group ---
    // Prefer the definitive IT number when present; fall back to the symbol.
    const itNumber = getNum('_space_group_it_number') ?? getNum('_space_group_sgroup_number');
    let sgName = get('_space_group_name_h-m_alt') ?? get('_symmetry_space_group_name_h-m')
        ?? get('_space_group_name_h-m') ?? get('_symmetry_space_group_name_hall');
    // get() may return the CIF_UNDEFINED symbol (tag present, value "?") —
    // never let it escape into the model.
    if (typeof sgName !== 'string') sgName = null;
    else sgName = sgName.trim() || null;
    model.spaceGroup.name = sgName;
    model.spaceGroup.itNumber = (typeof itNumber === 'number') ? itNumber : null;
    if (sgProvider) {
        const sg = (itNumber != null) ? sgProvider(itNumber) : (sgName ? sgProvider(sgName) : null);
        if (sg) {
            model.spaceGroup.number = sg.id;
            model.spaceGroup.ops = sg.s;
            model.spaceGroup.entry = sg;
        }
    }

    // --- experimental ---
    model.experimental.wavelength = getNum('_diffrn_radiation_wavelength_wavelength') ?? getNum('_diffrn_radiation_wavelength');
    model.experimental.temperature = getNum('_diffrn_ambient_temperature') ?? getNum('_cell_measurement_temperature');
    model.experimental.thetaMax = getNum('_diffrn_reflns_limit_h_max') != null ? null : null;
    model.experimental.Rint = getNum('_refine_ls_R_factor_all') ?? getNum('_R_factor_all');
    model.experimental.wRfactor = getNum('_refine_ls_wR_factor_all');
    model.experimental.goodnessOfFit = getNum('_refine_ls_goodness_of_fit_all');
    // Refinement summary values (used by the report's summary page). R1/wR2
    // prefer the all-data values, falling back to the >2sigma (gt) values.
    model.experimental.R1 = getNum('_refine_ls_R_factor_all') ?? getNum('_refine_ls_R_factor_gt');
    model.experimental.wR2 = getNum('_refine_ls_wR_factor_all') ?? getNum('_refine_ls_wR_factor_gt');
    model.experimental.nParameters = getNum('_refine_ls_number_parameters');
    model.experimental.nRefineReflns = getNum('_refine_ls_number_reflns');

    // --- formula ---
    model.formula = (typeof get('_chemical_formula_sum') === 'string') ? get('_chemical_formula_sum').trim() : null;
    model.formulaWeight = getNum('_chemical_formula_weight');
    model.Z = getNum('_cell_formula_units_Z') ?? getNum('_chemical_structure_Z');
    model.density = getNum('_exptl_crystal_density_diffrn') ?? getNum('_exptl_crystal_density_calcd');

    // --- atoms ---
    model.atoms = extractAtoms(block);

    return model;
}

/** Extract the atom list from the _atom_site loop. */
function extractAtoms(block) {
    const loop = block.loops.find(l => l.tags.some(t => /_atom_site_label/i.test(t)));
    if (!loop) return [];
    const tags = loop.tags.map(t => t.toLowerCase());
    const idx = (name) => tags.findIndex(t => t === name);
    const iLabel = idx('_atom_site_label');
    const iType = idx('_atom_site_type_symbol');
    const iX = idx('_atom_site_fract_x');
    const iY = idx('_atom_site_fract_y');
    const iZ = idx('_atom_site_fract_z');
    const iOcc = idx('_atom_site_occupancy');
    const iUiso = idx('_atom_site_U_iso_or_equiv');
    const iAdp = idx('_atom_site_adp_type');
    const iCalc = idx('_atom_site_calc_flag');
    const iPosFlag = idx('_atom_site_refinement_flags_posn');
    const iAdpFlag = idx('_atom_site_refinement_flags_adp');
    const iOccFlag = idx('_atom_site_refinement_flags_occupancy');
    const iSymOrder = idx('_atom_site_site_symmetry_order');

    const atoms = [];
    for (const row of loop.rows) {
        const label = iLabel >= 0 ? row[iLabel] : null;
        const typeSymbol = iType >= 0 ? row[iType] : null;
        const x = iX >= 0 ? toNum(row[iX]) : null;
        const y = iY >= 0 ? toNum(row[iY]) : null;
        const z = iZ >= 0 ? toNum(row[iZ]) : null;
        const occ = iOcc >= 0 ? toNum(row[iOcc]) : null;
        const uiso = iUiso >= 0 ? toNum(row[iUiso]) : null;
        const adpType = iAdp >= 0 ? row[iAdp] : null;
        const calcFlag = iCalc >= 0 ? row[iCalc] : null;
        const posFlag = iPosFlag >= 0 ? row[iPosFlag] : null;
        const adpFlag = iAdpFlag >= 0 ? row[iAdpFlag] : null;
        const occFlag = iOccFlag >= 0 ? row[iOccFlag] : null;
        const symOrder = iSymOrder >= 0 ? toNum(row[iSymOrder]) : null;
        atoms.push({
            label: label === CIF_UNDEFINED ? null : label,
            typeSymbol: typeSymbol === CIF_UNDEFINED ? null : typeSymbol,
            element: elementOf(label, typeSymbol),
            x, y, z, occ, uiso, adpType, calcFlag,
            // Coordinate s.u.'s, parsed from inline "(n)" notation when the
            // CIF carries them (needed by _160/_161-_163/_166).
            xStd: iX >= 0 ? esdOf(row[iX]) : null,
            yStd: iY >= 0 ? esdOf(row[iY]) : null,
            zStd: iZ >= 0 ? esdOf(row[iZ]) : null,
            posFlag: posFlag === CIF_UNDEFINED ? null : posFlag,
            adpFlag: adpFlag === CIF_UNDEFINED ? null : adpFlag,
            occFlag: occFlag === CIF_UNDEFINED ? null : occFlag,
            symOrder,
            raw: row,
        });
    }
    return atoms;
}

/**
 * Parse the inline "(n)" s.u. of a CIF value token, or null.
 *
 * The parenthesised digits must be scaled by the value's decimal places, exactly
 * as parseNumEsd does: "0.5417(2)" -> 0.0002 (2 x 10^-4), "0.41918(19)" ->
 * 0.00019 (19 x 10^-5). Returning the raw integer (2, 19) instead — as an
 * earlier version did — makes coordinate s.u. ratios wrong by the factor of ten
 * between coordinates quoted to different decimal counts, which made _160 fire
 * for atoms whose true s.u. ratio is ~1. Delegates to parseNumEsd so the two
 * parsers can never drift apart again.
 */
function esdOf(tok) {
    const parsed = parseNumEsd(tok);
    return parsed ? parsed.esd : null;
}

/** Unit-cell volume from lengths and angles (deg). */
export function cellVolume(a, b, c, alpha, beta, gamma) {
    if (![a, b, c, alpha, beta, gamma].every(v => typeof v === 'number' && isFinite(v))) return null;
    const al = alpha * Math.PI / 180, be = beta * Math.PI / 180, ga = gamma * Math.PI / 180;
    const cosAl = Math.cos(al), cosBe = Math.cos(be), cosGa = Math.cos(ga);
    const sinAl = Math.sin(al);
    const v = a * b * c * Math.sqrt(
        1 - cosAl * cosAl - cosBe * cosBe - cosGa * cosGa + 2 * cosAl * cosBe * cosGa
    );
    return v;
}

export { StructureModel };
