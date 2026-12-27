import { AuthForm } from "@/components/auth-form";

export const metadata = { title: "登录" };

export default async function Login({ searchParams }: { searchParams: Promise<{ confirm?: string; updated?: string }> }) {
  const { confirm, updated } = await searchParams;
  const failed = confirm === "failed";
  const success = updated === "password" ? "密码已更新，请用新密码登录。" : updated === "closed" ? "账号已注销。" : undefined;
  return <AuthForm mode="login" success={success} notice={failed ? "确认链接无效或已过期，请检查邮箱或直接登录。" : undefined} />;
}
