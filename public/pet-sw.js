// 只处理通用系统提醒。不缓存任何页面、接口、令牌或家庭资料。
self.addEventListener("push", (event) => {
  event.waitUntil(self.registration.showNotification("PET · 照护时间", {
    body: "今天还有照护安排没记，打开清单和家人核对一下。",
    tag: "pet-daily", icon: "/apple-icon.png", badge: "/icon.png",
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const home = new URL("/", self.location.origin).href;
    const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = pages.find((page) => new URL(page.url).pathname === "/");
    if (existing) {
      existing.postMessage("pet:show-family");
      return existing.focus();
    }
    return self.clients.openWindow(home + "?view=family");
  })());
});
