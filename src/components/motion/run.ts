import { around, type Drawing, type Frame, type Point } from "./drawing";
import { arc, cue, pulse, smooth, stride, trot, turn } from "./timing";

// 画面跟着狗前进。两对脚在地面以相同速度后移，起跳后改用收腿姿势。
// 髋和肩藏在身体的轮廓内。远侧脚掌稍高，避免两条腿交会时像打了结。
function gait({ ctx, swatch }: Drawing, nose: Point, hips: [Point, Point, Point, Point], ground: number, facing: number) {
  const crayon = swatch([nose[0] - 20, nose[1] - 20, 40, 40]);
  const size = facing < 0 ? 1 : .8;
  return ({ phase, fold, support }: ReturnType<typeof trot>) => {
    ctx.save();
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.strokeStyle = crayon;
    for (const [i, [x, y]] of hips.entries()) {
      const front = i < 2;
      const far = i % 2 === 0;
      const { reach, lift } = stride(phase + (i === 0 || i === 3 ? .5 : 0));
      const length = ground - y - (far ? 6 : 0);
      const spread = (front ? 1 : -1) * (facing < 0 ? 12 : 28);
      const swing = facing * reach * 44 * (1 - fold);
      const dx = size * (facing * spread + swing + (far ? -1 : 1) * (23 + 10 * fold));
      const curl = lift * (1 - fold) + (far === front ? .64 : .87) * fold;
      const dy = length + support - size * (front ? 43 : 47) * curl;
      const bend = (front ? -1 : 1) * facing * size * (12 + 30 * curl);
      const toe = 26 * size;
      const angle = 1.61 * curl;
      ctx.lineWidth = (far ? 13 : 15) * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + dx * .46 + bend, y + dy * .51 - bend * dx / length * .38);
      ctx.lineTo(x + dx, y + dy);
      ctx.lineTo(x + dx + facing * toe * Math.cos(angle), y + dy + toe * Math.sin(angle));
      ctx.stroke();
    }
    ctx.restore();
  };
}

export function login(d: Drawing, privacy: HTMLImageElement): Frame {
  const { ctx, piece, reply, flutter, seam, swatch } = d;
  const brown = swatch([82, 410, 40, 40]);
  const red = swatch([249, 306, 37, 39]);
  const yellow = swatch([469, 482, 131, 65]);
  const sun = piece([32, 8, 288, 237], [174, 126], "M32 8H320V149L295 184 218 201 202 245H32Z");
  const turf = piece([28, 620, 922, 106], undefined,
    "M28 630H220L224 669 290 665 304 635H426L432 704 526 716 560 654 713 637 747 662 772 670 790 645H950V726H28Z");
  const flower = piece([422, 571, 159, 149], [473, 704], "M427 600L501 574 578 579 571 648 542 705 456 714 425 653Z");
  const legs = gait(d, [103, 430], [[269, 530], [332, 535], [746, 513], [810, 503]], 655, -1);
  const dog = piece([15, 348, 852, 250], undefined,
    "M15 356H205V418L239 423 271 421 320 407 332 389 381 396 411 464 435 463 490 474 548 467 600 458 660 461 709 460 740 447 793 406 835 424 863 452 859 501 826 523 799 534 747 542 648 582 600 585 569 570 525 570 476 576 410 568 307 557 294 557 257 570 242 565 165 554 117 549 16 510Z", "M315 566L315 442 362 404Q423 401 447 574Z");
  const ear = piece([312, 403, 140, 215], [366, 425],
    "M357 409Q400 408 424 500L438 557Q432 608 382 614Q318 610 326 499Q326 438 357 409");
  const tongue = piece([171, 507, 88, 88], [221, 526],
    "M184 538L250 512Q250 571 207 588L184 582 174 565Z");
  const tail = piece([806, 307, 145, 167], [842, 448], "M806 307H951V474H853L831 445 807 416Z");
  const p = piece([202, 138, 248, 297], [273, 413],
    "M205 205L293 170 359 138 450 157 444 231 439 249 428 289 410 327 323 378 313 408 280 413 235 422 208 415Z");
  const e = piece([394, 158, 249, 325], [510, 465],
    "M399 423L418 338 427 303 436 271 447 218 505 158H631L615 220 614 240 602 264 586 273 594 293 640 350 640 434 605 456 550 467 491 478 410 463Z");
  const t = piece([585, 190, 270, 289], [693, 456],
    "M605 269L622 211 653 197 690 204 723 207 778 200 825 189 855 217 846 312 772 342 728 459 646 462 638 430 665 319 589 309Z");
  const bird = piece([590, 20, 268, 203], [725, 213], "M590 20H858V186L759 184 756 199 732 204 706 205 689 201 676 191 590 174Z");

  return (time, tap, hidden) => {
    const onBird = tap.y < 246 && tap.x > 570;
    const age = tap.age;
    const onSun = tap.x < 325 && tap.y < 260;
    const jump = onBird || onSun ? 10 : age;
    const step = trot(time / 1.05 + .24, jump, 50, 9);
    const { beat, air: hop, rise: bounce } = step;
    const sing = cue(time, 7.8, 3.7, onBird ? age : 10);
    sun(-16, -3, .095 * Math.sin(time * 1.85) + (onSun ? turn * smooth(age / .93) : .12 * hop));
    turf();
    flower(0, 0, .075 * Math.sin(time * 2.5) + .2 * Math.sin(age * 10) * pulse(age, 0, 1));
    ctx.save();
    ctx.translate(0, -bounce);
    legs(step);
    tail(0, 0, .18 * Math.sin(beat - .92) - .14 * hop);
    ctx.fillStyle = yellow;
    ctx.fill(new Path2D("M302 456L346 405Q384 397 408 455L458 473 458 561 307 553Z"));
    dog();
    seam("M221 424Q248 425 277 415L321 405M328 404Q367 388 388 419L405 449 417 462Q449 465 476 473L501 474Q575 453 623 460L666 459 700 461 730 452M305 552Q347 553 368 557L414 561 443 564", brown, 9);
    // 左右两端的字母依次落下。小鸟跟着 T 的着力点走，振翅时独立离开。
    const lift = (delay: number) => 2 + 1.8 * Math.sin(beat - delay)
      - 9 * pulse(jump, .22 + delay * .04, .48) + 3 * pulse(jump, .7 + delay * .03, .14);
    ctx.save();
    ctx.translate(0, lift(0));
    around(ctx, 273, 413, .014 * Math.sin(beat - .35) - .038 * hop, () => {
      p();
      seam("M235 406L226 421 245 413 242 420 267 413 280 414 306 410 312 399", red, 9);
    });
    ctx.restore();
    e(0, lift(.92), .012 * Math.sin(beat - .9));
    const up = lift(1.8);
    const perch = .012 * Math.sin(beat - 1.8) + .024 * hop;
    t(0, up, perch);
    const flap = arc(sing, .12, .5);
    const birdY = up + 5 + 31 * Math.sin(perch) - 40 * flap;
    ctx.save();
    ctx.translate(245 * Math.sin(perch), birdY);
    around(ctx, 725, 210, perch + .023 * Math.sin(time * 4) - .08 * flap, () => {
      bird();
      if (hidden || time % 4.4 > 4.24) ctx.drawImage(privacy, 660, 54, 128, 110, 660, 54, 128, 110);
      else flutter(sing, 726, 130, 114);
    });
    ctx.restore();
    tongue(0, 2 + 2 * Math.sin(beat - 1), .1 * Math.sin(beat - 1.1));
    around(ctx, 366, 425, .09 * Math.sin(beat - 1.04) - .17 * pulse(jump, .21, .57), () => {
      ctx.fillStyle = "#fdfaf7";
      ctx.fill(new Path2D("M358 427Q394 408 420 533Q432 593 384 600Q343 601 339 534Q334 466 358 427"));
      ear();
    });
    if (hidden || time % 3.42 > 3.27 || hop > .56) ctx.drawImage(privacy, 181, 410, 120, 89, 181, 410, 120, 89);
    ctx.restore();
    if (onBird) reply(age, 583, 101 - bounce, 44, "note", -1);
    else reply(age, onSun ? 277 : 114, onSun ? 139 : 338 - bounce * .2, onSun ? 38 : 43);
  };
}

export function walks(d: Drawing): Frame {
  const { piece, reply, ctx } = d;
  const ground = piece([10, 260, 835, 171], undefined,
    "M11 264H159L148 334 245 358V430H10ZM622 359H835V427H622Z");
  const legs = gait(d, [799, 113], [[532, 295], [595, 272], [269, 278], [327, 295]], 375, 1);
  const dog = piece([236, 50, 628, 303], undefined,
    "M236 286L270 250 377 211 467 248 545 235 573 219 588 205 631 164 648 119 781 47 860 65 854 207 729 268 628 281 609 295 573 325 548 322 465 344 324 330 285 326 249 300Z");
  const tail = piece([158, 160, 132, 110], [256, 260], "M163 164H292V223L266 252 254 270 172 258Z");
  const leash = piece([225, 45, 355, 216], [563, 242],
    "M235 30L423 31 423 201 576 231 558 245 502 237 367 218 252 149 254 100Z");
  const bird = piece([7, 1, 268, 176], [258, 104],
    "M9 6H250L273 103 251 111 211 144 103 175 10 134Z", "M67 29L115 16 156 68 147 82 120 88 73 79Z");
  const feathers = d.swatch([178, 97, 14, 15]);
  const wing = piece([79, 14, 104, 99], [147, 88], "M80 14H132L158 64 166 86 136 109 94 95 85 56Z");
  const ear = piece([413, 92, 238, 128], [633, 158],
    "M417 116L452 94H608L644 150 634 167 574 193 477 217 420 199Z");
  const butterfly = piece([760, 215, 113, 103], [814, 277]);
  const dots = piece([708, 311, 110, 49]);

  return (time, tap) => {
    const step = trot(time / .87 + .21, tap.age, 30, 7);
    const { beat, air: hop } = step;
    const tilt = .017 * Math.sin(beat - .8) + .038 * hop;
    ground();
    ctx.save();
    ctx.translate(0, -step.rise);
    legs(step);
    tail(0, 0, .16 * Math.sin(beat + .8));
    around(ctx, 564, 240, tilt, () => {
      leash();
      ctx.fillStyle = feathers;
      ctx.fill(new Path2D("M101 86Q118 61 153 67L163 107 128 103Z"));
      bird();
      wing(0, 0, -.28 * (1 - Math.cos(beat * 1.25)));
    });
    dog();
    ear(0, 0, .073 * Math.sin(beat - 1.25) + .11 * hop);
    ctx.restore();
    dots();
    butterfly(-12 * Math.sin(time * 2.4) - 40 * hop, -5 - 14 * Math.cos(time * 3.2) + 14 * hop,
      .18 * Math.sin(time * 6) - .5 * hop);
    if (tap.x < 327) reply(tap.age, 263, 67, 33, "note");
    else reply(tap.age, 723, 84, 39);
  };
}
