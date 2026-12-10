# Minimal repro, standard library only, for faulthandler's watchdog thread
# crashing in dump_frame (CPython 3.13).
#
# The main thread keeps calling Python from C (map, sorted's key, a C
# function that calls back into Python). Each such call puts a small
# "entry" frame on the C stack; it is gone as soon as the C call returns
# and the stack memory is reused at once by the next C call. Meanwhile
# faulthandler's watchdog thread walks the main thread's frame list
# without the GIL and without pausing it, so it can follow a pointer into
# that reused stack memory and dereference garbage.
import faulthandler, os, sys
interval = float(sys.argv[1]) if len(sys.argv) > 1 else 0.0005
depth = int(sys.argv[2]) if len(sys.argv) > 2 else 60
faulthandler.dump_traceback_later(interval, repeat=True, file=open(os.devnull, "w"))

def key(x):
    return -x
def f(x):
    return sorted((x, 2, 1), key=key)
def work():
    while True:
        list(map(f, range(8)))
        repr((1.5, "x", [2, 3], {4: 5}))   # other C work reuses the stack
def deep(n):
    return work() if n == 0 else deep(n - 1)
deep(depth)
