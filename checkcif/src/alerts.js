// checkcif — ALERT model and report rendering.
//
// An ALERT is a single validation finding. PLATON/checkCIF classifies each
// finding by:
//   level : A (serious problem), B (potentially serious), C (check & explain),
//           G (general info / verify)
//   type  : 1 (CIF construction/syntax, missing or inconsistent data)
//           2 (structure model may be wrong or deficient)
//           3 (structure quality may be low)
//           4 (cosmetic improvement / methodology / query / suggestion)
//           5 (informative message)
//   id    : the test number (e.g. "_020" / PLAT020)
//   msg   : the rendered message
//
// Browser-safe: no node: imports.

export const LEVELS = ['A', 'B', 'C', 'G'];

export class Alert {
    constructor({ level, type, id, msg, value = null, crit = null, atoms = null }) {
        this.level = level;
        this.type = type;
        this.id = id;
        this.msg = msg;
        this.value = value;
        this.crit = crit;
        this.atoms = atoms;
    }
    toString() {
        return `${this.level}${this.type} ${this.id}: ${this.msg}`;
    }
}

/**
 * Collects alerts and renders reports.
 */
export class AlertList {
    constructor() {
        this.alerts = [];
    }
    add(alert) {
        if (alert) this.alerts.push(alert);
        return alert;
    }
    addMany(alerts) {
        for (const a of alerts) if (a) this.alerts.push(a);
    }
    get length() { return this.alerts.length; }

    /** Count by level. */
    countByLevel() {
        const c = { A: 0, B: 0, C: 0, G: 0 };
        for (const a of this.alerts) c[a.level] = (c[a.level] || 0) + 1;
        return c;
    }

    /** Sort alerts in PLATON order: by level (A,B,C,G), then by test number. */
    sorted() {
        const levelRank = { A: 0, B: 1, C: 2, G: 3 };
        return [...this.alerts].sort((x, y) => {
            const lr = (levelRank[x.level] ?? 9) - (levelRank[y.level] ?? 9);
            if (lr !== 0) return lr;
            return (x.num ?? 0) - (y.num ?? 0);
        });
    }

    /**
     * Render the ALERTS count line and the level-grouped alert body (no title
     * banner, no closing rule). Reused by renderText() and by the full
     * checkCIF report renderer (report.js).
     */
    renderBody(options = {}) {
        const { showType = true } = options;
        const out = [];
        const counts = this.countByLevel();
        out.push(`  ALERTS: A=${counts.A}  B=${counts.B}  C=${counts.C}  G=${counts.G}  (total ${this.alerts.length})`);
        out.push('');
        const sorted = this.sorted();
        let curLevel = null;
        for (const a of sorted) {
            if (a.level !== curLevel) {
                curLevel = a.level;
                out.push('-'.repeat(70));
                out.push(`  LEVEL ${curLevel}`);
                out.push('-'.repeat(70));
            }
            const tag = showType ? `[${a.level}/${a.type}] ${a.id}` : `${a.level} ${a.id}`;
            out.push(`  ${tag}: ${a.msg}`);
        }
        return out;
    }

    /** Render a plain-text report grouped by level. */
    renderText(options = {}) {
        const { title = 'checkCIF validation report', showType = true } = options;
        const out = [];
        out.push('='.repeat(70));
        out.push(`  ${title}`);
        out.push('='.repeat(70));
        out.push(...this.renderBody({ showType }));
        out.push('='.repeat(70));
        return out.join('\n');
    }

    /** Render a structured JSON-serializable report. */
    toJSON() {
        return {
            counts: this.countByLevel(),
            alerts: this.sorted().map(a => ({
                level: a.level, type: a.type, id: a.id, msg: a.msg,
                value: a.value, crit: a.crit,
            })),
        };
    }
}
