# Same workload as cstack_dump.py, but the other threads' stacks are dumped
# from a Python thread (faulthandler.dump_traceback holds the GIL, so the
# main thread is paused at a safe point). Expected: no crash.
import faulthandler, os, sys, threading, time
out = open(os.devnull, "w")
def dumper():
    while True:
        faulthandler.dump_traceback(out, all_threads=True)
        time.sleep(0.0005)
threading.Thread(target=dumper, daemon=True).start()
def key(x): return -x
def f(x): return sorted((x, 2, 1), key=key)
while True:
    list(map(f, range(8)))
    repr((1.5, "x", [2, 3], {4: 5}))
