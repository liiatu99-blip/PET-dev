"""检查 PET 标题字库。提供原版字体路径才重新生成 WOFF2。"""

from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
import re

from fontTools import subset
from fontTools.ttLib import TTFont

SRC = Path(__file__).resolve().parents[1] / "src"
OUTPUT = SRC / "app/fonts/pet-rounded.woff2"
SOURCE_HASH = "dfc757d9c5ae597cac15b12a51a1cee07af500cc8cf7439b243e1bb94b2b1f83"


def ui_chars():
    # 按整份界面文案取并集，覆盖 JSX、弹窗的条件分支和从 lib 导入的固定文案。
    # 品种检索词典使用系统字体。用户的名字、备注和实际记录不参与生成。
    chars = set(range(32, 127))
    chars.update(map(ord, "，。？！《》“”【】（）、／·…：；￥¥×～「」—–↑↓→−°℃"))
    # 原有字库中当前文案没有用到的字。保留它们，同时允许从零生成相同的子集。
    chars.update(map(ord, "九令何储受呢序律必截拍拿摄染样渠渲牌矢禁绪覆解触逐鉴阶须"))
    for path in SRC.rglob("*.ts*"):
        if not path.is_file() or path.suffix not in {".ts", ".tsx"} or path.name.startswith("."):
            continue
        if path.name in {"breed-data.ts", "breed-pinyin.ts"}:
            continue
        text = path.read_text(encoding="utf-8")
        # 排除全行注释、匹配汉字用的正则范围和不可见字符。
        text = re.sub(r"^\s*//.*$|\[[一-鿿]-[一-鿿]\]", "", text, flags=re.MULTILINE)
        chars.update(ord(c) for c in text if ord(c) >= 128 and c.isprintable())
    return chars


def check(font, chars):
    cmap = font.getBestCmap()
    missing = sorted(chars.difference(cmap))
    if missing:
        raise SystemExit("圆体缺字 " + "".join(map(chr, missing)) + "，请按 README 重新生成。")
    widths = {font["hmtx"][cmap[ord(n)]][0] for n in "0123456789"}
    if len(widths) != 1:
        raise SystemExit("照护进度需要等宽数字。")


def build(source, chars):
    if sha256(source.read_bytes()).hexdigest() != SOURCE_HASH:
        raise SystemExit("请提供资源圆体简体中文 v0.990 的 ResourceHanRoundedCN-Heavy.ttf。")
    options = subset.Options()
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 8, 9, 11, 13, 14]
    options.layout_features = ["kern", "liga", "tnum"]
    with TTFont(source, recalcTimestamp=False) as font:
        check(font, chars)
        selection = subset.Subsetter(options=options)
        selection.populate(unicodes=chars)
        selection.subset(font)
        names = {1: "PET Rounded", 2: "Heavy", 3: "PET Rounded SC Subset 0.990",
                 4: "PET Rounded Heavy", 6: "PETRounded-Heavy"}
        for key, value in names.items():
            font["name"].removeNames(nameID=key)
            font["name"].setName(value, key, 3, 1, 0x409)
        font.flavor = "woff2"
        font.save(OUTPUT)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, help="原版 TTF，仅在更新字库时使用")
    args = parser.parse_args()
    required = ui_chars()
    if args.source:
        build(args.source, required)
    with TTFont(OUTPUT) as rounded:
        check(rounded, required)
        print(f"圆体覆盖检查通过，共 {len(rounded.getBestCmap())} 个字符，{OUTPUT.stat().st_size:,} 字节。")
