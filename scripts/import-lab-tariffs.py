"""Refresh identifier pairs from a saved SYNLAB provider price list. No prices or names are copied."""
import json
import re
import sys
from collections import defaultdict
from html.parser import HTMLParser
from pathlib import Path

# Source: https://synlab.ee/arstile/hinnakiri/?show=all
ROOT = Path(__file__).resolve().parents[1]


class Table(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows = []
        self.cell = None
        self.row = []

    def handle_starttag(self, tag, attrs):
        if tag == 'tr':
            self.row = []
        if tag == 'td':
            self.cell = []

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self, tag):
        if tag == 'td' and self.cell is not None:
            self.row.append(''.join(self.cell).strip())
            self.cell = None
        if tag == 'tr' and len(self.row) >= 5:
            self.rows.append(self.row)


def main():
    parser = Table()
    parser.feed(Path(sys.argv[1]).read_text(encoding='utf-8'))
    data = json.loads((ROOT / '.local-data/ehis-catalogues.json').read_text(encoding='utf-8'))
    labs = {row[0] for row in data['elhr']['rows']}
    fees = {row[0] for row in data['tariffs'] if row[3] == 'LABORATOORSED UURINGUD'}
    if not any(row[2] == 'LOINC' and row[4] == 'TK kood' for row in parser.rows):
        raise ValueError('Provider table columns changed')
    candidates = defaultdict(set)
    for row in parser.rows:
        code = re.sub('^L-', 'ELHR-', row[2])
        if code in labs:
            candidates[code].add(row[4])
    # Reject conflicting, missing, composite and repeated-quantity codes.
    grouped = defaultdict(list)
    for code, values in candidates.items():
        if len(values) == 1 and values <= fees:
            grouped[next(iter(values))].append(code)
    count = sum(map(len, grouped.values()))
    if count < 600:
        raise ValueError('Unexpectedly few mappings, check the source export')
    mapping = {fee: ' '.join(sorted(codes)) for fee, codes in sorted(grouped.items())}
    output = ROOT / '.local-data/ehis-lab-tariffs.json'
    output.write_text(json.dumps(mapping, separators=(',', ':')) + '\n', encoding='utf-8')
    print(count, 'unique laboratory links across', len(grouped), 'tariffs')


if __name__ == '__main__':
    main()
