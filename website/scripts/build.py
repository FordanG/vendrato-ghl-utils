"""Render the public pages and verify the ZIP. Only listed files may ship."""
from datetime import date
from hashlib import sha256
from html import escape
import json
from pathlib import Path
import re
import shutil
from string import Template
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
out = root / 'public'
build = root.parent / 'build-system'
origin = 'https://ghlutils.com'
repo = 'https://github.com/vendratolab/vendrato-ghl-utils'
publisher = {'@type': 'Organization', 'name': 'Vendrato', 'url': 'https://vendrato.com/'}
layout = Template((root / 'layout.html').read_text())
pages = json.loads((root / 'pages.json').read_text())
manifest = json.loads((root.parent / 'manifest.json').read_text())
version = manifest['version']
archive = f'ghl-utils-v{version}.zip'
digest = sha256((build / archive).read_bytes()).hexdigest()
if (build / (archive + '.sha256')).read_text().split() != [digest, archive]:
    raise ValueError('Release checksum mismatch')
with ZipFile(build / archive) as z:
    if z.testzip() or 'LICENSE' not in z.namelist() or json.loads(z.read('manifest.json')) != manifest:
        raise ValueError('Wrong package contents')

if out.exists():
    shutil.rmtree(out)
(out / 'assets').mkdir(parents=True)
(out / 'static').mkdir()
for name in [archive, archive + '.sha256']:
    shutil.copyfile(build / name, out / name)
shutil.copyfile(root / 'robots.txt', out / 'robots.txt')
# Keep the public version endpoint for old clients, without a blocking request per page.
(out / 'version.js').write_text("window.GHL_LATEST = " + json.dumps(
    {'version': version, 'zip': '/' + archive}) + ';\n')

# Cache only content-addressed assets permanently. Fingerprint CSS after its font.
assets = {}
def paths(text):
    for source, target in assets.items():
        text = text.replace(source, target)
    return text

for name in ['manrope.woff2', 'vendrato.webp', 'domain-setup.webp', 'favicon.svg', 'site.css',
             'site.js', 'demo.js', 'guide.js']:
    data = (root / 'assets' / name).read_bytes()
    if name.endswith('.css'):
        data = paths(data.decode()).encode()
    dest = 'static/' + sha256(data).hexdigest()[:16] + '-' + name
    (out / dest).write_bytes(data)
    assets['/assets/' + name] = '/' + dest
for name in ['Manrope-LICENSE.txt', 'social-preview.png']:
    shutil.copyfile(root / 'assets' / name, out / 'assets' / name)


def page_path(slug):
    return '/' if slug == 'index' else '/' + slug


def metadata(slug, info, body):
    if slug == '404':
        return '<meta name="robots" content="noindex">'
    url = origin + page_path(slug)
    description = info['description']
    article = 'topic' in info
    graph = []
    if slug == 'index':
        graph.append({'@type': 'WebSite', 'name': 'GHL Utils', 'url': url})
        graph.append({
            '@type': 'SoftwareApplication', 'name': 'GHL Utils', 'url': url,
            'softwareVersion': version, 'downloadUrl': origin + '/' + archive,
            'applicationCategory': 'BrowserApplication', 'author': publisher,
            'operatingSystem': 'Desktop Chrome, Microsoft Edge', 'description': description,
            'isAccessibleForFree': True, 'license': repo + '/blob/main/LICENSE',
            'featureList': ['Workflow search', 'Contact search', 'Audit log shortcuts',
                            'White-label domains', 'Bulk contact editing', 'Workflow CSV export'],
            'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'USD'}
        })
    else:
        items = [('GHL Utils', '/')]
        if article:
            items.append(('User guide', '/guide'))
            graph.append({'@type': 'TechArticle', 'headline': re.search('<h1>(.*?)</h1>', body)[1],
                          'description': description, 'author': publisher,
                          'mainEntityOfPage': url, 'image': origin + '/assets/social-preview.png',
                          **({'datePublished': info['published']} if 'published' in info else {})})
        items.append((info.get('topic', info['title'].split(' | ')[0]), page_path(slug)))
        graph.append({'@type': 'BreadcrumbList', 'itemListElement': [
            {'@type': 'ListItem', 'position': i, 'name': name, 'item': origin + path}
            for i, (name, path) in enumerate(items, 1)]})
    schema = json.dumps({'@context': 'https://schema.org', '@graph': graph},
                        ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c')
    fields = {'type': 'article' if article else 'website', 'site_name': 'GHL Utils',
              'title': info['title'], 'description': description, 'url': url,
              'image': origin + '/assets/social-preview.png', 'image:width': '1200',
              'image:height': '630', 'image:alt': 'GHL Utils by Vendrato'}
    tags = [f'<meta property="og:{k}" content="{escape(v)}">' for k, v in fields.items()]
    return '\n'.join([f'<link rel="canonical" href="{url}">', *tags,
                      '<meta name="twitter:card" content="summary_large_image">',
                      f'<script type="application/ld+json">{schema}</script>'])


for slug, info in pages.items():
    body = (root / 'pages' / (slug + '.html')).read_text().replace('{{version}}', version)
    if 'topic' in info:
        body = ('<nav class="crumbs" aria-label="Breadcrumb"><a href="/">GHL Utils</a>'
                '<a href="/guide">User guide</a><span aria-current="page">' +
                escape(info['topic']) + '</span></nav>\n' + body)
    script = {'index': 'demo', 'guide': 'guide'}.get(slug)
    markup = layout.substitute(
        title=escape(info['title']), description=escape(info['description']),
        metadata=metadata(slug, info, body), year=date.today().year,
        script=f'<script src="/assets/{script}.js" defer></script>' if script else '',
        layout='' if slug == 'index' else ' class="shell document"', body=body)
    (out / (slug + '.html')).write_text(paths(markup))

urls = [f'<url><loc>{origin}{page_path(s)}</loc></url>' for s in pages if s != '404']
(out / 'sitemap.xml').write_text('<?xml version="1.0" encoding="UTF-8"?>\n'
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    '\n'.join(urls) + '\n</urlset>\n')

# Keep existing inbound links working. Never silently substitute a different
# ZIP for a previously published open-source release and checksum.
rules = ['https://ghl-utils.flowkit.directory/* https://ghlutils.com/:splat 301!',
         '/index.html / 301!', f'/ghl-utils.zip /{archive} 302']
for slug in pages:
    if slug not in ('404', 'index'):
        rules.append(f'/{slug}.html /{slug} 301!')
for old in ['1.1', '1.2', '1.3', '1.3.1']:
    for suffix in ['', '.sha256']:
        rules.append(f'/ghl-utils-v{old}.zip{suffix} /{archive}{suffix} 302')
for old in ['1.4.1', '1.4.2']:
    for suffix in ['', '.sha256']:
        name = f'ghl-utils-v{old}.zip{suffix}'
        rules.append(f'/{name} {repo}/releases/download/v{old}/{name} 302')
for old in ['payment', 'payment-cancel', 'payment-success', 'payment-failure', 'refund']:
    rules.extend([f'/{old} /support 301', f'/{old}.html /support 301'])
(out / '_redirects').write_text('\n'.join(rules) + '\n')
print(f'Prepared {len(urls)} sitemap pages, a 404 page and {archive}.')
