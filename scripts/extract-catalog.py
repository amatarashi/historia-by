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
NUMBER = r'\d+(?:\s*[-–—]\s*\d+)?'
CONTENTS_ENTRY = re.compile(
    rf'(?ms)^ *(?:§\s*({NUMBER})\.|Раздел\s+([IVXL]+)\.)[ \t\u00a0]*(.*?)(?:\s*\.){{4,}}\s*(\d+)'
)

def paragraph_number(value):
    return re.sub(r'\s*[-–—]\s*', '–', value)

def printed_contents(doc):
    entries = {}
    for page in doc[6:11]:
        value = page.get_text().replace('\u200b', '')
        if not re.search(r'(?m)^Содержание\s*$', value):
            continue
        value = re.sub(r'\u00ad[ \t]*\r?\n[ \t]*', '', value).replace('\u00ad', '')
        for number, section, heading, page_number in CONTENTS_ENTRY.findall(value):
            key = paragraph_number(number) if number else section
            heading = ' '.join(heading.split())
            if re.search(r'\s(?:в|вв|г|гг)$', heading):
                heading += '.'
            entries[key] = (heading, int(page_number))
    return entries

def build(folder):
    books = []
    for key, year, offset, subtitle in BOOKS:
        grade, part = map(int, key.split('-'))
        pdf, = folder.glob(f'Ist.Bel*{grade}kl_ch{part}*{year}.pdf')
        with pymupdf.open(pdf) as doc:
            toc = doc.get_toc()
            printed = printed_contents(doc)
        book = dict(id=key, grade=grade, part=part, year=int(year), title='История Беларуси в контексте всемирной истории', subtitle=subtitle, pageOffset=offset, sections=[])
        section = None
        seen = set()
        for index, (_, title, page) in enumerate(toc):
            section_match = re.match(r'^Раздел\s+([IVXL]+)\.?\s+', title, re.I)
            if section_match:
                numeral = section_match.group(1)
                heading, _ = printed[numeral]
                seen.add(numeral)
                section = dict(id=f'{key}-{numeral}', number=numeral, title=heading, paragraphs=[])
                book['sections'].append(section)
            match = re.match(rf'^§\s*({NUMBER})\.?\s+', title)
            if match and section:
                number = paragraph_number(match.group(1))
                heading, first_page = printed[number]
                if first_page != page-offset:
                    raise ValueError(f'{key}: paragraph {number} differs between contents and bookmark')
                seen.add(number)
                next_page = next((entry[2] for entry in toc[index+1:] if entry[2] > page), page+1)
                section['paragraphs'].append(dict(id=f'{key}-{number.replace("–", "-")}', number=number, title=heading, firstPage=first_page, lastPage=next_page-1-offset))
        if seen != set(printed):
            raise ValueError(f'{key}: missing printed entries: {set(printed)-seen}')
        book['sections'] = [s for s in book['sections'] if s['paragraphs']]
        books.append(book)
    return books

if __name__ == '__main__':
    dest = Path(__file__).resolve().parents[1] / 'packages/shared/catalog.json'
    dest.write_text(json.dumps(build(Path(sys.argv[1])), indent=2, ensure_ascii=False)+'\n', encoding='utf-8', newline='\n')
