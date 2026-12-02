const API_KEY = "58941904-9b1332abf9d2460b5ac03fd95";
const PIXABAY_URL = "https://pixabay.com/api/";
const WIKIMEDIA_URL = "https://commons.wikimedia.org/w/api.php";

const MODEL_KEYWORDS = [
    { label: "WRX STI", patterns: ["wrx sti", "wrx type r", "type ra"] },
    { label: "Impreza", patterns: ["impreza"] },
    { label: "BRZ", patterns: ["brz"] },
    { label: "Legacy", patterns: ["legacy"] },
    { label: "Levorg", patterns: ["levorg"] },
    { label: "Forester", patterns: ["forester"] },
    { label: "WRC", patterns: ["wrc", "rally"] }
];

const EXCLUDE_TITLE_WORDS = [
    "logo", "badge", "emblem", "tyre", "tire", "dashboard", "key", "manual",
    "brochure", "diagram", "engine", "crankshaft", "cylinder", "block", "piston",
    "chiffon", "stella", "sambar", "vivio", "pleo", "r1", "r2", "seat", "cockpit",
    "brake", "caliper", "exhaust", "muffler", "wheel", "steering", "turbocharger"
];

const TUNING_MARKERS = [
    "tuned", "tuning", "auto messe", "auto salon", "hks", "cusco", "trial",
    "border racing", "garage", "varis", "liberty walk", "rocket bunny",
    "widebody", "stance", "drift", "wrc", "rally", "prodrive", "concept",
    "type ra", "22b", "s207", "s208", "s209", "ra-r", "custom", "modified",
    "motorsport", "racing", "super gt", "gt300", "time attack", "fujimra",
    "auto produce", "syms", "zero/sports", "zerosports", "chargespeed"
];

const TUNED_MODEL_QUERIES = {
    "Все": [
        "intitle:Subaru tuned",
        "intitle:Subaru \"Auto Messe\"",
        "intitle:Subaru \"Auto Salon\"",
        "intitle:Subaru WRC"
    ],
    "WRX STI": [
        "intitle:Subaru \"WRX STI\" tuned",
        "intitle:Subaru \"WRX STI\" \"Auto Messe\"",
        "intitle:Subaru \"WRX STI\" \"Auto Salon\""
    ],
    "Impreza": [
        "intitle:Subaru Impreza \"Auto Messe\"",
        "intitle:Subaru Impreza \"Auto Salon\"",
        "intitle:Subaru Impreza WRC"
    ],
    "BRZ": [
        "intitle:Subaru BRZ \"Auto Messe\"",
        "intitle:Subaru BRZ \"Auto Salon\"",
        "intitle:Subaru BRZ tuned",
        "intitle:Subaru BRZ GT300"
    ],
    "Legacy": [
        "intitle:Subaru Legacy tuned",
        "intitle:Subaru Legacy \"Auto Messe\"",
        "intitle:Subaru Legacy \"Auto Salon\""
    ],
    "Levorg": [
        "intitle:Subaru Levorg \"Auto Messe\"",
        "intitle:Subaru Levorg \"Auto Salon\"",
        "intitle:Subaru Levorg tuned"
    ],
    "WRC": [
        "intitle:Subaru WRC",
        "intitle:Subaru Rally"
    ]
};

const gallery = document.getElementById("galleryGrid");
const searchInput = document.getElementById("searchInput");
const photoCount = document.getElementById("photoCount");
const heroCount = document.getElementById("heroCount");
const emptyState = document.getElementById("emptyState");
const emptyStateTitle = emptyState.querySelector("h3");
const emptyStateText = emptyState.querySelector("p");
const loadingState = document.getElementById("loadingState");

const modal = document.getElementById("imageModal");
const modalImage = document.getElementById("modalImage");
const modalTitle = document.getElementById("modalTitle");
const modalSubtitle = document.getElementById("modalSubtitle");
const downloadButton = document.getElementById("downloadButton");

let selectedModel = "Все";
let wallpapers = [];
let currentImages = [];
let currentIndex = 0;
let activeQuery = "";
let lastFetchedSearch = "";
let activeRequestId = 0;
let searchTimer = null;
let pixabayDisabled = false;

const queryCache = new Map();

function formatPhotoCount(count) {
    const mod100 = count % 100;
    const mod10 = count % 10;

    if (mod100 >= 11 && mod100 <= 14) {
        return `${count} фотографий`;
    }
    if (mod10 === 1) {
        return `${count} фотография`;
    }
    if (mod10 >= 2 && mod10 <= 4) {
        return `${count} фотографии`;
    }
    return `${count} фотографий`;
}

function detectModel(text = "", fallbackModel = "Все") {
    if (fallbackModel !== "Все") {
        return fallbackModel;
    }

    const normalized = text.toLowerCase();
    for (const item of MODEL_KEYWORDS) {
        if (item.patterns.some(pattern => normalized.includes(pattern))) {
            return item.label;
        }
    }

    return "Subaru Tuned";
}

function cleanWikimediaTitle(rawTitle = "") {
    return rawTitle
        .replace(/^File:/i, "")
        .replace(/\.[a-z0-9]+$/i, "")
        .replace(/_/g, " ")
        .trim();
}

function isTunedSubaruTitle(nameLower, searchText = "") {
    if (!nameLower.includes("subaru")) return false;

    const lowerSearch = searchText.toLowerCase();
    const allowExcluded = EXCLUDE_TITLE_WORDS.some(word => lowerSearch.includes(word));
    if (!allowExcluded && EXCLUDE_TITLE_WORDS.some(word => nameLower.includes(word))) {
        return false;
    }

    return TUNING_MARKERS.some(marker => nameLower.includes(marker));
}

function mapPixabayHits(hits, modelLabel) {
    return hits.map((hit, index) => {
        const detected = detectModel(hit.tags, modelLabel);
        const title = `TUNED SUBARU ${detected}`;

        return {
            id: index + 1,
            model: detected,
            title,
            tags: hit.tags || "",
            author: hit.user || "Pixabay",
            width: hit.imageWidth || 0,
            height: hit.imageHeight || 0,
            thumb: hit.webformatURL || hit.largeImageURL,
            image: hit.largeImageURL || hit.webformatURL,
            original: hit.largeImageURL || hit.webformatURL
        };
    });
}

function mapWikimediaPages(pages, modelLabel, searchText = "") {
    return pages
        .filter(page => {
            const info = page.imageinfo?.[0];
            if (!info || !info.thumburl || !info.url) return false;
            if (!["image/jpeg", "image/png", "image/webp"].includes(info.mime)) return false;
            if ((info.width || 0) <= (info.height || 0)) return false;
            if ((info.width || 0) < 800) return false;

            const name = cleanWikimediaTitle(page.title).toLowerCase();
            return isTunedSubaruTitle(name, searchText);
        })
        .map((page, index) => {
            const info = page.imageinfo[0];
            const cleanName = cleanWikimediaTitle(page.title);
            const detected = detectModel(cleanName, modelLabel);
            const largePreview = info.responsiveUrls?.["2"] || info.thumburl || info.url;

            return {
                id: index + 1,
                pageId: page.pageid,
                model: detected,
                title: cleanName,
                tags: cleanName,
                author: info.user || "Wikimedia Commons",
                width: info.width || 0,
                height: info.height || 0,
                thumb: info.thumburl,
                image: largePreview,
                original: info.url
            };
        });
}

async function fetchFromPixabay(query, modelLabel) {
    if (pixabayDisabled || !API_KEY || API_KEY === "ТВОЙ_API_KEY") {
        throw new Error("Pixabay API key is unavailable");
    }

    const params = new URLSearchParams({
        key: API_KEY,
        q: `${query} tuning custom`,
        image_type: "photo",
        orientation: "horizontal",
        per_page: "50",
        safesearch: "true"
    });

    const response = await fetch(`${PIXABAY_URL}?${params.toString()}`);
    if (!response.ok) {
        if (response.status === 400 || response.status === 401 || response.status === 403) {
            pixabayDisabled = true;
        }
        throw new Error(`Pixabay HTTP ${response.status}`);
    }

    const data = await response.json();
    const hits = Array.isArray(data.hits) ? data.hits : [];
    return mapPixabayHits(hits, modelLabel);
}

async function fetchWikimediaQuery(searchQuery, limit = 30) {
    const params = new URLSearchParams({
        action: "query",
        generator: "search",
        gsrnamespace: "6",
        gsrsearch: `${searchQuery} filetype:bitmap`,
        gsrlimit: String(limit),
        prop: "imageinfo",
        iiprop: "url|size|mime|user",
        iiurlwidth: "800",
        format: "json",
        origin: "*"
    });

    const response = await fetch(`${WIKIMEDIA_URL}?${params.toString()}`);
    if (!response.ok) {
        throw new Error(`Wikimedia HTTP ${response.status}`);
    }

    const data = await response.json();
    return Object.values(data.query?.pages || {});
}

async function fetchFromWikimedia(query, modelLabel, searchText = "") {
    const cleanedSearch = searchText.replace(/^subaru\s*/i, "").trim();

    let queries;
    if (cleanedSearch) {
        const modelPart = modelLabel !== "Все" ? `${modelLabel} ` : "";
        queries = [
            `intitle:Subaru ${modelPart}${cleanedSearch} tuned`,
            `intitle:Subaru ${modelPart}${cleanedSearch} "Auto Messe"`,
            `intitle:Subaru ${modelPart}${cleanedSearch}`
        ];
    } else {
        queries = TUNED_MODEL_QUERIES[modelLabel] || TUNED_MODEL_QUERIES["Все"];
    }

    const seen = new Set();
    const combined = [];

    const firstBatch = await Promise.all(
        queries.slice(0, 2).map(async q => {
            try {
                const pages = await fetchWikimediaQuery(q, 30);
                return mapWikimediaPages(pages, modelLabel, searchText);
            } catch (err) {
                console.warn("Ошибка подзапроса Wikimedia:", q, err.message);
                return [];
            }
        })
    );

    const appendInterleaved = batches => {
        const maxLen = Math.max(...batches.map(b => b.length), 0);
        for (let i = 0; i < maxLen; i++) {
            for (const batch of batches) {
                const item = batch[i];
                if (!item || seen.has(item.pageId)) continue;
                seen.add(item.pageId);
                combined.push({ ...item, id: combined.length + 1 });
                if (combined.length >= 50) return;
            }
        }
    };

    appendInterleaved(firstBatch);

    if (combined.length < 30 && queries.length > 2) {
        const extraBatch = await Promise.all(
            queries.slice(2).map(async q => {
                try {
                    const pages = await fetchWikimediaQuery(q, 25);
                    return mapWikimediaPages(pages, modelLabel, searchText);
                } catch (err) {
                    console.warn("Ошибка подзапроса Wikimedia:", q, err.message);
                    return [];
                }
            })
        );
        appendInterleaved(extraBatch);
    }

    return combined;
}

function setLoading(isLoading) {
    if (loadingState) {
        loadingState.style.display = isLoading ? "flex" : "none";
    }

    if (isLoading) {
        gallery.style.display = "none";
        emptyState.style.display = "none";
        photoCount.textContent = "Загрузка...";
    }
}

function showEmptyState(title, text) {
    emptyStateTitle.textContent = title;
    emptyStateText.textContent = text;
    emptyState.style.display = "block";
    gallery.style.display = "none";
}

function buildQuery(model, searchText = "") {
    const parts = ["Subaru"];
    if (model && model !== "Все") {
        parts.push(model);
    }
    if (searchText) {
        const cleaned = searchText.replace(/^subaru\s*/i, "").trim();
        if (cleaned) {
            parts.push(cleaned);
        }
    }
    return parts.join(" ");
}

async function fetchWallpapers(query, modelLabel = "Все", searchText = "") {
    const requestId = ++activeRequestId;
    const cacheKey = `${modelLabel}::${query.toLowerCase()}`;

    activeQuery = query;

    if (queryCache.has(cacheKey)) {
        wallpapers = queryCache.get(cacheKey);
        lastFetchedSearch = searchText.toLowerCase().trim();
        setLoading(false);
        renderWallpapers();
        return;
    }

    setLoading(true);

    try {
        let items = [];

        try {
            items = await fetchFromPixabay(query, modelLabel);
        } catch (pixabayError) {
            console.warn("Pixabay недоступен, используем Wikimedia Commons:", pixabayError.message);
            items = await fetchFromWikimedia(query, modelLabel, searchText);
        }

        if (requestId !== activeRequestId) {
            return;
        }

        queryCache.set(cacheKey, items);
        wallpapers = items;
        lastFetchedSearch = searchText.toLowerCase().trim();

        if (heroCount && modelLabel === "Все" && !searchText) {
            heroCount.textContent = String(items.length);
        }

        setLoading(false);
        renderWallpapers();
    } catch (error) {
        if (requestId !== activeRequestId) {
            return;
        }

        console.error("Ошибка загрузки обоев:", error);
        wallpapers = [];
        currentImages = [];
        setLoading(false);
        photoCount.textContent = "0 фотографий";
        showEmptyState(
            "Не удалось загрузить фото",
            "Проверь подключение к интернету и обнови страницу."
        );
    }
}

function renderWallpapers() {
    const search = searchInput.value.toLowerCase().trim();
    const shouldFilterLocally = Boolean(search) && (/^\d+$/.test(search) || search !== lastFetchedSearch);

    const filtered = wallpapers.filter(car => {
        if (!shouldFilterLocally) return true;

        return (
            car.title.toLowerCase().includes(search) ||
            car.model.toLowerCase().includes(search) ||
            car.tags.toLowerCase().includes(search) ||
            car.author.toLowerCase().includes(search) ||
            String(car.id).includes(search)
        );
    });

    gallery.innerHTML = "";
    photoCount.textContent = formatPhotoCount(filtered.length);
    currentImages = filtered;

    if (filtered.length === 0) {
        showEmptyState(
            "Ничего не найдено",
            "Попробуй изменить поисковый запрос или выбрать другую модель."
        );
        return;
    }

    emptyState.style.display = "none";
    gallery.style.display = "grid";

    filtered.forEach((car, index) => {
        const card = document.createElement("article");
        card.className = "wallpaper-card";

        const wrapper = document.createElement("div");
        wrapper.className = "image-wrapper";

        const img = document.createElement("img");
        img.src = car.thumb;
        img.alt = car.title;
        img.loading = "lazy";
        img.addEventListener("error", () => {
            if (car.original && img.src !== car.original) {
                img.src = car.original;
            } else {
                img.style.display = "none";
            }
        });

        const overlay = document.createElement("div");
        overlay.className = "image-overlay";

        const number = document.createElement("span");
        number.className = "image-number";
        number.textContent = `#${String(car.id).padStart(2, "0")}`;

        wrapper.append(img, overlay, number);

        const info = document.createElement("div");
        info.className = "card-info";

        const textWrap = document.createElement("div");
        const title = document.createElement("h3");
        title.textContent = car.title;

        const subtitle = document.createElement("p");
        subtitle.textContent = car.width && car.height
            ? `TUNED · ${car.model.toUpperCase()} · ${car.width}×${car.height}`
            : `TUNED · ${car.model.toUpperCase()} · HD`;

        textWrap.append(title, subtitle);

        const arrow = document.createElement("span");
        arrow.className = "card-arrow";
        arrow.textContent = "↗";

        info.append(textWrap, arrow);
        card.append(wrapper, info);

        card.addEventListener("click", () => {
            openModal(index);
        });

        gallery.appendChild(card);
    });
}

searchInput.addEventListener("input", () => {
    renderWallpapers();

    clearTimeout(searchTimer);

    const queryText = searchInput.value.trim();

    if (!queryText) {
        const defaultQuery = buildQuery(selectedModel);
        if (activeQuery !== defaultQuery) {
            fetchWallpapers(defaultQuery, selectedModel, "");
        }
        return;
    }

    if (/^\d+$/.test(queryText) || queryText.length < 2) {
        return;
    }

    searchTimer = setTimeout(() => {
        const apiQuery = buildQuery(selectedModel, queryText);
        fetchWallpapers(apiQuery, selectedModel, queryText);
    }, 500);
});

searchInput.addEventListener("keydown", event => {
    if (event.key !== "Enter") return;

    clearTimeout(searchTimer);
    const queryText = searchInput.value.trim();
    if (!queryText || /^\d+$/.test(queryText)) return;

    const apiQuery = buildQuery(selectedModel, queryText);
    fetchWallpapers(apiQuery, selectedModel, queryText);
});

// Фильтры моделей
document.querySelectorAll(".filter").forEach(button => {
    button.addEventListener("click", () => {
        document.querySelector(".filter.active")?.classList.remove("active");
        button.classList.add("active");

        selectedModel = button.dataset.model;
        clearTimeout(searchTimer);

        const queryText = searchInput.value.trim();
        const effectiveSearch = /^\d+$/.test(queryText) ? "" : queryText;
        const apiQuery = buildQuery(selectedModel, effectiveSearch);

        fetchWallpapers(apiQuery, selectedModel, effectiveSearch);
    });
});

let activeCar = null;
let isDownloading = false;

function getDownloadFilename(car) {
    const baseName = (car.title || `subaru-${car.id}`)
        .replace(/[\\/:*?"<>|]/g, "")
        .replace(/\s+/g, "_")
        .slice(0, 90);

    const urlPath = (car.original || car.image || "").split("?")[0].toLowerCase();
    let ext = "jpg";
    if (urlPath.endsWith(".png")) ext = "png";
    else if (urlPath.endsWith(".webp")) ext = "webp";

    return `${baseName}.${ext}`;
}

function buildFallbackDownloadUrl(rawUrl) {
    try {
        const parsed = new URL(rawUrl);
        if (parsed.hostname.includes("wikimedia.org")) {
            parsed.searchParams.set("download", "1");
        }
        return parsed.toString();
    } catch {
        return rawUrl;
    }
}

async function downloadWallpaper(car) {
    if (!car || isDownloading) return;

    const targetUrl = car.original || car.image || car.thumb;
    if (!targetUrl) return;

    isDownloading = true;
    downloadButton.classList.add("is-downloading");
    downloadButton.textContent = "Скачивание...";

    try {
        const response = await fetch(targetUrl);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const blob = await response.blob();
        const blobUrl = URL.createObjectURL(blob);

        const link = document.createElement("a");
        link.href = blobUrl;
        link.download = getDownloadFilename(car);
        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
        downloadButton.textContent = "Скачано ✓";
    } catch (error) {
        console.warn("Прямая загрузка Blob не удалась, пробуем резервную ссылку:", error);
        const fallbackLink = document.createElement("a");
        fallbackLink.href = buildFallbackDownloadUrl(targetUrl);
        fallbackLink.download = getDownloadFilename(car);
        document.body.appendChild(fallbackLink);
        fallbackLink.click();
        fallbackLink.remove();
        downloadButton.textContent = "Скачать обои ↓";
    } finally {
        isDownloading = false;
        downloadButton.classList.remove("is-downloading");
        setTimeout(() => {
            if (!isDownloading && modal.classList.contains("show")) {
                downloadButton.textContent = "Скачать обои ↓";
            }
        }, 1800);
    }
}

downloadButton.addEventListener("click", event => {
    event.preventDefault();
    downloadWallpaper(activeCar);
});

function openModal(index) {
    currentIndex = index;
    const car = currentImages[currentIndex];

    if (!car) return;

    activeCar = car;

    modalImage.onerror = () => {
        if (car.thumb && modalImage.src !== car.thumb) {
            modalImage.src = car.thumb;
        }
    };
    modalImage.src = car.image;
    modalImage.alt = car.title;
    modalTitle.textContent = car.title;

    if (modalSubtitle) {
        const resolution = car.width && car.height ? `${car.width}×${car.height}` : "HD";
        modalSubtitle.textContent = `TUNED SUBARU · ${car.model.toUpperCase()} · ${resolution} · ${car.author}`;
    }

    downloadButton.href = buildFallbackDownloadUrl(car.original || car.image);
    downloadButton.download = getDownloadFilename(car);
    downloadButton.textContent = "Скачать обои ↓";

    modal.classList.add("show");
    document.body.style.overflow = "hidden";
}

function closeModal() {
    modal.classList.remove("show");
    document.body.style.overflow = "";
}

document.getElementById("closeModal").addEventListener("click", closeModal);

function nextImage() {
    if (!currentImages.length) return;
    currentIndex = (currentIndex + 1) % currentImages.length;
    openModal(currentIndex);
}

function prevImage() {
    if (!currentImages.length) return;
    currentIndex = (currentIndex - 1 + currentImages.length) % currentImages.length;
    openModal(currentIndex);
}

document.getElementById("nextImage").addEventListener("click", nextImage);
document.getElementById("prevImage").addEventListener("click", prevImage);

modal.addEventListener("click", event => {
    if (event.target === modal) {
        closeModal();
    }
});

document.addEventListener("keydown", event => {
    if (!modal.classList.contains("show")) return;

    if (event.key === "Escape") closeModal();
    if (event.key === "ArrowRight") nextImage();
    if (event.key === "ArrowLeft") prevImage();
});

// Запуск сайта
fetchWallpapers(buildQuery("Все"), "Все", "");
