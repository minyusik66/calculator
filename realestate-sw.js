/* 부동산 고객관리 - 오프라인 실행용. 고객 자료는 여기에 저장하지 않습니다. */
var PREFIX = "realestate-app-";
var CACHE = PREFIX + "v1";
var FILES = ["realestate.html", "realestate-manifest.json", "realestate-icon-192.png", "realestate-icon-512.png", "realestate-icon-maskable-512.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); })
    .then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  /* 같은 주소의 다른 앱(계산기 등) 캐시는 건드리지 않음 */
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf(PREFIX) === 0 && k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (req.mode === "navigate") {
    /* 화면: 최신 파일 우선, 인터넷이 없거나 4초 넘게 느리면 저장본 */
    var net = fetch(req.url, { cache: "no-cache" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      var copy = res.clone();
      return caches.open(CACHE).then(function (c) { return c.put("realestate.html", copy); })
        .catch(function () {}).then(function () { return res; });
    });
    var saved = function () { return caches.open(CACHE).then(function (c) { return c.match("realestate.html"); }); };
    var slow = new Promise(function (ok) { setTimeout(ok, 4000); }).then(saved)
      .then(function (r) { return r || net; });
    e.waitUntil(net.catch(function () {}));
    e.respondWith(Promise.race([
      net.catch(function () { return saved().then(function (r) { return r || Response.error(); }); }), slow
    ]));
    return;
  }
  /* 아이콘·글꼴: 저장본 우선 */
  if (url.origin === self.location.origin || url.hostname === "cdn.jsdelivr.net") {
    e.respondWith(caches.open(CACHE).then(function (c) {
      return c.match(req).then(function (hit) {
        return hit || fetch(req).then(function (res) {
          if (res.ok) c.put(req, res.clone());
          return res;
        });
      });
    }));
  }
});
