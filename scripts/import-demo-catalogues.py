"""Refresh the read-only demo extracts. See ehr/README.md for the source files."""
import csv
import json
import re
import sys
from datetime import date, datetime
from pathlib import Path
from urllib.parse import urlsplit

source = Path(sys.argv[1])
output = Path(sys.argv[2])
snapshot = date(2026, 12, 12)


def clean(value):
    return ' '.join(str(value).split())


def concepts(filename):
    data = json.loads((source / filename).read_text(encoding='utf-8-sig'))

    def walk(items):
        for item in items:
            props = {p['code']: p.get('valueCode', p.get('valueString')) for p in item['property']}
            if props['status'] == 'active':
                yield item['code'], clean(item['display']), props
            yield from walk(item.get('concept', []))

    return walk(data['concept'])


def services():
    from openpyxl import load_workbook
    sheet = load_workbook(source / 'toru_2026jul_1.xlsx', read_only=True, data_only=True)['Teenused']
    rows = sheet.values
    assert next(rows)[:4] == ('HKKOOD', 'SAP_HKKOOD', 'NIMETUS', 'HIND')
    for code, _, name, price, _, start, end, _, group, *_ in rows:
        if isinstance(start, str):
            start = datetime.strptime(start, '%d.%m.%Y')
        if start.date() <= snapshot and (not end or end.date() >= snapshot):
            yield [clean(code), clean(name), price, group, start.date().isoformat(), end.date().isoformat() if end else '']


def medicines():
    groups = {}
    with (source / 'pakendid_detail_v2.csv').open(encoding='utf-8-sig', newline='') as file:
        rows = csv.DictReader(file, delimiter=';')
        for row in rows:
            if row['Pakendi liik'] != 'Müügiloa pakend' or row['Ravimi liik'] != 'INIMESTEL KASUTATAV RAVIM':
                continue
            if not row['Müügiloa kehtivuse algus'] or not row['Müügiloa kehtivuse lõpp']:
                continue
            start, end = [datetime.strptime(row['Müügiloa kehtivuse ' + key], '%d.%m.%Y').date() for key in ('algus', 'lõpp')]
            if not start <= snapshot <= end:
                continue
            code = row['Pakendi kood']
            assert re.fullmatch(r'\d+', code)
            link = row['SPCLinkEst'].lstrip(': ')
            if link == f'SPC_{code}.pdf':
                link = 'local'
            elif link:
                url = urlsplit(link)
                assert url.scheme == 'https' and url.netloc in ('www.ema.europa.eu', 'ec.europa.eu')
            key = tuple(clean(row[k]) for k in ('Ravimikaart', 'Pakendi nimetus', 'ATC kood', 'Toimeaine nimetus',
                                                 'Tugevus', 'Ravimvorm', 'Manustamisviisid')) + (link,)
            groups.setdefault(key, []).append([code, clean(row['Kogus'])])
    for key in sorted(groups, key=lambda x: (x[1], x[4], x[0])):
        yield [*key, sorted(groups[key])]


data = {}
if '--medicines-only' not in sys.argv:
    data['tariffs'] = list(services())
    data['exams'] = [[code, label, props['catalogueCode']] for code, label, props in concepts('tellitavad-protseduurid--1.0.0.json')]
if '--without-medicines' not in sys.argv:
    data['products'] = list(medicines())
for key, rows in data.items():
    if key != 'products':
        assert len({r[0] for r in rows}) == len(rows)
    print(key, len(rows))
output.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
