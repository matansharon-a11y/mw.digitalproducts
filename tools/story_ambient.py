"""Pre-blurred backgrounds for the home page story (16 Dec 2026).

The story's soft colour glow behind each chapter used to be the chapter photo with a live CSS
`filter: blur(70px) saturate(1.4)` on a ~1000x1300 px image. Browsers redid that blur while the page
scrolled (the glow fades with the scroll), which made the home page stutter, worst in Safari.
This writes a small, already blurred and saturated copy of each photo to assets/pages/img/amb/;
the browser only scales it up, which is nearly free and looks the same.

The same for the photo behind each chapter's device scene (16 Dec 2026, Jeinna: "the whole website is so
laggy"): on computers it sat under a live `backdrop-filter: blur(6px)` over the whole story pane (redone on every
scrolled frame: about a third of the home page's frame time), on phones under `filter: blur(7px) brightness(.45)
saturate(1.2)`. Those are baked into amb/m-<photo>.webp (computers) and amb/p-<photo>.webp (phones) too.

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


def baked(img, prefix, box, extra, upscale, blur, bright=1.0, sat=1.0):
    """A copy already blurred (and toned) as the CSS used to do it live. box: the frame it fills on the reference
    screen (object-fit: cover), extra: the CSS scale on top, upscale: how much the browser enlarges the copy there."""
    im = Image.open(os.path.join(SRC, img)).convert("RGB")
    shown = max(box[0] / im.width, box[1] / im.height) * extra      # displayed px per original px
    k = shown / upscale
    im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    im = im.filter(ImageFilter.GaussianBlur(blur / upscale))
    if bright != 1.0:
        im = ImageEnhance.Brightness(im).enhance(bright)
    if sat != 1.0:
        im = ImageEnhance.Color(im).enhance(sat)
    name = prefix + amb_name(img)
    im.save(os.path.join(OUT, name), "WEBP", quality=74)
    return name


if __name__ == "__main__":
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from home_story import CHAPTERS
    for c in CHAPTERS:
        make(c["img"])
        print("made amb/" + amb_name(c["img"]))
        # computers: the story pane at 1920 px wide is about 1037 x 1244; the copy is shown at twice its size
        print("made amb/" + baked(c["img"], "m-", (1037, 1244), 1.0, 2.0, 6))
        # phones: the 4:3 scene at 390 px wide is about 358 x 268, scaled 1.15
        print("made amb/" + baked(c["img"], "p-", (358, 268), 1.15, 1.0, 7, bright=.45, sat=1.2))
