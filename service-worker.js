
const CACHE_NAME = "collection-route-manager-v1";

const APP_FILES = [
    "./",
    "./index.html",
    "./style.css",
    "./app.js",
    "./manifest.json",
    "./icon.svg"
];

// Install
self.addEventListener("install", event => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache => {
            return cache.addAll(APP_FILES);
        })
    );

    self.skipWaiting();
});

// Activate
self.addEventListener("activate", event => {
    event.waitUntil(
        caches.keys().then(keys =>
            Promise.all(
                keys
                    .filter(key => key !== CACHE_NAME)
                    .map(key => caches.delete(key))
            )
        )
    );

    self.clients.claim();
});

// Fetch
self.addEventListener("fetch", event => {
    const url = new URL(event.request.url);

    // Only cache same-origin GET requests
    if (url.origin !== self.location.origin) return;
    if (event.request.method !== "GET") return;

    // Never cache Supabase API/Auth requests
    if (
        url.pathname.includes("/rest/v1/") ||
        url.pathname.includes("/auth/v1/")
    ) return;

    event.respondWith(
        caches.match(event.request).then(cached => {
            return cached || fetch(event.request);
        })
    );
});
