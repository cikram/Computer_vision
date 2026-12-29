"""Small local web server for the app. Only this computer can reach it.

    python serve.py            opens http://localhost:8765
    python serve.py --no-open  same, without opening the browser
"""
import sys
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORTS = range(8765, 8775)


class Handler(SimpleHTTPRequestHandler):
    # Windows sometimes maps .js to text/plain, which browsers refuse to run
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm",
        ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, *args):
        pass


class Server(ThreadingHTTPServer):
    allow_reuse_address = False  # on Windows, True would let two servers share a port


def main():
    handler = partial(Handler, directory=str(Path(__file__).resolve().parent))
    for port in PORTS:
        try:
            server = Server(("127.0.0.1", port), handler)
            break
        except OSError:
            continue
    else:
        sys.exit("No free port between 8765 and 8774.")
    url = f"http://localhost:{port}"
    print(f"Iris is running at {url}\nKeep this window open. Press Ctrl+C to stop.", flush=True)
    if "--no-open" not in sys.argv:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("Stopped.")


if __name__ == "__main__":
    main()
