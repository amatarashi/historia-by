from pathlib import Path
from PIL import Image, ImageDraw

size = 512
image = Image.new("RGB", (size, size), "#345BFF")
draw = ImageDraw.Draw(image)
mark = [(15, 16), (23, 16), (23, 29), (41, 29), (41, 12), (49, 12),
        (49, 49), (41, 49), (41, 37), (23, 37), (23, 52), (15, 52)]
draw.polygon([(x * size / 64, y * size / 64) for x, y in mark], fill="#FFFFFF")
image.save(Path(__file__).resolve().parents[1] / "assets/bot-avatar.png", optimize=True)
