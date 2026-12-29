"""Turning a HEIC with the boxes that phones write, which pillow-heif cannot do."""

from collections.abc import Iterator

Box = tuple[int, int]
IMAGE_ID_BYTES = 2
ESSENTIAL = 0x80


def rotation(quarters: int) -> bytes:
    """An ``irot`` box: so many quarter turns anticlockwise."""
    return (9).to_bytes(4) + b"irot" + bytes([quarters])


def mirror(axis: int) -> bytes:
    """An ``imir`` box: 0 swaps top and bottom, 1 left and right."""
    return (9).to_bytes(4) + b"imir" + bytes([axis])


def _boxes(data: bytearray, start: int, end: int) -> Iterator[tuple[bytes, Box]]:
    while start < end:
        length = int.from_bytes(data[start : start + 4])
        yield bytes(data[start + 4 : start + 8]), (start, start + length)
        start += length


def _box(data: bytearray, within: Box, name: bytes) -> Box:
    return next(place for found, place in _boxes(data, *within) if found == name)


def _add(data: bytearray, position: int, length: int, more: int) -> None:
    end = position + length
    data[position:end] = (int.from_bytes(data[position:end]) + more).to_bytes(length)


def _move_contents(data: bytearray, start: int, more: int) -> None:
    """Add ``more`` to every place in the file that the ``iloc`` box at ``start`` names."""
    version = data[start + 8]
    offset_size, length_size = data[start + 12] >> 4, data[start + 12] & 15
    base_size, index_size = data[start + 13] >> 4, data[start + 13] & 15
    at = start + 16
    for _ in range(int.from_bytes(data[start + 14 : start + 16])):
        in_file = version == 0 or data[at + 3] & 15 == 0
        at += (4 if version == 0 else 6) + base_size
        extents = int.from_bytes(data[at : at + 2])
        at += 2
        for _ in range(extents):
            at += index_size if version else 0
            if in_file:
                _add(data, at, offset_size, more)
            at += offset_size + length_size


def with_boxes(heic: bytes, *turns: bytes) -> bytes:
    """``heic`` with ``turns`` as the last properties of its main picture, in that order."""
    data = bytearray(heic)
    meta = _box(data, (0, len(data)), b"meta")
    inside = meta[0] + 12, meta[1]
    main = _box(data, inside, b"pitm")[0] + 12
    main_id = data[main : main + IMAGE_ID_BYTES]
    properties = _box(data, inside, b"iprp")
    within = properties[0] + 8, properties[1]
    contents, links = _box(data, within, b"ipco"), _box(data, within, b"ipma")
    known = sum(1 for _ in _boxes(data, contents[0] + 8, contents[1]))
    entry = links[0] + 16
    while data[entry : entry + IMAGE_ID_BYTES] != main_id:
        entry += 3 + data[entry + 2]
    linked = entry + 3 + data[entry + 2]
    added = b"".join(turns)
    growth = len(added) + len(turns)
    _move_contents(data, _box(data, inside, b"iloc")[0], growth)
    data[entry + 2] += len(turns)
    for box, more in (
        (meta, growth),
        (properties, growth),
        (contents, len(added)),
        (links, len(turns)),
    ):
        _add(data, box[0], 4, more)
    data[linked:linked] = bytes(ESSENTIAL | (known + 1 + at) for at in range(len(turns)))
    data[contents[1] : contents[1]] = added
    return bytes(data)
