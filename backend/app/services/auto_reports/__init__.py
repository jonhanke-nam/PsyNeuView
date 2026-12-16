"""Automatic problem reports (#796), step A: what one would hold, and nothing more.

**Nothing here can send anything.** There is no address and no network code,
and ``tests/test_auto_reports_never_send.py`` fails if some appears. This step
is the fixed list of facts, the person's choice, and the report put together
so that it can be looked at.

* :mod:`fields` is the fixed list: every fact, its type and its limits. A
  report passes through it last, and what isn't on it is dropped.
* :mod:`published` reads PsyNeuLink's and PsyNeuView's own published source.
  The only words a report has about an error come from there, never from the
  error itself.
* :mod:`build` puts a report together.
* :mod:`session_memory` follows the memory used since PsyNeuView started.
* :mod:`choice` keeps the person's answer and the random ID.
"""
