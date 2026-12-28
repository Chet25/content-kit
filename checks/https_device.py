"""Local Python-to-Passport rehearsal. Disposable user, database and TLS certificate."""

from http.server import BaseHTTPRequestHandler, HTTPServer
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import uuid

ROOT = Path(__file__).resolve().parents[1]
ROUTER = ROOT / "checks/https_router.php"


class Relay(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        conn = HTTPConnection("127.0.0.1", self.server.backend, timeout=20)
        try:
            body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            conn.request(self.command, self.path, body, dict(self.headers))
            res = conn.getresponse()
            self.send_response(res.status)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(res.read())
        finally:
            conn.close()

    do_POST = do_GET


def run(tmp, server):
    cert, key = tmp / "cert.pem", tmp / "key.pem"
    subprocess.run(
        [
            "openssl",
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-keyout",
            key,
            "-out",
            cert,
            "-days",
            "1",
            "-subj",
            "/CN=localhost",
            "-addext",
            "subjectAltName=IP:127.0.0.1",
        ],
        check=True,
        stderr=subprocess.PIPE,
    )
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(cert, key)
    server.socket = tls.wrap_socket(server.socket, server_side=True)
    origin = f"https://127.0.0.1:{server.server_port}"
    env = dict(
        os.environ,
        KIT_LAB=str(tmp),
        KIT_VENDOR=str(Path(sys.argv[1]).resolve()),
        APP_URL=origin,
        SSL_CERT_FILE=str(cert),
        CONTENT_KIT_PYTHON=sys.executable,
        CONTENT_KIT_CONVERTER=str(ROOT / "kit/import_docx.py"),
    )

    def php(action, data=""):
        return subprocess.run(
            ["php", ROUTER, action],
            input=data,
            text=True,
            env=env,
            cwd=tmp,
            timeout=30,
            capture_output=True,
            check=True,
        ).stdout.strip()

    client = php("init")
    batch = str(uuid.uuid4())

    def cli(*files, expected=0):
        with subprocess.Popen(
            [
                sys.executable,
                ROOT / "kit/device.py",
                origin,
                client,
                *files,
                "--batch",
                batch,
            ],
            env=env,
            cwd=tmp,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        ) as proc:
            try:
                assert proc.stderr.readline().strip() == "Batch ID: " + batch
                prompt = proc.stderr.readline().strip()
                assert prompt.startswith("Open " + origin + "/oauth/device "), (
                    "Pairing prompt missing"
                )
                assert php("approve", prompt.split()[-1]) == "approved"
                out, err = proc.communicate(timeout=35)
                assert proc.returncode == expected, (proc.returncode, err[:140])
                return [json.loads(row) for row in out.splitlines()]
            finally:
                if proc.poll() is None:
                    proc.kill()

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        server.backend = sock.getsockname()[1]
    with subprocess.Popen(
        ["php", "-S", f"127.0.0.1:{server.backend}", ROUTER],
        env=env,
        cwd=tmp,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    ) as backend:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            for _ in range(100):
                try:
                    with socket.create_connection(
                        ("127.0.0.1", server.backend), timeout=0.2
                    ):
                        break
                except OSError:
                    time.sleep(0.05)
            doc = ROOT / "fixtures/image-inline.docx"
            sent = cli(doc, doc)
            assert [r["position"] for r in sent] == [0, 1]
            assert php("work") == "2"
            php("seed")
            rows = cli()
            assert [r["position"] for r in rows] == list(range(101))
            assert len({r["jobId"] for r in rows}) == 101
            assert all(r["state"] == "cancelled" for r in rows[2:])
            replay = cli(doc, doc, doc, expected=1)
            assert replay == rows[:3]
            rows = rows[:2]
            assert [r["jobId"] for r in sent] == [r["jobId"] for r in rows]
            assert [r["state"] for r in rows] == ["succeeded", "skipped"], rows
            assert rows[0]["draftId"] == rows[1]["draftId"]
            print(
                "PASS HTTPS pairing, multipart DOCX, queue, duplicate, 101 results and cancelled replay"
            )
        finally:
            backend.terminate()
            server.shutdown()


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run without -O")
    with (
        tempfile.TemporaryDirectory() as folder,
        HTTPServer(("127.0.0.1", 0), Relay) as httpd,
    ):
        run(Path(folder), httpd)
