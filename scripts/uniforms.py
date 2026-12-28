"""Codex (OpenAI) · Astra. Bake reviewed jersey facts into the existing card columns.

python3 scripts/uniforms.py --check
python3 scripts/uniforms.py --write

The existing calendar uses numeric comparisons, so 00 remains 0 in the number
column. A tiny separate table supplies the second digit to the raster and UI.
The source ledger is keyed to the exact season ID and contains no user data.
"""
import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
DATA = REPO / 'src' / 'data'
LEDGER = REPO / 'docs' / 'astra' / 'uniform-sources.tsv'


def reviewed():
    out = {}
    with LEDGER.open(encoding='utf8') as f:
        for r in csv.DictReader(f, delimiter='\t'):
            key = r['card_id']
            if key in out or not r['source'].startswith('https://'):
                raise ValueError(f'Duplicate or uncited {key}')
            digits = r['digits']
            if digits != '00' and (not digits.isdigit() or str(int(digits)) != digits or int(digits) > 99):
                raise ValueError(f'Invalid shirt number {key}')
            out[key] = (r['name'], int(r['previous']) if r['previous'] else None, digits)
    return out


def apply_uniforms(data):
    sport = data['sport']
    if sport not in ('nfl', 'nba'):
        return {}
    rows = {k: v for k, v in reviewed().items() if k.startswith(sport + ':')}
    doubles = defaultdict(list)
    c = data['cols']
    for i, player in enumerate(c['player']):
        pid, name = data['players'][player][:2]
        year = c['season'][i]
        team = data['teams'][c['team'][i]][0]
        key = f'{sport}:season:{year}:{pid}:{team}'
        if key not in rows:
            continue
        expected, previous, digits = rows.pop(key)
        if name != expected or c['num'][i] not in (previous, int(digits)):
            raise ValueError(f'Review the new name or number for {key}')
        c['num'][i] = int(digits)
        if digits == '00':
            doubles[pid].append(f'{year}:{team}')
    if rows:
        raise ValueError('No corresponding season for ' + ', '.join(rows))
    return {pid: sorted(stints) for pid, stints in sorted(doubles.items())}


def compact(data):
    return json.dumps(data, ensure_ascii=False, separators=(',', ':'))


def sync(write):
    changes = {}
    doubles = {}
    for sport in ('nba', 'nfl'):
        path = DATA / f'cards-{sport}.json'
        raw = path.read_text(encoding='utf8')
        data = json.loads(raw)
        nums = data['cols']['num']
        before = compact(nums)
        doubles[sport] = apply_uniforms(data)
        if before != compact(nums):
            # Keep every byte outside the jersey column untouched.
            prefix = '"num":'
            assert raw.count(prefix + before) == 1
            after = raw.replace(prefix + before, prefix + compact(nums))
            assert json.loads(after) == data
            changes[path] = after
    path = DATA / 'astra' / 'double-zero.json'
    text = compact(doubles) + '\n'
    if not path.exists() or path.read_text(encoding='utf8') != text:
        changes[path] = text
    if changes and not write:
        raise SystemExit('Stale uniform data. Review and run python3 scripts/uniforms.py --write')
    for path, content in changes.items():
        path.write_text(content, encoding='utf8')
        print('Updated', path.name)
    print(len(reviewed()), 'verified season records')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    cmd = parser.add_mutually_exclusive_group(required=True)
    cmd.add_argument('--check', action='store_true')
    cmd.add_argument('--write', action='store_true')
    sync(parser.parse_args().write)
