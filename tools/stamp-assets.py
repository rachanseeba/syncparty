#!/usr/bin/env python3
"""Cache-bust the show pages: turnonthevibe.party tells browsers to keep JS and
CSS for 4 hours, while HTML is always re-fetched. Each page gets an import map
that points every module at ?v=<stamp>, and its stylesheets get the same
stamp, so a deploy never mixes a new page with old cached modules.

Run before committing changes to js/ or css/:  python3 tools/stamp-assets.py
"""
import os, re, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = ['show.html', 'grid.html', 'finale.html', 'author.html', 'sim.html']
stamp = sys.argv[1] if len(sys.argv) > 1 else time.strftime('%Y%m%d%H%M%S')

mods = ['js/supabase.js'] + sorted('js/show/' + f for f in os.listdir(os.path.join(ROOT, 'js/show')) if f.endswith('.js'))
entries = ',\n'.join(f'  "./{m}": "./{m}?v={stamp}"' for m in mods)
imap = f'<script type="importmap" data-stamp>\n{{"imports": {{\n{entries}\n}}}}\n</script>'

for page in PAGES:
    path = os.path.join(ROOT, page)
    s = open(path).read()
    s = re.sub(r'<script type="importmap" data-stamp>.*?</script>\n?', '', s, flags=re.S)
    s = re.sub(r'(href="css/[\w.-]+\.css)(\?v=\w+)?"', rf'\1?v={stamp}"', s)
    # the import map must come before any module script: put it right after <head>'s charset meta
    s = s.replace('<meta charset="UTF-8">', '<meta charset="UTF-8">\n' + imap, 1)
    open(path, 'w').write(s)
print('stamped', stamp, 'into', ', '.join(PAGES))
