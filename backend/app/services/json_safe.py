"""Training results made safe to send as JSON (#683).

A Learn whose learning rate is far too large diverges: its loss, outputs and
weights grow to infinity or stop being numbers (NaN). JSON has no way to write
either, so a job snapshot that held one failed with a 500 and the Learn tab
waited forever. Here every NaN and ±Inf becomes null, the result says it held
some (``nonFinite``), and a training that diverged says at which epoch and how
(``diverged``), with its weights dropped so they are never kept.
"""

import math


def non_finite_kind(value) -> str | None:
    """"inf" or "nan" for a float that isn't finite; None otherwise."""
    if isinstance(value, float) and not math.isfinite(value):
        return "nan" if math.isnan(value) else "inf"
    return None


def json_safe(value):
    """``(copy, found)``: a copy with every NaN or ±Inf float as None, and
    whether there was any."""
    found = False

    def walk(v):
        nonlocal found
        if isinstance(v, float):
            if math.isfinite(v):
                return v
            found = True
            return None
        if isinstance(v, dict):
            return {k: walk(x) for k, x in v.items()}
        if isinstance(v, (list, tuple)):
            return [walk(x) for x in v]
        return v

    return walk(value), found


def divergence(result: dict) -> dict | None:
    """Where a training diverged: the worker's own report, else the first
    epoch whose loss isn't finite."""
    if isinstance(result.get("diverged"), dict):
        return result["diverged"]
    for i, loss in enumerate(result.get("epochLosses") or []):
        kind = non_finite_kind(loss)
        if kind:
            return {"epoch": i + 1, "value": kind}
    if non_finite_kind(result.get("finalLoss")):
        return {"epoch": None, "value": non_finite_kind(result["finalLoss"])}
    return None


def safe_learn_result(result, diverged: dict | None = None):
    """A Learn result ready to send: non-finite numbers as null and flagged,
    and a diverged training marked, without its weights."""
    if not isinstance(result, dict):
        return json_safe(result)[0]
    diverged = diverged or divergence(result)
    safe, found = json_safe(result)
    if found:
        safe["nonFinite"] = True
    if diverged:
        safe["diverged"] = diverged
        # Weights from a training that diverged are never kept (#672).
        safe.pop("trainedWeights", None)
    return safe
