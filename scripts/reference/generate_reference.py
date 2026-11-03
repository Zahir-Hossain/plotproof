"""
Generate independent reference values for PlotProof's statistics tests.

PlotProof implements its statistics in TypeScript. To check them, this script
computes the same quantities with SciPy and NumPy, which are independent,
widely used implementations, and writes them to tests/fixtures/reference.json.
The TypeScript tests then compare against these numbers.

Run from the repository root:
    python3 scripts/reference/generate_reference.py

Requires: numpy, scipy. The versions used are recorded in the output file.
"""

import csv
import json
import math
import pathlib

import numpy as np
import scipy
from scipy import special, stats

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "tests" / "fixtures" / "reference.json"
PENGUINS = ROOT / "data" / "samples" / "penguins.csv"


def finite(x):
    x = float(x)
    if math.isinf(x):
        return "Infinity" if x > 0 else "-Infinity"
    return x


def descriptive_case(name, values):
    arr = np.asarray(values, dtype=float)
    med = float(np.median(arr))
    mad = float(np.median(np.abs(arr - med)))
    case = {
        "name": name,
        "values": [float(v) for v in arr],
        "mean": float(np.mean(arr)),
        "variance": float(np.var(arr, ddof=1)) if arr.size > 1 else None,
        "sd": float(np.std(arr, ddof=1)) if arr.size > 1 else None,
        "median": med,
        "mad": mad,
        "quantiles": {
            str(p): float(np.quantile(arr, p, method="linear"))
            for p in [0.0, 0.1, 0.25, 0.5, 0.75, 0.9, 1.0]
        },
    }
    if arr.size > 1:
        n = arr.size
        sem = float(stats.sem(arr))
        lo, hi = stats.t.interval(0.95, n - 1, loc=float(np.mean(arr)), scale=sem)
        case["ci95"] = {"lower": float(lo), "upper": float(hi), "se": sem}
    # Modified z scores (Iglewicz and Hoaglin), computed directly.
    if mad > 0:
        case["modifiedZ"] = [float(0.6745 * (v - med) / mad) for v in arr]
    return case


def welch_case(name, a, b):
    a = np.asarray(a, dtype=float)
    b = np.asarray(b, dtype=float)
    res = stats.ttest_ind(a, b, equal_var=False)
    ci = res.confidence_interval(0.95)
    return {
        "name": name,
        "a": [float(v) for v in a],
        "b": [float(v) for v in b],
        "difference": float(np.mean(a) - np.mean(b)),
        "df": float(res.df),
        "lower": float(ci.low),
        "upper": float(ci.high),
    }


def main():
    rng = np.random.default_rng(20261103)

    log_gamma = [
        {"x": x, "value": float(special.gammaln(x))}
        for x in [0.01, 0.1, 0.5, 1.0, 1.5, 2.0, 3.7, 10.0, 25.5, 100.0, 1000.0, 1e5]
    ]

    inc_beta = []
    for a, b in [(0.5, 0.5), (0.5, 3.0), (2.0, 5.0), (5.0, 0.5), (10.0, 10.0), (50.0, 0.5), (0.5, 200.0)]:
        for x in [1e-6, 0.01, 0.2, 0.5, 0.8, 0.99, 0.999999]:
            inc_beta.append({"x": x, "a": a, "b": b, "value": float(special.betainc(a, b, x))})

    dfs = [1, 2, 3, 4.5, 5, 7.3, 10, 29, 30, 100, 1000, 1e5]
    t_cdf = []
    for df in dfs:
        for t in [-30.0, -4.0, -2.0, -0.5, 0.0, 0.3, 1.0, 1.96, 2.5, 6.0, 50.0]:
            t_cdf.append({"t": t, "df": df, "value": float(stats.t.cdf(t, df))})
    t_ppf = []
    for df in dfs:
        for p in [0.0005, 0.001, 0.025, 0.1, 0.4, 0.5, 0.6, 0.9, 0.95, 0.975, 0.99, 0.995, 0.9995]:
            t_ppf.append({"p": p, "df": df, "value": finite(stats.t.ppf(p, df))})

    normal_ppf = [
        {"p": p, "value": float(stats.norm.ppf(p))}
        for p in [0.9, 0.975, 0.995, 1 - 0.025 / 72, 1 - 0.025 / 1000, 1 - 0.025 / 150000, 1 - 0.025 / 1e7]
    ]

    descriptive = [
        descriptive_case("small integers", [3, 1, 4, 1, 5, 9, 2, 6]),
        descriptive_case("normal n=40", rng.normal(100.0, 15.0, 40)),
        descriptive_case("lognormal n=25 (skewed)", rng.lognormal(6.0, 0.5, 25)),
        descriptive_case("large offset (precision)", 1e9 + rng.normal(0.0, 1.0, 30)),
        descriptive_case("with outlier", [10, 11, 9, 10, 12, 11, 10, 9, 48]),
        descriptive_case("two values", [2.5, 7.5]),
    ]

    welch = [
        welch_case("equal n, different spread", rng.normal(10, 1, 20), rng.normal(11, 3, 20)),
        welch_case("unequal n", rng.normal(50, 5, 8), rng.normal(46, 9, 31)),
        welch_case("small groups", [1.0, 2.0, 3.0], [2.0, 4.0, 6.0, 8.0]),
    ]

    # Palmer penguins body mass by species, used by the golden sample test.
    groups = {}
    missing = 0
    with PENGUINS.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            v = row["body_mass_g"]
            if v in ("", "NA"):
                missing += 1
                continue
            groups.setdefault(row["species"], []).append(float(v))
    penguins = {"missingBodyMass": missing, "groups": {}, "welch": []}
    for species, vals in groups.items():
        c = descriptive_case(species, vals)
        del c["values"]
        c.pop("modifiedZ", None)
        c["n"] = len(vals)
        penguins["groups"][species] = c
    for s1, s2 in [("Chinstrap", "Adelie"), ("Gentoo", "Chinstrap"), ("Gentoo", "Adelie")]:
        w = welch_case(f"{s1} minus {s2}", groups[s1], groups[s2])
        del w["a"]
        del w["b"]
        penguins["welch"].append(w)

    out = {
        "generator": "scripts/reference/generate_reference.py",
        "versions": {"numpy": np.__version__, "scipy": scipy.__version__},
        "logGamma": log_gamma,
        "incompleteBeta": inc_beta,
        "studentTCdf": t_cdf,
        "studentTQuantile": t_ppf,
        "normalQuantile": normal_ppf,
        "descriptive": descriptive,
        "welch": welch,
        "penguins": penguins,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
