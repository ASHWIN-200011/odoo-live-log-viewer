"""Bounded, read-only file tailing; no Odoo, subprocess, SSH, or Docker API."""

import codecs
import os
import re
import stat

INITIAL_BYTES = 128 * 1024
CHUNK_BYTES = 64 * 1024
INITIAL_LINES = 200
_CURSOR = re.compile(r"\A[0-9]{1,24}:[0-9]{1,24}:[0-9]{1,24}\Z")


class LogSourceError(Exception):
    """An operator must fix the instance's server-side configuration."""


def get_log_path(configuration, database):
    """Fail closed for shared database processes; never accept a client path."""
    databases = configuration.get("db_name") or []
    if isinstance(databases, str):
        databases = [item.strip() for item in databases.split(",") if item.strip()]
    if list(databases) != [database]:
        raise LogSourceError(
            "This viewer requires a dedicated, single-database Odoo process. "
            "Set db_name to this database in odoo.conf and restart Odoo. "
            "Use a dedicated log file that contains only this instance's logs."
        )
    logfile = configuration.get("logfile")
    if not logfile or not isinstance(logfile, str):
        raise LogSourceError(
            "No Odoo log file is configured. Set logfile in odoo.conf to a "
            "dedicated file writable by the Odoo service user, then restart Odoo. "
            "Docker console output is not a readable log file."
        )
    return os.path.abspath(os.path.expanduser(logfile))


def read_log(path, cursor=None):
    """Return a bounded chunk and a byte cursor; reopen on every request.

    The initial response contains at most 200 lines from the last 128 KiB.
    Normal responses read at most 64 KiB. The caller renders any partial
    trailing line and joins it to the next chunk. Incomplete UTF-8 bytes are
    left for the next read. Rotation and detectable truncation reset the tail.
    """
    previous = None
    if cursor:
        if not isinstance(cursor, str) or not _CURSOR.fullmatch(cursor):
            raise ValueError("Invalid log cursor. Reload the viewer.")
        previous = tuple(int(part) for part in cursor.split(":"))

    flags = os.O_RDONLY | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_NOFOLLOW", 0)
    descriptor = os.open(path, flags)
    with os.fdopen(descriptor, "rb") as source:
        info = os.fstat(source.fileno())
        if not stat.S_ISREG(info.st_mode):
            raise LogSourceError("The configured Odoo log source must be a regular file.")
        identity = (info.st_dev, info.st_ino)
        reset = previous is not None and (
            previous[:2] != identity or previous[2] > info.st_size
        )
        initial = previous is None or reset
        skipped = False
        if initial:
            start = max(0, info.st_size - INITIAL_BYTES)
            source.seek(start)
            if start:
                # Discard a line cut by the bounded starting position.
                source.readline(INITIAL_BYTES)
                skipped = True
            raw = source.read(INITIAL_BYTES)
        else:
            source.seek(previous[2])
            raw = source.read(CHUNK_BYTES)

        decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")
        text = decoder.decode(raw, final=False)
        position = source.tell() - len(decoder.getstate()[0])
        if initial:
            lines = text.splitlines(keepends=True)
            skipped = skipped or len(lines) > INITIAL_LINES
            text = "".join(lines[-INITIAL_LINES:])
        return {
            "text": text,
            "cursor": "{}:{}:{}".format(*identity, position),
            "reset": reset,
            "initial_skipped": skipped,
            "has_more": not initial and len(raw) == CHUNK_BYTES
            and info.st_size > position,
        }
