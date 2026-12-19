"""In-memory job layer for long-running model executions (#535, L2).

Each job runs in its own dedicated one-shot worker subprocess, so a long
training never blocks the interactive warm worker that serves normal
runs/introspection. The worker emits progress lines (PROGRESS_MARKER +
JSON) on stdout before the usual RESULT_MARKER payload; the job thread
parses them into the job's progress log and fans them out to SSE
subscribers. Polling (GET snapshot) and SSE consume the same state.

Built against learn (kind="learn"); designed so fit jobs (F2, #539) can
reuse the lifecycle unchanged.
"""

import hashlib
import json
import logging
import queue
import subprocess
import sys
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

import os

from app.services import bounded_run, os_sandbox, recent_errors, run_limits, worker_crashes
from app.services.assistant import review as assistant_review
from app.services.json_safe import json_safe, non_finite_kind, safe_learn_result
from app.services.sandbox import WORKER_PATH, RESULT_MARKER

logger = logging.getLogger(__name__)

PROGRESS_MARKER = "###PSYNEUVIEW_PROGRESS###"

# A training's time limit (#882): Settings ▸ General ▸ Running models, "Stop
# learning after", ten minutes by default. Near it the page asks whether to
# keep going; each Keep going adds time (``extend``). At it the training is
# asked to stop, as Stop learning does, and keeps the weights of the epochs
# that finished. PSYNEUVIEW_LEARN_SECONDS overrides the setting (for tests).
LEARN_ENV = "PSYNEUVIEW_LEARN_SECONDS"


def learn_seconds() -> int:
    """The time limit for a training, in seconds, as configured now."""
    from app.services import app_settings

    raw = os.environ.get(LEARN_ENV, "").strip()
    if raw:
        try:
            return max(1, min(int(raw), app_settings.LEARN_LIMIT_MAX_SECONDS))
        except ValueError:
            logger.warning(f"{LEARN_ENV}={raw!r} isn't a whole number; using the setting")
    return app_settings.get_learn_time_limit()

# Finished jobs kept for inspection before pruning.
_MAX_FINISHED_JOBS = 20

TERMINAL_STATUSES = ("done", "error", "canceled")
# Events that leave a job's stream open; any other event ends it. "training"
# says the training itself has begun (#882).
ONGOING_EVENTS = ("progress", "training")


class Job:
    def __init__(self, kind: str, config: dict, provenance: dict, on_done=None):
        self.id = uuid.uuid4().hex[:12]
        # Called with a successful job's result before anyone sees it, and may
        # change it (#672: a Learn's weights are kept, not sent).
        self._on_done = on_done
        self.kind = kind
        self.config = config
        self.provenance = provenance
        self.status = "queued"
        self.progress: list[dict] = []
        self.result: dict | None = None
        self.error: str | None = None
        self.created_at = time.time()
        self.finished_at: float | None = None
        # Where a training diverged, e.g. {"epoch": 4, "value": "inf"} (#683).
        self.diverged: dict | None = None
        self._proc: subprocess.Popen | None = None
        self._cancel_requested = False
        # #882: why it was asked to stop ("stopped": Stop learning; "time":
        # its limit), its limit in seconds (Keep going adds to it) and when
        # the clock started.
        self.stop_reason: str | None = None
        self.limit = learn_seconds()
        self.started_at: float | None = None
        # When the training itself began, after PsyNeuLink loaded and the
        # model was built: the limit counts from here, so it measures the
        # training only. None until the worker says so.
        self.training_started_at: float | None = None
        self._lock = threading.Lock()
        self._subscribers: list[queue.Queue] = []

    def snapshot(self) -> dict:
        with self._lock:
            return {
                "id": self.id,
                "kind": self.kind,
                "status": self.status,
                "config": self.config,
                "provenance": self.provenance,
                "progress": list(self.progress),
                "result": self.result,
                "error": self.error,
                "createdAt": self.created_at,
                "finishedAt": self.finished_at,
                "diverged": self.diverged,
                "limit": self.limit,
                "startedAt": self.started_at,
                "trainingStartedAt": self.training_started_at,
            }

    def add_progress(self, ev: dict):
        # A loss of NaN or ±Inf can't go out as JSON (#683): it is sent as
        # null, with "nonFinite" saying which it was, and the first one marks
        # the epoch where the training diverged.
        kind = ev.get("nonFinite") or non_finite_kind(ev.get("loss"))
        ev, _ = json_safe(ev)
        if kind:
            ev["nonFinite"] = kind
        event = {"type": "progress", **ev}
        with self._lock:
            if kind and self.diverged is None and isinstance(ev.get("epoch"), int):
                self.diverged = {"epoch": ev["epoch"], "value": kind}
            self.progress.append(ev)
            subs = list(self._subscribers)
        for q in subs:
            q.put(event)

    def training_started(self) -> None:
        """The worker has loaded the model and begun training (#882): the
        time limit counts from now. Sent to the page as a "training" event."""
        with self._lock:
            self.training_started_at = time.time()
            subs = list(self._subscribers)
        for q in subs:
            q.put({"type": "training"})

    def finish(self, status: str, result: dict | None = None, error: str | None = None):
        terminal = {"type": status}
        if error:
            terminal["error"] = error
        if status == "error" and result and result.get("errorId"):
            terminal["errorId"] = result["errorId"]  # its full traceback (#633)
        with self._lock:
            if self.status in TERMINAL_STATUSES:
                return
        if status == "done" and isinstance(result, dict) and "error" not in result and self._on_done is not None:
            try:
                self._on_done(result)
            except Exception:  # noqa: BLE001 — keeping weights must never fail the job
                logger.exception("job %s: on_done failed", self.id)
        with self._lock:
            if self.status in TERMINAL_STATUSES:
                return
            self.status = status
            self.result = result
            self.error = error
            self.finished_at = time.time()
            subs = list(self._subscribers)
            self._subscribers = []
        for q in subs:
            q.put(terminal)

    def subscribe(self) -> tuple[queue.Queue | None, list[dict]]:
        """Returns (live_queue, replay_events).

        Replay always carries the progress so far; if the job is already
        finished it ends with the terminal event and live_queue is None.
        """
        with self._lock:
            replay = [{"type": "progress", **p} for p in self.progress]
            if self.status in TERMINAL_STATUSES:
                terminal = {"type": self.status}
                if self.error:
                    terminal["error"] = self.error
                if self.status == "error" and self.result and self.result.get("errorId"):
                    terminal["errorId"] = self.result["errorId"]
                replay.append(terminal)
                return None, replay
            if self.training_started_at is not None:
                # #882: a page that subscribes mid-training still learns when
                # the training began (a finished job has no use for it).
                replay.insert(0, {"type": "training"})
            q: queue.Queue = queue.Queue()
            self._subscribers.append(q)
            return q, replay

    def unsubscribe(self, q: queue.Queue):
        with self._lock:
            if q in self._subscribers:
                self._subscribers.remove(q)


class JobManager:
    def __init__(self):
        self._jobs: dict[str, Job] = {}
        self._lock = threading.Lock()

    def get(self, job_id: str) -> Job | None:
        return self._jobs.get(job_id)

    def active_job(self) -> Job | None:
        return next(
            (j for j in self._jobs.values() if j.status not in TERMINAL_STATUSES),
            None,
        )

    def submit(self, kind: str, task: str, task_params: dict,
               config: dict, provenance: dict, on_done=None) -> tuple[Job | None, Job | None]:
        """Returns (job, None) on success or (None, active_job) when busy.

        One job at a time (v1): matches the single sandbox-worker model
        and keeps resource use predictable.
        """
        with self._lock:
            active = self.active_job()
            if active is not None:
                return None, active
            self._prune_finished()
            job = Job(kind, config, provenance, on_done=on_done)
            self._jobs[job.id] = job
        thread = threading.Thread(
            target=self._run, args=(job, task, task_params), daemon=True
        )
        thread.start()
        return job, None

    def cancel(self, job_id: str, reason: str = "stopped") -> Job | None:
        """Stop a job (#882): ask its training to stop, so it answers with the
        weights of the epochs that finished, and end it if it hasn't within
        ``learn_stop.GRACE_SECONDS``. A job not yet started just ends."""
        job = self._jobs.get(job_id)
        if job is None:
            return None
        if job.status in TERMINAL_STATUSES:
            return job
        if job.stop_reason is None:
            job.stop_reason = reason
        job._cancel_requested = True
        proc = job._proc
        if proc is not None and proc.poll() is None:
            _ask_to_stop(proc)
        # Not started yet: the run thread honors the flag.
        return job

    def extend(self, job_id: str, seconds: int) -> Job | None:
        """Keep going (#882): more time for a training before its limit."""
        job = self._jobs.get(job_id)
        if job is None:
            return None
        if job.status not in TERMINAL_STATUSES:
            job.limit = int(job.limit + max(0, seconds))
        return job

    def _prune_finished(self):
        finished = sorted(
            (j for j in self._jobs.values() if j.status in TERMINAL_STATUSES),
            key=lambda j: j.finished_at or 0,
        )
        for j in finished[:-_MAX_FINISHED_JOBS] if len(finished) > _MAX_FINISHED_JOBS else []:
            del self._jobs[j.id]

    def _run(self, job: Job, task: str, task_params: dict):
        # The sandbox decision follows the job's model (#200).
        with os_sandbox.for_model(task_params.get("file_path")):
            return self._run_for_model(job, task, task_params)

    def _run_for_model(self, job: Job, task: str, task_params: dict):
        if job._cancel_requested:
            job.finish("canceled")
            return

        # The import guard's state travels with every task (#179), as it does
        # for the warm worker; the worker checks the model's path itself too.
        # Under the operating-system sandbox (#311) the job's worker applies
        # the policy before anything else; the task names it, so a worker
        # without it refuses the job.
        refused = os_sandbox.refusal()
        if refused:
            job.finish("error", error=refused)
            return
        if os_sandbox.active():
            os_sandbox.sweep_survivors()
        policy = os_sandbox.policy(model_path=task_params.get("file_path")) if os_sandbox.active() else None
        extras = {"os_sandbox_key": policy["key"]} if policy else {}
        payload = json.dumps({"task": task, "params": task_params, **assistant_review.worker_payload_extras(), **extras,
                              **run_limits.payload(True)})
        try:
            proc = subprocess.Popen(
                [sys.executable, WORKER_PATH],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                bufsize=1,
                cwd=str(Path(task_params.get("file_path", ".")).parent),
                env=os_sandbox.launch_env(policy),
                # Its own session: nothing a model starts can join one of the
                # user's process groups (#311, U1).
                start_new_session=True,
            )
        except Exception as e:
            if policy:
                os_sandbox.discard_scratch(policy["scratch"])
            job.finish("error", error=f"Failed to start job worker: {e}")
            return
        try:
            self._watch(job, proc, payload, policy)
        finally:
            if policy:
                os_sandbox.discard_scratch(policy["scratch"])
                os_sandbox.sweep_survivors()

    def _watch(self, job: Job, proc: subprocess.Popen, payload: str, policy: dict | None = None) -> None:
        job._proc = proc
        # A cancel that came while the worker was being started (building the
        # sandbox policy takes a moment, #311) found no process to end.
        if job._cancel_requested:
            proc.kill()
            proc.wait()
            job.finish("canceled")
            return
        job.status = "running"
        job.started_at = time.time()
        # #882: the time limit, which Keep going moves while it runs.
        watchdog = _LimitWatch(job, proc)
        watchdog.start()
        # The run's memory, processor-time and process limits (#179, B3).
        limit_watch = run_limits.Watch(lambda: proc.pid, lambda pid: proc.kill())

        try:
            proc.stdin.write(payload)
            proc.stdin.close()

            result_str = None
            lines = _lines_until_exit(proc)
            for line in lines:
                stripped = line.rstrip("\n")
                if stripped.startswith(PROGRESS_MARKER):
                    try:
                        ev = json.loads(stripped[len(PROGRESS_MARKER):])
                    except json.JSONDecodeError:
                        continue
                    if ev.get("trainingStarted"):
                        job.training_started()
                        continue
                    job.add_progress(ev)
                elif stripped.strip() == RESULT_MARKER:
                    # The rest from the same reader (it may hold the answer
                    # already), capped (#311, U4).
                    rest, size = [], 0
                    for more in lines:
                        size += len(more)
                        if size > bounded_run.OUTPUT_CAP:
                            break
                        rest.append(more)
                    result_str = "".join(rest)
                    break

            returncode = proc.wait()
        except Exception as e:
            proc.kill()
            job.finish("error", error=f"Job worker I/O failed: {e}")
            return
        finally:
            watchdog.cancel()
            limit_reason = limit_watch.stop()

        if job._cancel_requested and not _stopped_answer(result_str):
            # Ended before it could answer, or before any epoch finished.
            job.finish("canceled")
            return
        limit_reason = limit_watch.reason or limit_reason or run_limits.exit_reason(returncode)
        if limit_reason:
            job.finish("error", error=run_limits.message(limit_reason))
            return
        # A worker that crashed is said in plain words and recorded (#684).
        crash = worker_crashes.record(returncode, task=job.kind, worker="Learn worker",
                                      model=job.config.get("file_path"), pid=proc.pid)
        if crash is not None:
            job.finish("error", error=crash["message"])
            return
        if returncode != 0 or result_str is None:
            stderr = _available(proc.stderr)
            tail = "\n".join(
                l for l in stderr.strip().splitlines() if "Warning" not in l
            )[-2000:]
            job.finish("error", error=f"Job worker exited with code {returncode}:\n{tail}")
            return

        try:
            result = os_sandbox.check_applied(json.loads(result_str), policy)
        except json.JSONDecodeError as e:
            job.finish("error", error=f"Failed to parse job result: {e}")
            return

        if isinstance(result, dict) and result.get("unreviewed_import"):
            # The worker's own check refused the model (#187): the job ends in
            # an error that names the file to review, as the route's 409 does.
            reason = (assistant_review.REASON_UNREADABLE if result.get("unreviewed_state")
                      else assistant_review.REASON)
            job.finish("error", result={"unreviewed_import": result["unreviewed_import"], "reason": reason},
                       error=result.get("error"))
        elif isinstance(result, dict) and "error" in result:
            # The full traceback is kept, and the page can ask for it by id (#633).
            recent_errors.note_result(result, job.kind, job.config)
            job.finish("error", result={"errorId": result["errorId"]} if result.get("errorId") else None,
                       error=run_limits.explain(result)["error"])
        elif isinstance(result, dict) and result.get("stopped"):
            # #882: stopped by Stop learning or its time limit; the weights of
            # the epochs that finished are kept, as a stopped run keeps its
            # finished trials. With no epoch finished, nothing is kept.
            result["stopped"]["reason"] = job.stop_reason or "stopped"
            result["stopped"]["limit"] = job.limit
            if not result["stopped"].get("epochsFinished"):
                job.finish("canceled")
                return
            job.finish("done", result=safe_learn_result(result, job.diverged))
        else:
            # The request's mode is what was asked for; record what actually
            # trained too, since a plain Composition resolves to Python (#997).
            if isinstance(result, dict) and result.get("executionMode"):
                job.provenance["effectiveExecutionMode"] = result["executionMode"]
            # JSON-safe, and a diverged training marked without its weights (#683).
            job.finish("done", result=safe_learn_result(result, job.diverged))


def _stopped_answer(result_str: str | None) -> bool:
    """Whether a stopped training answered with what it learned (#882)."""
    return bool(result_str) and '"stopped"' in result_str


def _ask_to_stop(proc: subprocess.Popen) -> None:
    """Ask a training to stop (#882) and end it if it doesn't answer in time."""
    from app.services import learn_stop

    try:
        proc.send_signal(learn_stop.STOP_SIGNAL)
    except (OSError, ValueError):
        pass

    def _end():
        if proc.poll() is None:
            logger.info("A stopped training didn't answer in %ss; ending it", learn_stop.GRACE_SECONDS)
            proc.kill()

    timer = threading.Timer(learn_stop.GRACE_SECONDS, _end)
    timer.daemon = True
    timer.start()


class _LimitWatch:
    """Stops a training at its time limit (#882), which Keep going moves."""

    def __init__(self, job: "Job", proc: subprocess.Popen):
        self.job, self.proc = job, proc
        self._done = threading.Event()

    def start(self) -> None:
        threading.Thread(target=self._watch, daemon=True, name="learn-limit").start()

    def cancel(self) -> None:
        self._done.set()

    def _watch(self) -> None:
        while not self._done.wait(0.25):
            if self.proc.poll() is not None:
                return
            # From the training's start, not the worker's: loading PsyNeuLink
            # and building the model don't count. A worker that never gets
            # as far as training is held to the limit from its own start.
            started = self.job.training_started_at or self.job.started_at or time.time()
            if time.time() >= started + self.job.limit:
                logger.info("Training reached its %ss limit; stopping it", self.job.limit)
                job_manager.cancel(self.job.id, reason="time")
                return


def _available(stream) -> str:
    """What a stream has now, up to the cap, without waiting for a process a
    model left holding it (#311, U4)."""
    if stream is None:
        return ""
    fd, out = stream.fileno(), bytearray()
    os.set_blocking(fd, False)
    while len(out) < bounded_run.OUTPUT_CAP:
        try:
            data = os.read(fd, 65536)
        except (BlockingIOError, OSError):
            break
        if not data:
            break
        out += data
    return out[:bounded_run.OUTPUT_CAP].decode("utf-8", "replace")


def _lines_until_exit(proc: subprocess.Popen, limit: int | None = None):
    """The worker's output lines, as they come, until the worker has exited
    and a moment after; never waiting for a process it left holding the
    pipe, and never keeping more than ``limit`` characters (#311, U4)."""
    import selectors
    import time as _time

    fd = proc.stdout.fileno()
    os.set_blocking(fd, False)
    sel = selectors.DefaultSelector()
    sel.register(fd, selectors.EVENT_READ)
    pending, total, stop_at = b"", 0, None
    try:
        while True:
            if stop_at is None and proc.poll() is not None:
                stop_at = _time.monotonic() + bounded_run.GRACE
            if stop_at is not None and _time.monotonic() > stop_at:
                break
            if not sel.select(timeout=0.05):
                continue
            try:
                data = os.read(fd, 65536)
            except BlockingIOError:
                continue
            if not data:
                break
            pending += data
            while b"\n" in pending:
                line, pending = pending.split(b"\n", 1)
                total += len(line) + 1
                if limit is not None and total > limit:
                    return
                yield line.decode("utf-8", "replace") + "\n"
            if len(pending) > bounded_run.OUTPUT_CAP:
                pending = b""
    finally:
        sel.close()
    if pending and (limit is None or total + len(pending) <= limit):
        yield pending.decode("utf-8", "replace")


def build_provenance(file_path: str, config: dict) -> dict:
    """Embed everything needed to make this job's record comparable later
    (#466-style diffing, run-sets): full config, model identity+hash,
    and the PsyNeuLink version that executed it."""
    try:
        sha = hashlib.sha256(Path(file_path).read_bytes()).hexdigest()
    except OSError:
        sha = None
    try:
        from importlib.metadata import version
        pnl_version = version("psyneulink")
    except Exception:
        pnl_version = None
    return {
        "submittedAt": datetime.now(timezone.utc).isoformat(),
        "config": config,
        "model": {"path": file_path, "sha256": sha},
        "psyneulinkVersion": pnl_version,
    }


job_manager = JobManager()
