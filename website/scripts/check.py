"""Check the built site offline, including fragments, canonical URLs and ZIP links."""
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree

root = Path(__file__).resolve().parents[1]
public = root / 'public'
origin = 'https://ghlutils.com'
version = json.loads((root.parent / 'manifest.json').read_text())['version']
archive = f'/ghl-utils-v{version}.zip'


class Page(HTMLParser):
    def __init__(self, file):
        super().__init__()
        self.file = file
        self.tags = []
        self.ids = set()
        self.schemas = []
        self.in_schema = False
        self.feed(file.read_text())
        self.close()

    def handle_starttag(self, name, attrs):
        attr = dict(attrs)
        self.tags.append((name, attr))
        if 'id' in attr:
            assert attr['id'] not in self.ids, (self.file, 'duplicate id', attr)
            self.ids.add(attr['id'])
        if name == 'script':
            self.in_schema = attr.get('type') == 'application/ld+json'
        if name == 'img':
            assert all(k in attr for k in ['alt', 'width', 'height']), attr

    def handle_endtag(self, name):
        if name == 'script':
            self.in_schema = False

    def handle_data(self, data):
        if self.in_schema:
            self.schemas.extend(json.loads(data)['@graph'])

    def values(self, tag, attr, **filters):
        return [a.get(attr) for t, a in self.tags
                if t == tag and all(a.get(k) == v for k, v in filters.items())]


pages = {('/' if f.stem == 'index' else '/' + f.stem): Page(f) for f in public.glob('*.html')}
urls = [loc.text for loc in ElementTree.parse(public / 'sitemap.xml').iterfind('.//{*}loc')]
assert len(urls) == len(set(urls))
assert set(urls) == {origin + path for path in pages if path != '/404'}
assert 'Sitemap: ' + origin + '/sitemap.xml' in (public / 'robots.txt').read_text()
links = {}
titles, descriptions = set(), set()
for path, page in pages.items():
    assert len(page.values('h1', 'id')) == 1, path
    assert '{{' not in page.file.read_text()
    if path == '/404':
        assert page.values('meta', 'content', name='robots') == ['noindex']
    else:
        assert page.values('link', 'href', rel='canonical') == [origin + path]
        assert page.values('meta', 'content', property='og:url') == [origin + path]
        assert page.schemas and not page.values('meta', 'content', name='robots')
        titles.update(page.values('meta', 'content', property='og:title'))
        descriptions.update(page.values('meta', 'content', name='description'))
    links[path] = set()
    for tag, attrs in page.tags:
        ref = attrs.get('href') or attrs.get('src')
        if not ref:
            continue
        target = urlsplit(urljoin(origin + path, ref))
        if target.hostname != 'ghlutils.com':
            assert target.scheme in ('https', 'mailto'), (path, ref)
            continue
        if target.path in pages:
            links[path].add(target.path)
            if target.fragment:
                assert target.fragment in pages[target.path].ids, (path, ref)
        else:
            assert (public / target.path[1:]).is_file(), (path, ref)
    if path in ('/', '/install'):
        assert [a['href'] for t, a in page.tags if t == 'a' and 'data-download' in a] == [archive]

assert len(titles) == len(descriptions) == len(urls)
seen, queue = set(), ['/']
while queue:
    path = queue.pop()
    seen.add(path)
    queue.extend(links[path] - seen)
assert seen == set(pages) - {'/404'}, 'Unlinked pages: ' + str(set(pages) - seen)
app, = [s for s in pages['/'].schemas if s['@type'] == 'SoftwareApplication']
assert app['softwareVersion'] == version and app['downloadUrl'] == origin + archive
assert archive + '.sha256' in pages['/install'].values('a', 'href')
for asset in (public / 'static').iterdir():
    assert asset.name.startswith(sha256(asset.read_bytes()).hexdigest()[:16] + '-')
assert (public / 'assets/social-preview.png').is_file()
print(f'PASS {len(urls)} reachable pages, 404, internal links, metadata, asset hashes and v{version} downloads')
