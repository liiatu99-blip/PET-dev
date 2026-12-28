// 户主发出的家庭邀请是 24 位十六进制。允许粘贴带空格和连字符的分组格式。
export function familyInvite(value: string) {
  const code = value.replace(/[\s-]/g, "");
  return /^[A-F0-9]{24}$/i.test(code) ? code.toUpperCase() : null;
}
