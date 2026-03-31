/* ═══════════════════════════════════════════════════════════════════════
   Myanmar Active Fire Hotspot Dashboard – Main Application Logic
   ═══════════════════════════════════════════════════════════════════════ */

// ── Constants ────────────────────────────────────────────────────────────

const SENSOR_COLORS = {
    'MODIS':         '#ff6b35',
    'VIIRS S-NPP':   '#e63946',
    'VIIRS NOAA-20': '#f72585',
    'VIIRS NOAA-21': '#ffd166',
};

const SENSOR_LIST = ['MODIS', 'VIIRS S-NPP', 'VIIRS NOAA-20', 'VIIRS NOAA-21'];

const COUNTRY_COLORS = {
    'Myanmar':    '#06d6a0',
    'Thailand':   '#118ab2',
    'Laos':       '#8338ec',
    'India':      '#fb5607',
    'China':      '#ff006e',
    'Cambodia':   '#80ed99',
    'Bangladesh': '#3a86ff',
    'Vietnam':    '#ff9500',
    'Other':      '#6c757d',
};

const COL = {
    lat: 0, lon: 1, brightness: 2, frp: 3, confidence: 4,
    date: 5, time: 6, sensor: 7, daynight: 8, country: 9, state: 10,
};

const MYANMAR_CENTER = [19.8, 96.5];

// Chart.js global defaults for dark theme
Chart.defaults.color = '#8899a8';
Chart.defaults.borderColor = '#263a50';
Chart.defaults.font.family = "'Inter', system-ui, sans-serif";
Chart.defaults.plugins.legend.labels.boxWidth = 12;
Chart.defaults.plugins.legend.labels.padding = 12;

// ── State ────────────────────────────────────────────────────────────────

let map, adminLayer, adminLayerVisible = true;
let sensorLayers = {};
let charts = {};
let currentPeriod = '24h';
let currentData = null;
let currentStats = null;
let allDates = [];
let filterState = { dateFrom: null, dateTo: null, day: true, night: true };

// ── Initialization ───────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', init);

async function init() {
    initMap();
    initCharts();
    setupEventListeners();
    await loadAdminBoundaries();
    await switchPeriod('24h');
}

function initMap() {
    map = L.map('map', {
        center: MYANMAR_CENTER,
        zoom: 6,
        preferCanvas: true,
        zoomControl: true,
    });

    // Dark base layer
    const dark = L.tileLayer(
        'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
        {
            attribution: '&copy; <a href="https://carto.com/">CARTO</a> · &copy; <a href="https://openstreetmap.org">OSM</a>',
            subdomains: 'abcd',
            maxZoom: 18,
        }
    );

    // Light base layer
    const light = L.tileLayer(
        'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
        {
            attribution: '&copy; <a href="https://carto.com/">CARTO</a> · &copy; <a href="https://openstreetmap.org">OSM</a>',
            subdomains: 'abcd',
            maxZoom: 18,
        }
    );

    // Satellite
    const satellite = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
            attribution: '&copy; Esri',
            maxZoom: 18,
        }
    );

    dark.addTo(map);

    L.control.layers(
        { 'Dark': dark, 'Light': light, 'Satellite': satellite },
        null,
        { position: 'bottomleft' }
    ).addTo(map);
}

async function loadAdminBoundaries() {
    try {
        const resp = await fetch('admin1.geojson');
        const geojson = await resp.json();

        adminLayer = L.geoJSON(geojson, {
            style: {
                color: '#06d6a0',
                weight: 2,
                fillOpacity: 0.04,
                fillColor: '#06d6a0',
                dashArray: '4 2',
            },
            onEachFeature: (feature, layer) => {
                const name = feature.properties.ST;
                layer.bindTooltip(name, {
                    permanent: false,
                    direction: 'center',
                    className: 'admin-tooltip',
                });
                layer.on('mouseover', () => {
                    layer.setStyle({ fillOpacity: 0.15, weight: 3 });
                });
                layer.on('mouseout', () => {
                    layer.setStyle({ fillOpacity: 0.04, weight: 2 });
                });
            },
        }).addTo(map);
    } catch (err) {
        console.error('Failed to load admin boundaries:', err);
    }
}

// ── Data Loading ─────────────────────────────────────────────────────────

async function switchPeriod(period) {
    currentPeriod = period;
    showLoading(true, `Loading ${period} data…`);

    // Update period buttons
    document.querySelectorAll('.period-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.period === period);
    });

    try {
        // Load stats (small file, fast)
        const statsResp = await fetch(`data/stats_${period}.json`);
        currentStats = await statsResp.json();

        updateSummaryCards(currentStats);
        updateAllCharts(currentStats);

        // Load hotspot point data
        const dataResp = await fetch(`data/hotspots_${period}.json`);
        currentData = await dataResp.json();

        // Setup date filter options
        allDates = currentStats.dates;
        setupDateInputs(allDates);

        // Render map
        renderMap(currentData);
    } catch (err) {
        console.error('Failed to load data:', err);
    }

    showLoading(false);
}

// ── Map Rendering ────────────────────────────────────────────────────────

function renderMap(data) {
    // Clear previous sensor layers
    Object.values(sensorLayers).forEach(lg => map.removeLayer(lg));
    sensorLayers = {};

    // Group by sensor
    const groups = {};
    SENSOR_LIST.forEach(s => groups[s] = []);

    const rows = data.data;
    for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (!passesFilter(r)) continue;
        const sensor = r[COL.sensor];
        if (groups[sensor]) groups[sensor].push(r);
    }

    for (const sensor of SENSOR_LIST) {
        const points = groups[sensor];
        const color = SENSOR_COLORS[sensor];
        const markers = [];

        for (let i = 0; i < points.length; i++) {
            const p = points[i];
            const marker = L.circleMarker([p[COL.lat], p[COL.lon]], {
                radius: sensor === 'MODIS' ? 4 : 3,
                color: color,
                fillColor: color,
                fillOpacity: 0.75,
                weight: 0.5,
                interactive: true,
            });

            marker.bindPopup(buildPopup(p, sensor));
            markers.push(marker);
        }

        sensorLayers[sensor] = L.layerGroup(markers);

        // Respect checkbox state
        const toggle = document.querySelector(`.sensor-toggle[data-sensor="${sensor}"] input`);
        if (!toggle || toggle.checked) {
            sensorLayers[sensor].addTo(map);
        }
    }

    updateMapCount();
}

function buildPopup(p, sensor) {
    const country = p[COL.country];
    const state = p[COL.state];
    let html = `<div style="min-width:170px">`;
    html += `<div style="font-weight:700;margin-bottom:4px;color:${SENSOR_COLORS[sensor]}">${sensor}</div>`;
    html += `<b>Date:</b> ${p[COL.date]}<br>`;
    html += `<b>Time:</b> ${p[COL.time]} UTC<br>`;
    html += `<b>Brightness:</b> ${p[COL.brightness]} K<br>`;
    html += `<b>FRP:</b> ${p[COL.frp]} MW<br>`;
    html += `<b>Confidence:</b> ${p[COL.confidence]}<br>`;
    html += `<b>Day/Night:</b> ${p[COL.daynight] === 'D' ? '☀️ Day' : '🌙 Night'}<br>`;
    html += `<b>Country:</b> ${country}<br>`;
    if (state) html += `<b>State/Region:</b> ${state}<br>`;
    html += `<b>Coords:</b> ${p[COL.lat]}, ${p[COL.lon]}`;
    html += `</div>`;
    return html;
}

function passesFilter(row) {
    // Date filter
    if (filterState.dateFrom && row[COL.date] < filterState.dateFrom) return false;
    if (filterState.dateTo && row[COL.date] > filterState.dateTo) return false;
    // Day/Night filter
    if (!filterState.day && row[COL.daynight] === 'D') return false;
    if (!filterState.night && row[COL.daynight] === 'N') return false;
    return true;
}

function updateMapCount() {
    let visible = 0;
    Object.entries(sensorLayers).forEach(([sensor, lg]) => {
        if (map.hasLayer(lg)) {
            visible += lg.getLayers().length;
        }
    });
    // Could update a counter in the UI if desired
}

// ── Summary Cards ────────────────────────────────────────────────────────

function updateSummaryCards(stats) {
    document.getElementById('total-count').textContent = stats.total.toLocaleString();
    document.getElementById('myanmar-count').textContent = stats.myanmar_total.toLocaleString();
    document.getElementById('sensor-count').textContent = Object.keys(stats.by_sensor).length;
    document.getElementById('avg-frp').textContent = stats.frp_avg;

    const dates = stats.dates;
    if (dates.length === 1) {
        document.getElementById('date-display').textContent = dates[0];
    } else if (dates.length > 1) {
        document.getElementById('date-display').textContent = `${dates[0]} — ${dates[dates.length - 1]}`;
    }
}

// ── Chart Initialization & Updates ───────────────────────────────────────

function initCharts() {
    // 1. Sensor doughnut
    charts.sensor = new Chart(document.getElementById('chart-sensor'), {
        type: 'doughnut',
        data: { labels: [], datasets: [{ data: [], backgroundColor: [] }] },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '55%',
            plugins: {
                legend: { position: 'right', labels: { font: { size: 11 } } },
            },
        },
    });

    // 2. Country horizontal bar
    charts.country = new Chart(document.getElementById('chart-country'), {
        type: 'bar',
        data: { labels: [], datasets: [{ data: [], backgroundColor: [] }] },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            indexAxis: 'y',
            plugins: { legend: { display: false } },
            scales: {
                x: { grid: { color: '#263a5044' }, ticks: { font: { size: 10 } } },
                y: { grid: { display: false }, ticks: { font: { size: 11 } } },
            },
        },
    });

    // 3. Confidence bar
    charts.confidence = new Chart(document.getElementById('chart-confidence'), {
        type: 'bar',
        data: { labels: [], datasets: [{ data: [], backgroundColor: [] }] },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { grid: { display: false }, ticks: { font: { size: 10 } } },
                y: { grid: { color: '#263a5044' }, ticks: { font: { size: 10 } } },
            },
        },
    });

    // 4. Time series line
    charts.timeseries = new Chart(document.getElementById('chart-timeseries'), {
        type: 'line',
        data: { labels: [], datasets: [] },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { position: 'top' },
                tooltip: { mode: 'index', intersect: false },
            },
            scales: {
                x: { grid: { color: '#263a5044' }, ticks: { font: { size: 10 }, maxRotation: 45 } },
                y: { grid: { color: '#263a5044' }, ticks: { font: { size: 10 } }, beginAtZero: true },
            },
        },
    });

    // 5. State horizontal bar
    charts.state = new Chart(document.getElementById('chart-state'), {
        type: 'bar',
        data: { labels: [], datasets: [{ data: [], backgroundColor: [] }] },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            indexAxis: 'y',
            plugins: { legend: { display: false } },
            scales: {
                x: { grid: { color: '#263a5044' }, ticks: { font: { size: 10 } } },
                y: { grid: { display: false }, ticks: { font: { size: 10 } } },
            },
        },
    });

    // 6. FRP by sensor bar
    charts.frp = new Chart(document.getElementById('chart-frp'), {
        type: 'bar',
        data: { labels: [], datasets: [{ data: [], backgroundColor: [] }] },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { grid: { display: false }, ticks: { font: { size: 10 } } },
                y: {
                    grid: { color: '#263a5044' },
                    ticks: { font: { size: 10 } },
                    beginAtZero: true,
                    title: { display: true, text: 'MW', font: { size: 10 } },
                },
            },
        },
    });
}

function updateAllCharts(stats) {
    updateSensorChart(stats);
    updateCountryChart(stats);
    updateConfidenceChart(stats);
    updateTimeseriesChart(stats);
    updateStateChart(stats);
    updateFRPChart(stats);
}

function updateSensorChart(stats) {
    const labels = [];
    const data = [];
    const colors = [];
    for (const s of SENSOR_LIST) {
        if (stats.by_sensor[s]) {
            labels.push(s);
            data.push(stats.by_sensor[s]);
            colors.push(SENSOR_COLORS[s]);
        }
    }
    charts.sensor.data.labels = labels;
    charts.sensor.data.datasets[0].data = data;
    charts.sensor.data.datasets[0].backgroundColor = colors;
    charts.sensor.update();
}

// Only countries fully covered by the SE Asia data extent
const SE_ASIAN_COUNTRIES = ['Myanmar', 'Thailand', 'Laos', 'Cambodia', 'Vietnam'];

function updateCountryChart(stats) {
    const entries = SE_ASIAN_COUNTRIES
        .filter(c => stats.by_country[c])
        .map(c => [c, stats.by_country[c]])
        .sort((a, b) => b[1] - a[1]);

    charts.country.data.labels = entries.map(e => e[0]);
    charts.country.data.datasets[0].data = entries.map(e => e[1]);
    charts.country.data.datasets[0].backgroundColor = entries.map(e => COUNTRY_COLORS[e[0]] || '#6c757d');
    charts.country.update();
}

function updateConfidenceChart(stats) {
    const confOrder = ['low', 'nominal', 'high'];
    const confColors = { 'low': '#6c757d', 'nominal': '#ffd166', 'high': '#e63946' };
    // Handle both VIIRS categorical and MODIS numeric confidence
    const confMap = {};
    for (const [key, val] of Object.entries(stats.by_confidence)) {
        const lk = key.toLowerCase();
        if (confOrder.includes(lk)) {
            confMap[lk] = (confMap[lk] || 0) + val;
        } else {
            // MODIS numeric confidence: 0-30 low, 30-80 nominal, 80-100 high
            const num = parseInt(key);
            if (!isNaN(num)) {
                if (num < 30) confMap['low'] = (confMap['low'] || 0) + val;
                else if (num < 80) confMap['nominal'] = (confMap['nominal'] || 0) + val;
                else confMap['high'] = (confMap['high'] || 0) + val;
            }
        }
    }

    const labels = [];
    const data = [];
    const colors = [];
    for (const c of confOrder) {
        if (confMap[c]) {
            labels.push(c.charAt(0).toUpperCase() + c.slice(1));
            data.push(confMap[c]);
            colors.push(confColors[c]);
        }
    }

    charts.confidence.data.labels = labels;
    charts.confidence.data.datasets[0].data = data;
    charts.confidence.data.datasets[0].backgroundColor = colors;
    charts.confidence.update();
}

function updateTimeseriesChart(stats) {
    const dates = stats.dates;
    const datasets = [];

    // Total line
    datasets.push({
        label: 'Total (Region)',
        data: dates.map(d => stats.by_date[d] || 0),
        borderColor: '#adb5bd',
        backgroundColor: '#adb5bd22',
        borderWidth: 2,
        pointRadius: 3,
        fill: false,
        tension: 0.3,
    });

    // Myanmar line
    datasets.push({
        label: 'Myanmar',
        data: dates.map(d => stats.myanmar_by_date[d] || 0),
        borderColor: '#06d6a0',
        backgroundColor: '#06d6a022',
        borderWidth: 2.5,
        pointRadius: 4,
        fill: true,
        tension: 0.3,
    });

    // Per-sensor lines
    for (const sensor of SENSOR_LIST) {
        datasets.push({
            label: sensor,
            data: dates.map(d => (stats.by_date_sensor[d] || {})[sensor] || 0),
            borderColor: SENSOR_COLORS[sensor],
            backgroundColor: SENSOR_COLORS[sensor] + '22',
            borderWidth: 1.5,
            pointRadius: 2,
            fill: false,
            tension: 0.3,
            hidden: true,
        });
    }

    charts.timeseries.data.labels = dates.map(d => formatDate(d));
    charts.timeseries.data.datasets = datasets;
    charts.timeseries.update();
}

function updateStateChart(stats) {
    const entries = Object.entries(stats.by_state).sort((a, b) => b[1] - a[1]);
    const maxVal = entries.length ? entries[0][1] : 1;

    charts.state.data.labels = entries.map(e => e[0]);
    charts.state.data.datasets[0].data = entries.map(e => e[1]);
    charts.state.data.datasets[0].backgroundColor = entries.map((e, i) => {
        const intensity = 0.3 + 0.7 * (e[1] / maxVal);
        return `rgba(6, 214, 160, ${intensity})`;
    });
    charts.state.update();
}

function updateFRPChart(stats) {
    // Compute average FRP per sensor from raw data if available, else use simple display
    // For now, show count per sensor (FRP detail requires raw data iteration)
    if (!currentData) {
        charts.frp.data.labels = SENSOR_LIST;
        charts.frp.data.datasets[0].data = SENSOR_LIST.map(() => 0);
        charts.frp.data.datasets[0].backgroundColor = SENSOR_LIST.map(s => SENSOR_COLORS[s]);
        charts.frp.update();
        return;
    }

    // Compute avg FRP per sensor from raw data
    const sums = {};
    const counts = {};
    for (const s of SENSOR_LIST) { sums[s] = 0; counts[s] = 0; }

    for (const r of currentData.data) {
        const sensor = r[COL.sensor];
        const frp = r[COL.frp];
        if (frp > 0) {
            sums[sensor] = (sums[sensor] || 0) + frp;
            counts[sensor] = (counts[sensor] || 0) + 1;
        }
    }

    const labels = [];
    const data = [];
    const colors = [];
    for (const s of SENSOR_LIST) {
        labels.push(s);
        data.push(counts[s] ? Math.round((sums[s] / counts[s]) * 10) / 10 : 0);
        colors.push(SENSOR_COLORS[s]);
    }

    charts.frp.data.labels = labels;
    charts.frp.data.datasets[0].data = data;
    charts.frp.data.datasets[0].backgroundColor = colors;
    charts.frp.update();
}

// ── Date Filter ──────────────────────────────────────────────────────────

function setupDateInputs(dates) {
    const from = document.getElementById('date-from');
    const to = document.getElementById('date-to');
    if (dates.length > 0) {
        from.min = dates[0];
        from.max = dates[dates.length - 1];
        to.min = dates[0];
        to.max = dates[dates.length - 1];
        from.value = dates[0];
        to.value = dates[dates.length - 1];
        filterState.dateFrom = dates[0];
        filterState.dateTo = dates[dates.length - 1];
    }
}

function applyFilters() {
    if (currentData) {
        renderMap(currentData);
        // Recompute filtered stats for charts
        updateFilteredCharts();
    }
}

function updateFilteredCharts() {
    if (!currentData) return;

    // Recompute stats from filtered data
    const filtered = currentData.data.filter(r => passesFilter(r));

    const byState = {};
    const byCountry = {};
    const bySensor = {};
    const byDate = {};
    const myanmarByDate = {};
    const byDateSensor = {};

    for (const r of filtered) {
        const sensor = r[COL.sensor];
        const country = r[COL.country];
        const state = r[COL.state];
        const date = r[COL.date];

        bySensor[sensor] = (bySensor[sensor] || 0) + 1;
        byCountry[country] = (byCountry[country] || 0) + 1;
        byDate[date] = (byDate[date] || 0) + 1;
        if (!byDateSensor[date]) byDateSensor[date] = {};
        byDateSensor[date][sensor] = (byDateSensor[date][sensor] || 0) + 1;

        if (country === 'Myanmar') {
            myanmarByDate[date] = (myanmarByDate[date] || 0) + 1;
            if (state) byState[state] = (byState[state] || 0) + 1;
        }
    }

    const filteredStats = {
        total: filtered.length,
        myanmar_total: Object.values(byState).reduce((a, b) => a + b, 0),
        by_sensor: bySensor,
        by_country: byCountry,
        by_state: byState,
        by_date: byDate,
        by_date_sensor: byDateSensor,
        myanmar_by_date: myanmarByDate,
        by_confidence: currentStats.by_confidence,
        dates: Object.keys(byDate).sort(),
        frp_avg: currentStats.frp_avg,
    };

    updateSummaryCards(filteredStats);
    updateSensorChart(filteredStats);
    updateCountryChart(filteredStats);
    updateTimeseriesChart(filteredStats);
    updateStateChart(filteredStats);
}

// ── Event Listeners ──────────────────────────────────────────────────────

function setupEventListeners() {
    // Period buttons
    document.querySelectorAll('.period-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const period = btn.dataset.period;
            if (period === currentPeriod) return;
            if (period === '7d') {
                if (!confirm('The 7-day dataset is large (~31 MB). This may take a moment to load. Continue?')) {
                    return;
                }
            }
            switchPeriod(period);
        });
    });

    // Sensor layer toggles
    document.querySelectorAll('.sensor-toggle[data-sensor]').forEach(toggle => {
        const checkbox = toggle.querySelector('input');
        const sensor = toggle.dataset.sensor;
        checkbox.addEventListener('change', () => {
            if (sensorLayers[sensor]) {
                if (checkbox.checked) {
                    sensorLayers[sensor].addTo(map);
                } else {
                    map.removeLayer(sensorLayers[sensor]);
                }
            }
        });
    });

    // Admin boundary toggle
    const adminToggle = document.querySelector('.sensor-toggle[data-layer="admin"] input');
    if (adminToggle) {
        adminToggle.addEventListener('change', () => {
            if (adminToggle.checked && adminLayer) {
                adminLayer.addTo(map);
            } else if (adminLayer) {
                map.removeLayer(adminLayer);
            }
        });
    }

    // Date filter
    document.getElementById('date-from').addEventListener('change', e => {
        filterState.dateFrom = e.target.value || null;
        applyFilters();
    });
    document.getElementById('date-to').addEventListener('change', e => {
        filterState.dateTo = e.target.value || null;
        applyFilters();
    });
    document.getElementById('btn-reset-dates').addEventListener('click', () => {
        if (allDates.length) {
            document.getElementById('date-from').value = allDates[0];
            document.getElementById('date-to').value = allDates[allDates.length - 1];
            filterState.dateFrom = allDates[0];
            filterState.dateTo = allDates[allDates.length - 1];
            applyFilters();
        }
    });

    // Day/Night filter
    document.getElementById('filter-day').addEventListener('change', e => {
        filterState.day = e.target.checked;
        applyFilters();
    });
    document.getElementById('filter-night').addEventListener('change', e => {
        filterState.night = e.target.checked;
        applyFilters();
    });
}

// ── Utilities ────────────────────────────────────────────────────────────

function formatDate(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function showLoading(show, text) {
    const overlay = document.getElementById('loading-overlay');
    if (text) document.getElementById('loading-text').textContent = text;
    if (show) {
        overlay.classList.remove('hidden');
    } else {
        overlay.classList.add('hidden');
    }
}
