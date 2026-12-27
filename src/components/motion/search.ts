import { around, type Drawing, type Frame } from "./drawing";
import { pulse } from "./timing";

// 没搜到时，瓢虫随尾尖摇摆。点一下，它从尾巴起飞再落回原处。
export function sniff({ ctx, piece, reply, seam, swatch }: Drawing): Frame {
  const ink = "#341c12";
  const coat = swatch([74, 165, 32, 34]);
  const dog = piece([5, 117, 376, 203], undefined, "M5 154L46 153 62 137 118 119 385 172 386 323 6 323Z");
  const tail = piece([14, 81, 106, 74], [52, 144], "M20 82L57 88 96 77 119 114 56 129 62 143 40 154 16 136Z");
  const bug = piece([19, 5, 127, 89], [72, 85], "M19 5H146V76L89 87 63 92 27 84Z");
  const nose = piece([296, 232, 78, 73], [321, 269], "M300 253L331 231 374 249 372 301 309 301Z");

  return (time, { age }) => {
    const sniff = time % 3.3;
    const twitch = pulse(sniff, .36, .23) + pulse(sniff, .66, .24);
    const hop = pulse(age, .05, .9);
    ctx.fillStyle = coat;
    ctx.fill(new Path2D("M40 131L49 152 56 147 86 138 63 138 46 124Z"));
    seam("M35 172L49 145", ink, 7);
    dog();
    nose(0, -4 * twitch, 0, 1 + .05 * twitch);
    around(ctx, 52, 144, .16 * Math.sin(3.4 * time) + .1 * pulse(age, .06, .78), () => {
      tail();
      seam("M41 95Q70 72 99 91L105 96", ink, 7);
      ctx.save();
      ctx.translate(hop * 83, -24 * hop);
      around(ctx, 72, 85, hop * .19, () => {
        bug();
        seam("M45 74Q67 102 97 73", ink, 6);
      });
      ctx.restore();
    });
    reply(age, 288, 167, 29);
  };
}

export function seek({ ctx, piece, reply, seam, swatch }: Drawing): Frame {
  const ink = "#311b13";
  const box = swatch([148, 133, 25, 20]);
  const fur = swatch([231, 83, 17, 12]);
  const cat = piece([5, 100, 364, 240], undefined, undefined, "M160 92H280L263 115 239 126 230 162 181 160 185 126Z");
  const tail = piece([176, 53, 113, 116], [207, 163],
    "M185 124L220 66 259 69 282 78 269 102 240 113 225 160 185 162Z");
  const bug = piece([178, 1, 146, 85], [244, 71],
    "M179 4H326V77L256 75 237 68 194 72 177 56Z");

  return (time, { age }) => {
    const hop = pulse(age, 0, .9);
    ctx.fillStyle = box;
    ctx.fillRect(180, 127, 59, 35);
    seam("M165 125L248 129", ink, 7);
    around(ctx, 208, 160, .12 * Math.sin(3.6 * time) - .12 * pulse(age, 0, .75), () => {
      seam("M215 108L209 147", fur, 23);
      tail();
      seam("M238 79L260 80", fur, 11);
      seam("M217 83Q247 54 271 78", ink, 7);
      ctx.save();
      ctx.translate(-75 * hop, -18 * hop);
      around(ctx, 244, 71, -.2 * hop, () => {
        bug();
        seam("M244 64v13M259 68v10", ink, 6);
      });
      ctx.restore();
    });
    cat();
    seam("M177 160L238 166", ink, 7);
    reply(age, 75, 115, 31);
  };
}
