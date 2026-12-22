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

let liveLocationMarker = null;

let liveAccuracyCircle = null;

let liveLocationWatchId = null;

let latestGPSPosition = null;

let manualMarker = null;

let selectingLocation = false;

let temporaryLocation = null;

let editLocationMode = false;

let followMyLocation = false;

let locateButton = null;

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
        stopLiveLocationTracking();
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
    startLiveLocationTracking();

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
// EDIT SHOP LOCATION BUTTON
// ==========================================

const editLocationBtn =
    document.getElementById("editLocationBtn");

editLocationBtn.addEventListener("click", function () {

    editLocationMode = true;
    selectingLocation = true;

    shopModal.classList.add("hidden");

    mapMessage.textContent =
        "📍 Select the new location on the map";

    mapMessage.style.background =
        "rgba(37, 99, 235, 0.95)";

});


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


        // Check whether editing an existing shop location
        if (editLocationMode) {

        setLocationFields(lat, lng, null);

    document.getElementById("accuracyBox").textContent =
        "📍 New location selected. Click Update Shop to save.";

    saveShopBtn.disabled = false;

    editLocationMode = false;

    shopModal.classList.remove("hidden");

    mapMessage.textContent =
        "✅ New shop location selected";

    mapMessage.style.background =
        "rgba(22, 163, 74, 0.95)";

    return;
    }

   // Normal Add Shop process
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

    editLocationBtn.classList.add("hidden");

    editLocationMode = false;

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
// LIVE CURRENT LOCATION - GOOGLE MAPS STYLE
// ==========================================

const liveLocationIcon = L.divIcon({
    className: "live-location-icon",
    html: `
        <div style="
            width:20px;
            height:20px;
            background:#4285F4;
            border:3px solid white;
            border-radius:50%;
            box-shadow:0 1px 6px rgba(0,0,0,0.5);
        "></div>
    `,
    iconSize: [26, 26],
    iconAnchor: [13, 13]
});

function updateLiveLocation(position) {
    const lat = position.coords.latitude;
    const lng = position.coords.longitude;
    const accuracy = position.coords.accuracy;

    latestGPSPosition = { lat, lng, accuracy };

    currentLocation = { lat, lng };

    const location = [lat, lng];

    // Create or update blue dot
    if (!liveLocationMarker) {
        liveLocationMarker = L.marker(location, {
            icon: liveLocationIcon,
            zIndexOffset: 1000,
            interactive: false
        }).addTo(map);
    } else {
        liveLocationMarker.setLatLng(location);
    }

    // Create or update accuracy circle
    if (!liveAccuracyCircle) {
        liveAccuracyCircle = L.circle(location, {
            radius: accuracy,
            color: "#4285F4",
            weight: 0.1,
            fillColor: "#4285F4",
            fillOpacity: 0.1,
        }).addTo(map);
    } else {
        liveAccuracyCircle.setLatLng(location);
        liveAccuracyCircle.setRadius(accuracy);
    }

    // Automatically follow current GPS location
    if (followMyLocation) {
    map.panTo(location, {
        animate: true,
        duration: 0.5
    });
    }

    console.log("Live GPS updated:", lat, lng, accuracy);
}

// Start continuous GPS tracking
function startLiveLocationTracking() {
    if (!navigator.geolocation) {
        mapMessage.textContent = "GPS is not supported.";
        return;
    }

    if (liveLocationWatchId !== null) return;

    mapMessage.textContent = "📡 Connecting to GPS...";

    liveLocationWatchId = navigator.geolocation.watchPosition(
        updateLiveLocation,
        function(error) {
            console.error("Live GPS error:", error);

            if (error.code === 1) {
                mapMessage.textContent =
                    "⚠️ Location permission denied.";
            } else if (error.code === 2) {
                mapMessage.textContent =
                    "⚠️ GPS location unavailable.";
            } else if (error.code === 3) {
                mapMessage.textContent =
                    "⚠️ GPS timeout. Waiting for location...";
            }
        },
        {
            enableHighAccuracy: true,
            timeout: 30000,
            maximumAge: 1000
        }
    );
}

// Stop GPS tracking
function stopLiveLocationTracking() {
    if (liveLocationWatchId !== null) {
        navigator.geolocation.clearWatch(liveLocationWatchId);
        liveLocationWatchId = null;
    }
}

// Move map to current location
function goToMyLocation() {
    if (latestGPSPosition) {
        followMyLocation = true;

        map.setView(
            [latestGPSPosition.lat, latestGPSPosition.lng],
            18
        );

        updateLocateButtonUI();
    } else {
        mapMessage.textContent = "📡 Waiting for your GPS location...";
        startLiveLocationTracking();
    }
}

function updateLocateButtonUI() {
    if (!locateButton) return;

    locateButton.style.background = followMyLocation
        ? "#4285F4"
        : "#ffffff";

    locateButton.style.color = followMyLocation
        ? "#ffffff"
        : "#4285F4";

    locateButton.title = followMyLocation
        ? "Live location follow is ON"
        : "Go to my current location";
}

// Add Google Maps style location button
const locateControl = L.control({ position: "bottomright" });

locateControl.onAdd = function() {
    const button = L.DomUtil.create("button", "locate-me-button");
    locateButton = button;

    button.type = "button";
    button.title = "Go to my current location";
    button.innerHTML = "◎";

    button.style.cssText = `
        width:42px;
        height:42px;
        background:white;
        border:2px solid #ddd;
        border-radius:50%;
        font-size:27px;
        color:#4285F4;
        cursor:pointer;
        box-shadow:0 2px 6px rgba(0,0,0,0.3);
    `;

    L.DomEvent.disableClickPropagation(button);

    L.DomEvent.on(button, "click", goToMyLocation);

    return button;
};

locateControl.addTo(map);



// Stop following when user manually moves the map
map.on("dragstart", function() {
    followMyLocation = false;
    updateLocateButtonUI();
});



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

    shopCount.textContent = shops.length;

    if (shops.length === 0) {
        shopList.innerHTML = `
            <div class="empty">
                🏪 No shops saved yet.
            </div>
        `;
        return;
    }

    shops.forEach(function (shop) {
        const card = document.createElement("details");
        card.className = "shop-card shop-dropdown";

        const lat = Number(shop.lat);
        const lng = Number(shop.lng);

        card.innerHTML = `
            <summary class="shop-summary">
                <span class="shop-summary-name">
                    🏪 ${escapeHTML(shop.name)}
                </span>
                <span class="shop-arrow">⌄</span>
            </summary>

            <div class="shop-dropdown-content">
                <div class="shop-info">
                    👤 ${escapeHTML(shop.owner || "No owner")}
                    <br>
                    📞 ${escapeHTML(shop.phone || "No phone")}
                    <br>
                    📍 ${lat.toFixed(6)}, ${lng.toFixed(6)}
                    <br>
                    🟡 ${escapeHTML(shop.status || "Pending")}
                    ${shop.notes ? `
                        <br>
                        📝 ${escapeHTML(shop.notes)}
                    ` : ""}
                </div>

                <div class="shop-actions">
                    <button class="view-btn"
                        onclick="viewShop('${shop.id}')">
                        📍 View
                    </button>

                    <button class="route-btn"
                        onclick="navigateToShop('${shop.id}')">
                        🧭 Route
                    </button>

                    <button class="edit-btn"
                        onclick="editShop('${shop.id}')">
                        ✏️ Edit
                    </button>

                    <button class="delete-btn"
                        onclick="deleteShop('${shop.id}')">
                        🗑️ Delete
                    </button>
                </div>
            </div>
        `;

        shopList.appendChild(card);
    });
}



// ==========================================
// ADD SHOP MARKER
// ==========================================


function addShopMarker(shop) {

    const marker = L.marker([
        shop.lat,
        shop.lng
    ]).addTo(map);

    marker.bindPopup(`
        <div class="shop-popup">
            <b>🏪 ${escapeHTML(shop.name)}</b>
            <br><br>
            👤 ${escapeHTML(shop.owner || "-")}
            <br>
            📞 ${escapeHTML(shop.phone || "-")}
            <br><br>

            <button
                type="button"
                class="route-popup-btn"
                onclick="navigateToShop('${String(shop.id)}')">
                🧭 Route
            </button>
        </div>
    `);

    shopMarkers.push({
        id: shop.id,
        marker: marker
    });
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

    // Show Edit Location button only while editing
    editLocationBtn.classList.remove("hidden");

    // Change save button text
    saveShopBtn.textContent =
        "💾 Update Shop";


    // Store editing ID
    shopForm.dataset.editingId = id;
}



if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {

        // Service Workers require HTTPS or localhost
        if (
            location.protocol !== "https:" &&
            location.hostname !== "localhost" &&
            location.hostname !== "127.0.0.1"
        ) {
            console.warn(
                "Service Worker skipped: HTTPS or localhost required."
            );
            return;
        }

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


// ==========================================
// PROFESSIONAL ROUTE PLANNER
// ==========================================

let selectedRouteShops = [];
let optimizedRoute = [];
let routeLine = null;
let activeSavedRouteId = null;

const shopTab = document.getElementById("shopTab");
const routeTab = document.getElementById("routeTab");

const shopPanel = document.getElementById("shopList");
const routePanel = document.getElementById("routePanel");

const routeDate = document.getElementById("routeDate");
const routeName = document.getElementById("routeName");
const routeShopSelection = document.getElementById("routeShopSelection");
const routeStops = document.getElementById("routeStops");
const savedRoutesBox = document.getElementById("savedRoutes");

const routeShopCount = document.getElementById("routeShopCount");
const routeDistance = document.getElementById("routeDistance");
const routeTime = document.getElementById("routeTime");

const optimizeRouteBtn = document.getElementById("optimizeRouteBtn");
const saveRouteBtn = document.getElementById("saveRouteBtn");
const startRouteBtn = document.getElementById("startRouteBtn");

const routeToday = new Date();
routeDate.value =
    `${routeToday.getFullYear()}-${String(routeToday.getMonth() + 1).padStart(2, "0")}-${String(routeToday.getDate()).padStart(2, "0")}`;


// TAB SWITCHING
shopTab.addEventListener("click", () => {
    shopPanel.classList.remove("hidden");
    routePanel.classList.add("hidden");

    shopTab.classList.add("active");
    routeTab.classList.remove("active");

    document.querySelector(".panel-title").classList.remove("hidden");
});

routeTab.addEventListener("click", () => {
    shopPanel.classList.add("hidden");
    routePanel.classList.remove("hidden");

    shopTab.classList.remove("active");
    routeTab.classList.add("active");

    document.querySelector(".panel-title").classList.add("hidden");

    renderRouteShopSelection();
    renderSavedRoutes();
});


// USER-SPECIFIC LOCAL STORAGE KEY
function getRouteStorageKey() {
    return `savedRoutes_${currentUser?.id || "guest"}`;
}

function getSavedRoutes() {
    try {
        return JSON.parse(
            localStorage.getItem(getRouteStorageKey()) || "[]"
        );
    } catch {
        return [];
    }
}


// SHOW ALL SHOPS FOR SELECTION
function renderRouteShopSelection() {
    routeShopSelection.innerHTML = "";

    if (!shops.length) {
        routeShopSelection.textContent = "No shops available.";
        return;
    }

    shops.forEach(shop => {
        const row = document.createElement("label");
        row.className = "route-shop-item";

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.value = String(shop.id);
        checkbox.checked = selectedRouteShops.includes(String(shop.id));

        checkbox.addEventListener("change", () => {
            const id = String(shop.id);

            if (checkbox.checked) {
                if (!selectedRouteShops.includes(id)) {
                    selectedRouteShops.push(id);
                }
            } else {
                selectedRouteShops =
                    selectedRouteShops.filter(item => item !== id);
            }

            updateRouteStats();
        });

        const name = document.createElement("span");
        name.textContent = shop.name;

        row.append(checkbox, name);
        routeShopSelection.appendChild(row);
    });

    updateRouteStats();
}


// DISTANCE BETWEEN TWO GPS POINTS
function getDistanceKm(a, b) {
    const earthRadius = 6371;

    const toRad = value => value * Math.PI / 180;

    const lat1 = toRad(Number(a.lat));
    const lat2 = toRad(Number(b.lat));

    const deltaLat = toRad(Number(b.lat) - Number(a.lat));
    const deltaLng = toRad(Number(b.lng) - Number(a.lng));

    const value =
        Math.sin(deltaLat / 2) ** 2 +
        Math.cos(lat1) * Math.cos(lat2) *
        Math.sin(deltaLng / 2) ** 2;

    return earthRadius * 2 *
        Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}


// REAL ROAD ROUTE USING OSRM
let roadRouteData = null;
let isRouting = false;

async function calculateRealRoadRoute(route) {
    if (route.length < 2) {
        alert("Please select at least two shops.");
        return null;
    }

    const coordinates = route.map(shop =>
        `${Number(shop.lng)},${Number(shop.lat)}`
    ).join(";");

    const url =
        `https://router.project-osrm.org/route/v1/driving/${coordinates}` +
        `?overview=full&geometries=geojson&steps=false`;

    try {
        isRouting = true;
        routeDistance.textContent = "Calculating...";
        routeTime.textContent = "Calculating...";

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error("Routing server unavailable.");
        }

        const data = await response.json();

        if (data.code !== "Ok" || !data.routes.length) {
            throw new Error("Road route not found.");
        }

        const result = data.routes[0];

        roadRouteData = {
            distance: result.distance,
            duration: result.duration,
            geometry: result.geometry.coordinates
        };

        routeDistance.textContent =
            (result.distance / 1000).toFixed(2) + " km";

        const minutes = Math.round(result.duration / 60);

        routeTime.textContent = minutes + " min";

        drawRouteOnMap();

        return roadRouteData;

    } catch (error) {
        console.error("Road routing error:", error);

        alert(
            "Unable to calculate road route. Please check your internet connection."
        );

        return null;

    } finally {
        isRouting = false;
    }
}

// CALCULATE STRAIGHT-LINE DISTANCE
function calculateRouteDistance(route) {
    let total = 0;

    for (let i = 0; i < route.length - 1; i++) {
        total += getDistanceKm(route[i], route[i + 1]);
    }

    return total;
}

// UPDATE ROUTE STATISTICS
function updateRouteStats() {
    const selected = shops.filter(shop =>
        selectedRouteShops.includes(String(shop.id))
    );

    routeShopCount.textContent = selected.length;

    const distance = calculateRouteDistance(
        optimizedRoute.length ? optimizedRoute : selected
    );

    routeDistance.textContent = distance.toFixed(1) + " km";

    // Rough estimate: 25 km/h average speed
    routeTime.textContent =
        Math.round((distance / 25) * 60) + " min";
}


// NEAREST-NEIGHBOUR ROUTE OPTIMIZATION
function optimizeSelectedRoute() {
    const remaining = shops.filter(shop =>
        selectedRouteShops.includes(String(shop.id))
    );

    if (remaining.length < 2) {
        alert("Please select at least two shops.");
        return;
    }

    // Start from the current GPS position when available.
    // Otherwise start from the first selected shop.
    let current = latestGPSPosition
    ? { lat: latestGPSPosition.lat, lng: latestGPSPosition.lng }
    : remaining.shift();

    const result = [];

    if (!latestGPSPosition) {
    result.push(current);
    }

    while (remaining.length) {
        let nearestIndex = 0;
        let nearestDistance = Infinity;

        remaining.forEach((shop, index) => {
            const distance = getDistanceKm(current, shop);

            if (distance < nearestDistance) {
                nearestDistance = distance;
                nearestIndex = index;
            }
        });

        const nextShop = remaining.splice(nearestIndex, 1)[0];

        result.push(nextShop);
        current = nextShop;
    }

    optimizedRoute = result;

    renderRouteStops();
    updateRouteStats();
    drawRouteOnMap();
}


// DISPLAY ROUTE STOPS
function renderRouteStops() {
    routeStops.innerHTML = "";

    if (!optimizedRoute.length) {
        routeStops.textContent = "No route created yet.";
        return;
    }

    optimizedRoute.forEach((shop, index) => {
        const row = document.createElement("div");
        row.className = "route-stop";

        const visited = shop.routeVisited === true;

        row.innerHTML = `
            <strong>${index + 1}. ${escapeHTML(shop.name)}</strong>
            <label>
                <input type="checkbox"
                    ${visited ? "checked" : ""}
                    data-route-shop="${escapeHTML(shop.id)}">
                Visited
            </label>
        `;

        const checkbox = row.querySelector("input");

        checkbox.addEventListener("change", () => {
        shop.routeVisited = checkbox.checked;

    row.classList.toggle("visited", checkbox.checked);

    // Automatically update saved route history
    if (activeSavedRouteId !== null) {
        const routes = getSavedRoutes();

        const savedRoute = routes.find(route =>
            String(route.id) === String(activeSavedRouteId)
        );

        if (savedRoute) {
            savedRoute.visitedIds = optimizedRoute
                .filter(item => item.routeVisited)
                .map(item => String(item.id));

            localStorage.setItem(
                getRouteStorageKey(),
                JSON.stringify(routes)
            );

            renderSavedRoutes();
        }
    }
    });
}
)}


// DRAW REAL ROAD ROUTE ON LEAFLET MAP
function drawRouteOnMap() {

    if (routeLine) {
        map.removeLayer(routeLine);
        routeLine = null;
    }

    if (!optimizedRoute.length) return;

    let coordinates;

    if (roadRouteData?.geometry?.length) {

        coordinates = roadRouteData.geometry.map(point => [
            point[1],
            point[0]
        ]);

    } else {

        coordinates = optimizedRoute.map(shop => [
            Number(shop.lat),
            Number(shop.lng)
        ]);

    }

    routeLine = L.polyline(coordinates, {
        color: "#2563eb",
        weight: 6,
        opacity: 0.9
    }).addTo(map);

    map.fitBounds(routeLine.getBounds(), {
        padding: [40, 40]
    });
}


// OPTIMIZE BUTTON
optimizeRouteBtn.addEventListener("click", async () => {

    if (isRouting) return;

    roadRouteData = null;

    optimizeSelectedRoute();

    if (optimizedRoute.length >= 2) {
        await calculateRealRoadRoute(optimizedRoute);
    }

});


// SAVE ROUTE
saveRouteBtn.addEventListener("click", () => {
    if (!optimizedRoute.length) {
        alert("Please optimize a route first.");
        return;
    }

    const routes = getSavedRoutes();

    const route = {
        id: activeSavedRouteId || Date.now().toString(),
        name: routeName.value.trim() || "Collection Route",
        date: routeDate.value,
        shopIds: optimizedRoute.map(shop => shop.id),
        visitedIds: optimizedRoute
        .filter(shop => shop.routeVisited)
        .map(shop => String(shop.id)),
        distanceMeters: roadRouteData?.distance ?? null,
        durationSeconds: roadRouteData?.duration ?? null,
        geometry: roadRouteData?.geometry ?? null,
        createdAt: Date.now()
    };

    const existingIndex = routes.findIndex(
        item => String(item.id) === String(route.id)
    );

    if (existingIndex >= 0) {
        routes[existingIndex] = route;
    } else {
        routes.push(route);
    }

    localStorage.setItem(
        `savedRoutes_${currentUser?.id || "guest"}`,
        JSON.stringify(routes)
    );

    activeSavedRouteId = route.id;

    renderSavedRoutes();

    alert("Route saved successfully!");
});


// SHOW SAVED ROUTES
function renderSavedRoutes() {
    const routes = getSavedRoutes();

    savedRoutesBox.innerHTML = "";

    if (!routes.length) {
        savedRoutesBox.innerHTML =
            "<p>No saved routes yet.</p>";
        return;
    }

    routes.sort((a, b) =>
        (b.date || "").localeCompare(a.date || "") ||
        (b.createdAt || 0) - (a.createdAt || 0)
    );

    let currentDate = "";

    routes.forEach(route => {
        const routeDateValue = route.date || "Unknown date";

        if (routeDateValue !== currentDate) {
            currentDate = routeDateValue;

            const heading = document.createElement("h4");
            heading.className = "saved-route-date";
            heading.textContent = currentDate;

            savedRoutesBox.appendChild(heading);
        }

        const shopIds = route.shopIds || [];
        const visitedIds = route.visitedIds || [];

        const item = document.createElement("div");
        item.className = "saved-route-item";

        const title = document.createElement("strong");
        title.textContent = route.name || "Collection Route";

        const details = document.createElement("p");
        details.textContent =
            `${shopIds.length} Shops | ` +
            `${visitedIds.length} Visited | ` +
            `${shopIds.length - visitedIds.length} Pending`;

        const loadBtn = document.createElement("button");
        loadBtn.textContent = "Load";

        loadBtn.addEventListener("click", async () => {
            const allShops = shops;

            optimizedRoute = shopIds
                .map(id => allShops.find(shop =>
                    String(shop.id) === String(id)
                ))
                .filter(Boolean)
                .map(shop => ({
                    ...shop,
                    routeVisited: visitedIds.some(id =>
                        String(id) === String(shop.id)
                    )
                }));

            selectedRouteShops = optimizedRoute.map(shop =>
            String(shop.id)
            );

            routeDate.value = route.date || "";
            routeName.value = route.name || "";

            activeSavedRouteId = route.id;

            roadRouteData = route.distanceMeters != null
                ? {
                    distance: route.distanceMeters,
                    duration: route.durationSeconds,
                    geometry: route.geometry || null
                }
                : null;

            renderRouteShopSelection();
            renderRouteStops();
            updateRouteStats();

            if (roadRouteData?.geometry?.length) {
                drawRouteOnMap();
            } else if (optimizedRoute.length >= 2) {
                await calculateRealRoadRoute(optimizedRoute);
            } else {
                drawRouteOnMap();
            }

            alert("Route loaded successfully!");
        });

        const deleteBtn = document.createElement("button");
        deleteBtn.textContent = "Delete";

        deleteBtn.addEventListener("click", () => {
            if (!confirm("Delete this saved route?")) return;

            const updatedRoutes = getSavedRoutes().filter(
                item => String(item.id) !== String(route.id)
            );

            localStorage.setItem(
                `savedRoutes_${currentUser?.id || "guest"}`,
                JSON.stringify(updatedRoutes)
            );

            if (String(activeSavedRouteId) === String(route.id)) {
                activeSavedRouteId = null;
            }

            renderSavedRoutes();
        });

        item.appendChild(title);
        item.appendChild(details);
        item.appendChild(loadBtn);
        item.appendChild(deleteBtn);

        savedRoutesBox.appendChild(item);
    });
}

// START GOOGLE MAPS NAVIGATION
startRouteBtn.addEventListener("click", () => {
    if (!optimizedRoute.length) {
        alert("Please create a route first.");
        return;
    }

    const origin = optimizedRoute[0];
    const destination = optimizedRoute[optimizedRoute.length - 1];

    const waypoints = optimizedRoute
        .slice(1, -1)
        .map(shop => `${shop.lat},${shop.lng}`)
        .join("|");

    let url =
        "https://www.google.com/maps/dir/?api=1" +
        `&origin=${origin.lat},${origin.lng}` +
        `&destination=${destination.lat},${destination.lng}` +
        "&travelmode=driving";

    if (waypoints) {
        url += `&waypoints=${encodeURIComponent(waypoints)}`;
    }

    window.open(url, "_blank");
});
