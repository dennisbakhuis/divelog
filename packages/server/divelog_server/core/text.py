"""Text from others, made safe to show."""

import unicodedata

UNPRINTABLE = frozenset({"Cc", "Cf", "Cs", "Zl", "Zp"})
JOINERS = frozenset("\u200c\u200d")


def printable(text: object) -> str:
    """``text`` on one line, with control and direction characters as visible escapes."""
    return "".join(
        c.encode("unicode_escape").decode()
        if c not in JOINERS and unicodedata.category(c) in UNPRINTABLE
        else c
        for c in str(text)
    )
