"""Read an uploaded XML export record by record, within fixed memory bounds.

A whole tree of a large export takes several times its size in memory, so each record is handed
on as soon as it is complete and then dropped. The bounds are far above real exports: the text
between two tags stays under a megabyte even with long notes, and one record with the rest of the
document (a five-hour dive sampled every two seconds) stays under 100,000 elements and
attributes.
"""

import io
from collections.abc import Callable, Collection

from lxml import etree

MAX_LIVE_NODES = 200_000
MAX_RUN_BYTES = 2 * 1024 * 1024


def read_records(
    data: bytes,
    tags: Collection[str],
    handle: Callable[[etree._Element], None],
    *,
    recover: bool = False,
) -> etree._Element | None:
    """Call ``handle`` with every outermost element named in ``tags``, then empty it.

    Parameters
    ----------
    data : bytes
        The XML document.
    tags : collection of str
        The element names that are records.
    handle : callable
        Gets each complete record; it must not keep the element.
    recover : bool
        Read past broken markup.

    Returns
    -------
    lxml element or None
        The root, holding everything that is not a record; None when nothing could be read.

    Raises
    ------
    ValueError
        When the document is empty, declares a DTD or exceeds a bound.
    lxml.etree.XMLSyntaxError
        For broken XML without ``recover``.
    """
    _check_bytes(data)
    context = etree.iterparse(
        io.BytesIO(data),
        events=("start", "end"),
        resolve_entities=False,
        no_network=True,
        remove_comments=True,
        remove_pis=True,
        remove_blank_text=True,
        recover=recover,
    )
    live = in_record = depth = 0
    done: etree._Element | None = None
    for event, element in context:
        if event == "start":
            size = 1 + len(element.attrib)
            live += size
            if live > MAX_LIVE_NODES:
                raise ValueError("too many elements in one record of the export")
            if depth or element.tag in tags:
                depth += 1
                in_record += size
            continue
        if not depth:
            continue
        depth -= 1
        if depth:
            continue
        handle(element)
        element.clear()
        live -= in_record - 1
        in_record = 0
        if done is not None and (parent := done.getparent()) is not None:
            parent.remove(done)
            live -= 1
        done = element
    return context.root


def _check_bytes(data: bytes) -> None:
    """Refuse an empty file, a DTD, and a single tag or text too large to parse safely."""
    if not data.strip():
        raise ValueError("Document is empty")
    window = MAX_RUN_BYTES // 2
    for start in range(0, len(data) - window + 1, window):
        if data.find(b"<", start, start + window) < 0:
            raise ValueError("one tag or text of the export is too large")
    if b"<!DOCTYPE" in data.replace(b"\x00", b""):
        raise ValueError("an export with a document type declaration is not read")
