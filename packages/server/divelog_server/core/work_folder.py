"""Where uploads and photos in progress are kept: a folder on disk, inside ``STATE_DIR``.

The usual temporary folder may be in memory, as with ``tmpfs`` in a container. Files there count
as memory of the container, and an upload with its working files is larger than what is left.
"""

import errno
import logging
import os
import shutil
import tempfile
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from divelog_server.core.config import get_settings

logger = logging.getLogger(__name__)

FOLDER = "tmp"
DISK_ERRORS = (errno.ENOSPC, errno.EDQUOT, errno.EROFS, errno.EACCES, errno.ENOENT, errno.EIO)
DISK_TROUBLE = (
    "The server cannot write its working files: its disk is full or not writable. "
    "Nothing was stored."
)


class DiskTrouble(OSError):
    """A file could not be written for a reason that has nothing to do with what is in it."""

    def __init__(self) -> None:
        super().__init__(DISK_TROUBLE)


def is_disk_trouble(exc: BaseException | None) -> bool:
    """Whether ``exc`` says that the disk is full or cannot be written."""
    return isinstance(exc, DiskTrouble) or (isinstance(exc, OSError) and exc.errno in DISK_ERRORS)


def says_disk_trouble(text: str) -> bool:
    """Whether a library that has no error numbers says so in its message."""
    return any(os.strerror(number) in text for number in DISK_ERRORS)


def work_folder() -> str | None:
    """The folder for working files, None for the one of the system.

    A command line tool has no server around it: it uses the folder when there is one that it
    may write to.
    """
    folder = Path(get_settings().STATE_DIR).absolute() / FOLDER
    ours = tempfile.tempdir == str(folder)
    return str(folder) if ours or (folder.is_dir() and os.access(folder, os.W_OK)) else None


def _empty(folder: Path) -> None:
    """Delete what is in ``folder``; a link in it goes, and what it points at stays."""
    with os.scandir(folder) as entries:
        for entry in list(entries):
            if entry.is_dir(follow_symlinks=False):
                shutil.rmtree(entry.path)
            else:
                os.unlink(entry.path)


def _prepare(folder: Path) -> None:
    """Make ``folder`` an empty folder that only its owner may open."""
    if folder.is_symlink() or (folder.exists() and not folder.is_dir()):
        logger.warning("%s is not a folder and is replaced by one", folder)
        folder.unlink()
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    folder.chmod(0o700)
    _empty(folder)


@contextmanager
def files_in_work_folder() -> Iterator[None]:
    """Have this process and the programs it starts keep temporary files in the work folder.

    What a crash left there is deleted first. When the folder cannot be made the server still
    runs and shows the log, and an upload is refused with :data:`DISK_TROUBLE`: in the usual
    temporary folder it might take the server down.
    """
    folder = Path(get_settings().STATE_DIR).absolute() / FOLDER
    try:
        _prepare(folder)
    except OSError as exc:
        logger.error("uploads will fail, since %s cannot be used: %s", folder, exc)
    before, variable = tempfile.tempdir, os.environ.get("TMPDIR")
    tempfile.tempdir = os.environ["TMPDIR"] = str(folder)
    try:
        yield
    finally:
        tempfile.tempdir = before
        if variable is None:
            del os.environ["TMPDIR"]
        else:
            os.environ["TMPDIR"] = variable
