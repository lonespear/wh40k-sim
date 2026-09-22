#!/usr/bin/env python3
"""
Local server for Grimdark Tabletop.

    python serve.py            # http://127.0.0.1:8731

This is how you run the app. It used to be optional -- the docstring here said so for a
long time -- but it is not any more: the page fetches eight JSON files at runtime
(compendium index, armies, mission primaries and secondaries, terrain layouts, points,
pre-made lists), and a browser blocks fetch from a file:// origin. Opened directly,
index.html loads and then has no armies, no missions and no compendium, which reads as
corrupted data rather than as a missing server.

It also does two things a static file server cannot:

Why it exists
-------------
New Recruit's list endpoint

    https://www.newrecruit.eu/api/rpc?m=open_share_link&key=<code>

sends no Access-Control-Allow-Origin header, so a browser refuses to let the
page read the response cross-origin. This script serves the app and exposes a
same-origin proxy at /nr/<code>, which sidesteps the problem.

It also exposes the Munitorum Field Manual updater:
  GET  /mfm/check   -> is a newer points version available?
  POST /mfm/update  -> re-run tools/update_mfm.py and refresh data/mfm.json

Usage
-----
    python serve.py            # http://127.0.0.1:8731
    python serve.py 9000       # custom port

Only /nr/<share-code> is proxied, and only to newrecruit.eu — it is not an
open relay. Nothing is logged or stored.
"""

import http.server
import socketserver
import json
import os
import re
import subprocess
import time
import sys
import urllib.error
import urllib.parse
import urllib.request

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8731
ROOT = os.path.dirname(os.path.abspath(__file__))
UPSTREAM = "https://www.newrecruit.eu/api/rpc?m=open_share_link&key={}"
CODE_RE = re.compile(r"^[A-Za-z0-9_-]{1,32}$")


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def do_GET(self):
        if self.path.startswith("/nr/"):
            return self.proxy_newrecruit(self.path[4:].split("?")[0])
        if self.path.rstrip("/") == "/mfm/check":
            return self.run_mfm(["--check"], check=True)
        return super().do_GET()

    def do_POST(self):
        if self.path.rstrip("/") == "/mfm/update":
            return self.run_mfm([])
        if self.path.rstrip("/") == "/rec":
            return self.save_recording()
        return self.fail(404, '{"error":"not found"}')

    def save_recording(self):
        """Write a game transcript from js/record.js to data/recordings/.

        Local only, like everything else here: the server binds 127.0.0.1 and
        this writes one file per battle under data/recordings/, which is
        gitignored along with the rest of data/. The filename comes from the
        seed and the clock, never from anything in the request body -- a
        client-supplied name is a path-traversal waiting to happen.
        """
        try:
            n = int(self.headers.get("Content-Length") or 0)
            if n <= 0 or n > 32 * 1024 * 1024:
                return self.fail(413, '{"error":"empty or oversized recording"}')
            raw = self.rfile.read(n)
            doc = json.loads(raw.decode("utf-8"))
        except Exception as e:
            return self.fail(400, json.dumps({"error": "bad recording: %s" % e}))

        seed = doc.get("seed")
        if not isinstance(seed, int):
            return self.fail(400, '{"error":"a recording must carry its seed, or it cannot be replayed"}')

        out = os.path.join(ROOT, "data", "recordings")
        os.makedirs(out, exist_ok=True)
        name = "demo-%d-%d.json" % (seed, int(time.time() * 1000))
        with open(os.path.join(out, name), "w", encoding="utf-8") as f:
            f.write(json.dumps(doc))
        body = json.dumps({"saved": name, "actions": len(doc.get("actions") or [])})
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body.encode("utf-8"))

    def run_mfm(self, extra, check=False):
        """Run tools/update_mfm.py and report the result as JSON."""
        script = os.path.join(ROOT, "tools", "update_mfm.py")
        if not os.path.exists(script):
            return self.fail(500, '{"error":"tools/update_mfm.py is missing"}')
        try:
            p = subprocess.run([sys.executable, script] + extra,
                               capture_output=True, text=True, timeout=300, cwd=ROOT)
        except subprocess.TimeoutExpired:
            return self.fail(504, '{"error":"update timed out"}')
        out = (p.stdout or "") + (p.stderr or "")
        # --check exits 2 when an update is available; that is not an error
        okay = p.returncode == 0 or (check and p.returncode == 2)
        payload = json.dumps({
            "ok": okay,
            "updateAvailable": check and p.returncode == 2,
            "output": out.strip()[-4000:],
            "error": None if okay else "update_mfm.py exited %d" % p.returncode,
        })
        return self.fail(200 if okay else 500, payload)

    def proxy_newrecruit(self, code):
        code = urllib.parse.unquote(code).strip()
        if not CODE_RE.match(code):
            return self.fail(400, '{"error":"bad share code"}')
        req = urllib.request.Request(
            UPSTREAM.format(urllib.parse.quote(code)),
            headers={
                "Accept": "application/json, text/plain, */*",
                "User-Agent": "grimdark-tabletop-local-proxy",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read()          # bytes straight through — no re-encoding
        except urllib.error.HTTPError as e:
            return self.fail(e.code, '{"error":"upstream HTTP %d"}' % e.code)
        except Exception as e:
            return self.fail(502, '{"error":"could not reach newrecruit.eu: %s"}'
                             % str(e).replace('"', "'"))

        if body.strip() in (b"null", b""):
            return self.fail(404, '{"error":"no list found for that code"}')

        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def fail(self, code, msg):
        data = msg.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def end_headers(self):
        # Development server: never let the browser reuse a stale script. A bare
        # "no-cache" still allows a conditional request, and Chrome was happily
        # serving an old js/data.js after an edit.
        if not self.path.startswith("/nr/"):
            self.send_header("Cache-Control", "no-store, must-revalidate")
        super().end_headers()

    def log_message(self, fmt, *args):
        if self.path.startswith("/nr/"):
            sys.stderr.write("  proxy %s -> %s\n" % (self.path, args[1] if len(args) > 1 else "?"))



class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == "__main__":
    with Server(("127.0.0.1", PORT), Handler) as httpd:
        print("Grimdark Tabletop  ->  http://127.0.0.1:%d/" % PORT)
        print("New Recruit URL import enabled via /nr/<share-code>")
        print("Ctrl+C to stop.")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nstopped.")
