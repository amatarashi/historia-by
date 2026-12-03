"""Recreate repository metadata from the four supplied editions. Requires pymupdf."""
import json
import re
import sys
from pathlib import Path
import pymupdf

BOOKS = [
    ('10-1', '2024', 6, 'От древности до Высокого Средневековья'),
    ('10-2', '2024', 6, 'От Позднего Средневековья до конца XVIII века'),
    ('11-1', '2025', 5, 'От XIX века до начала Второй мировой войны'),
    ('11-2', '2025', 5, 'От Второй мировой войны до современности'),
]
CORRECTIONS = {
    'мираи': 'мира и', 'национальныедвижения': 'национальные движения',
    'странЗапада': 'стран Запада', 'половинеXIX': 'половине XIX',
    'империяв': 'империя в',
}

def clean(value):
    for raw, fixed in CORRECTIONS.items():
        value = value.replace(raw, fixed)
    return ' '.join(value.replace('\u00ad', '').replace('\u200b', '').split())

def build(folder):
    books = []
    for key, year, offset, subtitle in BOOKS:
        grade, part = map(int, key.split('-'))
        pdf, = folder.glob(f'Ist.Bel*{grade}kl_ch{part}*{year}.pdf')
        with pymupdf.open(pdf) as doc:
            toc = doc.get_toc()
        book = dict(id=key, grade=grade, part=part, year=int(year), title='История Беларуси в контексте всемирной истории', subtitle=subtitle, pageOffset=offset, sections=[])
        section = None
        for index, (_, raw, page) in enumerate(toc):
            title = clean(raw)
            section_match = re.match(r'^Раздел\s+([IVXL]+)\.?\s+(.+)$', title, re.I)
            if section_match:
                numeral, heading = section_match.groups()
                if heading.isupper():
                    heading = heading.capitalize()
                    for name in ('Беларусь', 'Беларуси', 'Великого Княжества Литовского', 'Республика Беларусь', 'XXI', 'XVIII', 'XIX', 'XX'):
                        heading = re.sub(rf'\b{name}\b', name, heading, flags=re.I)
                section = dict(id=f'{key}-{numeral}', number=numeral, title=heading, paragraphs=[])
                book['sections'].append(section)
            match = re.match(r'^§\s*(\d+(?:\s*[-–—]\s*\d+)?)\.?\s+(.+)$', title)
            if match and section:
                number, heading = match.groups()
                number = re.sub(r'\s*[-–—]\s*', '–', number)
                next_page = next((entry[2] for entry in toc[index+1:] if entry[2] > page), page+1)
                section['paragraphs'].append(dict(id=f'{key}-{number.replace("–", "-")}', number=number, title=heading, firstPage=page-offset, lastPage=next_page-1-offset))
        book['sections'] = [s for s in book['sections'] if s['paragraphs']]
        books.append(book)
    return books

if __name__ == '__main__':
    dest = Path(__file__).resolve().parents[1] / 'packages/shared/catalog.json'
    dest.write_text(json.dumps(build(Path(sys.argv[1])), indent=2, ensure_ascii=False)+'\n', encoding='utf-8')
