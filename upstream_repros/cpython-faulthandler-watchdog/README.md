# CPython 3.12 and 3.13: faulthandler's watchdog thread crashes in `dump_frame`

PsyNeuView #684. **Never run `repro_minimal.py` on your Mac**: it crashes
Python, and macOS then writes a crash report and shows "Python quit
unexpectedly". Run `./run_in_container.sh` (podman or docker) instead.

## The bug

`faulthandler.dump_traceback_later()` (and pytest's `faulthandler_timeout`,
which uses it) dumps every thread's stack from a separate watchdog thread. That
thread does not hold the GIL and does not pause the other threads: it follows
their frame lists while they run. When the running thread keeps calling Python
from C (`map`, `sorted(key=...)`, numpy calling back into Python,
`copy.deepcopy`, PsyNeuLink's parameter machinery), each such call pushes a
short-lived entry frame on the C stack. Once the C call returns that memory is
reused at once, and the watchdog can follow a pointer into it and read
garbage, crashing in `dump_frame` (`EXC_BAD_ACCESS`, `SIGSEGV`).

`repro_minimal.py` uses only the standard library. Results in Linux containers
(aarch64), three runs at each of two stack depths, 20 s limit each:

| Python build | watchdog dump (`repro_minimal.py`) | dump holding the GIL (`control_gil_dump.py`) |
|---|---|---|
| python.org 3.13.7, macOS: the Stroop run, not this script (the crash report in #684) | crashed at its one dump, after 25 s | – |
| official Docker image 3.12.16 | crash within 1 s, 6 of 6 | – |
| official Docker image 3.13.15 | crash within 1 s, 6 of 6 | no crash |
| official Docker image 3.13.18 (latest 3.13) | crash within 1 s, 6 of 6 | – |
| official Docker image 3.14.11 | no crash, 0 of 6 | – |
| uv (python-build-standalone) 3.13.7 | crash within 1 s, 3 of 3 | – |
| uv (python-build-standalone) 3.12.16, 3.13.15–3.13.18, 3.14.10 | no crash in 20 s | no crash |

So whether it crashes depends on the build (compiler and code layout decide
how wide the race is), but the race itself is in CPython 3.12 and 3.13: the
watchdog reads memory another thread is changing. 3.14 did not crash in any
build tried. On the official 3.13.15 image it also crashes 3 runs of 3, within
20 s, with a 1 s interval instead of 0.5 ms.

A never-ending PsyNeuLink run (Stroop — Basic with an all-zero trial) crashes
the same way: every crash was at a different PsyNeuLink, numpy or standard
library frame, which points to the watchdog's unsynchronised walk, not to
any one frame or extension.

Related CPython issues: gh-140815 and gh-116008 (closed; both fixes are in
3.13.15 and 3.13.18, which still crash), and gh-158200 (open: the same watchdog crashing
while another thread frees code objects, on `main`).
