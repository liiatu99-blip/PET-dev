// 角色共用的节奏。脚掌的支撑时间、身体起伏与关节收放都从同一段步伐计算。
export const turn = Math.PI * 2;
export const clamp = (n: number) => Math.max(0, Math.min(1, n));
export function smooth(value: number) {
  const x = clamp(value);
  return x * x * (3 - 2 * x);
}

// 自由落体用抛物线，其余动作在两端减速。
export function arc(time: number, start: number, duration: number) {
  const u = clamp((time - start) / duration);
  return 4 * u * (1 - u);
}

export function pulse(time: number, start: number, duration: number) {
  return .5 - .5 * Math.cos(turn * clamp((time - start) / duration));
}

// 手指碰到正在进行的动作时，让当前动作收完。避免切回自动播放时从半空出现。
export function cue(time: number, period: number, delay: number, age: number, duration = 1) {
  const auto = time % period - delay;
  const overlap = auto - age;
  if (overlap >= 0 && overlap < duration) return auto;
  if (age < duration) return age;
  return age < 2 && auto >= 0 ? -1 : auto;
}

const stance = .46;

export function stride(phase: number) {
  const u = phase % 1;
  if (u < stance) return { reach: 1 - 2 * u / stance, lift: 0 };
  const t = (u - stance) / (1 - stance);
  // 摆腿首尾速度接上支撑期，脚先蹬离地面，再向前收回。
  const reach = 2 * smooth(t) - 1 - 2 * (1 - stance) / stance * t * (1 - t) * (1 - 2 * t);
  return { reach, lift: pulse(t, 0, 1) };
}

export function trot(phase: number, age: number, height: number, stepHeight: number) {
  const beat = (phase - stance / 2) * turn * 2;
  const air = arc(age, .14, .53);
  const fold = smooth(air * 1.38);
  const crouch = pulse(age, 0, .15) + .74 * pulse(age, .66, .17);
  const support = stepHeight * (.5 - .5 * Math.cos(beat)) * (1 - fold) - stepHeight * crouch;
  return { phase, beat, fold, support, air, rise: support + height * air };
}
