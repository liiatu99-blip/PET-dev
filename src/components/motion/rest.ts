import { around, type Drawing, type Frame } from "./drawing";
import { clamp, cue, pulse, smooth, turn } from "./timing";

export function care({ ctx, piece, swatch, seam, prop, reply, flutter }: Drawing): Frame {
  const moon = piece([136, 7, 148, 160], [217, 89]);
  const stars = [
    piece([281, 4, 87, 87]), piece([368, 39, 89, 74]), piece([289, 100, 80, 71]),
  ];
  const ground = piece([8, 453, 807, 86], undefined,
    "M12 454H80L165 483H185V533H12ZM654 490L738 471 785 457 813 469V537H654Z");
  const dog = piece([4, 305, 763, 219], undefined,
    "M4 306H132V352Q248 305 302 333L322 343 333 346 354 364 381 394Q400 441 459 431Q518 406 590 434Q657 467 720 462L735 477 665 490 424 502 387 486 379 520H205V485L166 482 113 474 67 452 9 419Z");
  const nose = piece([11, 300, 125, 125], [98, 389], "M11 302H136L128 361Q127 400 78 417L35 424H11Z");
  const blanket = piece([330, 125, 489, 352], [748, 448],
    "M380 329Q498 344 493 260L484 213 566 134 580 145Q602 200 641 222L693 245 811 282 812 460 753 450Q686 474 610 438Q542 398 498 411Q427 446 394 409L369 375Z");
  const bird = piece([550, 48, 216, 218], [571, 144],
    "M550 48H766V175L654 174 618 164 594 160 562 149Z");
  const catEdge = "M137 182L299 171 422 171 460 207Q494 239 491 278Q488 315 433 325Q407 330 389 317L383 323Q379 362 321 349L305 344 299 330Q258 311 176 342L130 345Z";
  const earEdge = "M252 225L259 167 296 174 322 222 315 242 288 249Z";
  const cat = piece([131, 167, 368, 198], [265, 327], catEdge, earEdge);
  const ear = piece([242, 167, 87, 90], [278, 224], earEdge);
  const lid = piece([658, 88, 27, 25]);
  const brown = swatch([56, 348, 29, 42]);
  const yellow = swatch([160, 364, 43, 40]);
  const cloth = swatch([500, 233, 134, 130]);
  const blue = swatch([206, 270, 21, 18]);

  return (time, tap) => {
    const { age, x, y } = tap;
    const sky = y < 174 && x < 495;
    const peck = x > 495 && y < 300;
    const nuzzle = !sky && !peck ? pulse(age, .025, .91) : 0;
    const inhale = pulse(time % 4.36, 0, 4.36);
    const beat = cue(time, 9.5, 2, peck ? age : 10);
    const hoist = pulse(beat, .04, .89);
    const flick = Math.max(pulse(time % 6.4, 1.4, .36), .55 * pulse(time % 6.4, 1.8, .27),
      nuzzle ? pulse(age, .13, .42) : 0);
    moon(0, 0, .034 * Math.sin(time * 1.23) - (sky ? .29 * pulse(age, .02, .9) : .05 * nuzzle));
    stars.forEach((draw, i) => {
      const blink = pulse((time + .86 * i) % 4.35, 0, 2.4);
      const jump = pulse(age, .095 * i, .77) * (sky ? 1 : .19);
      draw((i - 1) * 14 * jump, (i === 0 ? -11 : -24) * jump,
        .21 * blink + (sky ? turn * smooth((age - .095 * i) / .8) : .52 * jump),
        .88 + .27 * blink + .34 * jump);
    });
    ground();
    // 被子和小猫分开起伏。狗爪留在地面，被角与鸟嘴使用同一转轴。
    ctx.fillStyle = yellow;
    ctx.fill(new Path2D("M204 355L288 319 356 320 441 363 682 359 735 406 748 434Q734 467 680 470L462 464 294 410Z"));
    dog();
    seam("M172 341Q254 308 302 327L315 339M672 477Q725 476 750 441", brown, 9);
    nose(0, 0, 0, 1 + .055 * inhale + .09 * flick);
    ctx.save();
    ctx.translate(0, -2 * inhale);
    around(ctx, 748, 448, .034 * inhale + .083 * hoist, () => {
      ctx.fillStyle = cloth;
      ctx.fill(new Path2D("M331 334L423 241 509 200 528 342 418 398 389 394Z"));
      blanket();
      seam("M420 242L480 216 496 207M338 345Q377 372 394 400M573 146Q595 206 651 225L687 242", brown, 8);
      const nod = .03 * Math.sin(time * 2.05) - .095 * pulse(beat, .02, .85);
      // 鸟嘴衔着被角，脚尖始终抓着被面，覆盖两者之间被抬起的空隙。
      seam(`M${656 - 18 * nod} ${162 + 85 * nod}L647 224M${687 - 18 * nod} ${163 + 116 * nod}L685 240`, brown, 10);
      around(ctx, 571, 144, nod, () => {
        bird();
        if (time % 4.8 > 4.56 || hoist > .72) {
          lid(-25, 16);
          seam("M635 116Q645 130 656 115", brown, 6);
        }
        flutter(beat - .04, 670, 130, 79);
      });
      if (peck) reply(age, 568, 99, 34);
    });
    ctx.restore();
    ctx.save();
    ctx.translate(-3 * nuzzle, -3 * inhale);
    around(ctx, 266, 320, -.022 * inhale - .043 * nuzzle, () => {
      ctx.fillStyle = blue;
      ctx.fill(new Path2D("M248 241L274 218 308 219 319 251 270 261Z"));
      cat();
      ear(0, 0, -.16 * flick);
    });
    ctx.restore();
    // 鼻息泡泡跟着呼吸变大。轻触时先破开，等心形飘走再慢慢鼓起。
    const pop = !sky && !peck;
    const size = (24 + inhale * 64) * (pop ? smooth((age - .6) / .45) : 1);
    prop("bubble", 64 - inhale * 6, 325 - size * .42, size, .14 * inhale);
    if (pop) {
      const spread = clamp(age / .39);
      for (let i = 0; i < 3; i++) {
        prop("bubble", 67 + (i - 1) * spread * 49, 299 - spread * (i === 1 ? 70 : 25),
          (1 - spread) * 24);
      }
      reply(age, x < 157 ? 88 : 434, x < 157 ? 286 : 189, 36);
    }
  };
}
