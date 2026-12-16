// 离线缓存：首次打开后把全部资源缓存到手机/电脑本地，之后断网也能打开
// 更新策略：页面与脚本走「网络优先」（联网时总能拿到最新版，断网回退缓存）；
//           大型依赖与图片走「缓存优先」（省流量、离线可用）。
const CACHE = "xmas-tree-v5";

// 安装时预缓存的核心资源（约 20MB，已去掉手机用不到的 nosimd 版 WASM，改用运行时按需缓存）
const CORE = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./main.js",
  "./store.js",
  "./gesture-learn.js",
  "./pwa.js",
  "./manifest.json",
  "./gifts-manifest.json",
  "./preview.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
  "./vendor/mediapipe/vision_bundle.js",
  "./vendor/mediapipe/wasm/vision_wasm_internal.js",
  "./vendor/mediapipe/wasm/vision_wasm_internal.wasm",
  "./vendor/three/three.module.js",
  "./vendor/three/OrbitControls.js",
  "./vendor/three/RoomEnvironment.js",
  "./hand_landmarker.task",
  "./christmas-tree.ico",
];

// 这些文件联网时优先取最新，断网时回退缓存
const SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./main.js",
  "./store.js",
  "./gesture-learn.js",
  "./pwa.js",
  "./manifest.json",
  "./gifts-manifest.json",
];

const absUrl = (p) => new URL(p, self.location.href).href;
const SHELL_URLS = new Set(SHELL.map(absUrl));

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      // 逐个缓存，个别资源缺失不至于让整个离线安装失败
      await Promise.allSettled(CORE.map((url) => cache.add(new Request(url, { cache: "reload" }))));
      // 礼盒照片按清单一并缓存，保证第一次安装后断网也能比心看照片
      try {
        const res = await fetch("./gifts-manifest.json", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          const urls = (data.photos || []).map((p) => p && p.url).filter(Boolean).map(absUrl);
          await Promise.allSettled(urls.map((u) => cache.add(new Request(u, { cache: "reload" }))));
        }
      } catch (e) { /* 没有清单时忽略 */ }
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 不拦截 Node 本地服务器的动态接口（/api/photos、/api/gifts）
  if (url.pathname === "/api/photos" || url.pathname === "/api/gifts" || url.pathname.endsWith("/api/photos") || url.pathname.endsWith("/api/gifts")) return;

  const isNavigation = req.mode === "navigate";
  const isShell = SHELL_URLS.has(url.origin + url.pathname);

  if (isNavigation || isShell) {
    // 网络优先：联网时拿最新版并顺手更新缓存；断网/超时回退缓存
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const hit = await caches.match(req, { ignoreSearch: true });
          if (hit) return hit;
          if (isNavigation) {
            const shell = await caches.match(absUrl("./index.html"));
            if (shell) return shell;
          }
          return Response.error();
        })
    );
    return;
  }

  // 其余静态资源（WASM、模型、照片等）：缓存优先，没有则联网并缓存
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
