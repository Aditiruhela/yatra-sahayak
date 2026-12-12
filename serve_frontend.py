"""Serve only approved frontend assets on loopback; never serve secrets or Python files."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
ALLOWED = {p.name for pattern in ('*.html', '*.js', '*.css') for p in ROOT.glob(pattern)} | {'lib/qrcode.js'}

class FrontendHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_head(self):
        path = urlsplit(self.path).path.lstrip('/') or 'index.html'
        if path not in ALLOWED:
            self.send_error(404)
            return None
        self.path = '/' + path
        return super().send_head()

if __name__ == '__main__':
    print('Frontend: http://localhost:5500 — local prototype only')
    ThreadingHTTPServer(('127.0.0.1', 5500), FrontendHandler).serve_forever()
