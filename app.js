const ILO = [-17.6394, -71.3375];
const map = L.map("map", { zoomControl: false }).setView(ILO, 14);
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
L.control.zoom({ position: "bottomright" }).addTo(map);

const fields = {
  origin: { input: document.querySelector("#origin"), point: null, marker: null, color: "origin" },
  destination: { input: document.querySelector("#destination"), point: null, marker: null, color: "destination" },
};
const resultBox = document.querySelector("#search-results");
const summary = document.querySelector("#route-summary");
const routeButton = document.querySelector("#route-button");
const mapHint = document.querySelector("#map-hint");
let routeLayer = null;
let activeField = "origin";
const emptySummary = '<div class="empty-state"><div class="empty-icon" aria-hidden="true">↗</div><strong>Tu ruta empieza aquí</strong><p>Busca tus lugares o toca dos puntos en el mapa.</p></div>';
const placeLayers = {
  restaurants: L.layerGroup().addTo(map),
  green: L.layerGroup().addTo(map),
  tourism: L.layerGroup().addTo(map),
};
const placeColors = { restaurants: "#e8795f", green: "#54a879", tourism: "#8670c7" };

function clearRoutePreview() {
  if (routeLayer) map.removeLayer(routeLayer);
  routeLayer = null;
  summary.innerHTML = emptySummary;
}

function markerIcon(kind) {
  const letter = kind === "origin" ? "A" : "B";
  return L.divIcon({
    className: "",
    html: `<div class="custom-marker marker-${kind}"><span>${letter}</span></div>`,
    iconSize: [31, 31],
    iconAnchor: [15, 29],
  });
}

function setPoint(key, latlng, label) {
  clearRoutePreview();
  const field = fields[key];
  field.point = { lat: Number(latlng.lat), lon: Number(latlng.lon ?? latlng.lng) };
  field.input.value = label;
  if (field.marker) map.removeLayer(field.marker);
  field.marker = L.marker([field.point.lat, field.point.lon], { icon: markerIcon(field.color) })
    .addTo(map)
    .bindPopup(escapeHtml(label));
  resultBox.hidden = true;
  resultBox.replaceChildren();
}

function clearPoint(key) {
  clearRoutePreview();
  const field = fields[key];
  field.point = null;
  if (field.marker) map.removeLayer(field.marker);
  field.marker = null;
}

function showError(message) {
  summary.innerHTML = `<div class="error-message">${escapeHtml(message)}</div>`;
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

async function searchPlace(key) {
  const query = fields[key].input.value.trim();
  if (!query) {
    showError("Escribe el nombre de un lugar o una dirección para buscar.");
    return;
  }
  const button = document.querySelector(`[data-search="${key}"]`);
  button.disabled = true;
  button.textContent = "…";
  try {
    const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
    if (!response.ok) throw new Error("No se pudo consultar el buscador de lugares.");
    const { places } = await response.json();
    if (!places.length) {
      showError("No encontramos ese lugar. Prueba con otro nombre o una dirección cercana.");
      return;
    }
    resultBox.replaceChildren();
    for (const place of places) {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "place-result";
      option.textContent = place.display_name;
      option.addEventListener("click", () => {
        setPoint(key, { lat: place.lat, lon: place.lon }, place.display_name.split(",").slice(0, 3).join(","));
        map.flyTo([Number(place.lat), Number(place.lon)], 16);
      });
      resultBox.append(option);
    }
    resultBox.hidden = false;
  } catch (error) {
    showError(error.message || "Ocurrió un error al buscar el lugar. Inténtalo de nuevo.");
  } finally {
    button.disabled = false;
    button.textContent = "⌕";
  }
}

document.querySelectorAll("[data-search]").forEach((button) => {
  button.addEventListener("click", () => searchPlace(button.dataset.search));
});

for (const [key, field] of Object.entries(fields)) {
  field.input.addEventListener("focus", () => { activeField = key; });
  field.input.addEventListener("input", () => clearPoint(key));
  field.input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      searchPlace(key);
    }
  });
}

map.on("click", (event) => {
  const key = fields[activeField].point ? (activeField === "origin" ? "destination" : "origin") : activeField;
  setPoint(key, event.latlng, `${event.latlng.lat.toFixed(5)}, ${event.latlng.lng.toFixed(5)}`);
  activeField = key === "origin" ? "destination" : "origin";
});

document.querySelector("#swap-button").addEventListener("click", () => {
  const origin = { point: fields.origin.point, label: fields.origin.input.value };
  const destination = { point: fields.destination.point, label: fields.destination.input.value };
  clearPoint("origin");
  clearPoint("destination");
  if (destination.point) setPoint("origin", destination.point, destination.label);
  else fields.origin.input.value = destination.label;
  if (origin.point) setPoint("destination", origin.point, origin.label);
  else fields.destination.input.value = origin.label;
});

document.querySelector("#clear-button").addEventListener("click", () => {
  clearPoint("origin");
  clearPoint("destination");
  fields.origin.input.value = "";
  fields.destination.input.value = "";
  resultBox.hidden = true;
  clearRoutePreview();
});

document.querySelector("#locate-button").addEventListener("click", () => {
  if (!navigator.geolocation) {
    showError("Tu navegador no permite obtener la ubicación actual.");
    return;
  }
  const button = document.querySelector("#locate-button");
  button.disabled = true;
  button.lastChild.textContent = " Buscando ubicación…";
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      setPoint("origin", { lat: coords.latitude, lon: coords.longitude }, "Mi ubicación");
      activeField = "destination";
      map.flyTo([coords.latitude, coords.longitude], 16);
      button.disabled = false;
      button.lastChild.textContent = " Usar mi ubicación actual";
    },
    (error) => {
      const messages = {
        1: "Permite el acceso a tu ubicación en el navegador para usar esta función.",
        2: "No pudimos determinar tu ubicación. Inténtalo de nuevo.",
        3: "La solicitud de ubicación tardó demasiado. Inténtalo de nuevo.",
      };
      showError(messages[error.code] || "No se pudo obtener tu ubicación.");
      button.disabled = false;
      button.lastChild.textContent = " Usar mi ubicación actual";
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
  );
});

document.querySelector("#home-button").addEventListener("click", () => map.flyTo(ILO, 14));

async function loadPlaces() {
  mapHint.innerHTML = '<span aria-hidden="true">…</span> Cargando lugares de Ilo';
  try {
    const response = await fetch("/api/places");
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "No se pudieron cargar los lugares.");
    for (const place of data.places) {
      const layer = placeLayers[place.category];
      if (!layer) continue;
      const marker = L.circleMarker([place.lat, place.lon], {
        radius: 7,
        color: "#fff",
        weight: 2,
        fillColor: placeColors[place.category],
        fillOpacity: 0.95,
      });
      const detail = [place.kind, place.address].filter(Boolean).map(escapeHtml).join(" · ");
      marker.bindPopup(`<strong>${escapeHtml(place.name)}</strong>${detail ? `<br><small>${detail}</small>` : ""}`);
      marker.addTo(layer);
    }
    mapHint.innerHTML = `<span aria-hidden="true">＋</span> ${data.places.length} lugares · toca el mapa para elegir una ruta`;
  } catch (error) {
    mapHint.innerHTML = '<span aria-hidden="true">!</span> No se pudieron cargar los lugares; el mapa base sigue disponible';
    console.error("No se pudieron cargar los lugares de Ilo:", error);
  }
}

document.querySelectorAll("[data-category]").forEach((checkbox) => {
  checkbox.addEventListener("change", () => {
    const layer = placeLayers[checkbox.dataset.category];
    if (checkbox.checked) layer.addTo(map);
    else map.removeLayer(layer);
  });
});
loadPlaces();

function formatDistance(meters) {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

function formatDuration(seconds) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours} h ${remainder} min` : `${hours} h`;
}

function instruction(step) {
  const maneuver = step.maneuver || {};
  const road = step.name ? ` hacia ${step.name}` : "";
  const modifier = maneuver.modifier || "";
  const turns = {
    left: "a la izquierda", right: "a la derecha", straight: "de frente",
    "slight left": "ligeramente a la izquierda", "slight right": "ligeramente a la derecha",
    "sharp left": "pronunciadamente a la izquierda", "sharp right": "pronunciadamente a la derecha",
    "uturn": "en U",
  };
  const action = {
    depart: "Inicia el recorrido",
    arrive: "Has llegado a tu destino",
    turn: `Gira ${turns[modifier] || ""}`,
    "turn slight": `Gira ${turns[modifier] || ""}`,
    "turn sharp": `Gira ${turns[modifier] || ""}`,
    "turn uturn": "Da la vuelta",
    "new name": "Continúa",
    continue: "Continúa",
    merge: "Incorpórate",
    "on ramp": "Toma la rampa",
    "off ramp": "Sal por la rampa",
    fork: `En la bifurcación, sigue ${turns[modifier] || "de frente"}`,
    "end of road": `Al final de la vía, gira ${turns[modifier] || ""}`,
    roundabout: "En la rotonda, continúa",
    rotary: "En la rotonda, continúa",
  }[maneuver.type] || "Continúa";
  return `${action}${road}`.trim();
}

async function drawRoute() {
  if (!fields.origin.point || !fields.destination.point) {
    showError("Selecciona el punto de partida y el destino en el mapa o búscalos por nombre.");
    return;
  }
  routeButton.disabled = true;
  routeButton.innerHTML = "Calculando…";
  try {
    const { origin, destination } = fields;
    const coordinates = new URLSearchParams({
      origin: `${origin.point.lon},${origin.point.lat}`,
      destination: `${destination.point.lon},${destination.point.lat}`,
    });
    const url = `/api/route?${coordinates}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error("El servicio de rutas no está disponible en este momento.");
    const data = await response.json();
    if (data.code !== "Ok" || !data.routes?.length) {
      throw new Error("No encontramos una ruta en auto entre esos puntos.");
    }
    const route = data.routes[0];
    if (routeLayer) map.removeLayer(routeLayer);
    routeLayer = L.geoJSON(route.geometry, {
      style: { color: "#14866d", weight: 6, opacity: 0.88, lineCap: "round", lineJoin: "round" },
    }).addTo(map);
    map.fitBounds(routeLayer.getBounds(), { padding: [45, 45] });
    const steps = route.legs.flatMap((leg) => leg.steps).filter((step) => step.distance > 0 || step.maneuver?.type === "arrive");
    const stepItems = steps.map((step) => `<li><span class="step-icon" aria-hidden="true">›</span><span>${escapeHtml(instruction(step))}<br><small>${formatDistance(step.distance)}</small></span></li>`).join("");
    summary.innerHTML = `<div class="summary-top"><div class="metric"><strong>${formatDistance(route.distance)}</strong><span>Distancia</span></div><div class="metric"><strong>${formatDuration(route.duration)}</strong><span>Tiempo estimado</span></div></div><p class="steps-heading">Indicaciones</p><ol class="steps">${stepItems || "<li>Ruta calculada.</li>"}</ol>`;
  } catch (error) {
    showError(error.message || "No se pudo calcular la ruta. Inténtalo de nuevo.");
  } finally {
    routeButton.disabled = false;
    routeButton.innerHTML = 'Trazar ruta <span aria-hidden="true">→</span>';
  }
}

routeButton.addEventListener("click", drawRoute);
