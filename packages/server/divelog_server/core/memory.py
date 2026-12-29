"""Keeping the memory of the process small, and how much the container has left."""

import ctypes
from pathlib import Path

M_TRIM_THRESHOLD = -1
M_MMAP_THRESHOLD = -3
M_ARENA_MAX = -8
KEPT_FREE_BYTES = 128 * 1024
CGROUP = Path("/sys/fs/cgroup")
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
