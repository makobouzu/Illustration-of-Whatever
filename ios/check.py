# シミュレータの画面写真で、左下の小さな写真が見えているかを確かめる。結果は GitHub の画面に出す
import glob, sys
from PIL import Image, ImageChops, ImageStat
photo = Image.open(sys.argv[1]).convert('RGB'); seen = 0; out = []
for f in sorted(glob.glob(sys.argv[2] + '/[1-9].png')):
    s = Image.open(f).convert('RGB'); k = 3; W, H = s.width / k, s.height / k; r = photo.width / photo.height
    w = min(W * .24, H * .32 * r); h = w / r; x, y = 19, H - 42 - 3 - h
    a = s.crop([round(v * k) for v in (x, y, x + w, y + h)]); b = photo.resize(a.size)
    d = sum(ImageStat.Stat(ImageChops.difference(a, b)).mean) / 3
    edge = s.getpixel((round(17.5 * k), round((y + h / 2) * k))); seen += d < 30
    out.append(f"{f[-5]}:{d:.0f}/{edge}")
print(f"::notice title=small photo::{seen}/{len(out)} seen, {s.width}x{s.height}, difference/edge {' '.join(out)}")
# 画面の様子を、粗い色の並びで残す
m = Image.open(sorted(glob.glob(sys.argv[2] + '/[1-9].png'))[-1]).convert('RGB').resize((24, 52)); print('::notice title=map::' + m.tobytes().hex())
