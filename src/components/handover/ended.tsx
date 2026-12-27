import { Brand, Scene } from "../brand";

export function Ended({ unavailable = false }: { unavailable?: boolean }) {
  return (
    <div className="hand-intro">
      <Brand />
      <Scene name="seek" />
      <h1>{unavailable ? "暂时连不上托管服务" : "这份托管已不可用"}</h1>
      <p>{unavailable ? "请稍后重新打开主人发来的链接。" : "链接可能已到期、已撤销，或已在其他浏览器接收。请联系主人确认。"}</p>
    </div>
  );
}
