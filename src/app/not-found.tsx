import Link from "next/link";

export default function NotFound() {
  return (
    <main className="page-inset grid min-h-dvh content-center gap-5">
      <h1 className="section-title">找不到这个页面</h1>
      <Link className="primary-btn" href="/">返回照护</Link>
    </main>
  );
}
