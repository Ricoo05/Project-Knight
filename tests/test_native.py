"""The calls into Windows that can be tried without a window."""

import subprocess
import sys

from knight import native


def test_a_process_can_go_first() -> None:
    normal = 0x20
    flags = subprocess.CREATE_NO_WINDOW | subprocess.NORMAL_PRIORITY_CLASS
    with subprocess.Popen([sys.executable, "-c", "input()"], stdin=subprocess.PIPE, creationflags=flags) as p:
        assert native.priority(p.pid) == normal
        native.go_first(p.pid)
        assert native.priority(p.pid) == native.ABOVE_NORMAL
        p.communicate(b"\n")


def test_a_process_that_is_gone_is_no_problem() -> None:
    p = subprocess.Popen([sys.executable, "-c", ""], creationflags=subprocess.CREATE_NO_WINDOW)
    p.wait()
    native.go_first(p.pid)
