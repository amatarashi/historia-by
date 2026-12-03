from pathlib import Path
from PIL import Image, ImageDraw

size = 512
image = Image.new('RGB', (size, size), '#d5fa53')
draw = ImageDraw.Draw(image)
scale = size / 64
points = [(17,15),(25,15),(25,29),(39,29),(39,15),(47,15),(47,49),(39,49),(39,36),(25,36),(25,49),(17,49)]
draw.polygon([(x*scale,y*scale) for x,y in points], fill='#111216')
draw.ellipse(tuple(v*scale for v in (48,47,54,53)), fill='#111216')
image.save(Path(__file__).resolve().parents[1] / 'assets/bot-avatar.png', optimize=True)
