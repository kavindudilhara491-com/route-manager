// ==========================================
// COLLECTION ROUTE MANAGER
// ==========================================


// ==========================================
// MAP
// ==========================================

const map = L.map("map").setView(
    [7.8731, 80.7718],
    8
);


// ==========================================
// SATELLITE MAP + PLACE / CITY LABELS
// ==========================================

// Satellite imagery
const satelliteLayer = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    {
        maxZoom: 19,
        attribution: "Tiles &copy; Esri"
    }
).addTo(map);


// City / town / place names + boundaries
const labelsLayer = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
    {
        maxZoom: 19,
        transparent: true,
        attribution: "Labels &copy; Esri"
    }
).addTo(map);

// ==========================================
// VARIABLES
// ==========================================

let shops = [];

let currentLocation = null;

let currentMarker = null;

let manualMarker = null;

let selectingLocation = false;

let temporaryLocation = null;

let shopMarkers = [];



// ==========================================
// SUPABASE CONFIGURATION
// ==========================================
const SUPABASE_URL = "https://vdoifgnzglirpyaxhvli.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_8y0SK2YLQbw1KPy3J2jPSg_wCEj_LuY";
const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY
);

let currentUser = null;
let authMode = "login";

const authScreen = document.getElementById("authScreen");
const appMain = document.getElementById("appMain");
const authForm = document.getElementById("authForm");
const authMessage = document.getElementById("authMessage");
const authSubmit = document.getElementById("authSubmit");
const userEmail = document.getElementById("userEmail");
const logoutBtn = document.getElementById("logoutBtn");

function setAuthMode(mode) {
    authMode = mode;
    document.getElementById("loginTab").classList.toggle("active", mode === "login");
    document.getElementById("registerTab").classList.toggle("active", mode === "register");
    authSubmit.textContent = mode === "login" ? "Login" : "Create account";
    document.getElementById("authPassword").autocomplete =
        mode === "login" ? "current-password" : "new-password";
    authMessage.textContent = "";
}

document.getElementById("loginTab").addEventListener("click", () => setAuthMode("login"));
document.getElementById("registerTab").addEventListener("click", () => setAuthMode("register"));

authForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    authSubmit.disabled = true;
    authMessage.textContent = "Please wait...";
    const email = document.getElementById("authEmail").value.trim();
    const password = document.getElementById("authPassword").value;

    try {
        if (authMode === "register") {
            const { data, error } = await supabaseClient.auth.signUp({ email, password });
            if (error) throw error;
            if (data.session) {
                authMessage.style.color = "#86efac";
                authMessage.textContent = "Account created. Signing you in...";
            } else {
                authMessage.style.color = "#86efac";
                authMessage.textContent = "Account created. Check your email to confirm, then log in.";
            }
        } else {
            const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
            if (error) throw error;
        }
    } catch (error) {
        authMessage.style.color = "#fca5a5";
        authMessage.textContent = error.message || "Authentication failed.";
    } finally {
        authSubmit.disabled = false;
    }
});

logoutBtn.addEventListener("click", async () => {
    const { error } = await supabaseClient.auth.signOut();
    if (error) alert("Sign out failed: " + error.message);
});

async function handleAuthSession(session) {
    currentUser = session?.user || null;

        const appHeader = document.getElementById("appHeader");

    if (!currentUser) {
        shops = [];
        renderShops();
        loadAllMarkers();
        appMain.classList.add("hidden");
        authScreen.classList.remove("hidden");
        logoutBtn.classList.add("hidden");
        userEmail.textContent = "";
        return;
    }

    authScreen.classList.add("hidden");
    appMain.classList.remove("hidden");
    appHeader?.classList.remove("hidden");
    logoutBtn.classList.remove("hidden");
    userEmail.textContent = currentUser.email || "Signed in";
    await loadShopsFromCloud();

    if (navigator.onLine) {
    await syncPendingShops();
    }

    setTimeout(() => map.invalidateSize(), 150);
}



async function loadShopsFromCloud() {

    if (!currentUser) return;

    let cloudShops = [];

    if (navigator.onLine) {

        const { data, error } = await supabaseClient
            .from("shops")
            .select("*")
            .eq("user_id", currentUser.id)
            .order("created_at", { ascending: false });

        if (error) {
            console.error("Cloud loading failed:", error);
        } else {
            cloudShops = (data || []).map(row => ({
                id: row.id,
                name: row.name,
                owner: row.owner || "",
                phone: row.phone || "",
                notes: row.notes || "",
                lat: Number(row.lat),
                lng: Number(row.lng),
                status: row.status || "Pending",
                amount: 0,
                createdAt: row.created_at
            }));
        }
    }

    // Include locally saved shops not yet synced
    const pending = getPendingShops().map(row => ({
        id: row.id,
        name: row.name,
        owner: row.owner || "",
        phone: row.phone || "",
        notes: row.notes || "",
        lat: Number(row.lat),
        lng: Number(row.lng),
        status: row.status || "Pending",
        amount: 0,
        createdAt: row.created_at || new Date().toISOString(),
        syncPending: true
    }));

    const cloudIds = new Set(cloudShops.map(shop => shop.id));

    shops = [
        ...pending.filter(shop => !cloudIds.has(shop.id)),
        ...cloudShops
    ];

    renderShops();
    loadAllMarkers();
}


supabaseClient.auth.onAuthStateChange((_event, session) => {
    // Defer DB work outside the auth callback to avoid locking the auth client.
    setTimeout(() => handleAuthSession(session), 0);
});

(async function initializeAuth() {
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) {
        authMessage.textContent = error.message;
        return;
    }
    await handleAuthSession(data.session);
})();


// ==========================================
// HTML ELEMENTS
// ==========================================

const addShopBtn =
    document.getElementById(
        "addShopBtn"
    );

const selectLocationBtn =
    document.getElementById(
        "selectLocationBtn"
    );

const shopModal =
    document.getElementById(
        "shopModal"
    );

const closeModal =
    document.getElementById(
        "closeModal"
    );

const shopForm =
    document.getElementById(
        "shopForm"
    );

const saveShopBtn =
    document.getElementById(
        "saveShopBtn"
    );

const shopList =
    document.getElementById(
        "shopList"
    );

const shopCount =
    document.getElementById(
        "shopCount"
    );

const mapMessage =
    document.getElementById(
        "mapMessage"
    );


// ==========================================
// LOAD SHOPS
// Cloud initialization renders the authenticated user's shops.


// ==========================================
// ADD SHOP BUTTON
// ==========================================

addShopBtn.addEventListener(
    "click",
    function () {

        openShopModal(
            "gps"
        );

    }
);


// ==========================================
// SELECT LOCATION BUTTON
// ==========================================

selectLocationBtn.addEventListener(
    "click",
    function () {

        selectingLocation = true;

        temporaryLocation = null;

        mapMessage.textContent =
            "📍 Now click a location on the map";

        mapMessage.style.background =
            "rgba(37, 99, 235, 0.95)";

    }
);


// ==========================================
// MAP CLICK
// ==========================================

map.on(
    "click",
    function (event) {

        if (!selectingLocation) {
            return;
        }


        const lat =
            event.latlng.lat;

        const lng =
            event.latlng.lng;


        temporaryLocation = {
            lat: lat,
            lng: lng
        };


        // Remove old marker

        if (manualMarker) {

            map.removeLayer(
                manualMarker
            );

        }


        // New marker

        manualMarker =
            L.marker(
                [lat, lng]
            )
            .addTo(map);


        manualMarker
            .bindPopup(
                `
                <b>📍 Selected Location</b><br><br>
                Latitude: ${lat.toFixed(6)}<br>
                Longitude: ${lng.toFixed(6)}
                `
            )
            .openPopup();


        selectingLocation = false;


        mapMessage.textContent =
            "📍 Location selected. Enter shop details.";


        mapMessage.style.background =
            "rgba(22, 163, 74, 0.95)";


        // Open modal

        openShopModal(
            "manual",
            temporaryLocation
        );

    }
);


// ==========================================
// RESET MODAL STATE
// ==========================================

function resetModalState() {

    shopForm.removeAttribute("data-editing-id");

    saveShopBtn.textContent =
        "💾 Save Shop";

    saveShopBtn.disabled = true;

    document.getElementById(
        "modalTitle"
    ).textContent =
        "🏪 Add Shop";
}


// ==========================================
// OPEN SHOP MODAL
// ==========================================

function openShopModal(
    mode,
    location = null
) {

    // Always start Add Shop with a clean state.
    resetModalState();
    shopForm.reset();

    document.getElementById(
        "latitude"
    ).textContent = "-";

    document.getElementById(
        "longitude"
    ).textContent = "-";

    document.getElementById(
        "accuracyBox"
    ).textContent =
        "📡 Location: Waiting...";


    shopModal.classList.remove(
        "hidden"
    );


    saveShopBtn.disabled = true;


    // MANUAL LOCATION

    if (
        mode === "manual" &&
        location
    ) {

        setLocationFields(
            location.lat,
            location.lng,
            null
        );

        saveShopBtn.disabled =
            false;

        return;
    }


    // GPS LOCATION

    getGPSLocation();

}


// ==========================================
// GET GPS
// ==========================================

function getGPSLocation() {

    if (
        !navigator.geolocation
    ) {

        alert(
            "GPS is not supported by this browser."
        );

        return;
    }


    document.getElementById(
        "accuracyBox"
    ).textContent =
        "📡 Getting real GPS location...";


    navigator.geolocation.getCurrentPosition(

        function (position) {

            const lat =
                position.coords.latitude;

            const lng =
                position.coords.longitude;

            const accuracy =
                position.coords.accuracy;


            currentLocation = {
                lat: lat,
                lng: lng
            };


            setLocationFields(
                lat,
                lng,
                accuracy
            );


            saveShopBtn.disabled =
                false;


            // Move map

            map.setView(
                [lat, lng],
                18
            );


            // Remove old current marker

            if (currentMarker) {

                map.removeLayer(
                    currentMarker
                );

            }


            currentMarker =
                L.marker(
                    [lat, lng]
                )
                .addTo(map)
                .bindPopup(
                    "📍 Your Current GPS Location"
                )
                .openPopup();

        },

        function (error) {

            console.error(
                "GPS ERROR:",
                error
            );


            document.getElementById(
                "accuracyBox"
            ).textContent =
                "❌ GPS location failed";


            if (
                error.code === 1
            ) {

                alert(
                    "Location permission denied. Please allow location access."
                );

            }

            else if (
                error.code === 2
            ) {

                alert(
                    "Location unavailable. Please enable Location Services."
                );

            }

            else if (
                error.code === 3
            ) {

                alert(
                    "GPS timeout. Please try again."
                );

            }

        },

        {
            enableHighAccuracy: true,
            timeout: 30000,
            maximumAge: 0
        }

    );

}


// ==========================================
// SET LOCATION FIELDS
// ==========================================

function setLocationFields(
    lat,
    lng,
    accuracy
) {

    document.getElementById(
        "latitude"
    ).textContent =
        lat.toFixed(6);


    document.getElementById(
        "longitude"
    ).textContent =
        lng.toFixed(6);


    if (accuracy) {

        document.getElementById(
            "accuracyBox"
        ).textContent =
            `🎯 GPS Accuracy: ${Math.round(accuracy)} meters`;

    }

    else {

        document.getElementById(
            "accuracyBox"
        ).textContent =
            "📍 Manually selected map location";

    }

}


// ==========================================
// OFFLINE SHOP STORAGE & AUTO SYNC
// ==========================================

function getPendingKey() {
    return `pendingShops_${currentUser.id}`;
}

function getPendingShops() {
    if (!currentUser) return [];

    return JSON.parse(
        localStorage.getItem(getPendingKey()) || "[]"
    );
}

function savePendingShops(pending) {
    localStorage.setItem(
        getPendingKey(),
        JSON.stringify(pending)
    );
}

function isNetworkError(error) {
    const message = (error?.message || "").toLowerCase();

    return (
        !navigator.onLine ||
        message.includes("fetch") ||
        message.includes("network") ||
        message.includes("failed to fetch")
    );
}

// Sync locally saved shops to Supabase

async function syncPendingShops() {

    if (!currentUser || !navigator.onLine) return;

    let pending = getPendingShops();

    if (pending.length === 0) {
        mapMessage.textContent = "✅ All shops are synced.";
        return;
    }

    mapMessage.textContent =
        `🔄 Syncing ${pending.length} offline shop(s)...`;

    const remaining = [];

    for (const shop of pending) {

        try {
            const { error } = await supabaseClient
                .from("shops")
                .upsert(shop, { onConflict: "id" });

            if (error) {
                console.error("SYNC ERROR:", error);
                remaining.push(shop);
            }

        } catch (err) {
            console.error("SYNC FAILED:", err);
            remaining.push(shop);
        }
    }

    savePendingShops(remaining);

    await loadShopsFromCloud();

    if (remaining.length === 0) {
        mapMessage.textContent =
            "✅ Offline shops synced successfully!";
    } else {
        mapMessage.textContent =
            `⚠️ ${remaining.length} shop(s) still waiting to sync. Check console.`;
    }
}

// Retry when internet returns
window.addEventListener("online", () => {
    setTimeout(syncPendingShops, 1500);
});

// Retry when app becomes active again
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        syncPendingShops();
    }
});



// ==========================================
// OFFLINE SHOP STORAGE & AUTO SYNC
// ==========================================

function getPendingKey() {
    return `pendingShops_${currentUser.id}`;
}

function getPendingShops() {
    if (!currentUser) return [];

    return JSON.parse(
        localStorage.getItem(getPendingKey()) || "[]"
    );
}

function savePendingShops(pending) {
    localStorage.setItem(
        getPendingKey(),
        JSON.stringify(pending)
    );
}

function isNetworkError(error) {
    const message = (error?.message || "").toLowerCase();

    return (
        !navigator.onLine ||
        message.includes("fetch") ||
        message.includes("network") ||
        message.includes("failed to fetch")
    );
}

// Sync locally saved shops to Supabase
async function syncPendingShops() {
    if (!currentUser || !navigator.onLine) return;

    let pending = getPendingShops();

    if (pending.length === 0) return;

    mapMessage.textContent =
        `🔄 Syncing ${pending.length} offline shop(s)...`;

    const remaining = [];

    for (const shop of pending) {
        const { error } = await supabaseClient
            .from("shops")
            .upsert(shop, { onConflict: "id" });

        if (error) {
            remaining.push(shop);
            console.error("Shop sync failed:", error);
        }
    }

    savePendingShops(remaining);

    await loadShopsFromCloud();

    if (remaining.length === 0) {
        mapMessage.textContent =
            "✅ All offline shops synced successfully!";
    } else {
        mapMessage.textContent =
            `⚠️ ${remaining.length} shop(s) waiting to sync.`;
    }
}

// Automatically sync when internet returns
window.addEventListener("online", syncPendingShops);


// ==========================================
// SAVE SHOP
// ==========================================



shopForm.addEventListener(
    "submit",
    async function (event) {

        event.preventDefault();

        if (!currentUser) {
            alert("Please log in first.");
            return;
        }

        const name = document.getElementById("shopName").value.trim();
        const owner = document.getElementById("ownerName").value.trim();
        const phone = document.getElementById("phone").value.trim();
        const notes = document.getElementById("notes").value.trim();

        const latText = document.getElementById("latitude").textContent;
        const lngText = document.getElementById("longitude").textContent;

        if (!name || latText === "-" || lngText === "-") {
            alert("Please enter shop name and location.");
            return;
        }

        const editingId = shopForm.dataset.editingId;

        // Existing shop edit: online only for this first stage
        if (editingId) {

            if (!navigator.onLine) {
                alert("Editing offline will be available in the next update.");
                return;
            }

            const { error } = await supabaseClient
                .from("shops")
                .update({
                    name, owner, phone, notes,
                    lat: Number(latText),
                    lng: Number(lngText),
                    updated_at: new Date().toISOString()
                })
                .eq("id", editingId)
                .eq("user_id", currentUser.id);

            if (error) {
                alert("Shop update failed: " + error.message);
                return;
            }

            await loadShopsFromCloud();
            resetModalState();

            if (manualMarker) {
                map.removeLayer(manualMarker);
                manualMarker = null;
            }

            shopModal.classList.add("hidden");
            mapMessage.textContent = "✅ Shop updated successfully";
            return;
        }

        // Create a permanent UUID before saving.
        // This prevents duplicate records during retry.
        const newShop = {
            id: crypto.randomUUID(),
            user_id: currentUser.id,
            name,
            owner,
            phone,
            notes,
            lat: Number(latText),
            lng: Number(lngText),
            status: "Pending"
        };

        // Offline: save locally
        if (!navigator.onLine) {

            const pending = getPendingShops();
            pending.push(newShop);
            savePendingShops(pending);

            await loadShopsFromCloud();

            shopModal.classList.add("hidden");
            mapMessage.textContent =
                "📴 Shop saved offline. It will sync when internet returns.";

            return;
        }

        // Online: save to Supabase
        const { error } = await supabaseClient
            .from("shops")
            .upsert(newShop, { onConflict: "id" });

        if (error) {

            if (isNetworkError(error)) {

                const pending = getPendingShops();
                pending.push(newShop);
                savePendingShops(pending);

                await loadShopsFromCloud();

                shopModal.classList.add("hidden");
                mapMessage.textContent =
                    "📴 Connection lost. Shop saved locally for sync.";

                return;
            }

            alert("Shop save failed: " + error.message);
            return;
        }

        await loadShopsFromCloud();

        shopModal.classList.add("hidden");
        mapMessage.textContent = "✅ Shop saved successfully";
    }
);



// ==========================================
// SAVE LOCAL STORAGE
// ==========================================

// Shop data is stored in Supabase; no localStorage write is used.


// ==========================================
// RENDER SHOP LIST
// ==========================================

function renderShops() {

    shopList.innerHTML = "";


    shopCount.textContent =
        shops.length;


    if (
        shops.length === 0
    ) {

        shopList.innerHTML =
            `
            <div class="empty">
                🏪 No shops saved yet.
            </div>
            `;

        return;
    }


    shops.forEach(
        function (shop) {

            const card =
                document.createElement(
                    "div"
                );


            card.className =
                "shop-card";


            card.innerHTML =
                `
                <div class="shop-name">
                    🏪 ${escapeHTML(shop.name)}
                </div>

                <div class="shop-info">

                    👤 ${escapeHTML(shop.owner || "No owner")}
                    <br>

                    📞 ${escapeHTML(shop.phone || "No phone")}
                    <br>

                    📍 ${shop.lat.toFixed(6)},
                    ${shop.lng.toFixed(6)}
                    <br>

                    🟡 ${shop.status}

                </div>

                <div class="shop-actions">

                <button
                class="view-btn"
                onclick="viewShop('${shop.id}')"
                >
                📍 View
                </button>

                <button
                class="route-btn"
                onclick="navigateToShop('${shop.id}')"
                >
                🧭 Route
                </button>

                <button
                class="edit-btn"
                onclick="editShop('${shop.id}')"
                >
                ✏️ Edit
                </button>

                <button
                class="delete-btn"
                onclick="deleteShop('${shop.id}')"
                >
                🗑️ Delete
                </button>

                </div>
                `;

            shopList.appendChild(
                card
            );

        }
    );

}


// ==========================================
// ADD SHOP MARKER
// ==========================================

function addShopMarker(
    shop
) {

    const marker =
        L.marker(
            [
                shop.lat,
                shop.lng
            ]
        )
        .addTo(map);


    marker.bindPopup(
        `
        <b>🏪 ${escapeHTML(shop.name)}</b>
        <br><br>
        👤 ${escapeHTML(shop.owner || "-")}
        <br>
        📞 ${escapeHTML(shop.phone || "-")}
        <br><br>

        <button
            onclick="navigateToShop(${shop.id})"
        >
            🧭 Route
        </button>
        `
    );


    shopMarkers.push(
        {
            id: shop.id,
            marker: marker
        }
    );

}


// ==========================================
// LOAD MARKERS
// ==========================================

function loadAllMarkers() {

    shopMarkers.forEach(
        item => {

            map.removeLayer(
                item.marker
            );

        }
    );


    shopMarkers = [];


    shops.forEach(
        shop => {

            addShopMarker(
                shop
            );

        }
    );

}


loadAllMarkers();


// ==========================================
// VIEW SHOP
// ==========================================

function viewShop(
    id
) {

    const shop =
        shops.find(
            item =>
                String(item.id) === String(id)
        );


    if (!shop) {
        return;
    }


    map.setView(
        [
            shop.lat,
            shop.lng
        ],
        18
    );


    const item =
        shopMarkers.find(
            item =>
                String(item.id) === String(id)
        );


    if (item) {

        item.marker
            .openPopup();

    }

}


// ==========================================
// NAVIGATE TO SHOP
// ==========================================

function navigateToShop(
    id
) {

    const shop =
        shops.find(
            item =>
                String(item.id) === String(id)
        );


    if (!shop) {
        return;
    }


    // Open Google Maps navigation

    const url =
        `https://www.google.com/maps/dir/?api=1&destination=${shop.lat},${shop.lng}`;


    window.open(
        url,
        "_blank"
    );

}


// ==========================================
// DELETE SHOP
// ==========================================

function deleteShop(
    id
) {

    const shop =
        shops.find(
            item =>
                String(item.id) === String(id)
        );


    if (!shop) {
        return;
    }


    if (
        !confirm(
            `Delete ${shop.name}?`
        )
    ) {

        return;

    }


    (async () => {
        const { error } = await supabaseClient
            .from("shops")
            .delete()
            .eq("id", id)
            .eq("user_id", currentUser.id);

        if (error) {
            alert("Shop delete failed: " + error.message);
            return;
        }
        await loadShopsFromCloud();
    })();

}


// ==========================================
// CLOSE MODAL
// ==========================================

closeModal.addEventListener(
    "click",
    function () {

        shopModal.classList.add(
            "hidden"
        );

        resetModalState();

    }
);


// ==========================================
// CLICK OUTSIDE MODAL
// ==========================================

shopModal.addEventListener(
    "click",
    function (event) {

        if (
            event.target ===
            shopModal
        ) {

            shopModal.classList.add(
                "hidden"
            );

            resetModalState();

        }

    }
);


// ==========================================
// HTML SECURITY
// ==========================================

function escapeHTML(
    value
) {

    return String(
        value
    )
    .replace(
        /&/g,
        "&amp;"
    )
    .replace(
        /</g,
        "&lt;"
    )
    .replace(
        />/g,
        "&gt;"
    )
    .replace(
        /"/g,
        "&quot;"
    )
    .replace(
        /'/g,
        "&#039;"
    );

}

function editShop(id) {

    const shop = shops.find(
        item => String(item.id) === String(id)
    );

    if (!shop) {
        return;
    }

    // Fill existing data
    document.getElementById("shopName").value =
        shop.name || "";

    document.getElementById("ownerName").value =
        shop.owner || "";

    document.getElementById("phone").value =
        shop.phone || "";

    document.getElementById("notes").value =
        shop.notes || "";

    document.getElementById("latitude").textContent =
        shop.lat.toFixed(6);

    document.getElementById("longitude").textContent =
        shop.lng.toFixed(6);

    document.getElementById("accuracyBox").textContent =
        "✏️ Editing saved shop location";

    saveShopBtn.disabled = false;

    // Change modal title
    document.getElementById("modalTitle").textContent =
        "✏️ Edit Shop";

    // Open modal
    shopModal.classList.remove("hidden");

    // Change save button text
    saveShopBtn.textContent =
        "💾 Update Shop";


    // Store editing ID
    shopForm.dataset.editingId = id;
}


if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("./service-worker.js")
            .then(registration => {
                console.log(
                    "PWA Service Worker Registered:",
                    registration.scope
                );
            })
            .catch(error => {
                console.error(
                    "Service Worker Registration Failed:",
                    error
                );
            });
    });
}
