// 仅用于本机 Auth 的找回密码测试。只收测试邮箱，只落盘短码，不转发邮件。
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer as httpServer } from "node:http";
import { createServer as tcpServer } from "node:net";
import { isAbsolute, join } from "node:path";

const directory = process.env.PET_TEST_INBOX;
if (!directory || !isAbsolute(directory)) throw new Error("请用 PET_TEST_INBOX 指定独立临时目录的绝对路径。");
const inbox = directory;
mkdirSync(inbox, { mode: 0o700, recursive: true });
const local = "127.0.0.1";
const template = readFileSync("supabase/templates/recovery.html");

httpServer((req, res) => {
  if (req.url !== "/recovery") return res.writeHead(404).end();
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(template);
}).listen(56447, local);

function codeFrom(message: string) {
  let body = message.split(/\n\n/).slice(1).join("\n");
  if (/encoding: base64/i.test(message)) body = Buffer.from(body, "base64").toString();
  if (/encoding: quoted-printable/i.test(message)) {
    body = body.replace(/=\n/g, "").replace(/=([A-F\d]{2})/ig, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  }
  return body.match(/>\s*(\d{6,10})\s*</)?.[1];
}

tcpServer((socket) => {
  const send = (text: string) => socket.write(text + "\r\n");
  socket.setEncoding("utf8");
  socket.setTimeout(15000, () => socket.destroy());
  socket.on("error", () => socket.destroy());
  let buffer = "";
  let message: string | null = null;
  let address = "";
  send("220 localhost test");
  socket.on("data", (chunk) => {
    buffer += chunk;
    if (socket.bytesRead > 256 * 1024) return socket.destroy();
    while (buffer.includes("\r\n")) {
      const pos = buffer.indexOf("\r\n");
      const line = buffer.slice(0, pos);
      buffer = buffer.slice(pos + 2);
      if (message !== null) {
        if (line !== ".") { message += line + "\n"; continue; }
        const code = codeFrom(message);
        if (address && code) {
          writeFileSync(join(inbox, address), code, { mode: 0o600 });
          send("250 saved");
        } else send("550 missing recovery code");
        message = null;
        address = "";
      } else if (/^EHLO/i.test(line)) send("250-localhost\r\n250 PIPELINING");
      else if (/^RCPT/i.test(line)) {
        address = line.match(/<(pet-m2-[a-f0-9-]+@example\.com)>/i)?.[1] ?? "";
        send(address ? "250 ok" : "553 invalid");
      } else if (/^DATA/i.test(line) && address) { message = ""; send("354 start"); }
      else if (/^QUIT/i.test(line)) { socket.end("221 bye\r\n"); return; }
      else send("250 ok");
    }
  });
}).listen(56446, local, () => console.log("本机测试收件箱已启动。"));
