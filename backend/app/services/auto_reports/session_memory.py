"""Memory over a session (#796, #773): the server's and the model runner's.

A model runner that keeps every model it opened grows by a gigabyte in an
afternoon, and nobody sees it until the computer is slow. So the memory of both
processes is noted when PsyNeuView starts, each time a model opens, and once a
minute when it has changed, with how many models were opened. Which models
isn't noted.

It stays in this process's memory, for this session, and takes well under a
millisecond each time. A new model runner (a restart) gets the next number, so a
fall in memory can be told from a fresh start.
"""

from __future__ import annotations

import logging
import os
import threading

from app.services.startup_phases import seconds_since_process_start

logger = logging.getLogger(__name__)

EVERY_SECONDS = 60
#: A change smaller than this isn't worth a point, unless a model was opened.
CHANGED_MB = 20
#: Past this, every other point in between is dropped: the first and the last stay.
KEEP = 120

_lock = threading.Lock()
_points: list[dict] = []
_opened = 0
_runner_pid: int | None = None
_runner_number = 0
_stop: threading.Event | None = None


def _runner() -> int | None:
    """The model runner's process now. Never starts one."""
    from app.services import sandbox

    proc = getattr(sandbox._warm_worker, "_proc", None)
    return proc.pid if proc is not None and proc.poll() is None else None


def _use(pid: int) -> tuple[int, float] | None:
    """A process's memory in MB and processor time in seconds."""
    try:
        import psutil

        p = psutil.Process(pid)
        times = p.cpu_times()
        return round(p.memory_info().rss / 1024**2), round(times.user + times.system, 1)
    except Exception:  # noqa: BLE001 - ended meanwhile, or psutil can't say
        return None


def note(*, model_opened: bool = False) -> None:
    """Measure now, and keep it if a model was opened or the memory changed.
    Never raises: measuring must not break what it measures."""
    global _opened, _runner_pid, _runner_number
    try:
        with _lock:
            if model_opened:
                _opened += 1
            pid = _runner()
            if pid is not None and pid != _runner_pid:
                _runner_pid, _runner_number = pid, _runner_number + 1
            server = _use(os.getpid())
            runner = _use(pid) if pid is not None else None
            point = {"minute": int(seconds_since_process_start() // 60), "models_opened": _opened}
            if server:
                point |= {"server_mb": server[0], "server_processor_seconds": server[1]}
            if runner:
                point |= {"runner_mb": runner[0], "runner_processor_seconds": runner[1], "runner_number": _runner_number}
            if model_opened or not _points or _changed(_points[-1], point):
                _points.append(point)
                if len(_points) > KEEP:
                    _points[1:-1] = _points[2:-1:2]
    except Exception:  # noqa: BLE001
        logger.warning("Couldn't note the memory used", exc_info=True)


def _changed(before: dict, now: dict) -> bool:
    if before.get("runner_number") != now.get("runner_number"):
        return True
    return any(abs(now.get(k, 0) - before.get(k, 0)) >= CHANGED_MB for k in ("server_mb", "runner_mb"))


def points() -> list[dict]:
    with _lock:
        return [dict(p) for p in _points]


def start() -> None:
    """The first point, then one a minute when something changed."""
    global _stop
    if _stop is not None:
        return
    stop = _stop = threading.Event()
    note()

    def watch() -> None:
        while not stop.wait(EVERY_SECONDS):
            note()

    threading.Thread(target=watch, name="session-memory", daemon=True).start()


def stop() -> None:
    global _stop
    if _stop is not None:
        _stop.set()
        _stop = None


def clear() -> None:
    """Forget everything (tests)."""
    global _opened, _runner_pid, _runner_number
    with _lock:
        _points.clear()
        _opened, _runner_pid, _runner_number = 0, None, 0
