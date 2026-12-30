#!/usr/bin/env python3
"""One folder with everything a store release needs, for a person or a computer-use agent (macOS).

    python3 scripts/release-folder.py OUT_FOLDER

    pawnshot-<version>.zip   the package (built now)
    extension/               the same files unpacked, for "Load unpacked"
    demo.html, article.html  our own pages: a chess video to follow, a picture to scan (scripts/store-demo.py)
    fields.html              every text of the dashboard with a Copy button
    upload/                  icon and promo tiles; the screenshots and demo.mov land here too
    *.command                double-click: start the local server, take shot 1-5, record the video
"""
import html
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
REPO = 'https://github.com/vaibhav2740/chrome-extensions'
PORT = 8123

SHOTS = [
    ('1-follow', 'The board follows the video, move by move'),
    ('2-snapshot', 'Scan any board: videos, screenshots, pictures'),
    ('3-bar', 'Just the eval bar, beside any stream'),
    ('4-fairplay', 'Fair play: locked during live games and puzzles'),
    ('5-plans', 'Free to use. Pay once for unlimited Follow'),
]

read = lambda *p: open(os.path.join(ROOT, *p), encoding='utf-8').read()


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace('-', '_'), os.path.join(HERE, name + '.py'))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def from_guide():
    """The dashboard texts, taken from PUBLISHING.md so that there is one place to change them."""
    guide = read('PUBLISHING.md')
    flat = lambda t: re.sub(r'\s+', ' ', t).strip()

    def quoted(label):
        m = re.search(r'\*\*' + re.escape(label) + r':\*\*\s+"([^"]+)"', guide)
        if not m:
            raise SystemExit(f'PUBLISHING.md: no text for {label}')
        return flat(m.group(1))

    tests = re.search(r'\*\*Test instructions\*\*.*?```\n(.*?)```', guide, re.S).group(1).strip()
    return [
        ('Store listing', [
            ('Description', read('store', 'description.txt').strip(), ''),
            ('Category', 'Education', 'choose it in the list'),
            ('Language', 'English', 'choose it in the list'),
            ('Homepage URL', f'{REPO}/tree/main/board-analyzer', ''),
            ('Support URL', f'{REPO}/issues', ''),
            ('Official URL', '', 'leave it empty'),
            ('Mature content', '', 'No / off'),
        ]),
        ('Privacy', [
            ('Single purpose', quoted('Single purpose'), ''),
            ('activeTab', quoted('activeTab'), ''),
            ('scripting', quoted('scripting'), ''),
            ('storage', quoted('storage'), ''),
            ('Host permission', quoted('Host permission (optional, api.gumroad.com)'), ''),
            ('Remote code', '', 'No, I am not using remote code'),
            ('Data usage', '', 'tick exactly three: Personally identifiable information, Authentication information, Website content'),
            ('Privacy policy URL', f'{REPO}/blob/main/board-analyzer/PRIVACY.md', ''),
        ]),
        ('Distribution', [
            ('Visibility', '', 'Public'),
            ('Regions', '', 'All regions'),
        ]),
        ('Test instructions', [
            ('Additional instructions', tests, 'the owner replaces the "Test key" line, or deletes it'),
        ]),
        ('YouTube (the demo video)', [
            ('Title', 'Pawnshot: a chess board that follows the video', ''),
            ('YouTube description', 'Pawnshot is a Chrome extension that keeps an analysis board in step with a chess video, move by move, with '
             'Stockfish running on your own computer. It locks itself during live games and rated puzzles.\n\n'
             f'Source code: {REPO}/tree/main/board-analyzer\n\nGame in the video: Morphy against Duke Karl and Count Isouard, Paris 1858.', ''),
            ('Audience', '', 'No, it is not made for kids'),
        ]),
    ]


CSS = ''':root { color-scheme: light; }
body { margin: 0; background: #f4f5f8; color: #1b1d26; font: 16px/1.55 -apple-system, system-ui, sans-serif; }
main { width: 836px; margin: 28px 0 40px 40px; }
h1 { font-size: 28px; line-height: 1.2; margin: 0 0 6px; }
h2 { font-size: 19px; margin: 30px 0 8px; }
'''


def fields_page():
    out, n = [], 0
    for tab, rows in from_guide():
        out.append(f'<h2>{html.escape(tab)}</h2>')
        for label, value, note in rows:
            n += 1
            head = f'<b>{html.escape(label)}</b>' + (f' <i>{html.escape(note)}</i>' if note else '')
            body = f'<button data-for="f{n}">Copy: {html.escape(label)}</button><pre id="f{n}">{html.escape(value)}</pre>' if value else ''
            out.append(f'<section>{head}{body}</section>')
    return f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Pawnshot: store fields</title><style>{CSS}
section {{ position: relative; background: #fff; border-radius: 12px; padding: 12px 14px; margin: 8px 0; }}
i {{ color: #5a6072; }}
pre {{ white-space: pre-wrap; font: 13px/1.5 ui-monospace, monospace; margin: 8px 0 0; max-height: 170px; overflow: auto; }}
button {{ position: absolute; top: 8px; right: 10px; font: inherit; font-size: 13px; padding: 5px 12px; border: 0; border-radius: 8px; background: #0b6b5d; color: #fff; cursor: pointer; }}
</style></head><body><main><h1>Texts for the Chrome Web Store</h1>
<p>Click Copy, go to the dashboard tab, click into the field, select all, paste.</p>
{chr(10).join(out)}
</main><script>
document.querySelectorAll('button').forEach((b) => {{
  const label = b.textContent;
  b.onclick = async () => {{
    await navigator.clipboard.writeText(document.getElementById(b.dataset.for).textContent);
    b.textContent = 'Copied'; setTimeout(() => {{ b.textContent = label; }}, 2000);
  }};
}});
</script></body></html>
'''


def command(path, lines):
    open(path, 'w').write('#!/bin/sh\n' + '\n'.join(lines) + '\n')
    os.chmod(path, 0o755)


def main(out):
    out = os.path.abspath(os.path.expanduser(out))
    up = os.path.join(out, 'upload')
    os.makedirs(up, exist_ok=True)
    fields = fields_page()  # first: it stops the build when a text is missing
    subprocess.run(['sh', os.path.join(HERE, 'pack.sh')], check=True)
    name = f"pawnshot-{json.loads(read('manifest.json'))['version']}.zip"
    shutil.copy(os.path.join(ROOT, '..', name), os.path.join(out, name))
    shutil.rmtree(os.path.join(out, 'extension'), ignore_errors=True)
    subprocess.run(['unzip', '-q', os.path.join(out, name), '-d', os.path.join(out, 'extension')], check=True)
    for f in ('icon-128.png', 'promo-small-440x280.png', 'promo-marquee-1400x560.png'):
        shutil.copy(os.path.join(ROOT, 'store', f), up)
    load('store-demo').main(out)
    open(os.path.join(out, 'fields.html'), 'w', encoding='utf-8').write(fields)

    q = lambda s: "'" + s.replace("'", "'\\''") + "'"
    py, tool = q(sys.executable), q(os.path.join(HERE, 'store-shot.py'))
    command(os.path.join(out, 'Start server.command'), [
        f'cd {q(out)}', f'echo "Leave this window open. Pages: http://127.0.0.1:{PORT}/demo.html  article.html  fields.html"',
        f'exec {py} -m http.server {PORT} --bind 127.0.0.1'])
    command(os.path.join(out, 'Window size.command'), [f'{py} {tool} size && echo DONE'])
    for shot, caption in SHOTS:
        made = q(os.path.join(ROOT, 'store', 'screenshots', shot + '.png'))
        command(os.path.join(out, f'Shot {shot}.command'), [f'{py} {tool} {shot} {q(caption)} && cp {made} {q(up)} && echo DONE'])
    command(os.path.join(out, 'Record video.command'), [
        f'{py} {tool} video 60 && cp {q(os.path.join(ROOT, "store", "demo.mov"))} {q(up)} && echo DONE'])
    print(f'ready: {out}')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    main(sys.argv[1])
