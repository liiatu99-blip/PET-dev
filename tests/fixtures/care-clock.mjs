// 仅在跨日用例的独立进程中运行。模拟 shanghaiTime 读取的日历，不影响认证有效期、系统或数据库时钟。
import { createServer } from "node:http";
import next from "next";

const server = createServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const app = next({ dev: false, hostname: "127.0.0.1", port });
await app.prepare();
server.on("request", app.getRequestHandler());
let instant;
const format = Intl.DateTimeFormat.prototype.formatToParts;
Intl.DateTimeFormat.prototype.formatToParts = function (date) {
  const { locale, timeZone } = this.resolvedOptions();
  return format.call(this, locale === "sv-SE" && timeZone === "Asia/Shanghai" ? instant : date);
};
process.on("message", (value) => {
  instant = new Date(value);
  process.send("ready");
});
process.on("disconnect", () => process.exit());
process.send("http://127.0.0.1:" + port);
