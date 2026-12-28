"""Import articles through a self-hosted Content Kit Passport client."""

import argparse
import http.client
import json
from pathlib import Path
import re
import sys
import time
from urllib.parse import urlencode, urlsplit
import uuid


class ClientError(Exception):
    pass


def canonical_url(url, path=""):
    try:
        parsed = urlsplit(url)
        port = parsed.port
    except ValueError as error:
        raise ClientError("Invalid HTTPS origin.") from error
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.path not in ((path,) if path else ("", "/"))
        or "?" in url
        or "#" in url
        or port == 0
        or not re.fullmatch(r"[A-Za-z0-9.-]+(?::[0-9]+)?", parsed.netloc)
    ):
        raise ClientError("Supply the HTTPS origin of the authorized site.")
    suffix = "" if port in (None, 443) else f":{port}"
    return f"https://{parsed.hostname}{suffix}{path}"


class Device:
    def __init__(self, origin, client):
        self.origin = canonical_url(origin)
        self.host = urlsplit(self.origin).netloc
        self.client = client
        self.token = None

    def request(
        self, path, body=None, content_type="application/x-www-form-urlencoded"
    ):
        # Deliberately do not follow redirects. No OAuth response is written to disk.
        headers = {"Accept": "application/json", "Content-Type": content_type}
        if path.startswith("/content-kit/device/"):
            if not self.token:
                raise ClientError("Connect the device first.")
            headers["Authorization"] = "Bearer " + self.token
        connection = http.client.HTTPSConnection(self.host, timeout=45)
        try:
            connection.request(
                "POST" if body is not None else "GET", path, body, headers
            )
            response = connection.getresponse()
            if response.status == 429:
                raise ClientError(
                    "Upload rate exceeded. Wait a minute and resume with the same batch ID."
                )
            if 300 <= response.status < 400:
                raise ClientError("Redirect refused. Confirm the site origin.")
            data = json.loads(response.read(1048576))
            if not isinstance(data, dict):
                raise ClientError("Unexpected server response.")
            return response.status, data
        except (ValueError, http.client.HTTPException, OSError) as error:
            raise ClientError(
                "Request failed. Check the site, network and batch status."
            ) from error
        finally:
            connection.close()

    def connect(self, sleep=time.sleep):
        status, start = self.request(
            "/oauth/device/code",
            urlencode({"client_id": self.client, "scope": "content:import"}).encode(),
        )
        uri = self.origin + "/oauth/device"
        if (
            status != 200
            or canonical_url(start.get("verification_uri", ""), "/oauth/device") != uri
            or not re.fullmatch(r"[A-Za-z0-9-]{4,32}", start.get("user_code", ""))
        ):
            raise ClientError(
                "Unrecognized device response. Verify the site and public client ID."
            )
        deadline = time.monotonic() + int(start["expires_in"])
        interval = max(1, int(start.get("interval", 5)))
        print(
            "Open",
            uri,
            "and confirm this code on your own device:",
            start["user_code"],
            file=sys.stderr,
        )
        form = urlencode(
            {
                "client_id": self.client,
                "device_code": start["device_code"],
                "grant_type": "urn:ietf:params:oauth:grant-type:device_code",
            }
        ).encode()
        while time.monotonic() + interval < deadline:
            sleep(interval)
            status, data = self.request("/oauth/token", form)
            if status == 200 and data.get("access_token"):
                self.token = data["access_token"]
                return
            error = data.get("error")
            if error == "slow_down":
                interval += 5
            elif error != "authorization_pending":
                raise ClientError(
                    error
                    if error in ("access_denied", "expired_token")
                    else "Pairing failed"
                )
        raise ClientError("expired_token")

    def upload(self, file, batch, position):
        key = uuid.uuid4().hex
        lines = []
        for field, value in (("batch", batch), ("position", position)):
            lines.append(
                f'--{key}\r\nContent-Disposition: form-data; name="{field}"\r\n\r\n{value}\r\n'.encode()
            )
        if re.search(r'["\\:\x00-\x1f]', file.name) or len(file.name) > 200:
            raise ClientError("Rename the file before uploading.")
        lines.append(
            (
                f'--{key}\r\nContent-Disposition: form-data; name="document"; filename="{file.name}"\r\n'
                "Content-Type: application/octet-stream\r\n\r\n"
            ).encode()
        )
        with file.open("rb") as stream:
            raw = stream.read(4194305)
        if len(raw) > 4194304:
            raise ClientError("File exceeds the 4 MiB limit.")
        lines.extend([raw, f"\r\n--{key}--\r\n".encode()])
        status, data = self.request(
            "/content-kit/device/imports",
            b"".join(lines),
            "multipart/form-data; boundary=" + key,
        )
        if status != 202:
            raise ClientError(
                f"Import stopped at position {position} (HTTP {status}). Check the batch before retrying."
            )
        return data

    def results(self, batch, sleep=time.sleep):
        previous = -1
        total = None
        for page in range(1, 101):
            if page == 56:
                sleep(61)
            status, data = self.request(
                f"/content-kit/device/batches/{batch}?page={page}"
            )
            if status != 200:
                raise ClientError(f"Cannot read the batch (HTTP {status}).")
            count = sum(int(n) for n in data["counts"].values())
            if total is None:
                total = count
            expected = min(100, total - (page - 1) * 100)
            positions, items = data["positions"], data["items"]
            if (
                data.get("batch") != batch
                or data.get("page") != page
                or count != total
                or not 1 <= total <= 10000
                or len(positions) != expected
                or len(items) != expected
            ):
                raise ClientError(
                    "Incomplete or changing batch. Query again when uploads finish."
                )
            for index, item in zip(positions, items):
                if type(index) is not int or not previous < index < 10000:
                    raise ClientError(
                        "Unexpected receipt order. Query the batch again."
                    )
                previous = index
                yield {**item, "batch": batch, "position": index}
            if total <= page * 100:
                return


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin")
    parser.add_argument("client", help="Public device client ID supplied by the site")
    parser.add_argument("files", nargs="*", type=Path)
    parser.add_argument(
        "--batch",
        type=uuid.UUID,
        help="Resume the same ordered upload, or query when no files are given",
    )
    args = parser.parse_args()
    if not args.batch and not args.files:
        parser.error("Supply input files or a batch ID.")
    if len(args.files) > 10000:
        parser.error("Maximum 10000 inputs.")
    for file in args.files:
        if (
            not file.is_file()
            or file.suffix.lower() not in (".zip", ".docx")
            or file.stat().st_size > 4194304
        ):
            parser.error(f"Expected a DOCX or individual ZIP up to 4 MiB: {file.name}")
    batch = str(args.batch or uuid.uuid4())
    print("Batch ID:", batch, file=sys.stderr)
    device = Device(args.origin, args.client)
    device.connect()
    if args.files:
        terminal = False
        for pos, file in enumerate(args.files):
            if pos and pos % 55 == 0:
                time.sleep(61)
            receipt = device.upload(file, batch, pos)
            print(json.dumps({**receipt, "batch": batch, "position": pos}), flush=True)
            if receipt["state"] in ("failed", "cancelled"):
                terminal = True
        if terminal:
            raise ClientError(
                "Some jobs failed or were cancelled. Review receipts and use a new batch for those files only."
            )
    else:
        for row in device.results(batch):
            print(json.dumps(row), flush=True)


if __name__ == "__main__":
    try:
        main()
    except (ClientError, OSError, ValueError, KeyError, TypeError) as exc:
        print(
            str(exc)
            if isinstance(exc, ClientError)
            else "Import stopped. Check your inputs and batch status.",
            file=sys.stderr,
        )
        sys.exit(1)
