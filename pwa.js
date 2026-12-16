// PWA 安装提示：安卓 Chrome / Edge 支持「安装到桌面」时，在开场页底部显示一个轻量提示条。
// iOS Safari 与不支持该事件的浏览器不会显示；已安装（独立窗口运行）时也不显示。
(function () {
  "use strict";
  var deferred = null;
  var banner = null;

  function isStandalone() {
    try {
      return (
        window.matchMedia("(display-mode: standalone)").matches ||
        window.matchMedia("(display-mode: fullscreen)").matches ||
        window.navigator.standalone === true
      );
    } catch (e) {
      return false;
    }
  }

  function isNativeApp() {
    return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());
  }

  function removeBanner() {
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    banner = null;
  }

  function showBanner() {
    if (banner || isStandalone() || isNativeApp()) return;
    var intro = document.getElementById("intro");
    if (!intro) return;

    banner = document.createElement("div");
    banner.className = "pwa-install";
    banner.setAttribute("role", "dialog");
    banner.setAttribute("aria-label", "安装到桌面");
    banner.innerHTML =
      '<div class="pwa-install__copy">' +
        '<b>安装到桌面</b>' +
        '<span>像 App 一样全屏打开，断网也能看</span>' +
      '</div>' +
      '<button type="button" class="pwa-install__ok" data-act="install">安装</button>' +
      '<button type="button" class="pwa-install__later" data-act="later" aria-label="暂不安装">以后再说</button>';

    banner.addEventListener("click", function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest("[data-act]") : null;
      if (!btn) return;
      var act = btn.getAttribute("data-act");
      if (act === "install" && deferred) {
        var evt = deferred;
        deferred = null;
        removeBanner();
        evt.prompt();
        if (evt.userChoice && evt.userChoice.then) evt.userChoice.catch(function () {});
      } else if (act === "later") {
        removeBanner();
      }
    });

    intro.appendChild(banner);
  }

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferred = e;
    // 稍等开场动画稳定后再出现
    setTimeout(showBanner, 1800);
  });

  window.addEventListener("appinstalled", function () {
    deferred = null;
    removeBanner();
  });
})();
