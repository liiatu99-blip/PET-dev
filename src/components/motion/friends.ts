import { around, type Drawing, type Frame } from "./drawing";
import { arc, cue, pulse, smooth, turn } from "./timing";

export function pets({ ctx, piece, reply, flutter, swatch, seam }: Drawing): Frame {
  const left = piece([328, 63, 133, 167], [420, 218],
    "M333 65H439L442 178 444 217 392 216 365 153 331 151Z");
  const right = piece([412, 74, 141, 158], [448, 219],
    "M445 171L456 114 493 75H555L553 198 497 203 477 220 430 218Z");
  const bird = piece([0, 0, 249, 180], [145, 83],
    "M0 0H214L226 58 248 68 222 89 202 100 153 173 125 184H0Z");
  const slip = piece([200, 41, 125, 114], [233, 67],
    "M223 41H325V149H201L212 88 241 71 217 62Z");
  const carton = piece([30, 207, 515, 281], undefined,
    "M30 211L175 215 486 222 530 220 544 257V488H30Z", "M115 263L156 256 155 200 377 203 388 229 423 226 423 264 400 288 409 330 153 330 116 315Z");
  const head = piece([114, 146, 308, 185], [275, 319],
    "M164 169L293 156 340 151Q394 235 390 289Q351 260 311 313L249 315Q231 269 162 298L154 272 155 225Z");
  const hands = piece([150, 276, 268, 90], undefined,
    "M163 336Q156 295 205 292Q255 286 245 333Q226 375 163 344ZM321 337Q314 294 357 286Q403 279 406 332Q387 371 321 341Z");
  const box = swatch([97, 359, 74, 74]);
  const ink = "#42291d";
  const fur = swatch([247, 230, 23, 21]);

  return (time, tap) => {
    const delivery = tap.x < 318 && tap.y < 158;
    const gift = cue(time, 7.7, 1.25, delivery ? tap.age : 10);
    const nudge = delivery ? 0 : pulse(tap.age, .04, .88);
    const kick = Math.sin(turn * time * 1.07) * (.06 + pulse(time % 4.2, .4, 1.48) * .11);
    const drop = pulse(gift, .11, .83);
    const peek = pulse(time % 5.3, 1.05, 1.68);
    left(0, 10 + 4 * kick, kick - nudge * .12);
    right(-7 - 9 * nudge, 9 - 6 * kick, -.66 * kick + .16 * pulse(delivery ? 10 : tap.age, .18, .74));
    ctx.fillStyle = box;
    ctx.fill(new Path2D("M103 262L159 255 163 220 404 220 448 224 454 354 102 351Z"));
    carton();
    ctx.fillRect(372, 226, 55, 50);
    seam("M353 216L421 219 490 222M399 245L452 248M420 270L447 270", ink, 7);
    ctx.fillStyle = fur;
    ctx.fillRect(174, 250, 207, 74);
    ctx.save();
    ctx.translate(0, -4 * peek - 15 * nudge);
    around(ctx, 275, 319, .024 * Math.sin(time * 2.4) + .04 * nudge, () => {
      head();
      seam("M128 269Q156 265 185 270M127 288Q153 279 188 280M132 310Q156 291 178 291M352 249Q375 236 405 230M356 263Q383 251 411 250M358 275Q380 268 402 273", ink, 6);
    });
    ctx.restore();
    seam("M128 325L209 323 301 325 433 321", ink, 7);
    hands();
    ctx.save();
    ctx.translate(-6 * drop, 6 * Math.sin(3.25 * time) + 6 * drop);
    around(ctx, 232, 68, .068 * drop, () => {
      slip(0, 0, .11 * Math.sin(3.25 * time + .9) + .15 * drop);
      bird();
      flutter(gift, 103, 84, 80, true);
    });
    ctx.restore();
    if (delivery) reply(tap.age, 273, 49, 28, "note");
    else reply(tap.age, 307, 144, 32);
  };
}

export function profile({ ctx, piece, swatch, seam, reply, flutter }: Drawing): Frame {
  const bird = piece([452, 0, 185, 130], [543, 120], "M452 0H637V106L569 110 565 115 518 116 461 104Z");
  const tailPath = "M17 320L137 328 148 415 138 479 149 530 164 534 160 571 80 556 30 481Z";
  const tail = piece([17, 319, 149, 258], [141, 543], tailPath);
  const paw = "M323 400Q351 383 356 350Q362 302 396 324L406 340 404 365Q366 433 324 443Z";
  const reflection = "M405 362Q402 307 435 320Q453 324 453 349L509 384 505 429Q458 422 405 362Z";
  const left = piece([314, 309, 95, 130], [338, 402], paw);
  const right = piece([401, 309, 113, 122], [488, 401], reflection);
  const lines = piece([330, 250, 48, 77], [381, 335]);
  const heart = piece([477, 205, 64, 59]);
  const mirror = piece([5, 111, 780, 470], undefined, undefined,
    tailPath + "M347 375L362 319 399 314 445 312 455 348 486 375 505 397 504 429 456 419 412 382 405 367 387 388 355 430 326 445 325 404Z M332 252H376V322L358 327 331 310ZM477 205H541V264H477Z");
  const brown = "#42281c";
  const wood = swatch([679, 271, 14, 38]);
  const fur = swatch([256, 357, 27, 21]);

  return (time, { age, x, y }) => {
    const chirp = x > 430 && y < 163;
    const beat = cue(time, 5.6, 2, chirp ? 10 : age);
    // 张开、加速击掌、停住。红心和接触线等掌心相碰才出现。
    const open = smooth(beat / .32) * (1 - smooth((beat - .33) / .17));
    const clap = pulse(beat, .48, .25);
    const sway = .11 * Math.sin(2.3 * time) + .08 * open;
    tail(0, 0, sway);
    mirror();
    seam("M386 317Q386 377 394 407M408 307Q401 346 413 399", brown, 7);
    seam("M397 322L398 382 404 408", wood, 14);
    seam("M132 565L158 566 182 566", brown, 7);
    seam("M141 546L174 549", fur, 27);
    seam("M302 391L333 403 318 429M479 395L511 401", fur, 29);
    // 两只爪子对称蓄力，让掌心在镜框处相遇。
    left(.8 * clap, 0, -.27 * open);
    around(ctx, 488, 401, .32 * open, () => {
      right(-.8 * clap);
      seam("M407 347Q412 387 502 425", brown, 6);
    });
    lines(0, 0, -.05 * clap, 1.1 * pulse(beat, .46, .37));
    heart(0, -8 * clap, .06 * Math.sin(3 * time), 1 + .22 * clap + .07 * Math.sin(4 * time));
    const sing = cue(time, 5.6, 2.42, chirp ? age : 10);
    const rise = arc(sing, .11, .48);
    around(ctx, 543, 120, -.09 * rise + .028 * Math.sin(3.2 * time), () => {
      bird(0, -21 * rise + 3);
      flutter(sing, 555, 73 - rise * 21, 74);
    });
    if (chirp) reply(age, 442, 78, 38, "note", -1);
    else reply((age - .47) * 1.78, 399, 290, 39);
  };
}

export function family({ ctx, piece, seam, flutter, reply }: Drawing): Frame {
  const puff = piece([585, 1, 156, 98], [602, 95], "M585 0H740V100H616L589 91Z");
  const birdPath = "M290 137L327 103 444 106 491 121 510 151 478 200 448 206 389 207 341 209 290 187Z";
  const bird = piece([288, 98, 234, 128], [421, 204], birdPath);
  const tail = piece([595, 275, 120, 128], [630, 383], "M595 274H715V401H646L607 372Z");
  const stripe = "M499 189L553 174 612 196 600 356 551 364 529 327 537 301 520 268 501 235Z";
  const catTail = piece([498, 171, 120, 200], [548, 355], stripe);
  const house = piece([30, 9, 764, 601], undefined, undefined,
    stripe + birdPath + "M585 0H740V100H616L589 91ZM386 197H449V225L400 229Z" +
    "M595 269H715V401H646L607 372ZM331 536L350 501 387 473 448 475 466 541 445 607H331Z");
  const sunflower = piece([331, 475, 138, 132], [389, 595],
    "M331 536L350 501 387 473 448 475 466 541 445 607H331Z");
  const eyelid = piece([369, 276, 21, 24]);
  const ink = "#3e2118";

  return (time, { age, x, y }) => {
    const tickle = y < 235 ? 0 : pulse(age, 0, .97);
    const sing = cue(time, 6.6, 3.4, y < 235 ? age : 10);
    const hop = arc(sing, .12, .51);
    const wind = Math.sin(turn * time / 4.3);
    puff(6 + 9 * wind, -7 - 6 * Math.sin(time * 2), .067 * wind);
    catTail(0, 0, .088 * Math.sin(2.7 * time) + .13 * tickle);
    tail(0, 0, (.14 + .14 * tickle) * Math.sin(8.5 * time));
    seam("M615 372L627 377 640 390", ink, 8);
    house();
    const angle = .046 * Math.sin(3.2 * time) - .07 * hop;
    const rise = 24 * hop;
    around(ctx, 421, 204 - rise, angle, () => {
      seam(`M417 ${197 - rise}l-13 35M440 ${196 - rise}l-4 36`, ink, 9);
      bird(0, 6 - rise);
      flutter(sing, 426, 174 - rise, 78);
    });
    sunflower(0, 0, .09 * wind + tickle * .14 * Math.sin(age * 12));
    const blink = time % 3.8 > 3.58;
    if (blink || tickle > .45) {
      for (const eye of [356, 427]) {
        eyelid(eye - 379, 2);
        seam(`M${eye - 10} 291q10 ${tickle ? -14 : 5} 21 0`, ink, 6);
      }
    }
    if (y < 235) reply(age, 257, 104, 33, "note", -1);
    else reply(age, x < 280 ? 197 : 644, x < 280 ? 325 : 288, 43);
  };
}
