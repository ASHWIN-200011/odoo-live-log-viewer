"""These tests also run without Odoo: python3 tests/test_log_reader.py."""

import importlib.util
import os
from pathlib import Path
import tempfile
import unittest

if __package__:
    from ..services.log_reader import (
        CHUNK_BYTES, INITIAL_BYTES, LogSourceError, get_log_path, read_log,
    )
else:
    spec = importlib.util.spec_from_file_location(
        "log_reader", Path(__file__).resolve().parents[1] / "services" / "log_reader.py",
    )
    reader = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(reader)
    CHUNK_BYTES = reader.CHUNK_BYTES
    INITIAL_BYTES = reader.INITIAL_BYTES
    LogSourceError = reader.LogSourceError
    get_log_path = reader.get_log_path
    read_log = reader.read_log


class TestLogReader(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = Path(self.directory.name) / "odoo.log"
        self.path.write_text("", encoding="utf-8")

    def append(self, value):
        with self.path.open("ab") as logfile:
            logfile.write(value)

    def test_initial_tail_and_incremental_read_without_duplicates(self):
        self.path.write_text("".join(f"line {i}\n" for i in range(350)))
        result = read_log(self.path)
        self.assertEqual(result["text"].splitlines(), [f"line {i}" for i in range(150, 350)])
        self.assertTrue(result["initial_skipped"])
        self.assertFalse(read_log(self.path, result["cursor"])["text"])
        self.append(b"new line\n")
        next_result = read_log(self.path, result["cursor"])
        self.assertEqual(next_result["text"], "new line\n")
        self.assertFalse(next_result["reset"])

    def test_incremental_chunks_are_bounded_and_complete(self):
        cursor = read_log(self.path)["cursor"]
        content = (b"bounded line\n" * (CHUNK_BYTES // 5)) + b"last\n"
        self.append(content)
        parts = []
        for _ in range(10):
            result = read_log(self.path, cursor)
            self.assertLessEqual(len(result["text"].encode()), CHUNK_BYTES)
            parts.append(result["text"])
            cursor = result["cursor"]
            if not result["has_more"]:
                break
        self.assertEqual("".join(parts).encode(), content)

    def test_large_initial_file_is_bounded(self):
        self.path.write_bytes(b"old line\n" * INITIAL_BYTES + b"latest line\n")
        result = read_log(self.path)
        self.assertLessEqual(len(result["text"].encode()), INITIAL_BYTES)
        self.assertTrue(result["text"].endswith("latest line\n"))

    def test_rotation_resets_to_new_file(self):
        self.append(b"before\n")
        first = read_log(self.path)
        self.path.rename(self.path.with_suffix(".log.1"))
        self.path.write_bytes(b"after\n")
        second = read_log(self.path, first["cursor"])
        self.assertTrue(second["reset"])
        self.assertEqual(second["text"], "after\n")

    def test_truncation_resets_tail(self):
        self.append(b"before a longer line\n")
        first = read_log(self.path)
        self.path.write_bytes(b"after\n")
        second = read_log(self.path, first["cursor"])
        self.assertTrue(second["reset"])
        self.assertEqual(second["text"], "after\n")

    def test_incomplete_utf8_is_retried_without_corruption(self):
        cursor = read_log(self.path)["cursor"]
        encoded = "കോച്ചി".encode("utf-8")
        self.append(encoded[:2])
        first = read_log(self.path, cursor)
        self.assertEqual(first["text"], "")
        self.assertEqual(first["cursor"], cursor)
        self.assertFalse(first["has_more"])
        self.append(encoded[2:] + b"\n")
        self.assertEqual(read_log(self.path, cursor)["text"], "കോച്ചി\n")

    def test_utf8_across_chunk_boundary(self):
        cursor = read_log(self.path)["cursor"]
        text = "a" * (CHUNK_BYTES - 1) + "€" + " done\n"
        self.append(text.encode())
        first = read_log(self.path, cursor)
        self.assertNotIn("\ufffd", first["text"])
        second = read_log(self.path, first["cursor"])
        self.assertEqual(first["text"] + second["text"], text)

    def test_partial_line_and_invalid_bytes(self):
        self.append(b"partial\xff")
        first = read_log(self.path)
        self.assertEqual(first["text"], "partial\ufffd")
        self.append(b" continued\n")
        self.assertEqual(read_log(self.path, first["cursor"])["text"], " continued\n")

    def test_invalid_cursors_are_rejected(self):
        for cursor in ("../etc/passwd", "1:2:-1", "1:2:3:4", "1:2:3\n", "9" * 200, 1):
            with self.subTest(cursor=cursor), self.assertRaises(ValueError):
                read_log(self.path, cursor)

    def test_future_offset_resets(self):
        first = read_log(self.path)
        cursor = first["cursor"].rsplit(":", 1)[0] + ":99999"
        self.assertTrue(read_log(self.path, cursor)["reset"])

    def test_single_database_source_only(self):
        self.assertEqual(get_log_path({"db_name": "tenant", "logfile": str(self.path)}, "tenant"), str(self.path))
        self.assertEqual(get_log_path({"db_name": ["tenant"], "logfile": str(self.path)}, "tenant"), str(self.path))
        for names in (False, [], "", "tenant,other", ["tenant", "other"], "other"):
            with self.subTest(names=names), self.assertRaises(LogSourceError):
                get_log_path({"db_name": names, "logfile": str(self.path)}, "tenant")

    def test_missing_log_configuration_is_rejected(self):
        with self.assertRaises(LogSourceError):
            get_log_path({"db_name": ["tenant"], "logfile": False}, "tenant")

    @unittest.skipUnless(hasattr(os, "O_NOFOLLOW"), "Requires no-follow support")
    def test_symlink_source_is_rejected(self):
        link = self.path.with_suffix(".link")
        link.symlink_to(self.path)
        with self.assertRaises(OSError):
            read_log(link)

    def test_fifo_source_does_not_block(self):
        if not hasattr(os, "mkfifo"):
            self.skipTest("Requires POSIX FIFOs")
        fifo = self.path.with_suffix(".fifo")
        os.mkfifo(fifo)
        with self.assertRaises(LogSourceError):
            read_log(fifo)


if __name__ == "__main__":
    unittest.main(verbosity=2)
