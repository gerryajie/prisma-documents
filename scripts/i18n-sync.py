#!/usr/bin/env python3
"""
Dictionary sync for the trilingual UI (D-035). Source keys = Indonesian strings passed to t(), msg() or pageTitle()
in src/ (same regex as tests/i18n.test.ts).

  python3 scripts/i18n-sync.py missing            -> JSON list of keys without an EN or ZH entry
  python3 scripts/i18n-sync.py apply new.json     -> adds {"key": ["en", "zh"], ...}, drops stale entries, rewrites both files
  python3 scripts/i18n-sync.py prune              -> only drops stale entries
"""
import json, os, re, sys

ROOT = os.path.join(os.path.dirname(__file__), '..')
SRC = os.path.join(ROOT, 'src')
FILES = {'en': os.path.join(SRC, 'i18n/messages/en.ts'), 'zh': os.path.join(SRC, 'i18n/messages/zh.ts')}
KEY_RE = re.compile(r"""\b(?:t|msg|pageTitle)\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)")""")
ENTRY_RE = re.compile(r'^  (".*"): (".*"),$')


def source_keys():
    keys, order = set(), []
    for d, dirs, files in os.walk(SRC):
        dirs[:] = sorted(x for x in dirs if x != 'messages')
        for name in sorted(files):
            if not re.search(r'\.tsx?$', name): continue
            for m in KEY_RE.finditer(open(os.path.join(d, name), encoding='utf8').read()):
                k = re.sub(r'\\(.)', r'\1', m.group(1) if m.group(1) is not None else m.group(2))
                if k not in keys: keys.add(k); order.append(k)
    return keys, order


def read(path):
    head, entries, tail, state = [], {}, [], 'head'
    for line in open(path, encoding='utf8').read().split('\n'):
        m = ENTRY_RE.match(line)
        if state == 'head' and not m: head.append(line); continue
        if m and state in ('head', 'body'): state = 'body'; entries[json.loads(m.group(1))] = json.loads(m.group(2)); continue
        state = 'tail'; tail.append(line)
    return head, entries, tail


def write(path, head, entries, tail):
    body = [f'  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)},' for k, v in entries.items()]
    open(path, 'w', encoding='utf8').write('\n'.join(head + body + tail))


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'missing'
    keys, order = source_keys()
    dicts = {loc: read(p) for loc, p in FILES.items()}
    if cmd == 'missing':
        print(json.dumps([k for k in order if any(k not in dicts[l][1] for l in dicts)], ensure_ascii=False, indent=1)); return
    new = json.load(open(sys.argv[2], encoding='utf8')) if cmd == 'apply' else {}
    for i, loc in enumerate(('en', 'zh')):
        head, entries, tail = dicts[loc]
        entries = {k: v for k, v in entries.items() if k in keys}
        for k, pair in new.items():
            if k in keys: entries[k] = pair[i]
        write(FILES[loc], head, entries, tail)
    left = [k for k in order if any(k not in read(p)[1] for p in FILES.values())]
    print(f'{len(keys)} source strings; still missing: {len(left)}')
    for k in left: print('  -', k)


main()
