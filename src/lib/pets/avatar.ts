import "server-only";
import sharp from "sharp";
import { avatarTypes, maxAvatarBytes } from "./model";
import { InputError } from "./input";

export async function readAvatar(form: FormData) {
  const file = form.get("avatar");
  if (file === null || (file instanceof File && file.size === 0)) {
    return form.get("reset_avatar") === "yes" ? null : undefined;
  }
  if (!(file instanceof File) || file.size > maxAvatarBytes || !avatarTypes.includes(file.type)) {
    throw new InputError("请上传不超过 6 兆的常规照片，支持 JPG、PNG 和 WebP。");
  }
  try {
    // 不接收外部 URL、原始数据地址或矢量文件。解码后重新编码，移除拍摄位置等元数据。
    const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 32_000_000 });
    const { format, pages } = await image.metadata();
    if (!["jpeg", "webp", "png"].includes(format) || (pages && pages !== 1)) throw new Error();
    const data = await image.rotate().resize(256, 256, { fit: "cover" }).webp({ quality: 84 }).toBuffer();
    return `data:image/webp;base64,${data.toString("base64")}`;
  } catch {
    throw new InputError("无法读取这张图片，请换一张清晰的静态照片。");
  }
}
