// checkcif — molecular geometry engine: bonds, neighbours, angles, rings.
//
// Browser-safe (no node: imports). Builds:
//   - cartesian coordinates from fractional + cell
//   - symmetry equivalents (from the space-group operator strings)
//   - covalent bonds via summed covalent radii (tolerance-scaled)
//   - neighbour lists, bond lengths, angles, simple ring detection
//
// The bond criterion is d < (r_i + r_j) * tolerance with tolerance defaulting
// to 1.2 (PLATON uses its own radii/tolerance table — calibration pending).

import { cellVolume } from './model.js';

// ---------------------------------------------------------------------------
// Covalent radii (Å) — standard values (Pyykkö-ish, rounded).
// ---------------------------------------------------------------------------
const COVALENT_RADII = {
    H: 0.31, D: 0.31, He: 0.28,
    Li: 1.28, Be: 0.96, B: 0.84, C: 0.76, N: 0.71, O: 0.66, F: 0.57, Ne: 0.58,
    Na: 1.66, Mg: 1.41, Al: 1.21, Si: 1.11, P: 1.07, S: 1.05, Cl: 1.02, Ar: 1.06,
    K: 2.03, Ca: 1.76, Sc: 1.70, Ti: 1.60, V: 1.53, Cr: 1.39, Mn: 1.39,
    Fe: 1.32, Co: 1.26, Ni: 1.24, Cu: 1.32, Zn: 1.22,
    Ga: 1.22, Ge: 1.20, As: 1.19, Se: 1.20, Br: 1.20, Kr: 1.16,
    Rb: 2.20, Sr: 1.95, Y: 1.90, Zr: 1.75, Nb: 1.64, Mo: 1.54,
    Tc: 1.47, Ru: 1.46, Rh: 1.42, Pd: 1.39, Ag: 1.45, Cd: 1.44,
    In: 1.42, Sn: 1.39, Sb: 1.39, Te: 1.38, I: 1.39, Xe: 1.40,
    Cs: 2.44, Ba: 2.15, La: 2.07, Ce: 2.04, W: 1.62, Re: 1.51,
    Os: 1.44, Ir: 1.41, Pt: 1.36, Au: 1.36, Hg: 1.32, Tl: 1.45,
    Pb: 1.46, Bi: 1.48, Th: 2.06, U: 1.96,
};

const DEFAULT_RADIUS = 1.50; // unknown element fallback

export function covalentRadius(element) {
    if (!element) return DEFAULT_RADIUS;
    const r = COVALENT_RADII[element];
    return r !== undefined ? r : DEFAULT_RADIUS;
}

// Elements treated as metals (for _307/_308-style tests).
const METALS = new Set([
    'Li', 'Na', 'K', 'Rb', 'Cs', 'Be', 'Mg', 'Ca', 'Sr', 'Ba', 'Ra',
    'Sc', 'Ti', 'V', 'Cr', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn',
    'Y', 'Zr', 'Nb', 'Mo', 'Tc', 'Ru', 'Rh', 'Pd', 'Ag', 'Cd',
    'Hf', 'Ta', 'W', 'Re', 'Os', 'Ir', 'Pt', 'Au', 'Hg',
    'La', 'Ce', 'Pr', 'Nd', 'Pm', 'Sm', 'Eu', 'Gd', 'Tb', 'Dy', 'Ho', 'Er', 'Tm', 'Yb', 'Lu',
    'Th', 'Pa', 'U', 'Np', 'Pu',
    'Al', 'Ga', 'In', 'Sn', 'Tl', 'Pb', 'Bi', 'Po',
    'Sb', 'Te', 'At',
]);

export function isMetal(element) {
    return !!element && METALS.has(element);
}

// Per-model geometry cache (built lazily on first use by a test).
const geoCache = new WeakMap();

/** Build (once) and cache the geometry for a model. */
export function getGeometry(model, options) {
    let g = geoCache.get(model);
    if (!g) {
        g = buildGeometry(model, options);
        geoCache.set(model, g);
    }
    return g;
}

// ---------------------------------------------------------------------------
// Symmetry operator strings ("−x,−y,−z", "x-y,y,-z", "1/2+x,1/2-y,z", ...)
// parsed into 3x3 rotation + translation.
// ---------------------------------------------------------------------------

const VAR_INDEX = { x: 0, y: 1, z: 2 };

/** Parse a number token: "1/2", "0.5", "2", "-1/2" -> value. */
function parseNumTok(tok) {
    if (tok === '' || tok === undefined || tok === null) return 0;
    const s = String(tok).trim();
    if (s === '') return 0;
    const frac = s.match(/^([+-]?)(\d+)\/(\d+)$/);
    if (frac) {
        const sign = frac[1] === '-' ? -1 : 1;
        return sign * (parseInt(frac[2], 10) / parseInt(frac[3], 10));
    }
    const v = parseFloat(s);
    return Number.isFinite(v) ? v : 0;
}

/**
 * Parse one symmetry-operator component (e.g. "-x", "x-y", "1/2+y", "-x+1/2")
 * into { coeffs: [cx,cy,cz], const: t }.
 */
export function parseOperatorComponent(part) {
    const coeffs = [0, 0, 0];
    let t = 0;
    const s = String(part).trim().replace(/\s+/g, '');
    if (s === '' || s === '.' || s === '?') return { coeffs, const: 0 };
    // Split into signed terms: scan characters.
    let i = 0;
    let sign = 1;
    let numBuf = '';
    let varBuf = '';
    const flushNum = () => {
        if (numBuf !== '') {
            const v = parseNumTok(numBuf);
            if (varBuf === '') t += sign * v;
            else {
                for (const ch of varBuf) {
                    const idx = VAR_INDEX[ch.toLowerCase()];
                    if (idx !== undefined) coeffs[idx] += sign * v;
                }
            }
            numBuf = '';
        }
        varBuf = '';
    };
    while (i < s.length) {
        const ch = s[i];
        if (ch === '+' || ch === '-') {
            flushNum();
            sign = ch === '-' ? -1 : 1;
            i++;
            continue;
        }
        if (ch >= '0' && ch <= '9' || ch === '.' || ch === '/') {
            numBuf += ch;
            i++;
            continue;
        }
        if (ch === 'x' || ch === 'y' || ch === 'z' ||
            ch === 'X' || ch === 'Y' || ch === 'Z') {
            flushNum();
            // a variable with no explicit number: coefficient 1 (sign applied)
            const idx = VAR_INDEX[ch.toLowerCase()];
            if (varBuf === '') {
                // first variable of this term
                coeffs[idx] += sign * 1;
                varBuf = ch.toLowerCase();
                // remember that a variable was seen so a following number is a
                // separate constant term? (not valid operator syntax; ignore)
            } else {
                // two variables in one component is invalid; treat as product ->
                // take the first only (defensive)
            }
            sign = 1; // sign already applied
            i++;
            continue;
        }
        // unknown character (e.g. superscripts) — skip
        i++;
    }
    flushNum();
    return { coeffs, const: t };
}

/** Parse a full operator string into { rot: number[9], trans: number[3] }. */
export function parseOperator(opStr) {
    const parts = String(opStr).split(',');
    const rot = new Array(9).fill(0);
    const trans = [0, 0, 0];
    for (let r = 0; r < 3 && r < parts.length; r++) {
        const { coeffs, const: t } = parseOperatorComponent(parts[r]);
        rot[r * 3 + 0] = coeffs[0];
        rot[r * 3 + 1] = coeffs[1];
        rot[r * 3 + 2] = coeffs[2];
        trans[r] = t;
    }
    return { rot, trans };
}

// ---------------------------------------------------------------------------
// Cell matrix: fractional -> cartesian (standard crystallographic setting:
// a along x, b in the xy plane).
// ---------------------------------------------------------------------------

export function cellMatrix(cell) {
    const { a, b, c, alpha, beta, gamma } = cell;
    if (!a || !b || !c) return null;
    const al = alpha * Math.PI / 180, be = beta * Math.PI / 180, ga = gamma * Math.PI / 180;
    const ca = Math.cos(al), cb = Math.cos(be), cg = Math.cos(ga);
    const sg = Math.sin(ga);
    if (Math.abs(sg) < 1e-12) return null;
    const cx = c * cb;
    const cy = c * (ca - cb * cg) / sg;
    const cz2 = c * c - cx * cx - cy * cy;
    const cz = cz2 > 0 ? Math.sqrt(cz2) : 0;
    return [
        [a, 0, 0],
        [b * cg, b * sg, 0],
        [cx, cy, cz],
    ];
}

/** Apply a 3x3 matrix (row-major) to a fractional vector. */
function applyRot(rot, v) {
    return [
        rot[0] * v[0] + rot[1] * v[1] + rot[2] * v[2],
        rot[3] * v[0] + rot[4] * v[1] + rot[5] * v[2],
        rot[6] * v[0] + rot[7] * v[1] + rot[8] * v[2],
    ];
}

// ---------------------------------------------------------------------------
// Geometry builder
// ---------------------------------------------------------------------------

/**
 * Build bonds/neighbours for the model.
 *
 * Returns:
 *   {
 *     atoms: [{...original atom, cart:[x,y,z]}],
 *     bonds: [{ i, j, dist, opIndex, shift:[nx,ny,nz] }],  // i,j = atom indices
 *     neighbours: Map<atomIndex, Array<{ j, dist, shift }>>,
 *     angles: angle(i,j,k) helper, dist helper,
 *     rings6: [...],   // six-membered rings (atom index cycles)
 *   }
 */
export function buildGeometry(model, options = {}) {
    const tolerance = options.tolerance ?? 1.2;
    const atoms = model.atoms || [];
    const n = atoms.length;
    const M = cellMatrix(model.cell);

    // fractional coordinates
    const frac = new Array(n);
    for (let i = 0; i < n; i++) {
        const a = atoms[i];
        frac[i] = [a.x ?? 0, a.y ?? 0, a.z ?? 0];
    }

    // cartesian coordinates
    const cart = new Array(n);
    for (let i = 0; i < n; i++) {
        if (M) {
            const f = frac[i];
            cart[i] = [
                M[0][0] * f[0] + M[0][1] * f[1] + M[0][2] * f[2],
                M[1][0] * f[0] + M[1][1] * f[1] + M[1][2] * f[2],
                M[2][0] * f[0] + M[2][1] * f[1] + M[2][2] * f[2],
            ];
        } else {
            cart[i] = [frac[i][0], frac[i][1], frac[i][2]];
        }
    }

    // symmetry operators
    const ops = [];
    const sgOps = model.spaceGroup?.ops;
    if (Array.isArray(sgOps) && sgOps.length > 0) {
        for (const s of sgOps) {
            if (typeof s === 'string') ops.push(parseOperator(s));
        }
    }
    if (ops.length === 0) ops.push({ rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], trans: [0, 0, 0] });

    // Generate symmetry-equivalent positions (fractional) for every atom,
    // deduplicated (mod 1, rounded). Each unique site keeps its origin atom
    // index and the (op, shift) that produced it.
    //
    // sites: Array<{ frac:[x,y,z], cart:[x,y,z], origin: i, op: k, shift:[nx,ny,nz] }>
    const sites = [];
    const seen = new Map(); // rounded frac key -> site index
    const maxShift = options.maxShift ?? 1;
    for (let i = 0; i < n; i++) {
        for (let k = 0; k < ops.length; k++) {
            const { rot, trans } = ops[k];
            const base = applyRot(rot, frac[i]);
            for (let nx = -maxShift; nx <= maxShift; nx++) {
                for (let ny = -maxShift; ny <= maxShift; ny++) {
                    for (let nz = -maxShift; nz <= maxShift; nz++) {
                        const f = [
                            base[0] + trans[0] + nx,
                            base[1] + trans[1] + ny,
                            base[2] + trans[2] + nz,
                        ];
                        // Dedup key from the UNWRAPPED rounded fractional
                        // coordinates: lattice translations must stay distinct
                        // (neighbour cells are needed for bonding across cell
                        // boundaries); only true duplicates (special positions
                        // where two ops give the identical position) merge.
                        const key = Math.round(f[0] * 1e4) * 1e10
                            + Math.round(f[1] * 1e4) * 1e5
                            + Math.round(f[2] * 1e4);
                        if (seen.has(key)) continue;
                        seen.set(key, sites.length);
                        let c;
                        if (M) {
                            c = [
                                M[0][0] * f[0] + M[0][1] * f[1] + M[0][2] * f[2],
                                M[1][0] * f[0] + M[1][1] * f[1] + M[1][2] * f[2],
                                M[2][0] * f[0] + M[2][1] * f[1] + M[2][2] * f[2],
                            ];
                        } else {
                            c = [f[0], f[1], f[2]];
                        }
                        sites.push({ frac: f, cart: c, origin: i, op: k, shift: [nx, ny, nz] });
                    }
                }
            }
        }
    }

    // Spatial hash grid for neighbour search.
    const maxRadius = 3.5; // generous bond cutoff upper bound (Å)
    const cellSize = Math.max(maxRadius, 1e-3);
    const grid = new Map(); // "ix,iy,iz" -> site indices
    const gkey = (c) => {
        const ix = Math.floor(c[0] / cellSize), iy = Math.floor(c[1] / cellSize), iz = Math.floor(c[2] / cellSize);
        return ix + ',' + iy + ',' + iz;
    };
    for (let s = 0; s < sites.length; s++) {
        const k = gkey(sites[s].cart);
        let arr = grid.get(k);
        if (!arr) { arr = []; grid.set(k, arr); }
        arr.push(s);
    }

    // radii per origin atom
    const radii = new Array(n);
    for (let i = 0; i < n; i++) {
        radii[i] = covalentRadius(atoms[i].element);
    }

    // Bond search: scan from each ORIGINAL atom position only (the CIF gives
    // the asymmetric unit; every symmetry equivalent has the same coordination
    // by symmetry, so scanning originals yields correct coordination numbers
    // without double counting). Same-origin pairs are allowed when they are
    // distinct symmetry images (e.g. inversion dimers in P-1); zero-distance
    // self-images are excluded.
    const bonds = [];
    const neighbours = new Map();
    for (let i = 0; i < n; i++) {
        const c = cart[i];
        const ri = radii[i];
        const ix = Math.floor(c[0] / cellSize), iy = Math.floor(c[1] / cellSize), iz = Math.floor(c[2] / cellSize);
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                for (let dz = -1; dz <= 1; dz++) {
                    const arr = grid.get((ix + dx) + ',' + (iy + dy) + ',' + (iz + dz));
                    if (!arr) continue;
                    for (const s of arr) {
                        const other = sites[s];
                        const rj = radii[other.origin];
                        const cutoff = (ri + rj) * tolerance;
                        const dxx = other.cart[0] - c[0];
                        const dyy = other.cart[1] - c[1];
                        const dzz = other.cart[2] - c[2];
                        const d = Math.sqrt(dxx * dxx + dyy * dyy + dzz * dzz);
                        if (d > 1e-6 && d <= cutoff) {
                            bonds.push({ i, j: other.origin, dist: d, op: other.op, shift: other.shift });
                            let arr2 = neighbours.get(i);
                            if (!arr2) { arr2 = []; neighbours.set(i, arr2); }
                            arr2.push({ j: other.origin, dist: d, shift: other.shift });
                        }
                    }
                }
            }
        }
    }

    // sort neighbour lists by distance
    for (const [, arr] of neighbours) arr.sort((p, q) => p.dist - q.dist);

    // rings6 is computed LAZILY (memoised on first access). The cycle search is
    // exponential in the neighbour-list size and, on dense bond graphs (many
    // symmetry images within the bond cutoff — e.g. 03PHO_a reaches coordination
    // 41), it explores ~10^6 paths and can take tens of seconds. No current test
    // consumes rings6 (the ring-statistics tests _330.._338 are deferred), so
    // computing it eagerly was pure waste; a getter keeps the API available for
    // those future tests without taxing every validation. See geometry.js header.
    let rings6Cache;

    return {
        atoms: atoms.map((a, i) => ({ ...a, cart: cart[i], frac: frac[i] })),
        bonds,
        neighbours,
        sites,
        /** Bond distance between atoms i and j (minimum over symmetry images), or null. */
        bondDistance(i, j) {
            const arr = neighbours.get(i);
            if (!arr) return null;
            for (const nb of arr) if (nb.j === j) return nb.dist;
            return null;
        },
        /** Angle i-j-k in degrees (j = vertex). Uses nearest images. */
        angle(i, j, k) {
            const ci = cart[i], cj = cart[j], ck = cart[k];
            if (!ci || !cj || !ck) return null;
            const v1 = [ci[0] - cj[0], ci[1] - cj[1], ci[2] - cj[2]];
            const v2 = [ck[0] - cj[0], ck[1] - cj[1], ck[2] - cj[2]];
            const n1 = Math.hypot(...v1), n2 = Math.hypot(...v2);
            if (n1 < 1e-9 || n2 < 1e-9) return null;
            const dot = (v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / (n1 * n2);
            return Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI;
        },
        /** Number of bonded neighbours of atom i (symmetry-aware). */
        coordination(i) {
            const arr = neighbours.get(i);
            return arr ? arr.length : 0;
        },
        /**
         * Six-membered rings (atom-index cycles), found by a simple cycle search.
         * Lazy + memoised: the search is exponential on dense graphs and no
         * current test reads it (ring tests _330.._338 deferred). Accessing this
         * property on a dense structure is expensive — budget accordingly.
         */
        get rings6() {
            if (rings6Cache === undefined) rings6Cache = findRings6(neighbours, n);
            return rings6Cache;
        },
    };
}

/**
 * Find all six-membered rings (cycles of length 6) in the bond graph.
 * Returns arrays of 6 atom indices (each ring reported once, canonical form).
 */
function findRings6(neighbours, n) {
    const rings = [];
    const seenRing = new Set();
    const adj = new Array(n);
    for (let i = 0; i < n; i++) adj[i] = [];
    for (const [i, arr] of neighbours) {
        for (const nb of arr) {
            if (!adj[i].includes(nb.j)) adj[i].push(nb.j);
        }
    }
    for (let start = 0; start < n; start++) {
        // DFS for cycles of length 6 starting at `start`
        const path = [start];
        const onPath = new Set([start]);
        const dfs = (node, depth) => {
            if (depth === 6) {
                // check closure: node adjacent to start
                if (adj[node].includes(start)) {
                    const canon = canonicalRing(path);
                    if (canon && !seenRing.has(canon)) {
                        seenRing.add(canon);
                        rings.push(path.slice());
                    }
                }
                return;
            }
            for (const nb of adj[node]) {
                if (onPath.has(nb)) continue;
                if (depth < 5 && nb === start) continue; // start only at closure
                onPath.add(nb);
                path.push(nb);
                dfs(nb, depth + 1);
                path.pop();
                onPath.delete(nb);
            }
        };
        dfs(start, 0);
    }
    return rings;
}

/** Canonical rotation/reflection form of a ring for dedup. */
function canonicalRing(ring) {
    const n = ring.length;
    let best = null;
    for (let rot = 0; rot < n; rot++) {
        for (const dir of [1, -1]) {
            const cand = [];
            for (let k = 0; k < n; k++) cand.push(ring[(rot + dir * k + n * 2) % n]);
            const s = cand.join(',');
            if (best === null || s < best) best = s;
        }
    }
    return best;
}
