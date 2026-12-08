# xrdspace

**xrdspace** is a JavaScript (Node.js) tool for **space-group determination and
reflection merging** of X-ray diffraction data — an XPREP/POINTLESS-style
analysis of HKL files. It reads reflection data, determines the crystal system,
Laue class, lattice centering and space group, merges the data under the
determined symmetry, and writes out files ready for structure solution with
SHELXD / SHELXT / SHELXS.

- Pure JavaScript (ES modules), **zero runtime dependencies** — runs on any
  Node.js 18+ installation.
- Works both as a **command-line tool** (POINTLESS-style arguments) and as a
  **library** (import `analyzeHkl` from your own code or server).
- Ships with a complete dictionary of all **230 space groups** (every setting,
  with full general-position symmetry operations).
- **Multi-dataset merging**: combine several scans of one crystal (different
  kappa/φ settings, wedges, or crystals) given as multiple `--hklin` files —
  **HKL and MTZ inputs can be mixed** — with XSCALE-style relative `K·exp(−B/2d²)`
  scaling, unit-cell cross-checks and per-dataset agreement statistics.
- **Unit-cell database search**: search the **Crystallography Open Database
  (COD)** and the **RCSB Protein Data Bank (PDB)** for structures matching a
  query cell (`--codsearch / --pdbsearch / --search`), ranked by a
  Niggli-reduced-cell match score, and **download** the matched `.pdb` / `.cif`
  files with `--download <dir>`.
- Validated against **10 000 real structures from the Crystallography Open
  Database (COD)**: the published space group is recovered exactly (PASS) or
  appears among the zero-violation candidates (NEAR) in **99.2 %** of assessed
  entries (exact match **81.0 %**) — and against **real macromolecular (protein)
  data**, where every determined space group is chiral (Sohncke). On a
  head-to-head subset it recovers the published group for **99.0 %** of entries
  versus XPREP's 85.9 % exact.

---

## Features

| Step | What xrdspace does |
|---|---|
| 1. Parse | Reads **XDS_ASCII**, **SHELX five-column**, **COD `.hkl` (CIF)**, **Bruker P4P** and **CCP4 MTZ** files, extracting reflections, unit cell, wavelength, title |
| 2. Crystal system | From the unit-cell metric (length/angle tolerances), with automatic fallback when the data demands lower symmetry than the metric suggests (pseudo-symmetry) |
| 3. Laue class | R(sym) merge test over all 11 Laue classes (all settings of 2/m tried); the highest-symmetry metric-compatible class whose R(sym) is close to the intrinsic (−1) merge is chosen |
| 4. Centering | Bravais lattice (P/A/B/C/I/F/R) from reflection parity (systematic absences of the centering conditions), picking the most restrictive centering with no significant violations |
| 5. Space group | All candidates of the crystal system + centering are scored by their **systematic-absence conditions** (screw axes and glide planes, op by op, including absences that are simply missing from the data). Ranking: fewest violations → most confirmed absences → Laue-class match → Wilson centricity match. For macromolecular cells (volume > 64 000 Å³, ≈ 40×40×40) candidates are restricted to the **65 chiral (Sohncke) space groups** — see below |
| 6. Centricity | Wilson-style test on \|E²−1\| (centric ≈ 0.968, acentric ≈ 0.736) used as a tie-breaker |
| 7. Merge | Reflections merged under the chosen Laue class with 1/σ² weights; merged σ combines the weighted-mean error with the sample scatter |
| 8. Output | **Unmerged SHELX** HKL (the default — SHELXL does its own merging; a merged copy is available in the API as `shelxHklMerged`), merged **XDS_ASCII** HKL, **unmerged XDS_ASCII**, a **SHELX `.ins`** instruction file, and a consolidated `xrdspace.log` report: merging statistics (incl. resolution/completeness at I/σ = 1 and CC(1/2) = 0.30), a per-resolution-shell quality table, and artifact flags (outliers / ice rings / anisotropy) |
| 9. Cell search | Search the **Crystallography Open Database (COD)** and the **RCSB Protein Data Bank (PDB)** for structures whose unit cell matches a query cell. Matching is done in the **Niggli-reduced cell**, so different settings of the same lattice (axis permutations, unique-axis choices, obtuse/acute angle conventions) are recognised automatically and ranked by match score |
| 10. PDB validation | `--valid` checks the determined space group against an **offline PDB unit-cell/space-group lookup table** (`data/pdb-cells.json`, built once from RCSB). No network access at validation time: reports **VERIFIED / MISMATCH / AMBIGUOUS (enantiomorph) / INDETERMINATE**, with the space groups PDB assigns to matching cells |
| 11. Beam damage | `--rad` quantifies radiation damage over the course of the scan (RADDOSE-style): each observation's rotation angle (PSI) is the dose coordinate, and the mean intensity recorded *late* in the scan is compared with that recorded *early*, per resolution shell, giving a decay constant and a damage verdict |
| 12. Absorption correction | `--abs` (AIMLESS method, Evans & McCoy, *Acta Cryst.* D66, 210 (2010)): corrects intensity variations from X-ray absorption across **multiple scans** of the same crystal by fitting a spherical-harmonic absorption surface + per-scan scale offsets from the redundancy of equivalent reflections, plus a per-scan SD σ correction |
| 13. Multi-dataset merging | Several `--hklin` files (**HKL and/or MTZ**, mixed freely) are merged into one dataset XSCALE-style: unit cells are cross-checked, each dataset is put on the common scale with a fitted **K·exp(−B/2d²)** relative-scale correction, and the report shows the per-dataset scale, B factor and inter-dataset agreement R before/after scaling |
| 14. CIF validation | `--checkcif` validates CIF file(s) with the **checkCIF/PLATON** structure-validation suite (the `checkcif` subpackage bundled in `checkcif/`): 545 test definitions drive checks on data integrity, cell/symmetry, ADPs and geometry, and the **ALERTS** are reported grouped by level (A/B/C/G) |

---

## Requirements

- **Node.js 18 or newer** (uses built-in `fetch` in the test harness; the
  library itself only needs `node:fs`, `node:vm`, `node:path`, `node:url`).
- One bundled dependency: run `npm install` once to link the **checkcif**
  subpackage (`checkcif/`, `file:./checkcif`). Only `--checkcif` needs it —
  everything else runs without it.

```sh
git clone https://github.com/dspasyuk/xrdspace.git
cd xrdspace
npm install
```

---

## Command-line usage

```
node src/xrdspace.js --hklin <file.hkl> [options]
node src/xrdspace.js --hklin <scan1.hkl> <scan2.hkl> [<scan3.mtz> ...] [options]   # multi-dataset merge
node src/xrdspace.js --search --cell "a b c alpha beta gamma" [options]
```

Bare POINTLESS-style keywords (`hklin`, `hklout`, `spacegroup`, `cell`, …) are
accepted as well, and a bare filename as the first argument is treated as the
input file:

```sh
node src/xrdspace.js hklin data.hkl hklout merged.hkl spacegroup "P 21/c"
```

### Options

| Option | Description |
|---|---|
| `--hklin <file> [<file> ...]` | Input reflection file(s): XDS_ASCII, SHELX five-column, COD `.hkl`, Bruker P4P, or **MTZ** (binary MTZ is auto-detected, so HKL and MTZ inputs can be mixed). Give all scans / datasets of the same crystal as one list, e.g. `--hklin scan1.hkl scan2.hkl scan3.mtz` (or repeat `--hklin`). The first is used for space-group determination, all are combined for the analysis (with per-dataset relative scaling — see *Multi-dataset merging* below), and with `--abs` each file is a scan |
| `--hklout <file>` | Output **unmerged** HKL file in **SHELX format** (default: `<input>_shelx.hkl`). SHELX (HKLF 4) does its own merging, so the raw observations are written |
| `--xdsout <file>` | Output merged HKL file in **XDS_ASCII format** (default: `<input>_xds.hkl`) |
| `--unmergedout <file>` | Output **unmerged** HKL file in **XDS_ASCII format** (`MERGE=FALSE`), keeping every observation (default: `<input>_unmerged.hkl`) |
| `--mtzout <file>` | Output **merged MTZ** (CCP4) for **REFMAC**, columns `H K L IMEAN SIGIMEAN F SIGF` (default: `<input>_merged.mtz`) |
| `--log <file>` | Path for the consolidated, formatted report. The report is **always** written; default `xrdspace.log` next to the input file |
| `--spacegroup <sg>` | **Force** a specific space group — number (`14`) or Hermann–Mauguin symbol (`"P 21/c"`, `"P-1"`, `"P 21 21 21"`). Used for merging/output and checked for consistency with the data |
| `--laue <group>` | **Force** a Laue class for merging (e.g. `-1`, `2/m`, `mmm`, `4/mmm`, `-3m`, `6/mmm`, `m-3m`) |
| `--cell "a b c alpha beta gamma"` | Unit cell, used when the file does not carry cell parameters (skips the interactive prompt) |
| `--resolution "lo hi"` | Restrict the analysis to a resolution range in Å (low = large d, high = small d) |
| `--sigthreshold <n>` | I/σ(I) significance threshold for systematic-absence tests (default `5`) |
| `--sfac "C H N O"` | Expected elements — or a formula such as `"C12 H16 N2 O4"` — written into the SHELX `.ins` `SFAC`/`UNIT` lines for SHELXT |
| `--chiral` | Restrict candidates to the 65 **chiral (Sohncke)** space groups. This is the **default for macromolecular cells** (volume > 64 000 Å³, ≈ 40×40×40 Å) |
| `--no-chiral` | Allow non-chiral (centrosymmetric / mirror) space groups even for large cells |
| `--search` | **Search** both the Crystallography Open Database (COD) and the RCSB Protein Data Bank (PDB) for structures with a unit cell matching `--cell`. No HKL file is needed |
| `--codsearch` | Search only the COD |
| `--pdbsearch` | Search only the PDB |
| `--tol <pct>` | Relative length tolerance in **%** for the cell match (default `1.0`). COD reports esds on the cell parameters (shown in the results); PDB does not, so a few % is usually appropriate for protein data |
| `--tol-angle <deg>` | Angle tolerance in **degrees** (default `1.5`) |
| `--limit <n>` | Maximum number of matches to report (default `20`) |
| `--download <dir>` | After the search, **download the deposited structure file** of every reported match into `<dir>` (created if needed): PDB entries from RCSB, COD entries (CIF only) from the COD server |
| `--format <fmt>` | Which file(s) `--download` fetches: `pdb` (RCSB legacy `.pdb`), `cif` (mmCIF; PDB and COD), `both` (`.pdb` + `.cif` for PDB hits, `.cif` for COD — the default), or `native` (the database's own format: PDB → `.pdb`, COD → `.cif`) |
| `--valid` | **Validate** the determined space group against an offline PDB unit-cell/space-group lookup table (default `data/pdb-cells.json`). No network access: reports VERIFIED / MISMATCH / AMBIGUOUS (enantiomorph) / INDETERMINATE, with the space groups the PDB assigns to cells matching the query cell (uses `--tol` / `--tol-angle`) |
| `--pdb-table <file>` | Path to the PDB lookup table used by `--valid` (default: `data/pdb-cells.json`). Build it once with `node scripts/build-pdb-table.js` |
| `--checkcif [file.cif ...]` | **Validate CIF file(s)** with the checkCIF/PLATON test suite (the `checkcif` subpackage bundled in `checkcif/`). The CIF files are positional arguments (same slot `--hklin` uses); reports ALERTS grouped by level (A/B/C/G). Requires `npm install` once. See *CIF structure validation* below |
| `--html` | With `--checkcif`: emit a **self-contained HTML report** instead of text — the summary becomes an HTML table and each ALERT is collapsible; **clicking an alert expands its check.def explanation** |
| `--htmlout <file>` | With `--checkcif`: write the HTML report to `<file>` (implies `--html`) |
| `--rad` | **RADDOSE-style beam-damage analysis**: use each observation's rotation angle (PSI column) as the dose coordinate and compare the mean intensity recorded *late* in the scan with that recorded *early*, per resolution shell (R = ⟨I⟩_late/⟨I⟩_early; R < 1 = decayed). Needs input with a per-observation rotation angle (**unmerged XDS_ASCII** with a PSI column, or **Bruker P4P**, whose ω is the rotation angle); on other input it reports why it is not usable. The per-shell table is written to the consolidated report (`xrdspace.log`) |
| `--rad-minisig <n>` | I/σ threshold for observations entering the damage analysis (default `2`) |
| `--rad-early <frac>` | Fraction of the rotation counted as "early" (default `0.25`) |
| `--rad-late <frac>` | Fraction of the rotation counted as "late" (default `0.25`) |
| `--rad-shells <n>` | Number of resolution shells for the damage table (default `10`) |
| `--abs` | **Absorption correction** (AIMLESS method, Evans & McCoy, *Acta Cryst.* D66, 210 (2010)). Operates on the `--hklin` data; with a single `--hklin` file it runs in single-scan mode (symmetry-equivalent reflections), and **multiple `--hklin` files give true multi-scan correction** (each file is a scan). The **corrected** intensities feed the merge and every output file. See the dedicated section below |
| `--abs-cycles <n>` | Absorption-fit ALS iterations (default `30`) |
| `--abs-order <n>` | Spherical-harmonic order: even *l* up to `n`, odd *l* up to `n-1` (default `6`, the AIMLESS 6/5 set = 49 terms) |
| `--abs-outlier <sigma>` | Reject observations beyond this many σ (default `6`) |
| `--abs-robust <lncosh\|huber\|none>` | Robust loss for the fit (default `lncosh`) |
| `--abs-no-sd` | Skip the per-scan SD σ correction |
| `--abs-min-scans <n>` | Minimum distinct scans per equivalent set (default `2` when ≥ 2 scans, else `1`) |
| `--no-dscale` | Merge multiple input files **without** the relative K/B dataset scaling (intensities are combined exactly as read). By default, when two or more `--hklin` files are given, each dataset is scaled onto the common scale of the others — see *Multi-dataset merging* below. (With `--abs` the K/B scaling is skipped automatically: the absorption correction models the relative scales itself) |
| `--dscale-cycles <n>` | Refinement cycles for the multi-dataset relative scaling (default `5`) |
| `--intensity <label>` | MTZ intensity column to read (default: first found of `IMEAN`, `F`, `FP`, `FMEAN`, `I`, `IOBS`, …) |
| `--sigma <label>` | MTZ sigma column to read (default: first found of `SIGIMEAN`, `SIGF`, `SIGI`, …) |
| `--help`, `-h` | Show help |
| `--version`, `-v` | Show version |

If the input file has no unit-cell parameters and `--cell` is not given,
xrdspace **prompts interactively** for `a b c alpha beta gamma`.

### Example

```sh
node src/xrdspace.js --hklin data.hkl \
    --spacegroup "P 21/c" \
    --sfac "C12 H16 N2 O4" \
    --resolution 50 1.2
```

### Example output

```
==============================================================================
  xrdspace  —  space-group determination and reflection merging
==============================================================================

  Input file         : data.hkl
  Format             : xds_ascii
  Wavelength         : 0.71073 A
  Reflections        : 123456

------------------------------------------------------------------------------
  UNIT CELL
------------------------------------------------------------------------------
           a         b         c     alpha      beta     gamma
     10.500    10.500    14.000    90.000    90.000    90.000
  Volume             : 1544 A^3
  Crystal system     : tetragonal
  Lattice centering  : P

------------------------------------------------------------------------------
  SPACE-GROUP DETERMINATION
------------------------------------------------------------------------------
  Best space group   : P 42/m  (No. 84)
  Laue class         : 4/mmm   R(sym) = 1.82 %
  Centrosymmetric    : centric   (<|E^2-1|> = 0.971)
  Data consistency   : consistent with data

  R(sym) by Laue class:
    -1      order  2   R(sym) =   3.41 %
    2/m     order  4   R(sym) =   3.38 %
    mmm     order  8   R(sym) =   2.95 %
    4/m     order  8   R(sym) =   2.10 %
    4/mmm   order 16   R(sym) =   1.82 %  <-- chosen
    ...

  Space-group candidates (systematic absences):
    No.  HM                          violations
     88  I 41/a                             0
     84  P 42/m                             0  <-- best

------------------------------------------------------------------------------
  MERGING STATISTICS
------------------------------------------------------------------------------
  Resolution range    : 50.00 - 1.20 A
  Resolution (I/σ=1)  : 1.35 A
  Resolution (CC1/2)  : 1.30 A   (CC1/2 = 0.30)
  Observations        : 123456
  Unique reflections  : 7712
  Mean multiplicity   : 16.0
  Completeness        : 98.7 %
  Completeness (I/σ=1): 99.5 %
  Completeness (CC1/2): 99.0 %
  R(merge)            : 1.82 %
  R(meas)             : 2.35 %
  R(pim)              : 0.46 %
  Mean I/sigma(I)     : 14.8   (to CC1/2 = 0.30)

------------------------------------------------------------------------------
  RESOLUTION SHELLS
------------------------------------------------------------------------------
  d range (A)      #obs   #uniq   Compl   Mult   Rmerge    Rmeas    Rpim   <I/σ>  CC(1/2)   %neg
  50.00-3.50      32000    4200   99.8%    7.6     3.1%     3.6%     1.2%   22.1    0.999     1%
  3.50-2.50       38000    5200   99.5%    7.3     8.4%     9.8%     3.2%   11.5    0.995     3%
  2.50-2.00       28000    4100   98.9%    6.8    24.6%    28.5%     9.1%    5.2    0.982     8%
  2.00-1.60       18000    3000   97.2%    6.0    78.3%    90.6%    28.4%    2.3    0.921    18%
  1.60-1.20       12000    2500   94.1%    4.8   210.5%   243.1%    76.2%    1.1    0.702    33%
  ...

------------------------------------------------------------------------------
  QUALITY FLAGS / ARTIFACTS
------------------------------------------------------------------------------
  Outliers |ΔI|/σ>10  : 63 / 123456 (0.05%)
     h    k    l      d(A)         I    sigma   |ΔI|/σ     n
       4    2   -9     3.12       88.40     3.10     48.7      6
      ...
  Ice-ring scan (mean |I| in a 0.05 A band vs local background):
    none detected
    3.90 A   n=  1905   ratio 1.08
    3.67 A   n=  2349   ratio 1.16
    ...
  Anisotropy (resolution at I/σ=2 by reciprocal axis):
    a*   1.55 A   (n=41234)
    b*   1.62 A   (n=39001)
    c*   1.58 A   (n=43022)
    max/min = 1.05   (isotropic)

------------------------------------------------------------------------------
  OUTPUT FILES
------------------------------------------------------------------------------
  data_shelx.hkl  (UNMERGED SHELX format, ready for SHELXL/SHELXT)
  data_xds.hkl  (merged XDS_ASCII)
  data_unmerged.hkl  (UNMERGED XDS_ASCII, all observations)
  data_shelx.ins  (SHELX instructions, matching cell/space group)
  xrdspace.log  (this report)

==============================================================================
```

The same consolidated report is written to **`xrdspace.log`** (next to the input
file) on every analysis run; use `--log <file>` to choose another path.

### Unit-cell database search (COD + PDB)

Instead of analyzing an HKL file you can search the Crystallography Open
Database (COD) and the RCSB Protein Data Bank (PDB) for structures whose unit
cell matches a query cell — e.g. to identify an unknown phase from the cell,
or to find isostructural (cell-isomorphous) compounds:

```sh
node src/xrdspace.js --pdbsearch --cell "40.203 70.080 73.872 113.284 92.073 99.361"
node src/xrdspace.js --codsearch --cell "4.7606 4.7606 12.994 90 90 120"
node src/xrdspace.js --search    --cell "10.86 8.70 7.76 90 102.9 90" --tol 1.5 --tol-angle 2 --limit 10
```

You can also **download the matched structures** straight from the databases:

```sh
node src/xrdspace.js --pdbsearch --cell "40.203 70.080 73.872 113.284 92.073 99.361" \
    --download structures/            # 3BEP.pdb and 3BEP.cif (default --format both)
node src/xrdspace.js --codsearch --cell "4.7606 4.7606 12.994 90 90 120" \
    --download structures/ --format cif   # COD is CIF only
node src/xrdspace.js --pdbsearch --cell "40.203 70.080 73.872 113.284 92.073 99.361" \
    --download structures/ --format pdb   # RCSB legacy .pdb only
```

`--download <dir>` creates `<dir>` if needed and writes one file per hit per
requested format, named by the database identifier. PDB entries come from
`files.rcsb.org` (both legacy `.pdb` and mmCIF `.cif` are available); COD entries
are CIF only (`www.crystallography.net/cod`).

How the matching works:

- The query cell is expanded into its **standard settings** (axis permutations
  and sign/unique-axis conventions), so a query reported in one setting finds
  entries deposited in another — e.g. a monoclinic cell queried with unique
  axis *b* finds structures published with the equivalent setting.
- Both databases are searched within the requested tolerance windows
  (`--tol` length %, `--tol-angle` degrees; defaults 1 % and 1.5°). PDB does
  not store esds on cell parameters, so a wider tolerance is usually needed for
  protein data; COD esds are shown in the results when present.
- Every hit is reduced to its **Niggli-reduced cell** (Krivý–Gruber 1976) and
  scored against the query: `match = 100 − (max relative length deviation in % +
  max angle deviation in degrees)`. 100 % means an identical lattice. Results
  are ranked by this score and the "best solution" is listed first.

Example output (`--pdbsearch` for the triclinic protein cell above):

```
==============================================
  xrdspace  —  unit-cell database search
==============================================
  Query cell         : 40.203 70.080 73.872  113.3 92.1 99.4
  Databases          : PDB
  Length tolerance   : 1%   angle tolerance: 1.5 deg
  Match score        : 100 - (max rel. length dev % + max angle dev deg)
----------------------------------------------
  Standard settings  : 24
----------------------------------------------
  Rank   Match  DB    ID      Space group      a       b       c    alpha  beta  gamma
  ------------------------------------------------------------------------------------------------
     1  100.0%  PDB  3BEP     P 1             40.20 70.08 73.87  113.3 92.1 99.4
       Structure of a sliding clamp on DNA
       space group #1
==============================================
```

### PDB space-group validation (`--valid`)

Space-group determination sometimes makes mistakes (pseudo-symmetry, weak data).
To cross-check a determination against the PDB **without querying RCSB on every
run**, xrdspace ships an offline lookup: a single JSON table with the unit cell
and space group of every PDB entry.

Build the table once (downloads cell + space-group data for the whole PDB via
the RCSB Search + GraphQL APIs — no mmCIF files, typically under a minute):

```sh
node scripts/build-pdb-table.js            # writes data/pdb-cells.json (~40 MB, git-ignored)
node scripts/build-pdb-table.js --limit 5000 --out mini.json   # partial table (testing)
```

Then validate the space group determined from an HKL file:

```sh
node src/xrdspace.js --hklin data_XDS.HKL --valid
node src/xrdspace.js --hklin data_XDS.HKL --valid --pdb-table /path/to/pdb-cells.json
```

The determined space group is checked against the PDB entries whose
**Niggli-reduced cell** matches the query cell within `--tol` (length %) and
`--tol-angle` (degrees) — different settings of the same lattice are
recognised automatically, exactly like the cell search. The result is one of:

- **VERIFIED** — PDB assigns the same space group to matching cells.
- **MISMATCH** — matching PDB cells belong to a different space group; the
  assignment deserves a second look.
- **AMBIGUOUS** — PDB assigns the *enantiomorph* (e.g. `P 41 21 2` vs
  `P 43 21 2`): the two cannot be told apart from the diffraction pattern
  alone (only by anomalous scattering).
- **INDETERMINATE** — no PDB structure matches the cell (widen the tolerances
  or rebuild the table after the PDB grows).

Example output:

```
==============================================
  xrdspace  —  PDB space-group validation
==============================================
  Lookup table      : data/pdb-cells.json (2289 entries)
  Query cell        : 63.150 83.590 53.800  90.0 99.3 90.0
  Tolerances        : 1% lengths, 1.5 deg angles
  Matching PDB      : 2 entries
  PDB space groups  : P 1 21 1 (No. 4) x2
  Matches           : 1BAB (No. 4), 1A01 (No. 4)
----------------------------------------------
  Determined SG     : P 1 21/c 1 (No. 14)
  Result            : MISMATCH
    PDB structures with this cell are in space group 4;
    No.    14 was determined. Check the indexing / space-group assignment.
==============================================
```

### CIF structure validation (`--checkcif`)

Before submission, crystal-structure CIFs are validated with **checkCIF/PLATON**
(Spek, *Acta Cryst.* E76, 1–11 (2020)). xrdspace bundles a JavaScript
implementation of the suite as the **`checkcif`** subpackage (`checkcif/`),
driven by the 545 test definitions decoded from PLATON's `check.def`; the
space-group dictionary is shared with xrdspace itself (single source of truth
in `src/space-groups.js`). Run `npm install` once to link it.

```sh
node src/xrdspace.js --checkcif structure.cif          # one CIF
node src/xrdspace.js --checkcif a.cif b.cif            # several CIFs
npm run checkcif -- structure.cif                      # same, via npm script
node src/xrdspace.js --checkcif structure.cif --html   # HTML report (stdout)
node src/xrdspace.js --checkcif structure.cif --htmlout report.html
```

The CIF files are positional arguments (the same slot `--hklin` uses). Each
report has three sections, mirroring a genuine checkCIF/PLATON output:

1. **Summary page** — the IUCr checkCIF two-column *Calculated / Reported*
   table: datablock, bond precision and wavelength, unit cell (with esds) and
   temperature, then a column-aligned table of volume, space group and Hall
   symbol (calculated *from symmetry* vs reported), moiety and sum formula
   (occupancy-weighted atom counts), M<sub>r</sub>, density, Z, F(000), μ,
   hklmax, Nref, transmission limits, θ(max), and the refinement R factors.
   The Calculated and Reported columns line up vertically. Values PLATON
   derives by means that need a connectivity/transmission model are left
   blank, as in the genuine report.
2. **ALERTS** — grouped by level: **A** (must fix), **B** (should fix),
   **C** (check), **G** (general information), each with the test number, the
   checkCIF message and the calculated value.
3. **Results summary** — the ALERT_Level / ALERT_Type counts and the per-category
   "% Satisfied" statistics (or a *Congratulations* block when no A/B/C alerts
   were raised).

```
checkcif: 545 test definitions loaded, 175 tests implemented
======================================================================
  checkCIF validation — publish (1).cif
======================================================================

Datablock: D963_a
Bond precision:  C-C = 0.0105 A  Wavelength=0.77489
Cell:            a=7.4010(15)  b=12.559(3)  c=15.150(3)
                 alpha=72.89(3)  beta=81.94(3)  gamma=82.58(3)
Temperature:     100 K
                 Calculated     Reported
Volume           1326.8(5)      1326.8(5)
Space group      P -1           P -1
Hall group       -P 1           -P 1
Moiety formula                  C24 H28 N7 O, C3 H5 O3, H2 O
Sum formula      C27 H35 N7 O5  C27 H35 N7 O5
Mr               537.62         537.62
Dx,g cm-3        1.346          1.346
Z                2              2
Mu (mm-1)        0.115          0.115
F000             572.0          572.0
h,k,lmax         8,14,18        8,14,18
Nref             4625           4625
Tmin,Tmax                       0.006,0.025
Correction method= # Reported T Limits: Tmin=0.006 Tmax=0.025 AbsCorr = MULTI-SCAN
Data completeness= 0.984  Theta(max)= 27.500
R(reflections)= 0.0771(  3864)  wR2(reflections)= 0.1920(  4625)
S = 1.211  Npar= 414

  ALERTS: A=0  B=4  C=17  G=11  (total 32)

----------------------------------------------------------------------
  LEVEL B
----------------------------------------------------------------------
  [B/2] _072: SHELXL First Parameter in WGHT Unusually Large 2 Report
  ...
=====================================================================
#                                                                    *
=====================================================================
               ALERT_Level and ALERT_Type Summary
               ==================================
  4 ALERT_Level_B = A Potentially Serious Problem - Consider Carefully
 17 ALERT_Level_C = Check. Ensure it is Not caused by an Omission or Oversight
 11 ALERT_Level_G = General Info/Check that it is not Something Unexpected
   ...
   3 Missing  Experimental  Info Issue(s) (Out of   46 Tests) -    93 % Satisfied
   ...
```

The status line goes to stderr and the report to stdout, so
`xrdspace --checkcif x.cif > report.txt` captures just the report.

With `--html` (or `--htmlout report.html`, which implies `--html`) the same
content is rendered as a **self-contained HTML document** (inline CSS, no
JavaScript): the summary page becomes an HTML table, and every ALERT is a
collapsible entry — **clicking an alert expands the check.def explanation**
for that test (why it fires and what to do about it), using the browser's
native `<details>`/`<summary>` toggling.

The subpackage has its own test suite and CLI:

```sh
npm run test:checkcif                       # checkcif unit + end-to-end tests
node checkcif/src/cli.js structure.cif      # checkcif's standalone CLI (--json, --html, --htmlout)
```

See `checkcif/README.md` for the reverse-engineering notes, the test-category
map (`_0xx` general, `_1xx` cell/symmetry, `_2xx` ADPs, `_3xx`–`_5xx` geometry,
`_9xx` reflection data) and the implementation roadmap.

### Beam-damage analysis (`--rad`, RADDOSE-style)

Radiation damage attenuates the diffracted intensity over the course of a
rotation scan. With `--rad`, xrdspace uses each observation's **rotation angle**
(the `PSI` column of an XDS_ASCII record) as its *dose coordinate* and quantifies
the decay, following Pantelides et al. (Acta Cryst. **D65**, 1010–1022, 2009):

- The scan is split into an **early** window (default the first 25 % of the
  rotation) and a **late** window (default the last 25 %).
- For each resolution shell the ratio **R = ⟨I⟩_late / ⟨I⟩_early** is computed.
  Each shell is normalised by its own early intensity, so R is scale-free and
  directly comparable across shells: **R = 1 means no damage, R < 1 means the
  intensities decayed** over the scan.
- `ln R` is regressed against 1/d² to give the decay constant per resolution,
  and the overall early→late drop gives a decay constant **k** (per degree of
  rotation) and the **rotation to half intensity** (ln 2 / k).
- The verdict is **yes / marginal / no** based on the overall ratio.

```sh
node src/xrdspace.js --hklin data_XDS.HKL --rad
node src/xrdspace.js --hklin data_XDS.HKL --rad --rad-shells 12
```

Example output (added to the consolidated report, `xrdspace.log`):

```
------------------------------------------------------------------------------
  BEAM DAMAGE (RADDOSE-STYLE)
------------------------------------------------------------------------------
  Scan rotation       : 360 deg (start 0 deg)
  Dose positions      : 1.2 - 359.9 deg (PSI)
  Usable observations : 8656  (5086 reflections)
  Window              : early = first 25%, late = last 25%   (I/σ >= 2)

  Overall <I>_late/<I>_early: 0.973
  Decay constant k    : 0.000076 per deg  (0.0076 per 100 deg)
  Rotation to half intensity: 9176.4 deg
  Fit R^2 (ln R vs 1/d^2): 0.174
  Damage detected     : marginal

  Per-resolution-shell decay  (R = <I>_late / <I>_early;  R < 1 = decayed):
    d range (A)      nE     nL     <I>_early   <I>_late       R
  11.64-2.06        101    97    39116.8    37899.4   0.969
  2.06-1.47         172   161    18625.3    18747.9   1.007
  1.47-1.20         212   222    18954.6    16460.5   0.868   <-- decayed
  ...
```

**Requirements and caveats.** The analysis needs **unmerged XDS_ASCII** input
that carries a per-observation rotation angle (the `!ITEM_PSI` column) and the
scan geometry (`!STARTING_ANGLE`, `!OSCILLATION_RANGE`, `!DATA_RANGE`). On any
other input (merged data, SHELX five-column, COD) it reports *not analysed*
rather than guessing. The dose coordinate is the **rotation angle**, not a
physical absorbed dose: converting k to e⁻/Å² or Gy needs the beam flux/current,
which is not stored in an HKL file, so k is reported in units of rotation angle
with that assumption stated. For a robust small-molecule crystal the decay is
small (as above); the per-shell values and the fit R² let you judge how much of
the trend is real damage versus noise.

### Multi-dataset merging (multiple HKL/MTZ files)

When a crystal is measured in several scans — different kappa/φ settings of the
same crystal, several wedges, or even several crystals of the same compound —
each input file carries its own arbitrary scale and a slightly different
overall temperature factor (beam attenuation, absorption, decay). Passing all
of them to `--hklin` merges them into one dataset, XSCALE-style:

- **Any mix of formats** is accepted: XDS_ASCII, SHELX five-column, COD `.hkl`,
  Bruker P4P and binary **MTZ** (auto-detected by its magic bytes; read
  `IMEAN/SIGIMEAN`, `I/SIGI`, `F/SIGF`, … columns, overridable with
  `--intensity` / `--sigma`).
- The **unit cells are cross-checked** against the first file; deviations
  beyond ~1 % in length or ~1° in angle are flagged in the report (*CHECK
  INDEXING*) so an accidentally mixed-in foreign crystal does not slip through.
- Each dataset is put on the **common scale** with a smooth two-parameter
  correction `I' = I · K · exp(−B/(2d²))`, fitted by weighted least squares
  against the inverse-variance weighted mean of all datasets (the AIMLESS /
  XSCALE iteration) on their common well-measured reflections, and iterated to
  convergence. The anchor is the observation-weighted mean, so the merged scale
  is preserved. `--no-dscale` merges the files without this correction;
  `--dscale-cycles` sets the iteration budget.
- The report gains a **MULTI-DATASET MERGE** section: per-dataset K, B,
  resolution range and the inter-dataset agreement
  `R-vs-others = Σ|⟨I⟩_d − ⟨I⟩_others| / Σ⟨I⟩_others` **before → after**
  scaling, plus the cell-agreement verdict. All merged statistics and every
  output file (SHELX HKL, merged/unmerged XDS_ASCII, MTZ) carry the scaled
  intensities.
- With `--abs` the multi-scan absorption correction models the relative scales
  itself (per-scan offsets + spherical harmonics, which also capture the
  *direction*-dependent absorption of differently oriented scans), so the K/B
  scaling steps aside and only the dataset statistics are reported.

#### Usage examples

```sh
# Merge two kappa scans of one crystal (XDS_ASCII). The relative K/B scaling
# is on by default; the outputs are written next to the first input file
# (<name>_shelx.hkl, <name>_xds.hkl, <name>_unmerged.hkl, <name>_merged.mtz,
# xrdspace.log):
node src/xrdspace.js --hklin XDS_ASCII-1.HKL XDS_ASCII-2.HKL

# Same, with explicit output names for the merged files:
node src/xrdspace.js --hklin XDS_ASCII-1.HKL XDS_ASCII-2.HKL \
    --hklout merged_shelx.hkl --xdsout merged_xds.hkl \
    --unmergedout merged_unmerged.hkl --mtzout merged.mtz --log merge.log

# Mixed input: first scan as XDS_ASCII, second as (unmerged) MTZ:
node src/xrdspace.js --hklin scan1.hkl scan2.mtz --mtzout merged.mtz

# Read specific MTZ columns (e.g. I/SIGI instead of the first auto-detected
# intensity/sigma pair):
node src/xrdspace.js --hklin scan1.hkl scan2.mtz --intensity I --sigma SIGI

# Three wedges, force the space group known from a previous run:
node src/xrdspace.js --hklin w1.hkl w2.hkl w3.hkl --spacegroup "P 21/c"

# Combine with the multi-scan absorption correction (--abs): the spherical-
# harmonic model handles the relative scales itself, the K/B step steps aside:
node src/xrdspace.js --hklin scan1.hkl scan2.hkl --abs

# Merge the files as-read, without relative scaling (comparison runs):
node src/xrdspace.js --hklin scan1.hkl scan2.hkl --no-dscale

# Analyse only — print the report (incl. the dataset table) to stdout,
# write nothing:
node src/xrdspace.js --hklin scan1.hkl scan2.hkl --no-write
```

Example report (two 180° kappa scans of one crystal, P1̄, 0.66 Å):

```
  MULTI-DATASET MERGE (2 DATASETS)
------------------------------------------------------------------------------
  Datasets            : 2
  Relative scaling    : applied (K + B per dataset, 4 cycle(s), converged)
  Cell agreement      : max deviation 0.10% lengths, 0.23 deg angles — compatible

    #  file                          format       #obs   d-range(A)       K    B(A^2)   R-vs-others
    1  XDS_ASCII-1.HKL               xds_ascii    53546     29.08-0.66   0.9905   -0.104   5.40% -> 5.16%
    2  XDS_ASCII-2.HKL               xds_ascii    53658     14.76-0.66   1.0096    0.104   5.49% -> 5.01%
```

### Multi-scan absorption correction (`--abs`, AIMLESS method)

X-rays are absorbed as they pass through the crystal, and the path length
depends on the crystal orientation — so the *same* reflection is recorded
stronger in one scan than in another. With `--abs`, xrdspace corrects this
empirically from the **redundancy of equivalent reflections measured at
different orientations**, following the method of **AIMLESS** by
**P. R. Evans and A. W. McCoy** (CCP4, Daresbury Laboratory; *Acta Cryst.*
**D66**, 210–232, 2010):

- Each input file is one **scan** (image set) of the same crystal. The
  reflections are grouped into Laue-equivalent sets, and the model
  `log I_obs = G_set + Σ aₖ Yₖ(dir) + d_scan` is fitted by **alternating least
  squares** (ALS): the group log-intensity `G_set`, a **spherical-harmonic
  absorption surface** `Σ aₖ Yₖ(dir)` over the direction of the scattering
  vector in the **lab frame**, and a **per-scan scale offset** `d_scan`. The
  spherical-harmonic basis is the AIMLESS one (even *l* up to 6, odd *l* up to
  5 → 49 terms). Working in **log space** makes the model linear and robust to
  the multiplicative nature of absorption.
- The fit is **robust**: an iteratively-reweighted least squares with a
  **ln-cosh** loss (or Huber; `absRobustLoss`) downweights discordant
  observations, and gross outliers beyond `absOutlierSigma` σ (default 6) are
  **rejected** from both the fit and the set means. `d_scan` and the surface are
  re-fitted until the coefficients converge.
- The absorption direction is the scattering vector rotated into the **lab
  frame** by each scan's orientation. For **Bruker P4P** input the orientation
  is taken directly from the **`ORT1/ORT2/ORT3` matrix** (verified:
  `|ORT·(h,k,l)| = 1/d`), so the true beam path is used; for other formats the
  crystal-frame direction from the unit cell is used.
- A per-scan **secondary-data (SD) σ correction** is then applied:
  `σ′ = SDfac·√(σ² + SDb·I + (SDadd·I)²)`, with the three parameters refined
  per scan by damped Gauss-Newton so the corrected scatter matches the observed
  redundancy.

The corrected intensities and σ are returned in the result
(`merge.absorption.correctedReflections`); the report block is written to
`xrdspace.log`.

**How to run it on an HKL file.** Give **all scans** as one `--hklin` list;
`--abs` then corrects across them. A single file runs single-scan mode. The
order — space group → absorption → merge — is handled internally.

```sh
# Single-scan correction (symmetric-equivalent reflections) on one file:
node src/xrdspace.js --hklin scan1_XDS.HKL --abs --spacegroup 14

# Multi-scan: list every scan of the same crystal:
node src/xrdspace.js --hklin scan1_XDS.HKL scan2_XDS.HKL --abs

# Three scans + tuning (order 4, 20 cycles, reject > 4 sigma):
node src/xrdspace.js --hklin scan1.hkl scan2.hkl scan3.hkl --abs \
    --abs-order 4 --abs-cycles 20 --abs-outlier 4 \
    --spacegroup "P 21/c"
```

Notes:

- With **one file** it runs **single-scan** mode (symmetry-equivalent
  reflections, `minScans = 1`); with two or more `--hklin` files it runs
  **multi-scan** (each file is a scan; needs enough equivalent sets). When too
  few sets exist the report says *why* it is not usable instead of guessing.
- A single rotation scan has **one** orientation, so multi-scan absorption
  correction genuinely needs **separate scans** — a concatenated file has no scan
  boundaries, which is why each scan is its own `--hklin` file.
- The **unit cell** is taken from the first `--hklin` file (or `--cell`); it is
  used to compute the scattering-vector directions. The **space group** used for
  the equivalent-set grouping is the one the auto-determination picks (or the
  forced
  `--spacegroup`), and the correction runs *after* it.
- For **Bruker P4P** input each scan's `ORT` matrix is used as its crystal→lab
  orientation (the lab-frame scattering direction at the scan's reference
  orientation); otherwise the crystal-frame reflection direction from the unit
  cell is used. A per-scan `orientation` matrix can also be supplied through the
  library API. Neither form applies the per-reflection rotation angle ω.
- The **SD σ correction is on by default**; disable with `--abs-no-sd`.

Example output (two taurine scans, `test/XDS_ASCII_unmerged.hkl` +
`test/taurine/taurine_unmerged.hkl`):

```
------------------------------------------------------------------------------
  ABSORPTION CORRECTION (AIMLESS METHOD)
------------------------------------------------------------------------------
  Converged          : yes
  Iterations         : 2
  Number of scans    : 2
  Equivalent sets    : 1562
  SH basis terms     : 49  (lmaxEven=6, lmaxOdd=5)
  Overall scale      : 2.910132
  ...
```

### Running the absorption test on your own HKL files

The unit test (`tests/xrdspace-abs.js`) validates the spherical-harmonic basis
(orthonormality on an equal-area grid, term counts) and the full correction on
**synthetic** multi-scan data with a known absorption gradient — it needs no
external files:

```sh
npm run test:abs
```

To exercise the correction on **your own HKL files**, run the CLI with `--abs`
(as above), listing every scan after `--hklin`:

```sh
# Single scan (symmetry-equivalent correction):
node src/xrdspace.js --hklin <scan1.hkl> --abs --no-write

# Two scans of the same crystal:
node src/xrdspace.js --hklin <scan1.hkl> <scan2.hkl> --abs --no-write

# Reuse the repo's bundled taurine scans as a quick sanity check:
node src/xrdspace.js --hklin test/taurine/taurine_unmerged.hkl \
    test/XDS_ASCII_unmerged.hkl --abs --no-write
```

`--no-write` prints the consolidated report (including the absorption block) to
stdout without creating output files; omit it to also write the corrected
`_shelx.hkl` / `_xds.hkl` / `_unmerged.hkl` files and `xrdspace.log`.

If you have **P4P** (Bruker) scans, feed them to `--abs` directly: the
**`ORT1/ORT2/ORT3` orientation matrix** is read from each header and used as
that scan's crystal→lab orientation, so the lab-frame scattering direction (at
the scan's reference orientation; the per-reflection rotation angle ω is not
applied) is used instead of the crystal-frame one. Different scans then carry
different orientations, which is what lets the multi-scan fit separate them.
**SHELX five-column** files can also be fed directly — no conversion is needed;
they carry no orientation, so the crystal-frame scattering direction from the
unit cell is used, so supply `--cell` when the file has none. The same applies
to any other orientation-less input (XDS_ASCII, COD).

**Cross-checking against SADABS.** SADABS is the classic reference for
multi-scan absorption correction, but it is closed-source and its interactive
prompt flow makes unattended cross-validation awkward. The equivalent AIMLESS
method implemented here is the open, documented formulation; to compare by hand,
run SADABS on the same multi-scan `.p4p` set (its native input) and compare the
fitted per-image scale factors and the corrected intensities with
`merge.absorption` from this tool.

### Chiral (Sohncke) space groups for macromolecular data

Protein and other macromolecular crystals are almost always in one of the
**65 chiral (Sohncke) space groups** — groups without inversion, mirrors,
glides or roto-inversions. To avoid reporting a non-chiral group (e.g.
`P 21/c`) for a protein dataset, xrdspace automatically restricts the
candidates to the Sohncke groups when the **unit-cell volume exceeds
64 000 Å³** (a 40 × 40 × 40 Å cube):

- The restriction is **not a hard veto**: if no Sohncke group is consistent
  with the systematic absences (i.e. every chiral candidate has violations),
  xrdspace falls back to the full candidate list, so a genuinely
  non-centrosymmetric-free large cell is still handled.
- The restriction is reported in the output:
  `Chiral restriction : on (Sohncke space groups only)`.
- Override it explicitly with `--chiral` (force on) or `--no-chiral`
  (force off).

### Output files

| File | Format | Use |
|---|---|---|
| `<input>_shelx.hkl` | **Unmerged** SHELX five-column `H K L I SIG(I)` (all observations, no symmetry averaging) | Feed directly to **SHELXL / SHELXT / SHELXS** — SHELX (HKLF 4) does its own merging, so the raw data is written |
| `<input>_xds.hkl` | Merged XDS_ASCII (`MERGE=TRUE`, `FRIEDEL'S_LAW=TRUE`) with cell, space group, wavelength and resolution-range header | Re-integration / further processing |
| `<input>_unmerged.hkl` | **Unmerged** XDS_ASCII (`MERGE=FALSE`, labelled `UNMERGED (all observations)`) with cell, space group, wavelength and resolution-range header. XDS_ASCII input records are copied verbatim (auxiliary `XD`, `YD`, `ZD`, `RLP`, `PEAK`, `CORR`, `PSI` columns preserved); other formats are written as 12-column records (the P4P rotation angle ω is placed in the `PSI` column) | Programs that prefer redundancy — e.g. **Phenix** (`phenix.refine` / `phenix.xtriage`) and anomalous-data work. **MOLREP** usually takes the merged file |
| `<input>_shelx.ins` | SHELX instruction file: `TITL`, `CELL`, `LATT` (sign encodes centrosymmetry), `SYMM` (generating operations, one per inversion pair for centric groups), `SFAC`, `UNIT`, `HKLF 4`, `TREF 50` | Structure solution with SHELXT |
| `<input>_merged.mtz` | **Merged** MTZ (CCP4) with columns `H K L IMEAN SIGIMEAN F SIGF`, the cell, space group and full symmetry operators | **REFMAC** / CCP4 refinement (macromolecular). Write it with `--mtzout <file>` |
| `xrdspace.log` | Consolidated aligned text report: input/cell, space-group determination, Laue table, candidates, merging statistics, optional PDB validation, and the output-file list (no duplicated blocks) | Archive the analysis; default name, change with `--log <file>` |

### Feeding the output to SHELX (small molecule)

`xrdspace` writes an **unmerged** SHELX HKLF 4 file plus a matching `.ins` (cell,
lattice, symmetry, `SFAC`/`UNIT`, `HKLF 4`) — exactly what SHELX expects (SHELX
does its own merging). Use the **corrected** data by running with `--abs`, and
give your expected composition with `--sfac` so the `.ins` `SFAC`/`UNIT` lines
are right:

```sh
# 1) space group + absorption correction + SHELX files
node src/xrdspace.js \
    --hklin scan1.hkl scan2.hkl scan3.hkl \
    --abs \
    --spacegroup "P 21/c" \
    --sfac "C2 H7 N O3 S" \
    --hklout corrected.hkl \
    --log corrected.log
# -> corrected.hkl (unmerged H K L I SIG(I), HKLF 4)
# -> corrected.ins (TITL CELL LATT SYMM SFAC UNIT HKLF 4 TREF 50)

# 2) structure solution (reads corrected.ins + corrected.hkl)
shelxt corrected          # or:  shelxs corrected

# 3) refinement (SHELXT/SHELXS writes the atoms back into corrected.ins/.res)
shelxl corrected          # add the usual L.S. / BOND / etc. to corrected.ins first
```

Notes:
- SHELX needs `corrected.ins` and `corrected.hkl` to share the base name in the
  same directory — that is what `--hklout corrected.hkl` produces.
- The HKL file is **unmerged** on purpose: `HKLF 4` makes SHELXL average
  symmetry-equivalents and apply its own scale/weighting, so feeding a
  pre-merged file would double-merge.
- `--spacegroup` is optional; forcing it (as above) guarantees the Laue class
  used for the absorption grouping matches the group you will refine in.

### Feeding the output to REFMAC (macromolecular / CCP4)

REFMAC wants a **merged MTZ** with amplitudes (`F`/`SIGF`) and a model PDB.
`xrdspace` writes a merged MTZ with `H K L IMEAN SIGIMEAN F SIGF`
(`--mtzout`, default `<input>_merged.mtz`):

```sh
# 1) space group + absorption correction + merged MTZ
node src/xrdspace.js \
    --hklin sweep1.hkl sweep2.hkl \
    --abs \
    --spacegroup "P 21 21 21" \
    --mtzout corrected.mtz \
    --log corrected.log

# 2) (recommended) proper I -> F conversion with ctruncate (French-Wilson,
#    handles negative intensities), then add a Free-R flag:
ctruncate -hklin corrected.mtz -hklout corrected_trunc.mtz \
          -colin 'IMEAN SIGIMEAN' -colout 'F SIGF'
freerflag hklin corrected_trunc.mtz hklout corrected_free.mtz <<EOF
END
EOF

# 3) refine
refmac5 hklin corrected_free.mtz xyzin model.pdb \
        hklout refined.mtz xyzout refined.pdb <<EOF
LABIN FP=F SIGFP=SIGF FREE=FREE
NCYC 10
EOF
```

Quick alternative (skip `ctruncate`) — refine directly against the amplitudes
`xrdspace` wrote (`F = sqrt(I)`, `SIGF = SIGI/2F`):

```sh
refmac5 hklin corrected.mtz xyzin model.pdb \
        hklout refined.mtz xyzout refined.pdb <<EOF
LABIN FP=F SIGFP=SIGF
NCYC 10
EOF
```

Notes:
- The MTZ columns are `IMEAN SIGIMEAN` **and** `F SIGF`, so you can choose which
  pair to refine against (`LABIN FP=F SIGFP=SIGF`, or use `ctruncate` first).
- **Free-R**: `xrdspace` does not add a `FREE` flag; add one with CCP4
  `freerflag` (or `unique`/`cad`) as above, otherwise REFMAC runs without R-free.
- The MTZ carries the full symmetry operators, so a centered group
  (`C 2 2 21`, `I 4 2 2`, …) is written correctly.
- REFMAC (not `xrdspace`) does the model refinement; `xrdspace` supplies the
  scaled, absorption-corrected merged data and the space group.

### Model transform between space groups (`sg-model.js`)

Once a structure exists, the space group determined from the HKL file may differ
from the one the model was solved/refined in. `src/sg-model.js` rewrites a SHELX
`.res/.ins` model into a target space group: the model's asymmetric unit is
expanded under its **current** symmetry (`LATT` + `SYMM`) to reconstruct the full
cell content, then reduced to an asymmetric unit under the **target** group's
operators. Raising the symmetry therefore removes redundant (symmetry-related)
molecules; lowering it adds the symmetry partners — coordinates stay in the same
fractional frame, scattering-factor types, occupancies and ADP columns are
preserved, and atoms are renumbered.

```js
import { transformModelToSpaceGroup, parseShelxModel, opsFromLattSymm } from './src/sg-model.js';

const r = transformModelToSpaceGroup(resText, 'P -1');   // or 2, or 'P 21/c'
// r = { ok, hm, sgId, nOldAsu, nFull, nNewAsu, removed, added, report, res }
```

Example: a P-1 asymmetric unit forced to P 1 grows from 2 to 4 atoms (the
inversion partners become independent); transforming back to P -1 removes them
again (`removed = 2`).

---

## Library API

```js
import { analyzeHkl, loadSpaceGroups, resolveSpaceGroup, verdict } from './src/index.js';
```

### `analyzeHkl(text, options)`

Runs the full analysis on HKL file **text** and returns a result object.

**Options**

| Option | Type | Description |
|---|---|---|
| `cell` | `{a,b,c,alpha,beta,gamma}` | Unit cell, required when the file has none |
| `spaceGroup` | `number \| string` | Force a space group (number or Hermann–Mauguin / Hall symbol) |
| `laue` | `string` | Force a Laue class for merging (e.g. `'2/m'`, `'mmm'`) |
| `resolution` | `{dmin, dmax}` | Restrict analysis to a resolution range (Å) |
| `sigThreshold` | `number` | I/σ threshold for systematic absences (default `5`) |
| `xdsOutput` | `string` | `OUTPUT_FILE` name written into the merged XDS_ASCII header |
| `sfac` | `string[]` | Element symbols for the `.ins` `SFAC` line |
| `unit` | `number[]` | Counts per element for the `.ins` `UNIT` line |
| `chiral` | `boolean` | Restrict candidates to the 65 chiral (Sohncke) space groups. Default: `true` for cells with volume > 64 000 Å³ (≈ 40×40×40), `false` otherwise |
| `quality` | `boolean` | Also compute the per-resolution-shell table and the artifact flags (default `false`; the CLI always enables it) |
| `rad` | `boolean` | Also run the RADDOSE-style beam-damage analysis (`--rad`); needs unmerged XDS_ASCII input with a PSI column |
| `radMinIsig` | `number` | I/σ threshold for the damage analysis (default `2`) |
| `radEarlyFrac` | `number` | Fraction of the rotation counted as "early" (default `0.25`) |
| `radLateFrac` | `number` | Fraction of the rotation counted as "late" (default `0.25`) |
| `radShells` | `number` | Number of resolution shells for the damage table (default `10`) |
| `datasets` | `array` | Per-input-file metadata `[{name, format, cell, nObs, wavelength}]` for multi-dataset merging; reflections must carry a matching `.dataset` index tag. Enables the MULTI-DATASET summary (`merge.datasets`) when ≥ 2 entries |
| `dscale` | `boolean` | Relative K/B scaling of the datasets before the merge (default `true` when ≥ 2 datasets and `abs` is off; `false` = statistics only, intensities merged as read) |
| `dscaleCycles` | `number` | Scaling refinement cycles (default `5`) |
| `dscaleB` | `boolean` | Refine a B factor per dataset along with K (default `true`; `false` = K only) |
| `dscaleMaxRelSigma` | `number` | Relative-σ cutoff for reflections entering the scale fit (default `0.25`) |
| `abs` | `boolean` | Also run the multi-scan absorption correction (`--abs`); requires `absScans` |
| `absScans` | `Map\|array\|object` | Per-scan reflection sets: `Map<scanIndex, reflections[]>`, `reflections[][]` (index = scan), or `{[idx]: reflections[]}`. The first entry is scan 0 |
| `absLmaxEven` / `absLmaxOdd` | `number` | Spherical-harmonic orders (defaults `6` / `5`, the AIMLESS set → 49 terms) |
| `absMaxIter` / `absConvThreshold` | `number` | Fit iteration cap (default `10`) and convergence threshold (default `1e-5`) |
| `absMinGroups` | `number` | Minimum multi-scan equivalent sets required (default `10`) |
| `absMinScans` | `number` | Minimum distinct scans per equivalent set (default `2`; use `1` for single-scan mode) |
| `absUseSD` | `boolean` | Apply the per-scan SD σ correction (default `true`) |
| `absRobust` | `boolean` | Robust (IRLS) fit with outlier downweighting/rejection (default `true`) |
| `absRobustLoss` | `string` | Robust loss: `'lncosh'` (default) or `'huber'` |
| `absOutlierSigma` | `number` | Reject observations beyond this many σ in log space (default `6`) |

**Return value**

```js
{
  ok: true,
  cell: { a, b, c, alpha, beta, gamma },
  summary: {
    format, title, wavelength, nReflections,
    crystalSystem, metricSystem, uniqueAxis,
    laueClass, laueRSym, centering,
    centricity,          // 'centric' | 'acentric' | 'indeterminate'
    centricityScore,     // <|E^2-1|>
    chiral,              // true when the Sohncke (chiral) restriction was applied
    forced,              // true when a space group was forced
    bestSpaceGroup, bestSpaceGroupNumber,
    merged: { nUnique, nObs, completeness, rMerge, rPim, meanIsig, meanMultiplicity }
  },
  laueTable:        [{ name, order, rsym, nOrbits, chosen }],
  centeringResults: { P: {...}, A: {...}, B: {...}, C: {...}, I: {...}, F: {...}, R: {...} },
  candidates:       [{ id, hm, hs, laue, centric, violations, confirmedOps, confirmedAbsences }],  // top 30
  best:             { id, hm, hs },   // space group used (forced or determined)
  determined:       { id, hm, hs },   // space group determined from the data
  forced:           { id, hm, hs } | null,
  merge: {
    nUnique, nObs,
    shelxHkl,            // UNMERGED SHELX five-column text (default output; SHELX does its own merging)
    shelxHklMerged,      // merged SHELX five-column text (for programs that expect a pre-merged dataset)
    xdsAscii,            // merged XDS_ASCII text
    unmergedXdsAscii,    // UNMERGED XDS_ASCII text (all observations, MERGE=FALSE)
    inputWasMerged,      // true when the input declared MERGE=TRUE
    shelxIns,            // SHELX .ins text
    mtz,                 // merged MTZ Buffer (H K L IMEAN SIGIMEAN F SIGF, REFMAC/CCP4)
    statistics: { dmin, dmax, dIsig1, nUniqueIsig1, completenessIsig1,
                  dCC30, nUniqueCC30, completenessCC30,
                  nObs, nUnique, meanMultiplicity, completeness,
                  rMerge, rMeas, rPim, meanIsig, meanI },
    report,              // human-readable merging report
    consistency: { violations, confirmedOps, confirmedAbsences },
    shells,              // (quality) [{ dLo, dHi, nObs, nUnique, completeness,
                          //   multiplicity, rMerge, rMeas, rPim, meanIsig, ccHalf, negFrac }]
    artifacts,           // (quality) { outliers, iceRings, anisotropy, anisoRatio, anisotropic }
    beamDamage,          // (rad) { usable, reason?, overall:{ratio,k,r2,doseHalf},
                           //   shells:[...], decay } — RADDOSE-style damage analysis
    absorption,          // (abs) { ok, error?, converged?, iterations?, nScans?,
                           //   nEquivalentSets?, overallScale?, absorptionCoeffs?,
                           //   runOffsets?, sdParams?, stats?, report,
                           //   correctedReflections? } — AIMLESS multi-scan correction
    datasets,            // (multi-file input) { count, scaling, cellCheck:{rows,warnings,ok},
                           //   items:[{ index, name, format, nObs, cell, cellDev,
                           //            dmin, dmax, K, B, nFit, nCommon, rBefore, rAfter }] }
                           //   — MULTI-DATASET MERGE summary (relative scales + agreement)
  }
}
```

On failure the result is `{ ok: false, error }` where `error` is a message or
the special code `'NO_CELL'` (the file has no unit cell — supply `options.cell`).

### `analyzeMtz(buffer, options)`

Runs the full analysis on a **CCP4 MTZ** reflection file (a
`Buffer` / `ArrayBuffer` / `Uint8Array`). It parses the MTZ header and data,
extracts the reflections, and runs the same space-group determination as
`analyzeHkl`. The returned object is identical to `analyzeHkl`'s, plus an
`mtz` field describing the parsed file (`ncols`, `nreflections`, `columns`,
`spaceGroupNumber`, `spaceGroupName`, `byteOrder`).

**Options** — same as `analyzeHkl`, plus:

| Option | Type | Description |
|---|---|---|
| `intensity` | `string` | MTZ column holding I (default `IMEAN`, else `F`/`FP`/`FMEAS`/…) |
| `sigma` | `string` | MTZ column holding σ(I) (default `SIGIMEAN`, else `SIGF`/`SIGFP`/…) |

```js
import { analyzeMtz } from './src/index.js';

const result = analyzeMtz(fs.readFileSync('data.mtz'));
// result.ok, result.summary.bestSpaceGroup, result.mtz, result.merge, ...
```

### Multi-dataset merging (API)

Combine any mix of HKL/MTZ files: parse each with `parseReflectionFile`, tag
its reflections with a `.dataset` index, and pass the per-file metadata via
`options.datasets`. The relative K/B scaling runs automatically (disable with
`dscale: false`); the summary lands in `result.merge.datasets`.

```js
import fs from 'node:fs';
import { analyzeParsed, parseReflectionFile } from './src/index.js';

const files = ['scan1_XDS_ASCII.HKL', 'scan2.mtz'];
const datasets = [];
const reflections = [];
let primary = null;
for (let i = 0; i < files.length; i++) {
    const p = parseReflectionFile(fs.readFileSync(files[i]));   // MTZ auto-detected
    if (i === 0) primary = p;                                   // primary: cell/SG determination
    for (const r of p.reflections) { r.dataset = i; reflections.push(r); }
    datasets.push({ name: files[i], format: p.format, cell: p.cell, nObs: p.reflections.length });
}

const result = analyzeParsed({ ...primary, reflections }, {
    datasets,             // enables the multi-dataset summary + cell cross-check
    // dscale: false,     // merge as-read (no relative K/B scaling)
    quality: true,
});

for (const d of result.merge.datasets.items) {
    console.log(d.name, 'K =', d.K.toFixed(4), 'B =', d.B.toFixed(3),
        'R vs others:', d.rBefore.toFixed(4), '->', d.rAfter.toFixed(4));
}
console.log(result.merge.datasets.cellCheck.ok ? 'cells compatible' : 'CHECK INDEXING');
// result.merge.{shelxHkl, xdsAscii, mtz, ...} carry the scaled, merged data
```

### Other exports

| Export | Description |
|---|---|
| `loadSpaceGroups()` | The full 230-space-group dictionary (all settings): `{id, hm, hs, o, s[]}` |
| `getLaueGroups()` | The 11 Laue classes with reciprocal-space operation matrices |
| `resolveSpaceGroup(sgData, spec)` | Resolve a space group by number or symbol |
| `writeShelxIns(sg, cell, options)` | Generate a SHELX `.ins` file for a given space group and cell |
| `verdict(result)` | One-line verdict string, e.g. `"P 21/c (No. 14)"` |
| `isSohncke(sg)` | `true` when a space group is chiral (no op with negative rotation determinant) |
| `cellVolume(cell)` | Unit-cell volume in Å³ |
| `niggliReduce(cell)` | Niggli-reduced cell (Krivý–Gruber 1976): `{a,b,c,alpha,beta,gamma,A,B,C,D,E,F}` |
| `cellSettings(cell)` | Distinct standard settings of a cell (axis permutations / sign conventions) |
| `transformCell(cell, M)` | Cell after an integer change of basis M |
| `cellSimilarity(cellA, cellB)` | Reduced-cell match: `{match, dLmaxPct, dAmaxDeg, reducedQuery, reducedCandidate}` |
| `cellToleranceWindows(settings, opts)` | Per-setting search windows `{aMin,…}` from a tolerance |
| `searchCodByCell(cell, opts)` | Search the COD by unit cell (returns ranked entries incl. esds) |
| `searchPdbByCell(cell, opts)` | Search the RCSB PDB by unit cell (returns ranked entries) |
| `searchByCell(cell, opts)` | Search both databases: `{settings, results, total, errors}` |
| `buildPdbLookupTable(rows)` | Build the offline PDB lookup entries from raw `{id, cell, sg, hm}` rows (computes Niggli-reduced cells, sorts by reduced a) |
| `loadPdbLookup(file)` | Load the PDB lookup table JSON (cached) |
| `searchPdbLookup(table, cell, opts)` | Entries of the lookup table whose Niggli-reduced cell matches `cell` within `tolLen`/`tolAng` |
| `validateSpaceGroupAgainstPdb(table, cell, sgId, opts)` | Validate SG number `sgId` against the table: `{verdict, matches, total, sgNumbers, sgCounts, ...}` with `verdict` = `verified \| mismatch \| enantiomorph \| none` |
| `analyzeBeamDamage(reflections, cell, geometry, opts)` | RADDOSE-style beam-damage analysis (`--rad`): per-resolution-shell `I_late/I_early`, decay constant k, dose to half. `{usable, reason?, overall:{ratio,k,r2,doseHalf}, shells:[...], decay}` |
| `runAbsorptionCorrection(scans, cell, laueOps, opts)` | Multi-scan absorption correction (`--abs`, AIMLESS method): `scans` is a `Map<scanIndex, reflections[]>`, an array of `reflections[]` (index = scan), or `{[idx]: reflections[]}`; `laueOps` are the Laue-group ops (from `getLaueGroups()`). Returns `{ok, error?, converged?, iterations?, nScans?, nEquivalentSets?, overallScale?, absorptionCoeffs?, runOffsets?, sdParams?, stats?, correctedReflections?}` |
| `MultiScanAbsorptionCorr` | The correction engine as a class: `addScan(idx, reflections, orientation?)`, `setCell(cell)`, `run(laueOps)`, `getCorrectedReflections()`. `orientation` is an optional 3×3 crystal→lab rotation matrix per scan |
| `buildAbsorptionReport(result, cell)` | Human-readable text report for an `runAbsorptionCorrection`/`run()` result |
| `SphericalHarmonic` | Real spherical-harmonic basis (AIMLESS term set): `new SphericalHarmonic(lmaxEven, lmaxOdd)`, `nTerms()`, `ylm(x, y, z)` |
| `kPer100(k)` | Express a per-degree decay constant in "per 100 degrees" units |
| `transformModelToSpaceGroup(text, sg)` | Rewrite a SHELX `.res/.ins` model into space group `sg` (number/symbol/object): `{ok, hm, added, removed, report, res}` — adds symmetry partners when lowering symmetry, removes redundant molecules when raising it |
| `parseShelxModel(text)` | Parse a SHELX model: `{title, cell, latt, symm, sfac, atoms, ...}` |
| `opsFromLattSymm(latt, symm)` | Full general-position operator set (closed) from `LATT` + `SYMM` lines |
| `readMtz(buffer, options)` | Parse a CCP4 MTZ file into a structured object (no analysis): `{title, cell, spaceGroupNumber, spaceGroupName, columns, data, byteOrder, ...}` |
| `writeMtzFile(mtz)` | Re-serialize a parsed MTZ object to file bytes (little-endian) |
| `parseReflectionFile(buffer, options)` | Read a reflection file of **any** supported format from bytes or text: binary MTZ is auto-detected by its `MTZ ` magic, everything else is parsed as text (XDS_ASCII, SHELX, COD, P4P). Returns the normalized parsed-HKL object that `analyzeParsed` consumes. For MTZ, `options.intensity` / `options.sigma` select the columns |
| `scaleDatasets(reflections, laueOps, cell, opts)` | XSCALE-style **relative scaling of multiple datasets**: observations tagged with `.dataset`, `opts = {cycles, withB, maxRelSigma}`. Fits `I' = I·K·exp(−B/(2d²))` per dataset against the inverse-variance weighted common mean. Returns `{ok, converged, cyclesRun, datasets:[{index, nObs, nCommon, nFit, K, B, rBefore, rAfter, dmin, dmax}], reflections}` (corrected copies; the input is not modified) |
| `compareDatasetCells(refCell, cells, opts)` | Cross-check per-dataset unit cells against a reference: `{rows:[{maxLenPct, maxAngDeg, bad}], warnings, ok}` (`opts.tolLen` default 1 %, `opts.tolAng` default 1°) |
| `datasetCount(reflections)` | Number of distinct `.dataset` tags in a reflection list |

---

## Supported input formats

| Format | Detection | Notes |
|---|---|---|
| **XDS_ASCII** | `!` header lines | Cell from `!UNIT_CELL_CONSTANTS=`, plus `SPACE_GROUP_NUMBER/NAME`, `X-RAY_WAVELENGTH`, `MERGE`, `FRIEDELS_LAW` |
| **SHELX five-column** | 5+ numeric columns `H K L I SIG(I)` | No cell in the file — provide `--cell` |
| **COD `.hkl`** | CIF `loop_` with `_refln_` keys | Reads `F²_meas` (+σ), `I_meas` (+σ), `F_meas` (+σ) or `f_obs` (+σ); cell must be supplied |
| **Bruker P4P** | `FILEID` header line | Cell from the `CELL` line, wavelength from `SOURCE`, title from `TITLE`. Reflections from `REF05` records (`h k l ω 2θ ψ χ … I σ u1 u2 u3`); the intensity `I` and its σ are the two fields immediately before the reciprocal-lattice `u1 u2 u3` components, and the rotation angle ω becomes the per-observation PSI. Direct-beam `(0 0 0)` rows are ignored. Handles the SAINT/APEX quirk of fusing a negative ω onto `l` (e.g. `13-108.000`) |
| **CCP4 MTZ** | `MTZ ` binary magic | Cell, space group and wavelength from the MTZ header; intensity/sigma columns auto-detected (`IMEAN`/`F`/…, `SIGIMEAN`/`SIGF`/…, overridable with `--intensity` / `--sigma`). Accepted by the CLI as any other `--hklin` file (mixed HKL/MTZ input works), and in the library via `analyzeMtz()` or `parseReflectionFile()` |

---

## How it works

1. **Crystal system from the metric** — length equality (0.5 %) and angle
   (1°) tolerances classify the cell as cubic / tetragonal / hexagonal /
   trigonal (rhombohedral) / orthorhombic / monoclinic (unique axis detected) /
   triclinic.
2. **Laue class by R(sym)** — for each of the 11 Laue classes (all settings of
   2/m are tried) the reflections are merged under the class's reciprocal
   matrices and R(sym) is computed (strongest 30 000 reflections for very large
   data). The chosen class is the highest-symmetry one compatible with the
   metric whose R(sym) is within `max(7 %, 2 × R(sym) of −1)`; otherwise the
   crystal system is downgraded to match the data (pseudo-symmetry handling).
3. **Centering by parity** — each Bravais condition (e.g. C: h+k = 2n, F:
   h,k,l unmixed, R: −h+k+l = 3n) is checked; reflections above the I/σ
   threshold that are forbidden count as violations. The most restrictive
   centering with zero violations (and no significant weak-forbidden presence)
   wins.
4. **Systematic absences** — for every candidate space group (crystal system +
   centering, all settings of a given number scored and the best kept) each
   screw/glide operation with a non-lattice translation is tested: reflections
   invariant under the operation must have phase `h·t ≈ 0 mod 1`. Strong
   violations reject the group; confirmed absences (weak or entirely missing
   forbidden reflections along the invariant axes/planes) rank it. For
   macromolecular cells (volume > 64 000 Å³) the candidate pool is first
   restricted to the 65 Sohncke (chiral) groups — a group is chiral when none
   of its operations has a negative rotation determinant — with automatic
   fallback to the full pool if no chiral group is consistent with the data.
5. **Centricity** — the Wilson statistic <|E²−1|> (E² = I/⟨I⟩) distinguishes
   centric (≈ 0.968) from acentric (≈ 0.736) data and breaks remaining ties.
   Intensities are normalized per resolution shell (a Wilson correction) and
   negative measurements are ignored; the intermediate band (0.80–0.90) is
   reported as **indeterminate**.
6. **Merging** — reflections are grouped into Laue orbits (canonical
   representative = lexicographically smallest image), merged with 1/σ²
   weights; the merged σ adds the standard error of the mean so inconsistent
   observations inflate the error. Completeness is computed against the exact
   count of unique reflections in the resolution shell (analytic per-(h,k)
   l-bounds, no full-cube scan), **corrected for the Bravais lattice centering**
   (P/A/B/C/I/F/R). The report also gives two **meaningful resolution limits** —
   **I/σ = 1** and **CC(1/2) = 0.30** — and the **completeness within each**, so
   the noisy outer shells do not drag the headline completeness down (a 2I/σ
   limit is almost trivially satisfied and is not reported). **Mean I/σ** is
   likewise reported only within the CC(1/2) = 0.30 limit.
7. **Diagnostics** — a per-resolution-shell quality table (#obs, #unique,
   completeness, multiplicity, R(merge)/R(meas)/R(pim), <I/σ>, CC(1/2), %
   negative) and artifact flags: discordant ("alien") measurements relative to
   the orbit median, a scan for hexagonal-ice rings (3.90/3.67/3.44/2.67/2.25 Å),
   and an anisotropy check comparing the resolution at I/σ = 2 along a*, b* and
   c*.

---

## Validation against the COD

`tests/xrdspace-compare-10k.js` validates against a **stratified set of
10 000 COD single-crystal entries** (`tests/cod-picks-10k.json`), drawn to cover
all 186 space groups in the pool. It runs the full determination on every entry
(space-group accuracy + output data-quality metrics: R(merge), completeness,
d(I/σ=1), d(CC½=0.30), mean I/σ, multiplicity) and compares the result with the
published space group:

- **PASS** — exact space-group number match
- **NEAR** — the published group is among the zero-violation candidates
  (symmetry/setting ambiguities that absences alone cannot always resolve)
- **FAIL** — the published group was not recovered

On a stratified 500-entry subset it also runs a head-to-head against
**Bruker XPREP** (the XPREP pass drives the same interactive binary via
`scripts/xprep-run.py` and records the chosen space group, its R(sym) and
CFOM).

```sh
node tests/xrdspace-compare-10k.js --xrd            # full 10k xrdspace pass
node tests/xrdspace-compare-10k.js --xprep --picks tests/cod-picks-10k-500.json
node tests/xrdspace-compare-10k.js --report         # merge both + summary
```

Latest run (see `tests/compare-10k-report.json` and the chart
`tests/xrdspace-report-10k.svg`):

| Crystal system | Assessed | PASS | NEAR | FAIL |
|---|---:|---:|---:|---:|
| Triclinic | 2146 | 1283 | 861 | 2 |
| Monoclinic | 5177 | 4936 | 205 | 36 |
| Orthorhombic | 1550 | 1257 | 272 | 21 |
| Tetragonal | 483 | 287 | 188 | 8 |
| Trigonal | 423 | 232 | 185 | 6 |
| Hexagonal | 74 | 36 | 38 | 0 |
| Cubic | 135 | 61 | 70 | 4 |
| **Total** | **9988** | **8092** | **1819** | **77** |

**99.2 %** of the 9988 assessed entries have the published space group
determined exactly or present among the zero-violation candidates; **81.0 %**
are exact matches. Head-to-head on the 500-entry subset (both programs
answered): xrdspace recovers the published group for **99.0 %** (exact 82.3 %)
versus XPREP's **85.9 %** exact — xrdspace's *recovery* rate (published group
determined or listed as a zero-violation candidate) is far higher because XPREP
offers only a short candidate list. The two agree on 396 entries; the remaining
gaps are concentrated in triclinic (the P 1 vs P −1 centricity call, where the
Wilson |E²−1| distributions of centric and acentric data genuinely overlap).

### Systematic-absence corrections

Five bugs in how reflection conditions were derived from the space-group
operations surfaced during this validation. All are fixed in `src/analyze.js`:

1. **Centering translations were treated as screw/glide conditions.** For
   R-centred groups in the hexagonal setting the operation list contains pure
   centering vectors such as `(2/3, 1/3, 1/3)`. The old code only skipped
   *integer* translations, so every R-centred group collected spurious
   conditions and `R3`/`R-3` were out-ranked by their `R3m`/`R-3m`
   supergroups. The translation is now reduced modulo the centering lattice.
2. **Equivalent screw operations were double-counted.** The 6-fold components
   of a `6₂` screw impose the *same* `00l: l = 3n` condition as the 3-fold
   components of a `3₁`/`3₂` screw. Counting each operation separately gave
   `P62 2 2` four confirmed conditions against `P32`'s two, so `P31`, `P32`,
   `P3121` and `P3221` were repeatedly promoted to `P6222`. Axis conditions
   with the same invariant axis and order are now de-duplicated.
3. **Settings with the wrong centering could rescue a candidate.** The
   per-number settings loop scanned *all* settings, so `C 1 2/c 1` could be
   scored through its `I 1 2/a 1`/`A 1 2/a 1` descriptions, whose conditions
   happened to fit the data (`C2/m` → `C2/c`). Settings are now restricted to
   the detected Bravais centering.
4. **Centering tie-break crashed on B/C/I-centred cells.** For primitive data
   every centering has zero violations, and the old tie-break picked the most
   *restrictive* centering (B/C/I) instead of P. A B/C/I-centred triclinic cell
   has no stored settings in the dictionary (only `P 1` / `P −1`), so the
   candidate list came back empty and the tool returned **no space group at
   all**. The tie is now broken by the *mean intensity of the forbidden
   reflections* (the correct centering's forbidden reflections sit at background
   level), and a final fallback to the primitive setting guarantees a candidate
   always exists.
5. **Confirmed-absences outranked the Laue class.** A higher-symmetry group
   (e.g. `I 41/a m d`, Laue 4/mmm) beat the correct lower-symmetry one
   (`I 41/a`, Laue 4/m) purely because its extra mirrors add trivially-
   "confirmed" absences, even when the R-merge showed 4/mmm at 53 % R(sym)
   against 4/m at 0 %. A candidate whose Laue class was *rejected* by the R-merge
   (R(sym) above the Laue-selection cap) is now ranked below every candidate
   whose Laue class is supported, before the confirmed-absence counts are
   compared.

Together these raised the 10 000-entry exact-match rate from **79.2 % → 81.0 %**
(tetragonal PASS 110 → 287) with no regressions.

![xrdspace space-group determination vs COD — 10 000-entry set](tests/xrdspace-report-10k.png?v=1)

---

## Comparison with Bruker XPREP

The 10 000-entry validation above runs a head-to-head against **Bruker XPREP**
on a stratified 500-entry subset. For each entry the harness:

1. reads the cached `HKLs/cod/<id>.hkl`,
2. writes a minimal SHELX `.fcf` (HKLF list code 3) in `tests/xprep-work/`,
3. drives XPREP headlessly with `scripts/xprep-run.py` (pexpect), navigating
   the interactive menus to the space-group determination and reading the
   option XPREP chooses from its `.prp` log,
4. runs `analyzeHkl()` on exactly the same reflections and unit cell,
5. compares both with each other and with the published COD space group.

Requires the XPREP binary (`XPREP_BIN`, default
`../xdsgo/executables/xprep`) and `python3` + `pexpect`.

```sh
node tests/xrdspace-compare-10k.js --xprep --picks tests/cod-picks-10k-500.json
```

On the 500-entry subset (both programs answered): xrdspace recovers the
published group for **99.0 %** of entries (exact 82.3 %) versus XPREP's
**85.9 %** exact. xrdspace's *recovery* rate (published group determined, or
listed as a zero-violation candidate) is far higher because XPREP offers only a
short candidate list. The two agree on 396 entries; the remaining gaps are
concentrated in triclinic (the P 1 vs P −1 centricity call, where the Wilson
|E²−1| distributions of centric and acentric data genuinely overlap).

- XPREP's default choice is the lowest-CFOM option, which on sparse or
  pseudo-symmetric data often lands on a subgroup or supergroup (e.g. `P2221`
  vs `Pbam`, `I4/mmm` vs `I-42m`). When the tools disagree, the published
  group is usually among the candidates of the "wrong" program.

---

## Validation against macromolecular (MX) data

`tests/xrdspace-mx.js` validates against **real protein diffraction data** —
XDS_ASCII.HKL files from a synchrotron campaign, each with a POINTLESS run
(`pointless.xml`) whose `<BestSolution Type="spacegroup">` is the ground truth.
These are large macromolecular cells (V ≈ 5.6 × 10⁵ – 1.1 × 10⁶ Å³), so the
**chiral (Sohncke) restriction is active** on every dataset.

```sh
# point XRDSPACE_MX_DIR at a directory containing hkl/ and xml/ subdirs
XRDSPACE_MX_DIR=/path/to/mx node tests/xrdspace-mx.js
# or: npm run test:mx
```

On a recent run of 18 macromolecular datasets:

| Result | Count |
|---|---:|
| PASS (exact space-group match) | 16 |
| NEAR (in zero-violation candidates) | 0 |
| FAIL | 2 |
| **Correct (PASS + NEAR)** | **88.9 %** |
| **Non-chiral determinations** | **0** |

The two non-PASS cases are weak-data situations where POINTLESS itself
returned a low-confidence, low-symmetry "safe" answer; xrdspace returned a
metrically-consistent higher-symmetry group. In every case the determined
space group was **chiral** — the original motivation for the Sohncke
restriction (never reporting a non-chiral group for a protein) is fully met.

The per-dataset report (`tests/xrdspace-mx-report.json`) is written locally
and is **not committed** (it identifies the samples).

---

## Testing

The test suite is plain Node scripts (no test runner, no dependencies). Each
exits non-zero on failure.

```sh
npm test            # full 10 000-entry COD validation (the main benchmark)
npm run test:mtz    # MTZ reader/writer round-trip + analyzeMtz end-to-end
npm run test:rad    # RADDOSE-style beam-damage (--rad) tests
npm run test:abs    # multi-scan absorption correction (--abs) tests
npm run test:dscale # multi-dataset merging (MTZ input, relative K/B scaling) tests
npm run test:p4p    # Bruker P4P reader (REF05 columns, l/omega fusion, (0,0,0) rows)
npm run test:ins    # SHELX .ins (LATT / SYMM) regression tests
npm run test:cell   # offline Niggli reduction / cell-similarity tests
npm run test:pdb    # offline PDB lookup (--valid) tests
npm run test:mx     # macromolecular (MX) validation (needs XRDSPACE_MX_DIR)
npm run test:xprep  # head-to-head vs Bruker XPREP (needs the XPREP binary)
```

The 10 000-entry pass (`npm test`) downloads the reflection files from the COD
(cached in `HKLs/cod/`) and is **resumable** — it skips entries already in its
JSONL log, so an interrupted run can simply be re-invoked. `test:cell`,
`test:pdb`, `test:ins`, `test:mtz`, `test:rad` and `test:dscale` are fully
offline (`test:dscale` also runs an end-to-end CLI merge when the reference
two-kappa dataset is present); the `test:xprep` and `test:mx` harnesses need
external inputs (the XPREP binary / a local MX data dir, respectively).

- **MTZ** (`tests/xrdspace-mtz.js`) — builds a synthetic MTZ in memory, writes
  it with `writeMtz`, re-parses it and checks every field and data value
  survives the round trip. If reference MTZ files are present (pass a directory
  of `*.mtz` as an argument, or they are found in the known 2T364 pipeline
  dir) it round-trips each one and, when the Python `gemmi` module is
  available, cross-checks the values against gemmi (the reference
  implementation). It finishes by running the full `analyzeMtz()` space-group
  determination on a real MTZ.
- **Beam damage** (`tests/xrdspace-rad.js`) — (1) builds a synthetic
  unmerged XDS_ASCII scan whose intensities decay by a *known* constant
  `k_true` and checks the analysis recovers `k` and the overall
  ⟨I⟩_late/⟨I⟩_early ratio close to ground truth; (2) runs the parser +
  analysis on a real taurine XDS_ASCII scan; (3) confirms input with no PSI
  column reports *not analysed* instead of throwing.
- **Absorption correction** (`tests/xrdspace-abs.js`) — (1) checks the
  spherical-harmonic basis: term counts (49 for the AIMLESS default lmaxEven=6/
  lmaxOdd=5), the Y₀₀ constant, orthonormality on an equal-area grid, and the
  parity of the *l*=1 terms; (2) runs the full multi-scan correction on
  synthetic 3-scan data with a *known* z-gradient absorption and per-scan
  crystal orientations, checking it recovers the *l*=1 anisotropy and an
  overall scale of ~1; (3) exercises the error paths (single scan, too few
  equivalent sets) and the class API.

---

## Project structure

```
xrdspace/
├── src/
│   ├── xrdspace.js        # command-line interface (POINTLESS-style arguments)
│   ├── index.js           # main entry point / public API (analyzeHkl, ...)
│   ├── hkl-parser.js      # XDS_ASCII / SHELX / COD .hkl parsers
│   ├── analyze.js         # crystal system, R(sym) Laue selection, centering,
│   │                      #   systematic-absence scoring, centricity, ranking
│   ├── laue.js            # the 11 Laue classes (built from the dictionary)
│   ├── merge.js           # reflection merging, statistics, SHELX/XDS/.ins writers
│   ├── op-math.js         # symmetry-operation parsing and direct↔reciprocal math
│   ├── cell-search.js     # unit-cell database search: Niggli reduction, cell
│   │                      #   similarity, standard settings, COD + PDB clients
│   ├── pdb-lookup.js      # offline PDB lookup: build/load table, match by
│   │                      #   Niggli-reduced cell, validate space group (--valid)
│   ├── raddose.js         # RADDOSE-style beam-damage analysis (--rad):
│   │                      #   I_late/I_early per resolution shell, decay constant
│   ├── abs.js             # multi-scan absorption correction (--abs, AIMLESS method):
│   │                      #   spherical-harmonic absorption surface + per-scan scale
│   │                      #   offsets + per-scan SD sigma correction
│   ├── dataset-scale.js   # multi-dataset merging: cell cross-check + relative
│   │                      #   K*exp(-B/2d^2) dataset scaling (XSCALE-style)
│   ├── mtz.js             # CCP4 MTZ reader/writer (parseMtz / writeMtz, ...)
│   ├── sg-model.js        # transform a SHELX model between space groups
│   └── space-groups.js    # dictionary of all 230 space groups (all settings)
├── scripts/
│   ├── build-pdb-table.js # download PDB cell+space-group data from RCSB and
│   │                      #   write data/pdb-cells.json (for --valid)
│   └── xprep-run.py       # pexpect driver: run XPREP headlessly, read its .prp
├── tests/
│   ├── xrdspace-compare-10k.js  # 10k COD validation + XPREP head-to-head
│   ├── cod-picks-10k.json # the 10000 stratified COD entries
│   ├── cod-picks-10k-500.json   # stratified 500-entry XPREP head-to-head subset
│   ├── compare-10k-report.json  # latest 10k validation results
│   ├── xrdspace-cod.js    # COD validation harness (legacy 2000-entry set)
│   ├── cod-picks.json     # the 2000 COD entries (id, cell, published SG)
│   ├── xrdspace-xprep.js  # head-to-head xrdspace vs Bruker XPREP comparison
│   ├── xrdspace-mx.js     # macromolecular (MX) validation harness
│   ├── xrdspace-cellsearch.js  # offline tests of Niggli reduction / similarity
│   ├── xrdspace-pdbvalid.js    # offline tests of the PDB lookup (--valid)
│   ├── xrdspace-ins.js         # SHELX .ins (LATT/SYMM) regression tests
│   ├── xrdspace-p4p.js         # Bruker P4P reader regression tests
│   ├── xrdspace-mtz.js         # MTZ round-trip tests + analyzeMtz end-to-end
│   ├── xrdspace-rad.js         # beam-damage tests (--rad): synthetic known-decay
│   │                           #   scan + real taurine scan + graceful no-PSI path
│   ├── xrdspace-abs.js         # multi-scan absorption tests (--abs): SH-basis
│   │                           #   orthonormality + synthetic 3-scan known-gradient
│   │                           #   correction + error paths + class API
│   ├── xrdspace-dscale.js      # multi-dataset merge tests: cell check, synthetic
│   │                           #   known-K/B scale recovery, MTZ auto-detection,
│   │                           #   analyzeParsed integration + CLI end-to-end
│   ├── xrdspace-report-10k.svg  # PASS/NEAR/FAIL chart (10 000-entry set)
│   └── xrdspace-report-10k.png  # PNG render of the 10 000-entry chart
├── data/                  # generated PDB lookup table (git-ignored, ~40 MB)
├── package.json
├── LICENSE                # MIT
└── README.md
```

---

## License

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 Denis Spasyuk.
