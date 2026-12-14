#!/usr/bin/env python3
"""Moves the real mouse pointer, for the stickman on the desktop.

The stickman widget runs this when he catches the pointer:

    mouse_helper.py hold X Y SECONDS     keep the pointer where it is
    mouse_helper.py throw X Y TOX TOY    fling it over to (TOX, TOY)
    mouse_helper.py where                just print where the pointer is

X and Y say where the widget thinks the pointer is, in points from the top
left of the screen. If the real pointer is not near there (you have moved on
to something else), nothing is done.

Safety:
  * A hold never lasts longer than 5 seconds, whatever is asked for.
  * Only one hold or throw runs at a time.
  * To switch all of this off, make an empty file called
    "stickman-mouse-off" in the "saves" folder next to this script.
    Delete that file to switch it back on.

It only moves the pointer. It does not click, type or read anything.
"""
import ctypes
import fcntl
import math
import os
import sys
import time

MAX_HOLD = 5.0        # seconds
NEAR = 90.0           # points: how close the real pointer must be to where the widget thinks it is
THROW_S = 0.45        # seconds a throw takes
HERE = os.path.dirname(os.path.abspath(__file__))
SAVES = os.environ.get("DESKBOX_SAVES") or os.path.join(HERE, "saves")     # the app says where its saves are


class Point(ctypes.Structure):
    _fields_ = [("x", ctypes.c_double), ("y", ctypes.c_double)]


class Rect(ctypes.Structure):
    _fields_ = [("x", ctypes.c_double), ("y", ctypes.c_double), ("w", ctypes.c_double), ("h", ctypes.c_double)]


cg = ctypes.CDLL("/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices")
cg.CGEventCreate.restype = ctypes.c_void_p
cg.CGEventCreate.argtypes = [ctypes.c_void_p]
cg.CGEventGetLocation.restype = Point
cg.CGEventGetLocation.argtypes = [ctypes.c_void_p]
cg.CFRelease.argtypes = [ctypes.c_void_p]
cg.CGWarpMouseCursorPosition.restype = ctypes.c_int32
cg.CGWarpMouseCursorPosition.argtypes = [Point]
cg.CGMainDisplayID.restype = ctypes.c_uint32
cg.CGDisplayBounds.restype = Rect
cg.CGDisplayBounds.argtypes = [ctypes.c_uint32]


def where():
    event = cg.CGEventCreate(None)
    p = cg.CGEventGetLocation(event)
    cg.CFRelease(event)
    return p.x, p.y


def put(x, y):
    cg.CGWarpMouseCursorPosition(Point(x, y))


def screen():
    r = cg.CGDisplayBounds(cg.CGMainDisplayID())
    return r.w, r.h


def hold(seconds):
    """Keep the pointer where it is now."""
    x, y = where()
    end = time.monotonic() + max(0.0, min(MAX_HOLD, seconds))
    while time.monotonic() < end:
        put(x, y)
        time.sleep(0.008)


def throw(to_x, to_y):
    """Fling the pointer from where it is to (to_x, to_y), in an arc."""
    x0, y0 = where()
    w, h = screen()
    to_x = max(2.0, min(w - 2.0, to_x))
    to_y = max(2.0, min(h - 2.0, to_y))
    rise = min(160.0, 0.35 * math.hypot(to_x - x0, to_y - y0))
    start = time.monotonic()
    while True:
        k = (time.monotonic() - start) / THROW_S
        if k >= 1:
            break
        ease = k * k * (3 - 2 * k)
        y = y0 + (to_y - y0) * ease - rise * math.sin(math.pi * k)
        put(x0 + (to_x - x0) * ease, max(2.0, y))
        time.sleep(0.008)
    put(to_x, to_y)
    # It lies where it landed for a moment.
    end = time.monotonic() + 0.4
    while time.monotonic() < end:
        put(to_x, to_y)
        time.sleep(0.008)


def main(argv):
    if len(argv) < 2:
        print("usage")
        return 2
    what = argv[1]
    if what == "where":
        x, y = where()
        print("%d %d" % (round(x), round(y)))
        return 0
    if what not in ("hold", "throw"):
        print("usage")
        return 2
    try:
        numbers = [float(v) for v in argv[2:]]
    except ValueError:
        print("usage")
        return 2
    if len(numbers) != (3 if what == "hold" else 4) or not all(math.isfinite(v) for v in numbers):
        print("usage")
        return 2
    if os.path.exists(os.path.join(SAVES, "stickman-mouse-off")):
        print("off")
        return 0
    x, y = where()
    if math.hypot(x - numbers[0], y - numbers[1]) > NEAR:
        print("elsewhere")
        return 0
    os.makedirs(SAVES, exist_ok=True)
    with open(os.path.join(SAVES, "mouse-helper.lock"), "w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            print("busy")
            return 0
        if what == "hold":
            hold(numbers[2])
            print("held")
        else:
            throw(numbers[2], numbers[3])
            print("thrown")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
