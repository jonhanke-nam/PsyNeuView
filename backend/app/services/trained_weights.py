"""Keep the weights a Learn produced, and save them beside the model (#672).

In PsyNeuLink, ``comp.learn()`` changes the projections' weights and they
stay changed: a later ``run()`` uses them and another ``learn()`` continues
from them. PsyNeuView ran every Learn in a worker of its own that exits when
it finishes, and every Run from a fresh copy of the model as built, so the
learned weights were lost the moment a Learn ended: a second Learn started
again from the code's weights, and a Run after a Learn used the code's
weights.

Now the weights a Learn ends with come back in its answer, and the server
keeps them, per model file, for this session (``SessionWeights``). Every
later Run and Learn of that model is sent them and puts them on the model
before it starts (``apply``), so the two behave as they do in PsyNeuLink.
The Learn and Run tabs say which weights are in use; *Reset to the code's
weights* drops them.

**Save trained weights…** writes them to the sidecar ``<model>.weights.yaml``
(the matrices go to ``<model>.weights.npz`` beside it when they hold more
than ``NPZ_THRESHOLD`` numbers in all), with what they came from: the
PsyNeuLink and PsyNeuView versions, the model's source hash, the epochs,
learning rate, date and final loss. Opening a model that has one asks
whether to use them; nothing is applied without that answer.

Weights are matched to the model by projection name and shape. A saved
projection the model no longer has, or whose shape changed, is skipped and
listed; it is never forced on.
"""

from __future__ import annotations

import csv
import hashlib
import io
import threading
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

WEIGHTS_SUFFIX = ".weights.yaml"
WEIGHTS_NPZ_SUFFIX = ".weights.npz"
FORMAT_VERSION = 1

# Above this many numbers across all matrices, the matrices go to the .npz
# beside the YAML, which keeps only the metadata and each matrix's shape.
# 10,000 numbers is a 100 x 100 matrix: about 200 KB of YAML text, still
# readable in the code editor's file picker; beyond it a binary file is
# smaller, faster and exact.
NPZ_THRESHOLD = 10_000


# ── In the worker: what the model's weights are, and putting them back ──────

def _is_autodiff(comp) -> bool:
    import psyneulink as pnl

    cls = getattr(pnl, "AutodiffComposition", None)
    return cls is not None and isinstance(comp, cls)


def learnable_projections(comp) -> list:
    """The projections whose weights a Learn changes, in a stable order.

    A pathway Composition: the projections its LearningMechanisms learn. An
    AutodiffComposition: every MappingProjection in it (and in compositions
    nested in it) that is learnable.
    """
    import psyneulink as pnl

    out: list = []
    if _is_autodiff(comp):
        stack = [comp]
        while stack:
            c = stack.pop(0)
            for p in getattr(c, "projections", []) or []:
                if isinstance(p, pnl.MappingProjection) and getattr(p, "learnable", False) and p not in out:
                    out.append(p)
            for n in getattr(c, "nodes", []) or []:
                if isinstance(n, pnl.Composition):
                    stack.append(n)
    else:
        from app.services.pathway_learning import _learned_projections

        out = list(_learned_projections(comp))
    # Two projections with one name can't be told apart in a file keyed by
    # name; neither is kept.
    names = [p.name for p in out]
    return [p for p in out if names.count(p.name) == 1]


def _pending_learning(proj, context) -> np.ndarray | None:
    """The change a pathway Learn's last trial made that the projection has
    not taken in yet.

    A LearningProjection modulates the matrix's ParameterPort additively, and
    the change computed on a Learn's last trial is added the next time the
    projection executes: the first trial of the next Run or Learn. PsyNeuLink
    applies it then, so the weights the model has learned are the matrix plus
    that change.
    """
    total = None
    try:
        port = proj.parameter_ports["matrix"]
    except Exception:
        return None
    for lp in getattr(port, "mod_afferents", []) or []:
        sender = getattr(lp, "sender", None)
        modulation = str(getattr(sender, "modulation", "") or "")
        if "additive" not in modulation.lower():
            continue
        try:
            value = lp.parameters.value.get(context)
        except Exception:
            continue
        if value is None:
            continue
        arr = np.asarray(value, dtype=float)
        total = arr if total is None else total + arr
    return total


def extract(comp, context=None) -> dict[str, np.ndarray]:
    """Each learnable projection's weights as the model now has them."""
    ctx = context if context is not None else comp.default_execution_id
    out: dict[str, np.ndarray] = {}
    for proj in learnable_projections(comp):
        try:
            matrix = np.array(proj.parameters.matrix.get(ctx), dtype=float)
        except Exception:
            continue
        if not _is_autodiff(comp):
            pending = _pending_learning(proj, ctx)
            if pending is not None and pending.shape == matrix.shape:
                matrix = matrix + pending
        out[proj.name] = matrix
    return out


def apply(comp, weights: dict, context=None) -> dict:
    """Put ``weights`` ({projection name: matrix}) on the model for this run.

    Only a projection with the same name and the same shape takes its
    weights; any other is skipped and listed with the reason, so nothing is
    forced onto a model that has changed. Returns ``{"applied": [names],
    "skipped": [{"projection", "reason"}]}``.
    """
    ctx = context if context is not None else comp.default_execution_id
    by_name = {p.name: p for p in learnable_projections(comp)}
    _ensure_context(comp, by_name.values(), ctx)
    applied, skipped = [], []
    for name, values in (weights or {}).items():
        proj = by_name.get(name)
        if proj is None:
            skipped.append({"projection": name, "reason": "the model has no learnable projection of this name"})
            continue
        new = np.asarray(values, dtype=float)
        try:
            current = np.asarray(proj.parameters.matrix.get(ctx), dtype=float)
        except Exception as e:  # noqa: BLE001
            skipped.append({"projection": name, "reason": f"its weights can't be read: {e}"})
            continue
        if new.shape != current.shape:
            skipped.append({
                "projection": name,
                "reason": f"shape {_shape(new.shape)} saved, the model's is {_shape(current.shape)}",
            })
            continue
        proj.parameters.matrix.set(new, ctx, override=True)
        applied.append(name)
    return {"applied": applied, "skipped": skipped}


def _ensure_context(comp, projections, ctx) -> None:
    """Give ``comp``'s execution context its values, as its first run would.

    A model built a moment ago has values only as defaults until it first
    executes; its run copies them into its context, ``override=False`` so
    values already there (ours) are kept. Doing that copy first lets the
    weights go into the context alone, never into the defaults a kept build
    starts every later run from.
    """
    for proj in projections:
        try:
            if proj.parameters.matrix._get(ctx) is not None:
                return
        except Exception:
            pass
        break
    else:
        return
    from psyneulink.core.globals.context import Context

    comp._initialize_from_context(Context(execution_id=ctx), override=False)


def shapes(comp) -> dict[str, list[int]]:
    """Each learnable projection's shape, for matching saved weights."""
    ctx = comp.default_execution_id
    out = {}
    for proj in learnable_projections(comp):
        try:
            out[proj.name] = list(np.shape(proj.parameters.matrix.get(ctx)))
        except Exception:
            continue
    return out


def match(weights: dict, model_shapes: dict) -> dict:
    """Which saved weights fit a model's projections, without the model.

    Same rule as ``apply``. Also lists the model's learnable projections the
    file has nothing for (they keep the code's weights).
    """
    keep, skipped = {}, []
    for name, values in weights.items():
        if name not in model_shapes:
            skipped.append({"projection": name, "reason": "the model has no learnable projection of this name"})
            continue
        got = list(np.shape(values))
        if got != list(model_shapes[name]):
            skipped.append({
                "projection": name,
                "reason": f"shape {_shape(got)} saved, the model's is {_shape(model_shapes[name])}",
            })
            continue
        keep[name] = values
    not_saved = [n for n in model_shapes if n not in weights]
    return {"weights": keep, "skipped": skipped, "notSaved": not_saved}


def _shape(s) -> str:
    return " x ".join(str(int(n)) for n in s) or "scalar"


def to_lists(weights: dict) -> dict:
    return {k: np.asarray(v, dtype=float).tolist() for k, v in weights.items()}


# ── In the server: this session's weights, per model ──────────────────────

def source_hash(file_path: str | Path) -> str | None:
    try:
        return hashlib.sha256(Path(file_path).read_bytes()).hexdigest()
    except OSError:
        return None


def _key(file_path: str | Path) -> str:
    """The model a path names: a Run of unsaved edits executes the model's
    preview file, whose weights are the model's own."""
    from app.services.preview import owner_of

    owner = owner_of(file_path)
    if owner:
        return owner
    try:
        return str(Path(file_path).resolve())
    except OSError:
        return str(file_path)


def _without_before(rec: dict | None) -> dict | None:
    """A record to go back to, without its own "before": one step back only,
    so a long run of trainings doesn't keep every set of weights."""
    if not rec:
        return None
    return {k: v for k, v in rec.items() if k not in ("before", "stopped")}


class SessionWeights:
    """The learned weights each model is using in this session.

    Kept in the server, not the model runner, so they survive everything
    short of quitting the app: a page reload, reopening the model, folding,
    switching to another model and back, and the model runner restarting.
    Lost when the app quits, unless saved. Also remembers, per model, that
    the "saved weights" question was answered, so it is asked once a session.
    """

    def __init__(self):
        self._lock = threading.Lock()
        self._weights: dict[str, dict] = {}
        self._answered: set[str] = set()

    def get(self, file_path) -> dict | None:
        with self._lock:
            rec = self._weights.get(_key(file_path))
            return dict(rec) if rec else None

    def in_use(self, exec_path) -> dict | None:
        """The record a Run or Learn of ``exec_path`` uses: only while the
        code is the code they were trained on (or the user chose to keep them
        after an edit). Editing the code rebuilds the model from it, as
        re-running a PsyNeuLink script does, so it starts from the code's
        weights again; the tabs say so and offer to keep the learned ones."""
        rec = self.get(exec_path)
        if not rec:
            return None
        now = source_hash(exec_path)
        if rec.get("sourceHash") and now and rec["sourceHash"] != now:
            return None
        return rec

    def weights_for_run(self, exec_path) -> dict | None:
        rec = self.in_use(exec_path)
        return rec["weights"] if rec else None

    def keep_after_edit(self, exec_path) -> dict | None:
        """Keep using the learned weights with the code as it is now. They
        are matched by projection name and shape at every Run and Learn;
        any that no longer fit are skipped and reported."""
        with self._lock:
            rec = self._weights.get(_key(exec_path))
            if rec:
                rec["sourceHash"] = source_hash(exec_path)
                rec["keptAfterEdit"] = True
            return dict(rec) if rec else None

    def record_learn(self, file_path, result: dict, *, started_from: dict | None) -> dict | None:
        """Keep a finished Learn's weights. Returns the new record."""
        weights = result.get("trainedWeights")
        if not weights:
            return None
        if not all(np.all(np.isfinite(np.asarray(v, dtype=float))) for v in weights.values()):
            # A training that diverged: its weights are not kept, and the
            # weights in use stay what they were.
            return None
        prior = started_from or {}
        epochs = int(result.get("epochs") or 0)
        rec = {
            "weights": weights,
            "origin": "learned",
            "epochs": int(prior.get("epochs") or 0) + epochs,
            "learnCount": int(prior.get("learnCount") or 0) + 1,
            "learningRate": result.get("learningRate"),
            "finalLoss": result.get("finalLoss"),
            "metric": (result.get("metric") or {}).get("label") if isinstance(result.get("metric"), dict) else None,
            "compositionName": result.get("compositionName"),
            "sourceHash": source_hash(file_path),
            "trainedAt": datetime.now(timezone.utc).isoformat(),
            "savedFrom": prior.get("savedFrom"),
            # #882: a stopped training keeps what it learned; "Go back to the
            # weights before this learning" puts these back (None: the code's).
            "before": _without_before(started_from),
            "stopped": bool(result.get("stopped")),
        }
        with self._lock:
            self._weights[_key(file_path)] = rec
            self._answered.add(_key(file_path))
        return rec

    def go_back(self, file_path) -> bool:
        """Put back the weights the last learning started from (#882): the
        earlier learned or saved ones, or the code's. Once: the learning
        before that isn't remembered. Returns whether there was one."""
        with self._lock:
            rec = self._weights.get(_key(file_path))
            if not rec or "before" not in rec:
                return False
            before = rec["before"]
            if before:
                self._weights[_key(file_path)] = dict(before)
            else:
                self._weights.pop(_key(file_path), None)
            return True

    def use_saved(self, file_path, saved: dict, weights: dict) -> dict:
        meta = saved.get("metadata") or {}
        rec = {
            "weights": weights,
            "origin": "saved",
            # Chosen for the code as it is now: they apply to it, matched by
            # projection name and shape; the code they were trained on is
            # remembered for the file's own record.
            "trainedOnSourceHash": meta.get("sourceHash"),
            "epochs": int(meta.get("epochs") or 0),
            "learnCount": 0,
            "learningRate": meta.get("learningRate"),
            "finalLoss": meta.get("finalLoss"),
            "metric": meta.get("metric"),
            "compositionName": meta.get("compositionName"),
            "sourceHash": source_hash(file_path),
            "trainedAt": meta.get("savedAt"),
            "savedFrom": saved.get("file"),
        }
        with self._lock:
            self._weights[_key(file_path)] = rec
            self._answered.add(_key(file_path))
        return rec

    def reset(self, file_path) -> bool:
        with self._lock:
            self._answered.add(_key(file_path))
            return self._weights.pop(_key(file_path), None) is not None

    def forget(self, file_path) -> None:
        """A model put back to its original (Reset to Demo, a reference
        model restored): it starts again from its code's weights, and saved
        weights are asked about again."""
        with self._lock:
            self._weights.pop(_key(file_path), None)
            self._answered.discard(_key(file_path))

    def forget_under(self, folder) -> None:
        """Every model in ``folder``: a walkthrough's folder, emptied for a
        fresh start."""
        prefix = _key(folder).rstrip("/") + "/"
        with self._lock:
            for k in [k for k in self._weights if k.startswith(prefix)]:
                del self._weights[k]
            self._answered = {k for k in self._answered if not k.startswith(prefix)}

    def answered(self, file_path) -> bool:
        with self._lock:
            return _key(file_path) in self._answered

    def mark_answered(self, file_path) -> None:
        with self._lock:
            self._answered.add(_key(file_path))

    def clear(self) -> None:
        with self._lock:
            self._weights.clear()
            self._answered.clear()


session_weights = SessionWeights()


def status(file_path: str) -> dict:
    """What the Learn and Run tabs show: which weights the next Run or Learn
    of ``file_path`` uses, and any saved weights not yet answered for.

    ``file_path`` is the file that will run: the model, or the preview of
    its unsaved edits, which stands for the model."""
    model = _key(file_path)
    rec = session_weights.get(model)
    saved = read_saved_metadata(model)
    out: dict = {"inUse": "code"}
    if rec and session_weights.in_use(file_path):
        out = {
            "inUse": rec["origin"],  # "learned" or "saved"
            "epochs": rec["epochs"],
            "learningRate": rec.get("learningRate"),
            "finalLoss": rec.get("finalLoss"),
            "metric": rec.get("metric"),
            "trainedAt": rec.get("trainedAt"),
            "projections": sorted(rec["weights"]),
            # #882: the last learning was stopped, and can be undone.
            "canGoBack": "before" in rec,
            "lastStopped": bool(rec.get("stopped")),
            # Kept by choice after an edit, or saved weights from other code.
            "codeChanged": bool(rec.get("keptAfterEdit")) or bool(
                rec.get("trainedOnSourceHash") and rec["trainedOnSourceHash"] != rec.get("sourceHash")),
        }
    elif rec:
        # Learned, but the code has changed since: the model runs with the
        # code's weights, and the tabs say what was set aside.
        out["setAside"] = {"epochs": rec["epochs"], "origin": rec["origin"]}
    out["saved"] = saved
    out["offerSaved"] = bool(saved) and not rec and not session_weights.answered(model)
    return out


# ── The sidecar ─────────────────────────────────────────────────────────

def weights_path(file_path: str) -> Path:
    from app.services.sidecar_index import variant_filename
    from app.services.sidecar_placement import resolve_path

    stem = Path(file_path).stem
    return resolve_path(file_path, variant_filename(stem, WEIGHTS_SUFFIX))


def npz_path(file_path: str) -> Path:
    # Always beside the YAML that names it.
    yml = weights_path(file_path)
    return yml.with_name(yml.name[: -len(WEIGHTS_SUFFIX)] + WEIGHTS_NPZ_SUFFIX)


def _versions() -> dict:
    try:
        from importlib.metadata import version

        pnl = version("psyneulink")
    except Exception:
        pnl = None
    try:
        from app import __version__ as pnv
    except Exception:
        pnv = None
    return {"psyneulink": pnl, "psyneuview": pnv}


def save(file_path: str, rec: dict) -> dict:
    """Write ``rec`` (a session record) to the model's weights sidecar."""
    import yaml

    from app.services.sidecar_placement import ensure_parent

    weights = rec["weights"]
    total = sum(int(np.asarray(v).size) for v in weights.values())
    use_npz = total > NPZ_THRESHOLD
    yml = ensure_parent(weights_path(file_path))
    npz = npz_path(file_path)
    meta = {
        "format": "PsyNeuView trained weights",
        "formatVersion": FORMAT_VERSION,
        "model": Path(file_path).name,
        "compositionName": rec.get("compositionName"),
        "sourceHash": rec.get("sourceHash"),
        "codeChangedSinceTraining": bool(
            rec.get("sourceHash") and source_hash(file_path) and rec["sourceHash"] != source_hash(file_path)
        ),
        "versions": _versions(),
        "epochs": rec.get("epochs"),
        "learningRate": rec.get("learningRate"),
        "finalLoss": rec.get("finalLoss"),
        "metric": rec.get("metric"),
        "trainedAt": rec.get("trainedAt"),
        "savedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    doc: dict = {"metadata": meta}
    if use_npz:
        arrays = {f"w{i}": np.asarray(v, dtype=float) for i, v in enumerate(weights.values())}
        buf = io.BytesIO()
        np.savez_compressed(buf, **arrays)
        npz.write_bytes(buf.getvalue())
        doc["matricesFile"] = npz.name
        doc["projections"] = {
            name: {"shape": list(np.shape(v)), "key": f"w{i}"} for i, (name, v) in enumerate(weights.items())
        }
    else:
        doc["projections"] = {
            name: {"shape": list(np.shape(v)), "matrix": np.asarray(v, dtype=float).tolist()}
            for name, v in weights.items()
        }
        # A smaller save replaces an earlier large one: no orphan .npz left
        # to be read by mistake (it is ours, written by the save before).
        if npz.exists():
            npz.unlink()
    yml.write_text(yaml.safe_dump(doc, sort_keys=False, default_flow_style=None, width=120))
    files = [str(yml)] + ([str(npz)] if use_npz else [])
    return {"files": files, "metadata": meta, "npz": use_npz}


def _load_doc(file_path: str) -> tuple[dict | None, Path]:
    import yaml

    yml = weights_path(file_path)
    if not yml.is_file():
        return None, yml
    try:
        doc = yaml.safe_load(yml.read_text())
    except Exception:
        return None, yml
    if not isinstance(doc, dict) or not isinstance(doc.get("projections"), dict):
        return None, yml
    return doc, yml


def read_saved_metadata(file_path: str) -> dict | None:
    doc, yml = _load_doc(file_path)
    if doc is None:
        return None
    meta = dict(doc.get("metadata") or {})
    now = source_hash(file_path)
    meta["codeChangedSinceSave"] = bool(meta.get("sourceHash") and now and meta["sourceHash"] != now)
    meta["file"] = yml.name
    meta["projections"] = sorted(doc["projections"])
    return meta


def read_saved(file_path: str) -> dict | None:
    """The saved weights and their metadata, or None when there are none
    (or the file can't be read)."""
    doc, yml = _load_doc(file_path)
    if doc is None:
        return None
    weights: dict = {}
    arrays = None
    if doc.get("matricesFile"):
        npz = yml.with_name(Path(str(doc["matricesFile"])).name)  # never another folder
        try:
            with np.load(npz, allow_pickle=False) as z:
                arrays = {k: z[k] for k in z.files}
        except Exception:
            return None
    for name, entry in doc["projections"].items():
        if not isinstance(entry, dict):
            continue
        if arrays is not None and entry.get("key") in arrays:
            weights[str(name)] = arrays[entry["key"]].tolist()
        elif "matrix" in entry:
            weights[str(name)] = entry["matrix"]
    return {"metadata": doc.get("metadata") or {}, "weights": weights, "file": yml.name}


# ── Export ──────────────────────────────────────────────────────────────

def export_csv(weights: dict) -> str:
    """One block per projection: its name and shape, then its rows."""
    buf = io.StringIO()
    w = csv.writer(buf)
    for name, values in weights.items():
        arr = np.atleast_2d(np.asarray(values, dtype=float))
        w.writerow(["projection", name, "shape", *arr.shape])
        for row in arr:
            w.writerow([repr(float(x)) for x in row])
        w.writerow([])
    return buf.getvalue()


def export_yaml(file_path: str, rec: dict) -> str:
    import yaml

    return yaml.safe_dump({
        "model": Path(file_path).name,
        "epochs": rec.get("epochs"),
        "learningRate": rec.get("learningRate"),
        "finalLoss": rec.get("finalLoss"),
        "projections": {k: np.asarray(v, dtype=float).tolist() for k, v in rec["weights"].items()},
    }, sort_keys=False, default_flow_style=None, width=120)
