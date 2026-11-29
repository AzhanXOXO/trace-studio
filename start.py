"""Run Trace Studio on localhost with the Python standard library."""
import argparse
import json
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from syntax_tools import ExpressionError
from workbench import ASSIGNED, compile_project, run_word

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
GUIDE = ROOT / "Project_13_Report_and_Code_Guide.pdf"
MIME = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
        ".woff2": "font/woff2", ".pdf": "application/pdf", ".svg": "image/svg+xml"}
ASSETS = {"/" + path.relative_to(WEB).as_posix(): path for path in WEB.rglob("*")
          if path.is_file() and path.suffix in MIME}
ASSETS.update({"/": WEB / "index.html", "/guide.pdf": GUIDE})


class StudioHandler(BaseHTTPRequestHandler):
    def reply(self, status, body, mime):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def reply_json(self, status, value):
        self.reply(status, json.dumps(value, ensure_ascii=False).encode("utf-8"),
                   "application/json; charset=utf-8")

    def do_GET(self):
        route = urlsplit(self.path).path
        if route == "/api/assigned":
            self.reply_json(200, compile_project(ASSIGNED))
            return
        file = ASSETS.get(route)
        if file and file.is_file():
            self.reply(200, file.read_bytes(), MIME[file.suffix])
        else:
            self.send_error(404)

    def do_POST(self):
        route = urlsplit(self.path).path
        if route not in ("/api/build", "/api/trace"):
            self.send_error(404)
            return
        if self.headers.get_content_type() != "application/json":
            self.reply_json(415, {"error": "Send the expression as JSON."})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 8192:
                raise ValueError("Request size is outside the supported range.")
            request = json.loads(self.rfile.read(size))
            if not isinstance(request, dict) or not isinstance(request.get("expression"), str):
                raise ValueError("Enter a regular expression.")
            compiled = compile_project(request["expression"])
            if route == "/api/trace":
                if not isinstance(request.get("word"), str):
                    raise ValueError("Enter a test string.")
                result = run_word(compiled, request["word"])
            else:
                result = compiled
            self.reply_json(200, result)
        except ExpressionError as err:
            self.reply_json(400, {"error": str(err), "position": err.position})
        except (ValueError, RecursionError) as err:
            self.reply_json(400, {"error": str(err)})

    def log_message(self, *_):
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=0, help="Default: pick an available local port")
    parser.add_argument("--no-browser", action="store_true", help="Print the address without opening a tab")
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), StudioHandler) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"Trace Studio | Azhan Masood | Project 13\n\nOpen {url}\n"
              "Keep this window open. Press Ctrl+C here to stop.", flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
