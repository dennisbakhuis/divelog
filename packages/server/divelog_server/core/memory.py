"""Keeping the memory of the process small, and how much the container has left."""

import ctypes
import resource
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

M_TRIM_THRESHOLD = -1
M_MMAP_THRESHOLD = -3
M_ARENA_MAX = -8
KEPT_FREE_BYTES = 128 * 1024
CGROUP = Path("/sys/fs/cgroup")
PROCESS = Path("/proc/self/status")
THREAD_BYTES = 16 * 1024 * 1024
NOT_RECLAIMABLE = (
    "anon",
    "shmem",
    "sock",
    "percpu",
    "pagetables",
    "kernel_stack",
    "slab_unreclaimable",
)


def keep_little_freed_memory() -> None:
    """Have glibc return freed memory to the system, and use one arena for all threads.

    Left alone it raises both thresholds after the first photo and starts an arena for each
    thread that asks for memory. Tens of megabytes then stay with the process.
    """
    mallopt = getattr(ctypes.CDLL(None), "mallopt", None)
    if mallopt is not None:
        mallopt(M_ARENA_MAX, 1)
        mallopt(M_MMAP_THRESHOLD, KEPT_FREE_BYTES)
        mallopt(M_TRIM_THRESHOLD, KEPT_FREE_BYTES)


def return_freed_memory() -> None:
    """Return what glibc still holds of freed memory to the system."""
    trim = getattr(ctypes.CDLL(None), "malloc_trim", None)
    if trim is not None:
        trim(0)


def container_room() -> int | None:
    """How many bytes the container can still take, None when it has no limit of its own.

    Only what the system cannot take back counts as used, so the pages of files do not.
    ``memory.current`` would say more than that: it has the file of an upload in it.
    """
    try:
        limit = (CGROUP / "memory.max").read_text().strip()
        lines = (CGROUP / "memory.stat").read_text().splitlines()
        stat = {name: int(value) for name, value in (line.split() for line in lines)}
        used = sum(stat.get(name, 0) for name in NOT_RECLAIMABLE)
    except (OSError, ValueError):
        return None
    return int(limit) - used if limit.isdigit() else None


@contextmanager
def no_more_data_than(room: int | None) -> Iterator[None]:
    """Refuse this process more than ``room`` bytes of new memory for a while.

    A library that asks for more gets an error, where the system would otherwise kill the whole
    server. Two new threads fit beside it, since their stacks count although they are hardly
    used. Nothing changes without a ``room``, or on a system that does not tell what is in use.
    """
    try:
        used = int(PROCESS.read_text().split("VmData:")[1].split()[0]) * 1024
    except (OSError, IndexError):
        used = None
    if room is None or used is None:
        yield
        return
    soft, hard = resource.getrlimit(resource.RLIMIT_DATA)
    wanted = used + room + THREAD_BYTES
    unlimited = resource.RLIM_INFINITY
    capped = min(wanted, *(limit for limit in (soft, hard) if limit != unlimited), wanted)
    resource.setrlimit(resource.RLIMIT_DATA, (capped, hard))
    try:
        yield
    finally:
        resource.setrlimit(resource.RLIMIT_DATA, (soft, hard))
