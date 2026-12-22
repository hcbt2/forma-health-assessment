import Link from "next/link";

export default function NotFound() {
  return (
    <main className="intro">
      <h1>找不到此页面</h1>
      <Link className="primary-action" href="/">返回首页</Link>
    </main>
  );
}
