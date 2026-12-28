import io
import unittest
from pathlib import Path
from contextlib import redirect_stdout, redirect_stderr
from kit.device import Device, ClientError


class DeviceTests(unittest.TestCase):
    def setUp(self):
        self.client = Device("https://editor.example.org/", "demo")
        self.start = dict(
            verification_uri="https://editor.example.org/oauth/device",
            device_code="test-device",
            user_code="ABCD-EFGH",
            expires_in=600,
            interval=5,
        )

    def test_origin(self):
        for origin in (
            "http://example.org",
            "https://writer@example.org",
            "https://site.invalid/x",
            "https://site.invalid?query=1",
        ):
            with self.assertRaises(ClientError):
                Device(origin, "id")
        self.client.request = lambda *args, **kwargs: (
            200,
            self.start
            | dict(verification_uri="https://different.example.org/oauth/device"),
        )
        with self.assertRaises(ClientError):
            self.client.connect()

    def test_slowdown(self):
        replies = iter(
            [
                (200, self.start),
                (400, dict(error="authorization_pending")),
                (400, dict(error="slow_down")),
                (200, dict(access_token="test-private")),
            ]
        )
        waits = []
        self.client.request = lambda *args, **kwargs: next(replies)
        output = io.StringIO()
        with redirect_stdout(output), redirect_stderr(output):
            self.client.connect(sleep=waits.append)
        self.assertEqual(waits, [5, 5, 10])
        self.assertIn("ABCD-EFGH", output.getvalue())
        self.assertNotIn("test-private", output.getvalue())
        self.assertNotIn("test-device", output.getvalue())

    def test_denied_or_expired(self):
        for code in ("access_denied", "expired_token"):
            replies = iter([(200, self.start), (400, dict(error=code))])
            self.client.request = lambda *args, **kwargs: next(replies)
            with (
                redirect_stderr(io.StringIO()),
                self.assertRaisesRegex(ClientError, code),
            ):
                self.client.connect(sleep=lambda seconds: None)

    def test_upload(self):
        self.client.token = "synthetic"
        calls = []

        def request(path, body, content_type):
            calls.append((path, body, content_type))
            return 202, {"jobId": "job", "state": "queued"}

        self.client.request = request
        receipt = self.client.upload(Path("fixtures/runs-basic.docx"), "batch", 2)
        self.assertEqual(receipt["state"], "queued")
        path, body, ctype = calls[0]
        self.assertEqual(path, "/content-kit/device/imports")
        self.assertIn("multipart/form-data", ctype)
        self.assertIn(b"runs-basic.docx", body)
        self.assertIn(b'name="position"', body)
        self.assertIn(b'name="document"', body)

    def test_equivalent_origin(self):
        client = Device("https://Editor.EXAMPLE.org:443", "demo")
        self.assertEqual(client.origin, "https://editor.example.org")
        self.assertEqual(
            Device("https://Example.org:8443", "demo").origin,
            "https://example.org:8443",
        )
        for bad in ("https://editor.example.org:0", "https://example.org:99999"):
            with self.assertRaises(ClientError):
                Device(bad, "demo")
        client.request = lambda *args: (
            200,
            self.start
            | dict(verification_uri="https://editor.example.org:8443/oauth/device"),
        )
        with self.assertRaises(ClientError):
            client.connect()

    def test_large_query(self):
        pauses = []

        def answer(path):
            page = int(path.split("=")[-1])
            pos = list(range((page - 1) * 100, page * 100))
            return 200, dict(
                batch="batch",
                page=page,
                positions=pos,
                items=[dict(state="queued", jobId=str(n)) for n in pos],
                counts={"queued": 10000},
            )

        self.client.request = answer
        rows = list(self.client.results("batch", sleep=pauses.append))
        self.assertEqual([r["position"] for r in rows], list(range(10000)))
        self.assertEqual(pauses, [61])

    def test_incomplete_page(self):
        self.client.request = lambda path: (
            200,
            dict(
                batch="batch",
                page=1,
                positions=[0, 1],
                items=[dict(state="queued", jobId="one")],
                counts={"queued": 2},
            ),
        )
        with self.assertRaises(ClientError):
            list(self.client.results("batch"))

    def test_replay_terminal_receipts(self):
        from kit.device import main
        from unittest.mock import patch

        for state in ("cancelled", "failed"):
            logs = io.StringIO()
            with (
                patch(
                    "sys.argv",
                    [
                        "device.py",
                        "https://editor.example.org",
                        "client",
                        "fixtures/image-inline.docx",
                    ],
                ),
                patch.object(Device, "connect"),
                patch.object(
                    Device, "upload", return_value=dict(state=state, jobId="one")
                ),
                redirect_stdout(logs),
                redirect_stderr(io.StringIO()),
                self.assertRaisesRegex(ClientError, "new batch"),
            ):
                main()
            self.assertIn(state, logs.getvalue())
