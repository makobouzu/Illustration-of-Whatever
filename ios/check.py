# シミュレータの画面写真で、左下の小さな写真が見えているかを確かめる。結果は GitHub の画面に出す
# 使い方: check.py 元の写真 画面写真の場所 名前 1ptの画素数。左と下の余白は端末で違うので、いちばん合う所を探す
import glob, sys
from PIL import Image, ImageChops, ImageStat
photo = Image.open(sys.argv[1]).convert('RGB'); seen = 0; out = []; k = float(sys.argv[4]); r = photo.width / photo.height; small = photo.resize((40, max(8, round(40 / r))))
def look(s):
    W, H = s.width / k, s.height / k; w = min(W * .24, H * .32 * r); h = w / r; best = (999,)
    for left in range(16, 81):
        for low in range(24, 51):
            x, y = left + 3, H - low - 3 - h; a = s.crop([round(v * k) for v in (x, y, x + w, y + h)]).resize(small.size)
            best = min(best, (sum(ImageStat.Stat(ImageChops.difference(a, small)).mean) / 3, left, low))
    return best
for f in sorted(glob.glob(sys.argv[2] + '/[1-9].png')):
    s = Image.open(f).convert('RGB')
    # 横向きの画面写真は、縦のまま横倒しで保存されることがある
    if (s.width > s.height) != (r > 1): s = min((s.rotate(90, expand=True), s.rotate(270, expand=True)), key=look)
    d, left, low = look(s); seen += d < 25; out.append(f'{d:.0f}@{left},{low}')
print(f"::notice title=small photo {sys.argv[3]}::{seen}/{len(out)} seen, {s.width}x{s.height}, difference {' '.join(out)}")
# 画面の様子を、粗い色の並びで残す
m = s.copy(); m.thumbnail((44, 44)); q = small.copy(); q.thumbnail((14, 14))
print(f"::notice title=map {sys.argv[3]}::{m.width}x{m.height} {''.join('%x%x%x' % tuple(v >> 4 for v in p) for p in m.getdata())} {q.width}x{q.height} {''.join('%x%x%x' % tuple(v >> 4 for v in p) for p in q.getdata())}")
if not out or seen < len(out): sys.exit('左下の小さな写真が出ていない')
