// checkcif — full checkCIF/PLATON-style report rendering.
//
// Composes the three sections of a real checkCIF/PLATON report:
//
//   1. Summary page   (IUCr checkCIF "Calculated / Reported" table) — the
//      column-aligned two-column block at the top: datablock, bond precision,
//      unit cell, temperature, then a Calculated/Reported table (volume, space
//      group, formulas, Mr, Dx, Z, Mu, F000, hklmax, Nref, T limits, R/wR2, S).
//   2. Alert body     (PLATON PLA231) — the ALERTS count line and the alerts
//      grouped by level (reused from AlertList.renderBody).
//   3. Results summary (PLATON PLA230) — the ALERT_Level / ALERT_Type counts
//      and the per-category "% Satisfied" statistics.
//
// The layout follows the real IUCr checkCIF web report (ground truths: the
// de36_a / publish.cif and D963_a / publish (1).cif reports). "Calculated"
// values are derived from the CIF structure data (occupancy-weighted atom
// counts, esd-propagated cell volume, reflection limits, ...); values PLATON
// derives by means we cannot reproduce (connectivity-based moiety formula,
// transmission limits, FCF-based Nref, ...) are left blank, exactly as PLATON
// omits them when the data is absent.
//
// Browser-safe: no node: imports.

import { cellVolume, atomicMass, atomicNumber } from './model.js';

const WIDTH = 70;

// PLATON's level / type / category descriptions, verbatim from platon.f
// (module `cif`: ALEVEL, ATYPE; and the PLA230 "% Satisfied" category names).
// Exported so the HTML report renderer can reuse them.
export const ALEVEL = [
    'A = Most Likely a Serious Problem - Resolve or Explain',
    'B = A Potentially Serious Problem - Consider Carefully',
    'C = Check. Ensure it is Not caused by an Omission or Oversight',
    'G = General Info/Check that it is not Something Unexpected',
];
export const ATYPE = [
    'CIF Construction/Syntax Error, Inconsistent or Missing Data.',
    'Indicator that the Structure Model may be Wrong or Deficient.',
    'Indicator that the Structure Quality may be Low.',
    'Improvement, Methodology, Query or Suggestion.',
    'Informative Message, Check.',
];
export const CATEGORIES = [
    'Missing  Experimental  Info Issue(s)',
    'Experimental  Data  Related Issue(s)',
    'Structural  Model   Related Issue(s)',
    'Unresolved or to be Checked Issue(s)',
];

/** Format a number with fixed decimals, or null when missing/invalid. */
function fmt(v, d) {
    if (v === null || v === undefined || !Number.isFinite(v)) return null;
    return v.toFixed(d);
}

/**
 * Original CIF token (string) for a tag, or null when absent/undefined.
 * Prefers model.rawTokens (the exact source text, e.g. "7.4010(15)") over the
 * parsed model.raw, so numeric formatting (trailing zeros, esds) is preserved.
 */
function rawToken(model, tag) {
    if (!model) return null;
    const key = tag.toLowerCase();
    let v = model.rawTokens ? model.rawTokens[key] : undefined;
    if (v === undefined || v === null) v = model.raw ? model.raw[key] : undefined;
    if (v === undefined || v === null) return null;
    let s = String(v).trim();
    // Strip matching surrounding quotes (CIF string syntax, not part of value).
    if ((s.startsWith("'") && s.endsWith("'") && s.length >= 2) ||
        (s.startsWith('"') && s.endsWith('"') && s.length >= 2)) {
        s = s.slice(1, -1).trim();
    }
    if (s === '' || s === '.' || s === '?' || s.startsWith('Symbol(cif-undefined)')) return null;
    return s;
}

/** Numeric value for a tag (esd stripped), or null. */
function rawNum(model, tag) {
    const s = rawToken(model, tag);
    if (s === null) return null;
    const n = Number(s.replace(/\(\d+\)$/, ''));
    return Number.isFinite(n) ? n : null;
}

/** Hill-ordered formula string from an element-count map (e.g. "C27 H35 N7 O5"). */
function hillFormula(counts) {
    const els = Object.keys(counts).filter(e => counts[e] > 0);
    if (!els.length) return null;
    let order;
    if (els.includes('C')) {
        order = ['C'];
        if (els.includes('H')) order.push('H');
        order.push(...els.filter(e => e !== 'C' && e !== 'H').sort());
    } else {
        order = els.sort();
    }
    return order.map(e => (counts[e] === 1 ? e : `${e}${counts[e]}`)).join(' ');
}

/**
 * Standard uncertainty from a CIF token with a parenthesised esd, e.g.
 * "32.486(7)" -> 0.007, "1.372(15)" -> 0.015, "8.1430(16)" -> 0.0016. The esd
 * digits are aligned to the decimals of the value they qualify.
 */
function esdOf(token) {
    if (token == null) return null;
    const s = String(token).trim();
    const m = s.match(/^(.*?)\((\d+)\)/);
    if (!m) return null;
    const dec = (m[1].split('.')[1] || '').length;
    const e = parseInt(m[2], 10) / Math.pow(10, dec);
    return Number.isFinite(e) ? e : null;
}

/** Occupancy-weighted element counts from the atom list (PLATON's "Calculated"). */
function weightedCounts(model) {
    const counts = Object.create(null);
    for (const a of (model.atoms || [])) {
        if (!a.element) continue;
        const occ = (a.occ == null) ? 1 : a.occ;
        counts[a.element] = (counts[a.element] || 0) + occ;
    }
    return counts;
}

/** Integer-rounded occupancy-weighted counts -> { counts, formula } (Hill order). */
function roundedWeighted(model) {
    const w = weightedCounts(model);
    const counts = Object.create(null);
    for (const [el, n] of Object.entries(w)) {
        const r = Math.round(n);
        if (r > 0) counts[el] = r;
    }
    return { counts, formula: hillFormula(counts) };
}

/** Total electron count (sum of atomic numbers) over the weighted counts. */
function weightedElectrons(model) {
    const w = weightedCounts(model);
    let e = 0;
    for (const [el, n] of Object.entries(w)) {
        const z = atomicNumber(el);
        if (z) e += n * z;
    }
    return e;
}

/** True when the CIF carries PLATON/SQUEEZE (or OLEX2 mask) void data. */
function hasSqueeze(model) {
    const isSqueeze = k => k.startsWith('_platon_squeeze') || k.startsWith('_smtbx_masks');
    const raw = model.raw || {};
    for (const key of Object.keys(raw)) {
        if (isSqueeze(key)) return true;
    }
    // SQUEEZE results are usually stored in a loop (_platon_squeeze_void_*),
    // so also scan the loop tags.
    for (const loop of (model.loops || [])) {
        for (const t of (loop.tags || [])) {
            if (isSqueeze(String(t).toLowerCase())) return true;
        }
    }
    // PLATON frequently embeds the SQUEEZE results inside the _shelx_fab_file /
    // _shelx_res_file text fields rather than as standalone CIF loops.
    for (const key of ['_shelx_fab_file', '_shelx_res_file', '_shelx_hkl_file']) {
        const v = raw[key];
        if (v != null && (String(v).includes('_platon_squeeze') || String(v).includes('_smtbx_masks'))) return true;
    }
    return false;
}

/**
 * Calculated cell volume with a propagated standard uncertainty, formatted the
 * way the CIF reports it ("10883(4)", "1326.8(5)"). General triclinic esd
 * propagation: the length derivatives are dV/dx = V/x; angle esds are converted
 * degrees -> radians and differentiated through the triclinic volume expression.
 * The esd is rounded to one significant figure and the volume is given the same
 * number of decimals — this reproduces the reported _cell_volume of both
 * ground-truth reports (de36_a: 3.81 -> "10883(4)"; D963_a: 0.543 ->
 * "1326.8(5)").
 */
function volumeWithEsd(model) {
    const c = model.cell || {};
    if (c.a == null || c.b == null || c.c == null) return null;
    const V = cellVolume(c.a, c.b, c.c, c.alpha, c.beta, c.gamma);
    if (V == null) return null;
    const rt = model.rawTokens || {};
    const sa = esdOf(rt['_cell_length_a']) ?? 0;
    const sb = esdOf(rt['_cell_length_b']) ?? 0;
    const sc = esdOf(rt['_cell_length_c']) ?? 0;
    // Length contributions: dV/dx = V/x  =>  sigma_V^2 += (V/x * sigma_x)^2.
    let varV = V * V * ((sa / c.a) ** 2 + (sb / c.b) ** 2 + (sc / c.c) ** 2);
    // Angle contributions (only when an angle esd is present).
    const DEG = Math.PI / 180;
    const sAl = (esdOf(rt['_cell_angle_alpha']) ?? 0) * DEG;
    const sBe = (esdOf(rt['_cell_angle_beta']) ?? 0) * DEG;
    const sGa = (esdOf(rt['_cell_angle_gamma']) ?? 0) * DEG;
    if (sAl || sBe || sGa) {
        const al = c.alpha * DEG, be = c.beta * DEG, ga = c.gamma * DEG;
        const G = 1 - Math.cos(al) ** 2 - Math.cos(be) ** 2 - Math.cos(ga) ** 2
            + 2 * Math.cos(al) * Math.cos(be) * Math.cos(ga);
        if (G > 0) {
            // dV/dalpha = V * sin(alpha) * (cos(alpha) - cos(beta)cos(gamma)) / G
            const dAl = V * Math.sin(al) * (Math.cos(al) - Math.cos(be) * Math.cos(ga)) / G;
            const dBe = V * Math.sin(be) * (Math.cos(be) - Math.cos(al) * Math.cos(ga)) / G;
            const dGa = V * Math.sin(ga) * (Math.cos(ga) - Math.cos(al) * Math.cos(be)) / G;
            varV += (dAl * sAl) ** 2 + (dBe * sBe) ** 2 + (dGa * sGa) ** 2;
        }
    }
    const sdV = Math.sqrt(varV);
    if (!(sdV > 0)) return String(Math.round(V));
    // Round the esd to one significant figure; give the volume the same number
    // of decimals (CIF convention: "1326.8(5)" = 1326.8 ± 0.5).
    const mag = Math.floor(Math.log10(sdV));
    const dec = Math.max(0, -mag);
    const sd = Math.round(sdV * Math.pow(10, dec));
    return `${V.toFixed(dec)}(${sd})`;
}

/**
 * Calculated maximum Miller indices. In both ground-truth IUCr reports the
 * Calculated h,k,lmax equals the reported reflection limits (max of
 * |limit_min|, limit_max per axis), so those are used when the CIF carries
 * _diffrn_reflns_limit_* tags. The reciprocal-cell derivation from the
 * resolution limit (largest h, k, l whose (h00)/(0k0)/(00l) reflection fits
 * inside the resolving sphere, d(h00) = 1/(h a*) >= d_min) is only a fallback
 * for CIFs without explicit limits.
 */
function calcHklMax(model) {
    // Preferred: the reported reflection limits (IUCr Calculated == Reported).
    const hMax = rawNum(model, '_diffrn_reflns_limit_h_max');
    const kMax = rawNum(model, '_diffrn_reflns_limit_k_max');
    const lMax = rawNum(model, '_diffrn_reflns_limit_l_max');
    if (hMax != null && kMax != null && lMax != null) {
        const hMin = rawNum(model, '_diffrn_reflns_limit_h_min') ?? 0;
        const kMin = rawNum(model, '_diffrn_reflns_limit_k_min') ?? 0;
        const lMin = rawNum(model, '_diffrn_reflns_limit_l_min') ?? 0;
        return `${Math.max(0, -hMin, hMax)},${Math.max(0, -kMin, kMax)},${Math.max(0, -lMin, lMax)}`;
    }
    // Fallback: reciprocal-cell derivation from the resolution limit.
    const c = model.cell || {};
    const lam = model.experimental ? model.experimental.wavelength : null;
    const th = rawNum(model, '_diffrn_reflns_theta_max')
        ?? rawNum(model, '_cell_measurement_theta_max')
        ?? rawNum(model, '_reflns_theta_max');
    if (c.a == null || c.b == null || c.c == null || lam == null || th == null) return null;
    const DEG = Math.PI / 180;
    const dmin = lam / (2 * Math.sin(th * DEG));
    if (!(dmin > 0)) return null;
    const V = cellVolume(c.a, c.b, c.c, c.alpha, c.beta, c.gamma);
    if (V == null || V <= 0) return null;
    const al = c.alpha * DEG, be = c.beta * DEG, ga = c.gamma * DEG;
    const astar = (c.b * c.c * Math.sin(al)) / V;
    const bstar = (c.a * c.c * Math.sin(be)) / V;
    const cstar = (c.a * c.b * Math.sin(ga)) / V;
    if (!(astar > 0 && bstar > 0 && cstar > 0)) return null;
    const h = Math.floor(1 / (astar * dmin));
    const k = Math.floor(1 / (bstar * dmin));
    const l = Math.floor(1 / (cstar * dmin));
    return `${h},${k},${l}`;
}

/** Element symbol from an atom label (leading letters, normalised case). */
function elementOfLabel(label) {
    const m = String(label ?? '').match(/^[A-Za-z]{1,2}/);
    if (!m) return null;
    const s = m[0];
    return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

/**
 * Average C-C bond-length esd from the CIF's _geom_bond loop (bonds whose two
 * atoms are both carbon). PLATON propagates these from the atom coordinates
 * with a hybridization analysis, so this average-of-reported-esds is a
 * best-effort approximation of PLATON's bond precision.
 */
function bondPrecision(model) {
    for (const loop of (model.loops || [])) {
        const tags = (loop.tags || []).map(t => String(t).toLowerCase());
        const i1 = tags.indexOf('_geom_bond_atom_site_label_1');
        const i2 = tags.indexOf('_geom_bond_atom_site_label_2');
        const id = tags.indexOf('_geom_bond_distance');
        if (i1 < 0 || i2 < 0 || id < 0) continue;
        let sum = 0, n = 0;
        for (const row of (loop.rows || [])) {
            if (elementOfLabel(row[i1]) !== 'C' || elementOfLabel(row[i2]) !== 'C') continue;
            const e = esdOf(row[id]);
            if (e != null) { sum += e; n++; }
        }
        if (n > 0) return sum / n;
    }
    return null;
}

/**
 * Collect the summary-page rows as structured data: each row is
 * {kind: 'plain'|'header'|'table', fields: [...]}. This is the single source
 * of the summary content — renderSummaryPage() lays it out as column-aligned
 * text and html-report.js renders it as an HTML table.
 * @param {object} opts
 * @param {object} opts.model   StructureModel
 * @param {string} [opts.fileName]
 */
export function summaryRows({ model, fileName }) {
    const cell = model.cell || {};
    const exp = model.experimental || {};

    // Row kinds: 'plain'  — free-form info line (fields joined by two spaces);
    //            'header' — label column + compact remainder (cell, T, ...);
    //            'table'  — label | Calculated | Reported (columns aligned).
    // Symbols (e.g. a leaked CIF_UNDEFINED) are rendered as empty strings so
    // they can never crash the padded-column layout below.
    const str = (f) => (typeof f === 'symbol' ? '' : f);
    const rows = [];
    const plain = (...fields) => rows.push({ kind: 'plain', fields: fields.map(str).filter(f => f != null && f !== '') });
    const header = (label, ...rest) => rows.push({ kind: 'header', fields: [str(label), ...rest.map(str).filter(f => f != null && f !== '')] });
    const table = (label, calc, rep) => rows.push({ kind: 'table', fields: [str(label) ?? '', str(calc) ?? '', str(rep) ?? ''] });

    // --- Datablock ---
    const block = (model.blockName && String(model.blockName).trim()) || fileName || 'unknown';
    plain(`Datablock: ${block}`);

    // --- Bond precision + wavelength ---
    {
        const bp = bondPrecision(model);
        const wl = rawToken(model, '_diffrn_radiation_wavelength')
            ?? (exp.wavelength != null ? fmt(exp.wavelength, 5) : null);
        if (bp != null || wl != null) {
            header('Bond precision:',
                bp != null ? `C-C = ${fmt(bp, 4)} A` : null,
                wl != null ? `Wavelength=${wl}` : null);
        }
    }

    // --- Unit cell (raw tokens preserve esds and significant figures) ---
    {
        const a = rawToken(model, '_cell_length_a');
        const b = rawToken(model, '_cell_length_b');
        const c = rawToken(model, '_cell_length_c');
        if (a != null && b != null && c != null) {
            header('Cell:', `a=${a}`, `b=${b}`, `c=${c}`);
            const al = rawToken(model, '_cell_angle_alpha');
            const be = rawToken(model, '_cell_angle_beta');
            const ga = rawToken(model, '_cell_angle_gamma');
            if (al != null || be != null || ga != null) {
                header('', `alpha=${al ?? ''}`, `beta=${be ?? ''}`, `gamma=${ga ?? ''}`);
            }
        }
    }

    // --- Temperature ---
    {
        const t = rawToken(model, '_diffrn_ambient_temperature')
            ?? rawToken(model, '_cell_measurement_temperature');
        if (t != null) header('Temperature:', `${t} K`);
    }

    // --- Calculated / Reported table ---
    table('', 'Calculated', 'Reported');

    // Volume: calculated (esd-propagated) vs reported _cell_volume.
    {
        const vCalc = volumeWithEsd(model);
        const vRep = rawToken(model, '_cell_volume');
        if (vCalc != null || vRep != null) table('Volume', vCalc, vRep);
    }

    // Space group: from symmetry (calculated) vs the CIF symbol (reported).
    {
        const sg = model.spaceGroup || {};
        const entry = sg.entry;
        const sgCalc = entry ? entry.hm : null;
        const sgRep = sg.name;
        if (sgCalc != null || sgRep != null) table('Space group', sgCalc, sgRep);
    }

    // Hall group: from symmetry vs _space_group_name_Hall.
    {
        const sg = model.spaceGroup || {};
        const entry = sg.entry;
        const hallCalc = entry ? entry.hs : null;
        const hallRep = rawToken(model, '_space_group_name_hall');
        if (hallCalc != null || hallRep != null) table('Hall group', hallCalc, hallRep);
    }

    // Moiety formula: PLATON's calculated value needs a connectivity/residue
    // analysis (PLA283) we cannot reproduce, so only the reported moiety shows.
    {
        const moiety = rawToken(model, '_chemical_formula_moiety');
        if (moiety != null) table('Moiety formula', '', moiety);
    }

    // Sum formula: occupancy-weighted atom counts vs _chemical_formula_sum.
    // PLATON appends "[+ solvent]" when SQUEEZE/void data is present.
    {
        const { formula } = roundedWeighted(model);
        const rep = model.formula;
        if (formula != null || rep != null) {
            let calc = formula;
            if (calc != null && hasSqueeze(model)) calc += ' [+ solvent]';
            table('Sum formula', calc, rep);
        }
    }

    // Mr: occupancy-weighted formula weight vs _chemical_formula_weight.
    {
        const w = weightedCounts(model);
        let mrCalc = 0, any = false;
        for (const [el, n] of Object.entries(w)) {
            const m = atomicMass(el);
            if (m) { mrCalc += n * m; any = true; }
        }
        if (!any) mrCalc = null;
        const mrRep = model.formulaWeight;
        if (mrCalc != null || mrRep != null) {
            table('Mr', fmt(mrCalc, 2), fmt(mrRep, 2));
        }
    }

    // Dx (calculated density) = Z*Mr/(V*0.602214) vs reported density.
    {
        const Z = model.Z;
        const w = weightedCounts(model);
        let mrCalc = 0, any = false;
        for (const [el, n] of Object.entries(w)) {
            const m = atomicMass(el);
            if (m) { mrCalc += n * m; any = true; }
        }
        if (!any) mrCalc = null;
        const v = cell.volume;
        const dxCalc = (Z != null && mrCalc != null && v != null)
            ? (Z * mrCalc) / (v * 0.602214) : null;
        const dxRep = model.density;
        if (dxCalc != null || dxRep != null) {
            table('Dx,g cm-3', fmt(dxCalc, 3), fmt(dxRep, 3));
        }
    }

    // Z: PLATON shows the reported Z in both columns.
    if (model.Z != null) table('Z', String(model.Z), String(model.Z));

    // Mu (linear absorption coefficient): reported value in both columns.
    {
        const mu = rawNum(model, '_exptl_absorpt_coefficient_mu');
        if (mu != null) table('Mu (mm-1)', fmt(mu, 3), fmt(mu, 3));
    }

    // F000: Z * (weighted electron count) vs _exptl_crystal_F_000.
    {
        const Z = model.Z;
        const electrons = weightedElectrons(model);
        const f000Calc = (Z != null && electrons > 0) ? Z * electrons : null;
        const f000Rep = rawNum(model, '_exptl_crystal_f_000');
        if (f000Calc != null || f000Rep != null) {
            table('F000', fmt(f000Calc, 1), fmt(f000Rep, 1));
        }
    }

    // h,k,lmax: calculated from the resolution limit vs the reported limits.
    {
        const hklCalc = calcHklMax(model);
        const hMax = rawNum(model, '_diffrn_reflns_limit_h_max');
        const kMax = rawNum(model, '_diffrn_reflns_limit_k_max');
        const lMax = rawNum(model, '_diffrn_reflns_limit_l_max');
        let hklRep = null;
        if (hMax != null && kMax != null && lMax != null) {
            const hMin = rawNum(model, '_diffrn_reflns_limit_h_min') ?? 0;
            const kMin = rawNum(model, '_diffrn_reflns_limit_k_min') ?? 0;
            const lMin = rawNum(model, '_diffrn_reflns_limit_l_min') ?? 0;
            hklRep = `${Math.max(0, -hMin, hMax)},${Math.max(0, -kMin, kMax)},${Math.max(0, -lMin, lMax)}`;
        }
        if (hklCalc != null || hklRep != null) table('h,k,lmax', hklCalc, hklRep);
    }

    // Nref: _refine_ls_number_reflns vs _reflns_number_total.
    {
        const nCalc = rawNum(model, '_refine_ls_number_reflns');
        const nRep = rawNum(model, '_reflns_number_total');
        if (nCalc != null || nRep != null) {
            table('Nref',
                nCalc != null ? String(Math.round(nCalc)) : null,
                nRep != null ? String(Math.round(nRep)) : null);
        }
    }

    // Tmin,Tmax: reported absorption-correction T limits. The calculated
    // transmission range needs a crystal-morphology model, so it is left blank.
    {
        const tmin = rawNum(model, '_exptl_absorpt_correction_t_min');
        const tmax = rawNum(model, '_exptl_absorpt_correction_t_max');
        if (tmin != null || tmax != null) {
            const rep = `${tmin != null ? fmt(tmin, 3) : ''},${tmax != null ? fmt(tmax, 3) : ''}`;
            table('Tmin,Tmax', '', rep);
        }
    }

    // Correction method / reported T limits (single line, as in the web report).
    {
        const tmin = rawNum(model, '_exptl_absorpt_correction_t_min');
        const tmax = rawNum(model, '_exptl_absorpt_correction_t_max');
        const corrType = rawToken(model, '_exptl_absorpt_correction_type');
        if (tmin != null || tmax != null || corrType != null) {
            const lim = [];
            if (tmin != null) lim.push(`Tmin=${fmt(tmin, 3)}`);
            if (tmax != null) lim.push(`Tmax=${fmt(tmax, 3)}`);
            let line = 'Correction method= # Reported T Limits:';
            if (lim.length) line += ` ${lim.join(' ')}`;
            if (corrType != null) line += ` AbsCorr = ${String(corrType).toUpperCase()}`;
            plain(line);
        }
    }

    // Data completeness / Theta(max). PLATON's "x/y" completeness is not
    // derivable here, so the measured fraction is shown instead.
    {
        const measFrac = rawToken(model, '_diffrn_measured_fraction_theta_max');
        // The completeness fraction pairs with the reflection-sphere theta max
        // (IUCr ground truths show _diffrn_reflns_theta_max, not the cell-
        // measurement theta).
        const thetaMax = rawToken(model, '_diffrn_reflns_theta_max')
            ?? rawToken(model, '_cell_measurement_theta_max')
            ?? rawToken(model, '_reflns_theta_max');
        if (measFrac != null || thetaMax != null) {
            plain(
                measFrac != null ? `Data completeness= ${measFrac}` : '',
                thetaMax != null ? `Theta(max)= ${thetaMax}` : ''
            );
        }
    }

    // R / wR2 with their reflection counts (I>2sigma for R, all data for wR2).
    {
        const r = rawNum(model, '_refine_ls_r_factor_gt');
        const nR = rawNum(model, '_reflns_number_gt');
        const wr2 = rawNum(model, '_refine_ls_wr_factor_ref');
        const nWr2 = rawNum(model, '_reflns_number_total');
        const pad = n => (n != null ? String(Math.round(n)).padStart(6) : '');
        const rCell = r != null ? `R(reflections)= ${fmt(r, 4)}(${pad(nR)})` : '';
        const wr2Cell = wr2 != null ? `wR2(reflections)= ${fmt(wr2, 4)}(${pad(nWr2)})` : '';
        if (rCell || wr2Cell) plain(rCell, wr2Cell);
    }

    // S (goodness of fit) / Npar (refined parameters).
    {
        const s = rawNum(model, '_refine_ls_goodness_of_fit_ref');
        const npar = rawNum(model, '_refine_ls_number_parameters');
        const sCell = s != null ? `S = ${fmt(s, 3)}` : '';
        const nparCell = npar != null ? `Npar= ${Math.round(npar)}` : '';
        if (sCell || nparCell) plain(sCell, nparCell);
    }

    return rows;
}

/**
 * Render the summary page: the IUCr checkCIF "Calculated / Reported" table
 * shown at the top of a genuine checkCIF report. Rows (see summaryRows) are
 * laid out with padded columns — the label column is widened to the longest
 * label and the Calculated column to the longest calculated value (two-space
 * gutter) — so the Calculated and Reported columns line up vertically, like
 * the columnar table of the IUCr web report. Trailing whitespace is trimmed.
 * @param {object} opts
 * @param {object} opts.model   StructureModel
 * @param {string} [opts.fileName]
 */
export function renderSummaryPage({ model, fileName }) {
    const rows = summaryRows({ model, fileName });

    // --- Layout pass: align the label and Calculated columns ---
    const GAP = 2;
    let labelW = 0, calcW = 0;
    for (const r of rows) {
        if (r.kind === 'plain') continue;
        if (r.fields[0].length > labelW) labelW = r.fields[0].length;
        if (r.kind === 'table' && r.fields[1].length > calcW) calcW = r.fields[1].length;
    }
    const padCol = (s, w) => String(s).padEnd(w + GAP);
    return rows.map(r => {
        if (r.kind === 'plain') return r.fields.join('  ');
        if (r.kind === 'header') return padCol(r.fields[0], labelW) + r.fields.slice(1).join('  ');
        return padCol(r.fields[0], labelW) + padCol(r.fields[1], calcW) + r.fields[2];
    }).map(s => s.replace(/\s+$/, ''));
}

/**
 * Render the results summary (PLATON PLA230): ALERT_Level / ALERT_Type counts
 * and the per-category "% Satisfied" statistics, or the congratulations block
 * when no A/B/C alerts were raised.
 * @param {object} opts
 * @param {object} opts.alerts  AlertList
 * @param {object} [opts.engine] ValidationEngine (for the test-def flags)
 */
export function renderResultsSummary({ alerts, engine }) {
    const out = [];
    const rule = '#' + '='.repeat(WIDTH - 1);
    const counts = alerts.countByLevel();

    // Congratulations when no A/B/C alerts.
    if (counts.A + counts.B + counts.C === 0) {
        out.push(rule);
        if (counts.G === 0) {
            out.push('! Congratulations ! : No (A,B,C,G) ALERT Conditions were Detected');
        } else {
            out.push('! Congratulations ! : No (A,B,C) ALERT Conditions were Detected - Check G-ALERTS');
        }
        out.push(rule);
        return out;
    }

    out.push(rule);
    // PLATON prints a trailing '*' marker line above the summary header.
    out.push('#' + ' '.repeat(WIDTH - 2) + '*');
    out.push(rule);
    out.push(' '.repeat(15) + 'ALERT_Level and ALERT_Type Summary');
    out.push(' '.repeat(15) + '='.repeat(34));

    // Level counts. PLATON's ALEVEL strings already carry the "A = ..." prefix,
    // so the line reads "  4 ALERT_Level_B = A Potentially Serious Problem ...".
    const levelOrder = ['A', 'B', 'C', 'G'];
    for (let i = 0; i < 4; i++) {
        const n = counts[levelOrder[i]] || 0;
        if (n > 0) out.push(`${String(n).padStart(3)} ALERT_Level_${ALEVEL[i]}`);
    }
    out.push('');

    // Type counts.
    const typeCounts = [0, 0, 0, 0, 0];
    for (const a of alerts.alerts) {
        if (a.type >= 1 && a.type <= 5) typeCounts[a.type - 1]++;
    }
    for (let i = 0; i < 5; i++) {
        if (typeCounts[i] > 0) {
            out.push(`${String(typeCounts[i]).padStart(3)} ALERT_Type_${i + 1} ${ATYPE[i]}`);
        }
    }

    // Per-category "% Satisfied" (computed over the implemented tests only).
    if (engine && engine.testDefs) {
        out.push('');
        const implementedNums = engine.implementations
            ? [...engine.implementations.keys()]
            : [...engine.testDefs.keys()];
        for (let cat = 0; cat < 4; cat++) {
            // Total implemented tests carrying this category flag.
            let total = 0;
            for (const num of implementedNums) {
                const def = engine.testDefs.get(num);
                if (def && def.flags && def.flags[cat] === 1) total++;
            }
            // Alerts raised by tests in this category.
            let issues = 0;
            for (const a of alerts.alerts) {
                const def = a.num != null ? engine.testDefs.get(a.num) : null;
                if (def && def.flags && def.flags[cat] === 1) issues++;
            }
            const pct = total > 0 ? Math.round(100 * (total - issues) / total) : 100;
            out.push(`${String(issues).padStart(4)} ${CATEGORIES[cat]} (Out of ${String(total).padStart(4)} Tests) - ${String(pct).padStart(5)} % Satisfied`);
        }
    }

    out.push(rule);
    return out;
}

/**
 * Render the complete checkCIF/PLATON-style report: title banner, summary page,
 * alert body and results summary.
 * @param {object} opts
 * @param {object} opts.model    StructureModel
 * @param {object} opts.alerts   AlertList
 * @param {object} [opts.engine] ValidationEngine
 * @param {string} [opts.title]  banner title (default "checkCIF validation report")
 * @param {string} [opts.fileName]
 * @param {boolean} [opts.showType=true]
 * @param {boolean} [opts.summary=true]  include the summary page
 * @param {boolean} [opts.resultsSummary=true]  include the results summary
 */
export function renderReport({ model, alerts, engine, title = 'checkCIF validation report', fileName, showType = true, summary = true, resultsSummary = true }) {
    const out = [];
    out.push('='.repeat(WIDTH));
    out.push(`  ${title}`);
    out.push('='.repeat(WIDTH));
    if (summary && model) {
        out.push('');
        out.push(...renderSummaryPage({ model, fileName }));
        out.push('');
    }
    out.push(...alerts.renderBody({ showType }));
    if (resultsSummary) {
        out.push(...renderResultsSummary({ alerts, engine }));
    }
    return out.join('\n');
}
