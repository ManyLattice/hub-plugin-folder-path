"""folder-path: the page asks for a folder by its name and a few names inside it, the process finds it on disk with
Spotlight (mdfind) and answers the paths. The browser gives the page only a dropped folder's name, never its path."""
import http.server
import json
import os
import shutil
import subprocess
import sys
from urllib.parse import parse_qs, urlparse

WEB_PORT = int(os.environ.get("HUB_WEB_PORT", "8787"))
# page + 6: below 8801, where the core gives extra hubs their ports in pairs, and off the ports other plugins take
OFFSET = 6
PORT = WEB_PORT + OFFSET
HOME = os.path.expanduser("~")
MAX = 8  # at most this many candidates go back to the page


def _quote(s):
    return s.replace("\\", "\\\\").replace('"', '\\"')


def can_search():
    """Spotlight is only on macOS: elsewhere the page leaves a dropped folder to the core."""
    return sys.platform == "darwin" and shutil.which("mdfind") is not None


def mdfind(name, where=None):
    q = f'kMDItemFSName == "{_quote(name)}"c && kMDItemContentType == "public.folder"'
    cmd = ["mdfind"] + (["-onlyin", where] if where else []) + [q]
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=10).stdout
    except (OSError, subprocess.TimeoutExpired):
        return []
    return [p for p in out.splitlines() if p and os.path.basename(p) == name]


def score(path, kids):
    """How many of the dropped folder's inner names this folder has (and how many it lacks)."""
    try:
        have = set(os.listdir(path))
    except OSError:
        return -1
    return sum(1 for k in kids if k in have)


def tilde(path):
    return "~" + path[len(HOME):] if path == HOME or path.startswith(HOME + "/") else path


def find(name, kids):
    """The folders named `name` that hold all of `kids` (the page sends up to 40 inner names), best first. Without a full
    match, the ones with the most of them; an empty folder dropped (no kids) — every folder of that name."""
    name = os.path.basename(name.strip().rstrip("/"))
    if not name or name in (".", ".."):
        return []
    found = mdfind(name, HOME) or mdfind(name)
    ranked = [(score(p, kids), p) for p in found]
    ranked = [(s, p) for s, p in ranked if s >= 0]
    if kids:
        full = [p for s, p in ranked if s == len(kids)]
        if full:
            ranked = [(len(kids), p) for p in full]
        else:
            best = max((s for s, _ in ranked), default=0)
            ranked = [(s, p) for s, p in ranked if best and s == best]
    ranked.sort(key=lambda sp: (-sp[0], sp[1].count("/"), sp[1]))
    return [tilde(p) for _, p in ranked[:MAX]]


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def ours(self):
        origin = self.headers.get("Origin") or ""
        if origin in (f"http://127.0.0.1:{WEB_PORT}", f"http://localhost:{WEB_PORT}"):
            return origin
        self.reply(403, {"error": "только со страницы этого хаба"})
        return None

    def reply(self, code, body, origin=None):
        data = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Hub")
            self.send_header("Access-Control-Allow-Methods", "GET, POST")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        origin = self.ours()
        if origin:
            self.reply(200, {}, origin)

    def do_GET(self):
        origin = self.ours()
        if not origin:
            return
        if urlparse(self.path).path != "/info":
            return self.reply(404, {"error": "нет такого"}, origin)
        self.reply(200, {"spotlight": can_search()}, origin)

    def do_POST(self):
        origin = self.ours()
        if not origin:
            return
        if urlparse(self.path).path != "/find" or self.headers.get("X-Hub") != "1":
            return self.reply(404, {"error": "нет такого"}, origin)
        try:
            body = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 65536)) or b"{}")
        except ValueError:
            body = {}
        name = body.get("name") if isinstance(body.get("name"), str) else ""
        kids = [k for k in (body.get("kids") or []) if isinstance(k, str)][:40] if isinstance(body.get("kids"), list) else []
        self.reply(200, {"paths": find(name, kids)}, origin)


if __name__ == "__main__":
    print(f"folder-path: 127.0.0.1:{PORT}", flush=True)
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
