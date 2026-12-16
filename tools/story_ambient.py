"""Pre-blurred backgrounds for the home page story (16 Dec 2026).

The story's soft colour glow behind each chapter used to be the chapter photo with a live CSS
`filter: blur(70px) saturate(1.4)` on a ~1000x1300 px image. Browsers redid that blur while the page
scrolled (the glow fades with the scroll), which made the home page stutter, worst in Safari.
This writes a small, already blurred and saturated copy of each photo to assets/pages/img/amb/;
the browser only scales it up, which is nearly free and looks the same.

  python3 tools/story_ambient.py      (run after changing a chapter photo, then build_home.py)
"""
import os, sys
from PIL import Image, ImageEnhance, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "assets", "pages", "img")
OUT = os.path.join(SRC, "amb")
WIDTH = 160            # tiny on purpose: it is shown blurred and scaled up
SHOWN = 1250           # about how wide the glow shows on a computer (1037 px * the 1.2 scale)


def amb_name(img):
    return os.path.splitext(os.path.basename(img))[0] + ".webp"


def make(img):
    os.makedirs(OUT, exist_ok=True)
    im = Image.open(os.path.join(SRC, img)).convert("RGB")
    h = round(im.height * WIDTH / im.width)
    im = im.resize((WIDTH, h), Image.LANCZOS)
    im = ImageEnhance.Color(im).enhance(1.4)
    im = im.filter(ImageFilter.GaussianBlur(70 * WIDTH / SHOWN))
    im.save(os.path.join(OUT, amb_name(img)), "WEBP", quality=72)


if __name__ == "__main__":
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from home_story import CHAPTERS
    for c in CHAPTERS:
        make(c["img"])
        print("made amb/" + amb_name(c["img"]))
