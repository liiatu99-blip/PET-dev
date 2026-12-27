"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import type { Frame } from "./drawing";
import type { SceneName } from "./scenes";

type Props = { name: SceneName; src: string; alt: string; width: number; height: number };

export function Player({ name, src, alt, width, height }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const poster = useRef<HTMLImageElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = button.current!;
    const sheet = canvas.current!;
    const img = poster.current!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const form = name === "login" ? el.closest(".entry-screen") : null;
    let frame: Frame | undefined;
    let visible = false;
    let disposed = false;
    let loading = false;
    let raf = 0;
    let previous = 0;
    let time = 0;
    let tap = { age: 10, x: width / 2, y: height / 2 };
    let pending: typeof tap | undefined;
    let drawn = 0;

    function paint(now: number) {
      // 以真实经过的时间推进动作，限制绘制频率。恢复前台时不补播。
      raf = requestAnimationFrame(paint);
      const ms = previous ? now - previous : 0;
      previous = now;
      const dt = Math.min(.06, ms / 1000);
      time += dt;
      tap.age += dt;
      // 连点最多保留最后一次意图，等上一跳落地再起跳，不从空中切回原点。
      if (pending && tap.age >= 1.06) {
        tap = pending;
        pending = undefined;
      }
      if (drawn && now - drawn < 1000 / 60 - 1) return;
      drawn = now;
      const hidden = !!form?.querySelector('input[name="password"]:focus, .eye[aria-pressed="true"]');
      frame!(time, tap, hidden);
      if (!el.hasAttribute("data-live")) el.setAttribute("data-live", "");
    }

    function sync() {
      if (disposed) return;
      if (!visible || document.hidden || reduced.matches) {
        cancelAnimationFrame(raf);
        raf = previous = drawn = 0;
        pending = undefined;
        if (reduced.matches) el.removeAttribute("data-live");
        return;
      }
      if (frame) {
        if (!raf) raf = requestAnimationFrame(paint);
      } else if (!loading) {
        loading = true;
        import("./scenes").then(({ prepare }) => prepare(name, sheet, img)).then((draw) => {
          frame = draw;
          sync();
        }).catch(() => {
          // 慢网、旧浏览器或补充笔触加载失败时保留原插画。
          loading = false;
        });
      }
    }

    function touch(event: MouseEvent) {
      if (reduced.matches) return;
      const rect = el.getBoundingClientRect();
      // object-fit: contain 在矮屏会有左右留白，键盘触发时默认轻触正中。
      const scale = Math.min(rect.width / width, rect.height / height);
      const next = {
        x: width / 2 + (event.detail ? event.clientX - rect.left - rect.width / 2 : 0) / scale,
        y: height / 2 + (event.detail ? event.clientY - rect.top - rect.height / 2 : 0) / scale,
        age: 0,
      };
      if (tap.age >= 1.06) tap = next;
      else pending = next;
      sync();
    }

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(el);
    el.addEventListener("click", touch);
    reduced.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      el.removeEventListener("click", touch);
      reduced.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      el.removeAttribute("data-live");
    };
  }, [name, width, height]);

  return (
    <button className="scene" ref={button} type="button" aria-label={`${alt}，轻点互动`}>
      <Image ref={poster} src={src} width={width} height={height} alt={alt}
        unoptimized preload decoding="sync" draggable={false} />
      <canvas ref={canvas} width={width} height={height + 2 * Math.round(height * .1)} aria-hidden="true" />
    </button>
  );
}
