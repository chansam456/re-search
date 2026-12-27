import json
import os
from pathlib import Path
import time

import httpx


def save(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, allow_nan=False, separators=(",", ":")))
    temporary.replace(path)


def read(path: Path, default):
    try:
        return json.loads(path.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return default


class Client:
    def __init__(self, client):
        self.client = client
        self.next_request = {}
        self.blocked = set()

    def request(self, url, **kwargs):
        host = httpx.URL(url).host
        if host in self.blocked:
            raise httpx.RequestError(f"{host} unavailable")
        interval = {"export.arxiv.org": 3.1, "api.semanticscholar.org": 1.1}.get(host, .25)
        key = os.getenv("SEMANTIC_SCHOLAR_API_KEY")
        if host == "api.semanticscholar.org" and key:
            kwargs["headers"] = {"x-api-key": key}
        method = "POST" if "json" in kwargs else "GET"
        for attempt in range(3):
            delay = self.next_request.get(host, 0) - time.monotonic()
            if delay > 0:
                time.sleep(delay)
            self.next_request[host] = time.monotonic() + interval
            try:
                send = self.client.post if method == "POST" else self.client.get
                response = send(url, **kwargs)
            except httpx.TransportError:
                if attempt == 2:
                    self.blocked.add(host)
                    raise
                time.sleep(2 ** attempt)
                continue
            if response.status_code != 429 and response.status_code < 500:
                return response.raise_for_status()
            retry = response.headers.get("Retry-After", "")
            wait = int(retry) if retry.isdigit() else 2 ** attempt
            if attempt == 2 or wait > 30:
                self.blocked.add(host)
                response.raise_for_status()
            time.sleep(wait)
