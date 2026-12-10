from pathlib import Path
from PIL import Image

src = Path(
    r"C:\Users\victo\.grok\agent-host-daemon\projects\C-Users-victo-Projects-personal-BoletoZap\assets\boletozap-logo.jpg"
)
web = Path(r"C:\Users\victo\Projects\personal\BoletoZap\web")
web.mkdir(exist_ok=True)

img = Image.open(src).convert("RGBA")
w, h = img.size
side = min(w, h)
left = (w - side) // 2
top = (h - side) // 2
img = img.crop((left, top, left + side, top + side))

logo = img.resize((512, 512), Image.Resampling.LANCZOS)
logo_path = web / "logo.png"
logo.save(logo_path, format="PNG", optimize=True)

sizes = [(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
ico_path = web / "favicon.ico"
img.save(ico_path, format="ICO", sizes=sizes)

mark = img.resize((192, 192), Image.Resampling.LANCZOS)
mark_path = web / "logo-192.png"
mark.save(mark_path, format="PNG", optimize=True)

print(f"logo {logo_path} {logo_path.stat().st_size}")
print(f"ico {ico_path} {ico_path.stat().st_size}")
print(f"mark {mark_path} {mark_path.stat().st_size}")
