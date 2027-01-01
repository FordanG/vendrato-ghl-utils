"""Serve the generated site locally with extensionless links and real 404s."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

class Site(SimpleHTTPRequestHandler):
    def send_head(self):
        path = urlsplit(self.path).path
        if path != '/' and Path(self.translate_path(path) + '.html').is_file():
            self.path = path + '.html'
        if not Path(self.translate_path(self.path)).exists():
            self.send_response(404)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.end_headers()
            return Path(self.directory, '404.html').open('rb')
        return super().send_head()

if __name__ == '__main__':
    from functools import partial
    handler = partial(Site, directory=str(Path(__file__).resolve().parents[1] / 'public'))
    ThreadingHTTPServer(('127.0.0.1', 48732), handler).serve_forever()
