"""Reading a HEIC photo tile by tile, through the libheif that pillow-heif ships.

Phones store a HEIC photo as a grid of tiles. pillow-heif decodes all of them before it gives a
pixel, which takes about five bytes per pixel. Read here a row of tiles at a time, the size of
the photo hardly matters.
"""

from collections.abc import Buffer, Iterator
from contextlib import contextmanager
from functools import cache
from typing import Any

CHANNELS = 3
DECLARATIONS = """
typedef struct { int code; int subcode; const char *message; } heif_error;
typedef struct {
    int version;
    uint32_t num_columns, num_rows, tile_width, tile_height, image_width, image_height;
    uint32_t top_offset, left_offset;
    uint8_t number_of_extra_dimensions;
    uint32_t extra_dimension_size[8];
} heif_image_tiling;
typedef struct {
    uint8_t version, ignore_transformations;
    void *start_progress, *on_progress, *end_progress, *progress_user_data;
    uint8_t convert_hdr_to_8bit;
} heif_decoding_options;
typedef struct heif_context heif_context;
typedef struct heif_image_handle heif_image_handle;
typedef struct heif_image heif_image;
typedef enum { heif_colorspace_RGB = 1 } heif_colorspace;
typedef enum { heif_chroma_interleaved_RGB = 10 } heif_chroma;
typedef enum { heif_channel_interleaved = 10 } heif_channel;

heif_context *heif_context_alloc(void);
void heif_context_free(heif_context *);
void heif_context_set_max_decoding_threads(heif_context *, int);
heif_error heif_context_read_from_memory_without_copy(
    heif_context *, const void *, size_t, const void *);
heif_error heif_context_get_primary_image_handle(heif_context *, heif_image_handle **);
void heif_image_handle_release(const heif_image_handle *);
heif_error heif_image_handle_get_image_tiling(
    const heif_image_handle *, int, heif_image_tiling *);
int heif_context_get_number_of_top_level_images(heif_context *);
int heif_context_get_list_of_top_level_image_IDs(heif_context *, uint32_t *, int);
heif_error heif_context_get_image_handle(heif_context *, uint32_t, heif_image_handle **);
int heif_image_handle_get_number_of_metadata_blocks(const heif_image_handle *, const char *);
int heif_image_handle_get_list_of_metadata_block_IDs(
    const heif_image_handle *, const char *, uint32_t *, int);
size_t heif_image_handle_get_metadata_size(const heif_image_handle *, uint32_t);
size_t heif_image_handle_get_raw_color_profile_size(const heif_image_handle *);
heif_decoding_options *heif_decoding_options_alloc(void);
void heif_decoding_options_free(heif_decoding_options *);
heif_error heif_image_handle_decode_image_tile(
    const heif_image_handle *, heif_image **, heif_colorspace, heif_chroma,
    const heif_decoding_options *, uint32_t, uint32_t);
int heif_image_get_width(const heif_image *, heif_channel);
int heif_image_get_height(const heif_image *, heif_channel);
const uint8_t *heif_image_get_plane_readonly(const heif_image *, heif_channel, int *);
void heif_image_release(const heif_image *);
"""


@cache
def _libheif() -> tuple[Any, Any]:
    """The cffi interface and the libheif that the pillow-heif module is linked with."""
    import _pillow_heif
    from cffi import FFI

    ffi = FFI()
    ffi.cdef(DECLARATIONS)
    return ffi, ffi.dlopen(_pillow_heif.__file__)


def _check(error: Any) -> None:
    if error.code:
        ffi, _ = _libheif()
        reason = ffi.string(error.message).decode(errors="replace") if error.message else "unknown"
        raise OSError(f"cannot read the HEIC photo: {reason}")


class TiledPhoto:
    """An opened HEIC photo, turned as its file says, that decodes as it is read.

    The tiles cover a little more than the photo. What sticks out is on the right and below, or
    on the left and above once the photo is turned. libheif 1.23 gives the wrong width for that
    strip, so its offsets only say on which side it is.
    """

    def __init__(self, handle: Any, options: Any, tiling: Any) -> None:
        self._ffi, self._lib = _libheif()
        self._handle = handle
        self._options = options
        self._tiling = tiling
        self._cached: tuple[int, bytearray] | None = None
        self.size: tuple[int, int] = tiling.image_width, tiling.image_height
        self.tile_size: tuple[int, int] = tiling.tile_width, tiling.tile_height
        beside = tiling.num_columns * tiling.tile_width - tiling.image_width
        above = tiling.num_rows * tiling.tile_height - tiling.image_height
        self._left = beside if tiling.left_offset else 0
        self._top = above if tiling.top_offset else 0

    def rows(self, first: int, last: int) -> bytes:
        """The RGB pixels of the rows ``first`` up to ``last``."""
        stride = self.size[0] * CHANNELS
        parts = []
        while first < last:
            shifted = first + self._top
            row = shifted // self._tiling.tile_height
            skipped = shifted - row * self._tiling.tile_height
            count = min(last - first, self._tiling.tile_height - skipped)
            pixels = memoryview(self._tile_row(row))
            parts.append(pixels[skipped * stride : (skipped + count) * stride])
            first += count
        return b"".join(parts)

    def _tile_row(self, row: int) -> bytearray:
        """The pixels of a row of tiles over the width of the photo; the last one read is kept."""
        if self._cached is None or self._cached[0] != row:
            self._cached = None
            pixels = bytearray(self.size[0] * CHANNELS * self._tiling.tile_height)
            for column in range(self._tiling.num_columns):
                self._copy_tile(pixels, column, row)
            self._cached = row, pixels
        return self._cached[1]

    def _copy_tile(self, pixels: bytearray, column: int, row: int) -> None:
        lib, channel = self._lib, self._lib.heif_channel_interleaved
        found = self._ffi.new("heif_image **")
        _check(
            lib.heif_image_handle_decode_image_tile(
                self._handle,
                found,
                lib.heif_colorspace_RGB,
                lib.heif_chroma_interleaved_RGB,
                self._options,
                column,
                row,
            ),
        )
        tile = self._ffi.gc(found[0], lib.heif_image_release)
        width, height = (
            lib.heif_image_get_width(tile, channel),
            lib.heif_image_get_height(tile, channel),
        )
        stride = self._ffi.new("int *")
        plane = lib.heif_image_get_plane_readonly(tile, channel, stride)
        if plane == self._ffi.NULL:
            raise OSError("a tile of the HEIC photo has no pixels")
        source = memoryview(self._ffi.buffer(plane, stride[0] * height))
        target = memoryview(pixels)
        left = column * self._tiling.tile_width - self._left
        hidden = max(0, -left)
        length = (min(left + width, self.size[0]) - left - hidden) * CHANNELS
        for line in range(min(height, self._tiling.tile_height) if length > 0 else 0):
            start = (line * self.size[0] + left + hidden) * CHANNELS
            begin = line * stride[0] + hidden * CHANNELS
            target[start : start + length] = source[begin : begin + length]
        self._ffi.release(tile)


def _is_whole_grid(shown: Any, stored: Any) -> bool:
    """Whether the photo is several tiles wide or high and no part of it is cropped away."""
    beside = shown.num_columns * shown.tile_width - shown.image_width
    above = shown.num_rows * shown.tile_height - shown.image_height
    return (
        shown.num_columns * shown.num_rows > 1
        and 0 <= beside < shown.tile_width
        and 0 <= above < shown.tile_height
        and {shown.image_width, shown.image_height} == {stored.image_width, stored.image_height}
    )


@contextmanager
def open_tiled(data: Buffer) -> Iterator[TiledPhoto | None]:
    """The main picture of a HEIC file, for reading in rows of 8-bit RGB.

    None for a photo that is one large tile or is cropped by its file, and with a libheif that
    does not read tiles; pillow-heif has to decode such a photo whole.

    Raises
    ------
    OSError
        libheif cannot read the file.
    """
    ffi, lib = _libheif()
    if not hasattr(lib, "heif_image_handle_decode_image_tile"):
        yield None
        return
    context = ffi.gc(lib.heif_context_alloc(), lib.heif_context_free)
    options = ffi.gc(lib.heif_decoding_options_alloc(), lib.heif_decoding_options_free)
    options.convert_hdr_to_8bit = 1
    lib.heif_context_set_max_decoding_threads(context, 0)
    with ffi.from_buffer(data) as source:
        found = ffi.new("heif_image_handle **")
        shown, stored = ffi.new("heif_image_tiling *"), ffi.new("heif_image_tiling *")
        try:
            size = len(source)
            _check(lib.heif_context_read_from_memory_without_copy(context, source, size, ffi.NULL))
            _check(lib.heif_context_get_primary_image_handle(context, found))
            handle = ffi.gc(found[0], lib.heif_image_handle_release)
            _check(lib.heif_image_handle_get_image_tiling(handle, 1, shown))
            _check(lib.heif_image_handle_get_image_tiling(handle, 0, stored))
            try:
                usable = _is_whole_grid(shown, stored)
                yield TiledPhoto(handle, options, shown) if usable else None
            finally:
                ffi.release(handle)
        finally:
            ffi.release(options)
            ffi.release(context)


def _handle_metadata_bytes(handle: Any) -> int:
    ffi, lib = _libheif()
    count = lib.heif_image_handle_get_number_of_metadata_blocks(handle, ffi.NULL)
    blocks = ffi.new("uint32_t[]", max(count, 1))
    found = lib.heif_image_handle_get_list_of_metadata_block_IDs(handle, ffi.NULL, blocks, count)
    sizes = (lib.heif_image_handle_get_metadata_size(handle, blocks[at]) for at in range(found))
    return sum(sizes) + int(lib.heif_image_handle_get_raw_color_profile_size(handle))


def heif_metadata_bytes(data: Buffer) -> int:
    """The metadata and colour profiles of all pictures in a file, 0 for one that is no HEIC.

    pillow-heif unpacks them for every picture as soon as it opens the file.
    """
    ffi, lib = _libheif()
    context = ffi.gc(lib.heif_context_alloc(), lib.heif_context_free)
    taken = 0
    with ffi.from_buffer(data) as source:
        try:
            read = lib.heif_context_read_from_memory_without_copy
            if read(context, source, len(source), ffi.NULL).code:
                return 0
            count = lib.heif_context_get_number_of_top_level_images(context)
            pictures = ffi.new("uint32_t[]", max(count, 1))
            lib.heif_context_get_list_of_top_level_image_IDs(context, pictures, count)
            for at in range(count):
                found = ffi.new("heif_image_handle **")
                if lib.heif_context_get_image_handle(context, pictures[at], found).code:
                    continue
                handle = ffi.gc(found[0], lib.heif_image_handle_release)
                taken += _handle_metadata_bytes(handle)
                ffi.release(handle)
        finally:
            ffi.release(context)
    return taken
