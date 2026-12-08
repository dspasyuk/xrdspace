# checkcif.js

A JavaScript implementation of the **checkCIF / PLATON** crystal-structure
validation suite, reverse-engineered from the PLATON Fortran source
(`platon.f`). Designed to run in the **browser** and in **Node.js**, and to
integrate with [xrdspace](https://github.com/dspasyuk/xrdspace).

> Status: **early / phased build**. The core engine and the first batch of
> `_0xx` (general / data-integrity) tests are implemented and tested. The
> remaining test categories are being ported phase by phase. See *Roadmap*.

## How PLATON checkCIF works (reverse-engineering notes)

PLATON's validation is **data-driven**. The entire test suite is defined in a
text file, `check.def`, which is embedded in `platon.f` as a packed Fortran
`BLOCK DATA CHECK_CIF` (each integer encodes 4 ASCII characters). We recover
the readable `check.def` with `tools/decode_checkdef.py`:

```
python3 tools/decode_checkdef.py platon.f data/check.def
```

This yields **457 test stanzas**. Each stanza is a criteria line plus a message
template:

```
_020 0.12 0.18 0.25 3 A 0 1 0 0        <- criteria line
The value of Rint is greater than 0.12 ......... $F Report   <- message template
```

Criteria-line fields (whitespace-separated):

| field | meaning |
|-------|---------|
| 0 | test number (`_020`) |
| 1–3 | `crit_1..3` numeric thresholds |
| 4 | ALERT **type** (1–5) |
| 5 | scope: `A`=All, `I`=IUCr-only, `O`=Obsolete |
| 6–9 | four 0/1 issue-category flags |

Message templates use placeholders: `$I` (integer), `$F` (real), `$A`/`$B`
(atom labels), `$X`/`$Y` (calculated/reported bond·angle·torsion).

Tests are grouped by number:

| range | category |
|-------|----------|
| `_0xx` | general (missing / inconsistent data) |
| `_1xx` | cell / symmetry |
| `_2xx` | ADP-related |
| `_3xx` | intra geometry |
| `_4xx` | inter geometry |
| `_5xx` | coordination geometry |
| `_6xx` | void tests |
| `_7xx` | variable |
| `_8xx` | software errors |
| `_9xx` | reflection (FCF) data |

The **computation** for each test lives in the `PLAxxx` Fortran subroutines;
`check.def` supplies the thresholds and message templates. `checkcif.js` mirrors
this: `src/check-def-text.js` embeds the recovered `check.def`, and each test's
logic is a small JS function registered by test number.

## Architecture

```
src/
  cif-parser.js     tolerant CIF parser (loops, quotes, semicolon text, esds)
  checkdef.js       parses check.def into test definitions
  check-def-text.js embedded check.def (auto-generated; browser-safe)
  model.js          structure model: atoms, cell, space group, experimental
  space-groups.js   space-group dictionary, imported live from xrdspace
  levels.js         ALERT level (A/B/C/G) calibration table
  engine.js         validation engine + message-template renderer
  alerts.js         Alert model + text/JSON report
  report.js         full checkCIF report: summary page + alerts + results
  html-report.js    self-contained HTML report (click an alert to expand its
                    check.def explanation; native <details>, no JavaScript)
  tests/
    helpers.js      shared test helpers
    general.js      _0xx tests (first batch)
    index.js        test registry
  index.js          CheckCIF class (main API)
  cli.js            command-line validator
tools/
  decode_checkdef.py  recovers check.def from platon.f BLOCK DATA
tests/
  run-tests.js      zero-dependency test harness
data/
  check.def         recovered test definitions
```

All core modules are **browser-safe** (no `node:` imports). Only `src/cli.js`
and `tools/` use Node APIs.

## Usage

### Node.js

```js
import { readFileSync } from 'node:fs';
import { CheckCIF } from 'checkcif';

const checker = new CheckCIF();
const result = checker.validate(readFileSync('structure.cif', 'utf8'));

// Full checkCIF/PLATON-style report: summary page + alerts + results summary.
console.log(checker.renderReport(result, { fileName: 'structure.cif' }));

// Or a self-contained HTML report — clicking an alert expands its check.def
// explanation (native <details>/<summary>, no JavaScript):
writeFileSync('report.html', checker.renderHtmlReport(result, { fileName: 'structure.cif' }));

// Or the alert-only views:
console.log(result.alerts.renderText());   // plain text
console.log(result.alerts.toJSON());       // JSON
```

CLI:

```
node src/cli.js structure.cif [--json] [--html] [--htmlout file] [--level map.json] [--checkdef file]
```

### Browser

```js
import { CheckCIF } from 'checkcif';
const checker = new CheckCIF();          // check.def is embedded
const { alerts } = checker.validate(cifText);
```

The space-group dictionary is imported from the host `xrdspace` repository
(`../../src/space-groups.js` — checkcif lives inside the xrdspace repo as the
`checkcif/` subpackage). For a standalone browser bundle, either bundle that
module or inject your own table via `new CheckCIF({ spaceGroupProvider })`.

## Integration with xrdspace

checkcif is a subpackage of the xrdspace repository (`checkcif/`). xrdspace's
`package.json` links it with `"checkcif": "file:./checkcif"`, so after
`npm install` in the repo root, `import { CheckCIF } from 'checkcif'` works
and `xrdspace --checkcif structure.cif` runs the validation suite.

`src/space-groups.js` imports the 230-space-group dictionary directly from
`xrdspace/src/space-groups.js` (single source of truth). A one-line
`export default` was added to that file (and xrdspace's `vm`-based loader made
tolerant of it) so the data can be consumed as a plain ES module in both Node
and the browser.

## Roadmap

- [x] CIF parser, check.def parser, structure model, engine, CLI, test harness
- [x] Space-group data imported from xrdspace
- [x] `_0xx` general / data-integrity tests — **90/98** (remaining: `_004` polymeric,
      `_007` donor-H, `_017` scattering type, `_024` Friedel merging, `_051` mu-ratio,
      `_093` H esds — these need the geometry engine / MAC table / Friedel logic;
      `_000`/`_001` are pseudo-headers, not real tests)
- [ ] Calibrate ALERT levels (A/B/C/G) and thresholds against reference PLATON/checkCIF output
- [ ] `_1xx` cell / symmetry tests (ties into xrdspace SG determination)
- [ ] `_2xx` ADP tests
- [ ] Geometry engine → `_3xx`/`_4xx` intra-geom
- [ ] Void analysis → `_6xx`
- [ ] Variable/temperature tests → `_7xx`
- [ ] Software-error tests → `_8xx`
- [ ] FCF/HKL reflection validation → `_9xx` (reuse xrdspace's HKL parser)
- [ ] Browser demo page / bundling

## License

MIT (c) Denis Spasyuk. PLATON is (c) A.L. Spek, Utrecht University.
