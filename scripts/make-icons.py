from pathlib import Path
from PIL import Image

SRC_CANDIDATES = [
    Path(
        r"C:\Users\victo\.grok\agent-host-daemon\projects\C-Users-victo-Projects-personal-BoletoZap\assets\boletozap-logo.jpg"
    ),
    Path(r"C:\Users\victo\Projects\personal\BoletoZap\web\logo.png"),
]
WEB = Path(r"C:\Users\victo\Projects\personal\BoletoZap\web")


def pick_source() -> Path:
    for path in SRC_CANDIDATES:
        if path.exists():
            return path
    raise FileNotFoundError("Nenhuma arte de logo encontrada")


def make_background_transparent(img: Image.Image, threshold: int = 245) -> Image.Image:
    """Remove fundo branco/quase branco, preservando o verde e o BZ."""
    rgba = img.convert("RGBA")
    pixels = rgba.load()
    w, h = rgba.size

    for y in range(h):
        for x in range(w):
            r, g, b, a = pixels[x, y]
            # Branco / cinza muito claro fora do icone
            if r >= threshold and g >= threshold and b >= threshold:
                pixels[x, y] = (255, 255, 255, 0)
                continue
            # Anti-aliasing: clarear bordas misturadas com branco
            if min(r, g, b) > 200 and (r + g + b) > 620:
                alpha = max(0, min(255, int(255 * (1 - (r + g + b - 600) / 165))))
                pixels[x, y] = (r, g, b, alpha)

    return rgba


def crop_square(img: Image.Image) -> Image.Image:
    w, h = img.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    return img.crop((left, top, left + side, top + side))


def main() -> None:
    WEB.mkdir(exist_ok=True)
    src = pick_source()
    img = make_background_transparent(Image.open(src))
    img = crop_square(img)

    logo = img.resize((512, 512), Image.Resampling.LANCZOS)
    # Segunda passagem apos resize para limpar halo branco
    logo = make_background_transparent(logo, threshold=240)
    logo_path = WEB / "logo.png"
    logo.save(logo_path, format="PNG", optimize=True)

    mark = logo.resize((192, 192), Image.Resampling.LANCZOS)
    mark = make_background_transparent(mark, threshold=240)
    mark_path = WEB / "logo-192.png"
    mark.save(mark_path, format="PNG", optimize=True)

    sizes = [(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    ico_path = WEB / "favicon.ico"
    # Pillow grava ICO com PNG embutido quando ha alpha
    logo.save(ico_path, format="ICO", sizes=sizes)

    print(f"source {src}")
    print(f"logo {logo_path} {logo_path.stat().st_size}")
    print(f"mark {mark_path} {mark_path.stat().st_size}")
    print(f"ico {ico_path} {ico_path.stat().st_size}")


if __name__ == "__main__":
    main()
