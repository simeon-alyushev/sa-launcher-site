# Рисует логотип «VOXLIN» в блочном стиле Minecraft. Запуск: python3 scripts/gen-voxpack-art.py
from PIL import Image, ImageDraw
G = {'V':["1...1","1...1","1...1","1...1","1...1",".1.1.","..1.."],
     'O':[".111.","1...1","1...1","1...1","1...1","1...1",".111."],
     'X':["1...1","1...1",".1.1.","..1..",".1.1.","1...1","1...1"],
     'L':["1....","1....","1....","1....","1....","1....","11111"],
     'I':["11111","..1..","..1..","..1..","..1..","..1..","11111"],
     'N':["1...1","11..1","11..1","1.1.1","1..11","1..11","1...1"]}
W, H, S, GAP = 310, 44, 6, 14          # итоговая картинка 310x44, «пиксель» буквы = 6 px
def logo():
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    text = 'VOXLIN'; tw = len(text) * 5 * S + (len(text) - 1) * GAP; x0 = (W - tw) // 2 ; y0 = 1
    cols = [(0xc9, 0x9b, 0xff), (0xa8, 0x55, 0xf7), (0x7a, 0x2c, 0xd6)]       # светлая грань, основа, тень
    for i, ch in enumerate(text):
        ox = x0 + i * (5 * S + GAP)
        for r, row in enumerate(G[ch]):
            for c, v in enumerate(row):
                if v != '1': continue
                x, y = ox + c * S, y0 + r * S
                d.rectangle([x + 2, y + 2, x + S + 1, y + S + 1], fill=(20, 8, 40, 255))   # объёмная тень
        for r, row in enumerate(G[ch]):
            for c, v in enumerate(row):
                if v != '1': continue
                x, y = ox + c * S, y0 + r * S
                d.rectangle([x, y, x + S - 1, y + S - 1], fill=cols[1] + (255,))
                up = r > 0 and G[ch][r - 1][c] == '1'; dn = r < 6 and G[ch][r + 1][c] == '1'
                if not up: d.rectangle([x, y, x + S - 1, y + 1], fill=cols[0] + (255,))
                if not dn: d.rectangle([x, y + S - 2, x + S - 1, y + S - 1], fill=cols[2] + (255,))
    return im
L = logo(); out = 'src/main/assets/voxpack/'
# старый макет (до 1.21): 256x256, левая половина логотипа в (0,0), правая — в (0,45), каждая 155x44
old = Image.new('RGBA', (256, 256), (0, 0, 0, 0)); old.paste(L.crop((0, 0, 155, 44)), (0, 0)); old.paste(L.crop((155, 0, 310, 44)), (0, 45)); old.save(out + 'logo_split.png')
# новый макет (1.21+): одна строка 256x64; логотип по ширине 256 (масштаб от 310 → 256 без сглаживания краёв)
new = Image.new('RGBA', (256, 64), (0, 0, 0, 0)); new.paste(L.resize((256, 36), Image.NEAREST), (0, 4)); new.save(out + 'logo_single.png')
# значок пака (64x64)
ic = Image.new('RGBA', (64, 64), (14, 8, 28, 255)); d = ImageDraw.Draw(ic)
for r, row in enumerate(G['V']):
    for c, v in enumerate(row):
        if v == '1': d.rectangle([8 + c * 9, 8 + r * 7, 8 + c * 9 + 8, 8 + r * 7 + 6], fill=(168, 85, 247, 255))
ic.save(out + 'pack.png')
# кнопки (1.20.2+: отдельные спрайты 200x20, девятислайсовая растяжка с рамкой 3 px). Острые углы, тёмная заливка, фиолетовая неоновая рамка
def button(fill, edge, top, bot):
    b = Image.new('RGBA', (200, 20), edge + (255,)); d = ImageDraw.Draw(b)
    d.rectangle([1, 1, 198, 18], fill=fill + (255,))
    d.rectangle([1, 1, 198, 1], fill=top + (255,)); d.rectangle([1, 18, 198, 18], fill=bot + (255,))   # светлая верхняя и тёмная нижняя грань внутри рамки
    d.rectangle([2, 2, 197, 2], fill=top + (110,)); d.rectangle([2, 17, 197, 17], fill=bot + (110,))
    return b
button((24, 14, 46), (110, 48, 190), (60, 36, 100), (12, 6, 24)).save(out + 'button.png')
button((46, 22, 84), (200, 150, 255), (110, 66, 180), (24, 10, 48)).save(out + 'button_highlighted.png')
button((20, 18, 26), (58, 52, 70), (34, 30, 44), (14, 12, 18)).save(out + 'button_disabled.png')
# анимация наведённой кнопки: 8 кадров, мягкая пульсация неона (кадры лежат друг под другом, 200x160)
import math
FR = 8; strip = Image.new('RGBA', (200, 20 * FR))
for k in range(FR):
    t = (math.sin(2 * math.pi * k / FR) + 1) / 2          # 0..1
    mix = lambda a, b: tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))
    strip.paste(button(mix((40, 18, 76), (58, 28, 104)), mix((170, 118, 240), (226, 190, 255)), mix((100, 58, 170), (140, 90, 210)), (24, 10, 48)), (0, 20 * k))
strip.save(out + 'button_highlighted.png')
