// ELMAR PWA Service Worker
// Version: 4.0.0
// Last updated: 2025-01-20

const CACHE_NAME = 'elmar-pwa-v4';
const RUNTIME_CACHE = 'elmar-runtime-v4';

// Zasoby do cache'owania podczas instalacji
const PRECACHE_URLS = [
    '/',
    '/index.html',
    '/offline.html',
    '/manifest.json',
    '/logo.png',
    '/icons/icon-72.png',
    '/icons/icon-96.png',
    '/icons/icon-128.png',
    '/icons/icon-144.png',
    '/icons/icon-152.png',
    '/icons/icon-192.png',
    '/icons/icon-384.png',
    '/icons/icon-512.png'
];

// CDN resources - cache'ujemy dla offline
const CDN_URLS = [
    'https://cdnjs.cloudflare.com/ajax/libs/quagga/0.12.1/quagga.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.31/jspdf.plugin.autotable.min.js',
    'https://cdn.jsdelivr.net/npm/jsbarcode@3.11.5/dist/JsBarcode.all.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'
];

// Instalacja Service Worker
self.addEventListener('install', (event) => {
    console.log('[SW] Installing Service Worker v4...');

    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => {
                console.log('[SW] Precaching app shell');
                return cache.addAll(PRECACHE_URLS.concat(CDN_URLS).map(url => {
                    return new Request(url, { mode: 'no-cors' });
                })).catch(err => {
                    console.warn('[SW] Some resources failed to cache:', err);
                    // Kontynuuj mimo błędów - niektóre zasoby mogą nie być dostępne
                    return cache.addAll(PRECACHE_URLS.map(url => {
                        return new Request(url, { mode: 'no-cors' });
                    }));
                });
            })
            .then(() => self.skipWaiting())
    );
});

// Aktywacja - czyszczenie starych cache'y
self.addEventListener('activate', (event) => {
    console.log('[SW] Activating Service Worker v4...');

    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((cacheName) => {
                    if (cacheName !== CACHE_NAME && cacheName !== RUNTIME_CACHE) {
                        console.log('[SW] Deleting old cache:', cacheName);
                        return caches.delete(cacheName);
                    }
                })
            );
        }).then(() => self.clients.claim())
    );
});

// Fetch - strategia cache
self.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);

    // Strategia dla różnych typów zasobów

    // 1. Dla PHP (send_excel.php, send_pdf.php) - zawsze sieć
    if (url.pathname.endsWith('.php')) {
        event.respondWith(
            fetch(request).catch(() => {
                return new Response(
                    JSON.stringify({ error: 'Brak połączenia z internetem' }),
                    { headers: { 'Content-Type': 'application/json' } }
                );
            })
        );
        return;
    }

    // 2. Dla API i zewnętrznych zasobów - Network First
    if (url.origin !== location.origin) {
        event.respondWith(
            fetch(request)
                .then((response) => {
                    // Klonuj odpowiedź dla cache
                    const responseClone = response.clone();
                    caches.open(RUNTIME_CACHE).then((cache) => {
                        cache.put(request, responseClone);
                    });
                    return response;
                })
                .catch(() => {
                    return caches.match(request);
                })
        );
        return;
    }

    // 3. Dla lokalnych zasobów - Cache First
    event.respondWith(
        caches.match(request)
            .then((cachedResponse) => {
                if (cachedResponse) {
                    // Zwróć z cache, ale zaktualizuj w tle
                    fetch(request).then((response) => {
                        caches.open(CACHE_NAME).then((cache) => {
                            cache.put(request, response);
                        });
                    }).catch(() => {
                        // Ignoruj błędy aktualizacji w tle
                    });
                    return cachedResponse;
                }

                // Nie ma w cache - pobierz z sieci
                return fetch(request)
                    .then((response) => {
                        // Nie cache'uj jeśli odpowiedź nie jest OK
                        if (!response || response.status !== 200 || response.type === 'error') {
                            return response;
                        }

                        // Klonuj i zapisz w cache
                        const responseClone = response.clone();
                        caches.open(CACHE_NAME).then((cache) => {
                            cache.put(request, responseClone);
                        });

                        return response;
                    })
                    .catch(() => {
                        // Offline fallback
                        if (request.destination === 'document') {
                            return caches.match('/index.html');
                        }
                    });
            })
    );
});

// Obsługa wiadomości z aplikacji
self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }

    if (event.data && event.data.type === 'CLEAR_CACHE') {
        event.waitUntil(
            caches.keys().then((cacheNames) => {
                return Promise.all(
                    cacheNames.map((cacheName) => caches.delete(cacheName))
                );
            }).then(() => {
                return self.clients.matchAll();
            }).then((clients) => {
                clients.forEach((client) => {
                    client.postMessage({ type: 'CACHE_CLEARED' });
                });
            })
        );
    }
});

// Synchronizacja w tle (Background Sync API)
self.addEventListener('sync', (event) => {
    console.log('[SW] Background sync triggered:', event.tag);

    if (event.tag === 'sync-documents') {
        event.waitUntil(
            // Tutaj można dodać logikę synchronizacji dokumentów
            Promise.resolve()
        );
    }
});

// Powiadomienia Push (jeśli będą potrzebne w przyszłości)
self.addEventListener('push', (event) => {
    if (event.data) {
        const data = event.data.json();
        const options = {
            body: data.body,
            icon: '/icons/icon-192.png',
            badge: '/icons/icon-72.png',
            vibrate: [200, 100, 200],
            data: {
                dateOfArrival: Date.now(),
                primaryKey: 1
            }
        };

        event.waitUntil(
            self.registration.showNotification(data.title, options)
        );
    }
});

console.log('[SW] Service Worker loaded successfully v3');
