// 浏览器只能读取这两个公开值。不要在这里引入服务角色密钥。
export function getPublicConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !key || !/^https?:\/\//.test(url) || !URL.canParse(url)) return null;
  return { url, key };
}
