"""가족 비서실 앱 아이콘 생성 — cream 바탕에 하늘색 보석 캐릭터."""
from PIL import Image, ImageDraw

BG = (253, 246, 236)
INK = (57, 66, 77)
GEM = (143, 211, 255)
GEM_DARK = (110, 186, 236)
ACCENT = (255, 159, 118)


def rounded(draw, box, r, fill):
    draw.rounded_rectangle(box, radius=r, fill=fill)


def make(size):
    S = size
    img = Image.new("RGB", (S, S), BG)
    d = ImageDraw.Draw(img)
    # 부드러운 바탕 무늬
    d.ellipse((-0.25 * S, -0.35 * S, 0.75 * S, 0.65 * S), fill=(255, 250, 240))
    d.ellipse((0.45 * S, 0.55 * S, 1.3 * S, 1.35 * S), fill=(252, 240, 226))

    # 보석 몸통
    pad = 0.155 * S
    rounded(d, (pad, pad * 1.18, S - pad, S - pad * 0.86), 0.32 * S, INK)
    inner = pad + 0.022 * S
    rounded(d, (inner, inner * 1.1, S - inner, S - inner * 0.9), 0.30 * S, GEM)
    # 아래쪽 그늘
    d.rounded_rectangle((inner, S * 0.58, S - inner, S - inner * 0.9), radius=0.26 * S, fill=GEM_DARK)
    d.rounded_rectangle((inner, S * 0.5, S - inner, S - inner * 0.9), radius=0.26 * S, fill=GEM)

    # 반짝 하이라이트
    d.ellipse((0.28 * S, 0.26 * S, 0.42 * S, 0.35 * S), fill=(255, 255, 255))

    # 눈 · 입
    eye_r = 0.028 * S
    for cx in (0.40, 0.60):
        d.ellipse((cx * S - eye_r, 0.48 * S - eye_r, cx * S + eye_r, 0.48 * S + eye_r), fill=INK)
    d.arc((0.44 * S, 0.52 * S, 0.56 * S, 0.60 * S), start=20, end=160, fill=INK, width=max(2, int(0.018 * S)))

    # ✦ 반짝이
    cx, cy, r = 0.85 * S, 0.16 * S, 0.085 * S
    d.polygon([
        (cx, cy - r), (cx + r * 0.26, cy - r * 0.26), (cx + r, cy),
        (cx + r * 0.26, cy + r * 0.26), (cx, cy + r),
        (cx - r * 0.26, cy + r * 0.26), (cx - r, cy),
        (cx - r * 0.26, cy - r * 0.26),
    ], fill=ACCENT)
    return img


if __name__ == "__main__":
    for s in (180, 192, 512):
        make(s).save(f"icon-{s}.png", optimize=True)
        print("icon-%d.png" % s)
