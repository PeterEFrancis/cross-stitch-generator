"use strict";

const STORAGE_KEY = "crossStitchGeneratorState";
const BASE_CELL_SIZE = 16;
const MAX_CANVAS_SCALE = 2;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.1;
const symbols = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghijklmnopqrstuvwxyz*#@$%&?!".split("");

const state = {
  image: null,
  imageName: "Demo draft loaded",
  imageDataUrl: null,
  palette: [],
  assignments: [],
  patternWidth: 0,
  patternHeight: 0,
  zoom: 1
};

const panState = {
  active: false,
  pointerId: null,
  startX: 0,
  startY: 0,
  scrollLeft: 0,
  scrollTop: 0
};

const elements = {
  imageInput: document.querySelector("#imageInput"),
  dropZone: document.querySelector("#dropZone"),
  fileName: document.querySelector("#fileName"),
  longEdge: document.querySelector("#longEdge"),
  longEdgeValue: document.querySelector("#longEdgeValue"),
  colorCount: document.querySelector("#colorCount"),
  colorCountValue: document.querySelector("#colorCountValue"),
  gridToggle: document.querySelector("#gridToggle"),
  symbolToggle: document.querySelector("#symbolToggle"),
  generateButton: document.querySelector("#generateButton"),
  printButton: document.querySelector("#printButton"),
  zoomOutButton: document.querySelector("#zoomOutButton"),
  zoomInButton: document.querySelector("#zoomInButton"),
  resetViewButton: document.querySelector("#resetViewButton"),
  zoomRange: document.querySelector("#zoomRange"),
  zoomValue: document.querySelector("#zoomValue"),
  canvasFrame: document.querySelector("#canvasFrame"),
  sourceCanvas: document.querySelector("#sourceCanvas"),
  patternCanvas: document.querySelector("#patternCanvas"),
  sourceSize: document.querySelector("#sourceSize"),
  patternSize: document.querySelector("#patternSize"),
  stitchCount: document.querySelector("#stitchCount"),
  paletteCount: document.querySelector("#paletteCount"),
  printPatternSize: document.querySelector("#printPatternSize"),
  printStitchCount: document.querySelector("#printStitchCount"),
  printPaletteCount: document.querySelector("#printPaletteCount"),
  paletteSummary: document.querySelector("#paletteSummary"),
  paletteGrid: document.querySelector("#paletteGrid"),
  draftTitle: document.querySelector("#draftTitle")
};

const sourceContext = elements.sourceCanvas.getContext("2d", { willReadFrequently: true });
const patternContext = elements.patternCanvas.getContext("2d");
let generateTimer = 0;
let persistTimer = 0;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function componentToHex(value) {
  return Math.round(clamp(value, 0, 255)).toString(16).padStart(2, "0").toUpperCase();
}

function toHex(color) {
  return `#${componentToHex(color.r)}${componentToHex(color.g)}${componentToHex(color.b)}`;
}

function luminance(color) {
  return (0.299 * color.r + 0.587 * color.g + 0.114 * color.b) / 255;
}

function distanceSquared(a, b) {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return dr * dr + dg * dg + db * db;
}

function formatNumber(value) {
  return new Intl.NumberFormat("en-US").format(value);
}

function setRangeValue(element, value) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return;
  }

  element.value = String(clamp(parsed, Number(element.min), Number(element.max)));
}

function readSavedState() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
  } catch (error) {
    console.warn("Could not read saved pattern state", error);
    return {};
  }
}

function persistState() {
  const payload = {
    imageName: state.imageDataUrl ? state.imageName : "",
    imageDataUrl: state.imageDataUrl,
    longEdge: Number(elements.longEdge.value),
    colorCount: Number(elements.colorCount.value),
    grid: elements.gridToggle.checked,
    symbols: elements.symbolToggle.checked,
    zoom: state.zoom,
    panX: elements.canvasFrame.scrollLeft,
    panY: elements.canvasFrame.scrollTop
  };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (error) {
    console.warn("Could not save pattern state", error);
  }
}

function schedulePersistState() {
  window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(persistState, 150);
}

function updateControlLabels() {
  elements.colorCountValue.value = elements.colorCount.value;
}

function updateZoomLabel() {
  elements.zoomRange.value = String(state.zoom);
  elements.zoomValue.value = `${Math.round(state.zoom * 100)}%`;
}

function currentCellSize() {
  return Math.max(6, Math.round(BASE_CELL_SIZE * state.zoom));
}

function canvasScale() {
  return Math.min(MAX_CANVAS_SCALE, Math.max(1, window.devicePixelRatio || 1));
}

function calculatePatternSize(image, longEdge) {
  const ratio = image.naturalWidth / image.naturalHeight;
  let width;
  let height;

  if (ratio >= 1) {
    width = longEdge;
    height = Math.max(8, Math.round(longEdge / ratio));
  } else {
    height = longEdge;
    width = Math.max(8, Math.round(longEdge * ratio));
  }

  return { width, height };
}

function drawSourcePreview(image) {
  const previewWidth = 320;
  const previewHeight = Math.max(160, Math.round(previewWidth * image.naturalHeight / image.naturalWidth));

  elements.sourceCanvas.width = previewWidth;
  elements.sourceCanvas.height = previewHeight;
  sourceContext.clearRect(0, 0, previewWidth, previewHeight);
  sourceContext.drawImage(image, 0, 0, previewWidth, previewHeight);
  elements.sourceSize.textContent = `${image.naturalWidth} x ${image.naturalHeight}`;
}

function readScaledPixels(image, width, height) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });

  canvas.width = width;
  canvas.height = height;
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);

  const imageData = context.getImageData(0, 0, width, height);
  const pixels = [];

  for (let index = 0; index < imageData.data.length; index += 4) {
    const alpha = imageData.data[index + 3] / 255;
    const r = imageData.data[index] * alpha + 255 * (1 - alpha);
    const g = imageData.data[index + 1] * alpha + 255 * (1 - alpha);
    const b = imageData.data[index + 2] * alpha + 255 * (1 - alpha);
    pixels.push({ r, g, b });
  }

  return pixels;
}

function chooseInitialCenters(pixels, count) {
  const center = pixels.reduce(
    (accumulator, pixel) => {
      accumulator.r += pixel.r;
      accumulator.g += pixel.g;
      accumulator.b += pixel.b;
      return accumulator;
    },
    { r: 0, g: 0, b: 0 }
  );

  center.r /= pixels.length;
  center.g /= pixels.length;
  center.b /= pixels.length;

  const centers = [center];
  const step = Math.max(1, Math.floor(pixels.length / 6000));
  const sample = [];

  for (let index = 0; index < pixels.length; index += step) {
    sample.push(pixels[index]);
  }

  while (centers.length < count) {
    let bestPixel = sample[0];
    let bestDistance = -1;

    for (const pixel of sample) {
      let nearestDistance = Infinity;

      for (const existing of centers) {
        nearestDistance = Math.min(nearestDistance, distanceSquared(pixel, existing));
      }

      if (nearestDistance > bestDistance) {
        bestDistance = nearestDistance;
        bestPixel = pixel;
      }
    }

    centers.push({ ...bestPixel });
  }

  return centers;
}

function quantizePixels(pixels, requestedCount) {
  const colorCount = Math.min(requestedCount, pixels.length);
  let centers = chooseInitialCenters(pixels, colorCount);
  let assignments = new Array(pixels.length).fill(0);

  for (let iteration = 0; iteration < 10; iteration += 1) {
    const totals = Array.from({ length: colorCount }, () => ({ r: 0, g: 0, b: 0, count: 0 }));

    for (let index = 0; index < pixels.length; index += 1) {
      const pixel = pixels[index];
      let nearestIndex = 0;
      let nearestDistance = Infinity;

      for (let centerIndex = 0; centerIndex < centers.length; centerIndex += 1) {
        const currentDistance = distanceSquared(pixel, centers[centerIndex]);

        if (currentDistance < nearestDistance) {
          nearestDistance = currentDistance;
          nearestIndex = centerIndex;
        }
      }

      assignments[index] = nearestIndex;
      totals[nearestIndex].r += pixel.r;
      totals[nearestIndex].g += pixel.g;
      totals[nearestIndex].b += pixel.b;
      totals[nearestIndex].count += 1;
    }

    centers = centers.map((center, index) => {
      const total = totals[index];

      if (!total.count) {
        return center;
      }

      return {
        r: total.r / total.count,
        g: total.g / total.count,
        b: total.b / total.count
      };
    });
  }

  const counts = new Array(colorCount).fill(0);

  for (const assignment of assignments) {
    counts[assignment] += 1;
  }

  const order = centers
    .map((center, index) => ({ center, index, count: counts[index] }))
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count);

  const remap = new Map();
  const palette = order.map((entry, sortedIndex) => {
    remap.set(entry.index, sortedIndex);

    return {
      ...entry.center,
      count: entry.count,
      hex: toHex(entry.center),
      symbol: symbols[sortedIndex] || String(sortedIndex + 1)
    };
  });

  assignments = assignments.map((assignment) => remap.get(assignment) ?? 0);

  return { palette, assignments };
}

function drawPattern() {
  if (!state.palette.length || !state.assignments.length) {
    return;
  }

  const cellSize = currentCellSize();
  const scale = canvasScale();
  const width = state.patternWidth;
  const height = state.patternHeight;
  const canvasWidth = width * cellSize;
  const canvasHeight = height * cellSize;

  elements.patternCanvas.width = Math.round(canvasWidth * scale);
  elements.patternCanvas.height = Math.round(canvasHeight * scale);
  elements.patternCanvas.style.width = `${canvasWidth}px`;
  elements.patternCanvas.style.height = `${canvasHeight}px`;
  patternContext.setTransform(scale, 0, 0, scale, 0, 0);
  patternContext.clearRect(0, 0, canvasWidth, canvasHeight);
  patternContext.textAlign = "center";
  patternContext.textBaseline = "middle";
  const symbolSize = Math.max(5, Math.floor(cellSize * 0.62));

  patternContext.font = `900 ${symbolSize}px ui-sans-serif, system-ui, sans-serif`;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const paletteIndex = state.assignments[y * width + x];
      const color = state.palette[paletteIndex];
      const left = x * cellSize;
      const top = y * cellSize;

      patternContext.fillStyle = color.hex;
      patternContext.fillRect(left, top, cellSize, cellSize);

      if (elements.symbolToggle.checked && cellSize >= 7) {
        patternContext.fillStyle = luminance(color) > 0.55 ? "rgba(24, 33, 31, 0.86)" : "rgba(255, 255, 255, 0.92)";
        patternContext.fillText(color.symbol, left + cellSize / 2, top + cellSize / 2 + 0.5);
      }
    }
  }

  if (elements.gridToggle.checked && cellSize >= 6) {
    patternContext.lineWidth = 1;
    patternContext.strokeStyle = "rgba(24, 33, 31, 0.22)";
    patternContext.beginPath();

    for (let x = 0; x <= width; x += 1) {
      const currentX = x * cellSize + 0.5;
      patternContext.moveTo(currentX, 0);
      patternContext.lineTo(currentX, canvasHeight);
    }

    for (let y = 0; y <= height; y += 1) {
      const currentY = y * cellSize + 0.5;
      patternContext.moveTo(0, currentY);
      patternContext.lineTo(canvasWidth, currentY);
    }

    patternContext.stroke();

    patternContext.lineWidth = 1.5;
    patternContext.strokeStyle = "rgba(24, 33, 31, 0.42)";
    patternContext.beginPath();

    for (let x = 0; x <= width; x += 10) {
      const currentX = x * cellSize + 0.5;
      patternContext.moveTo(currentX, 0);
      patternContext.lineTo(currentX, canvasHeight);
    }

    for (let y = 0; y <= height; y += 10) {
      const currentY = y * cellSize + 0.5;
      patternContext.moveTo(0, currentY);
      patternContext.lineTo(canvasWidth, currentY);
    }

    patternContext.stroke();
  }
}

function renderPalette() {
  elements.paletteGrid.replaceChildren();

  for (const color of state.palette) {
    const item = document.createElement("div");
    const swatch = document.createElement("span");
    const meta = document.createElement("span");
    const label = document.createElement("strong");
    const detail = document.createElement("span");
    const symbol = document.createElement("span");

    item.className = "palette-item";
    swatch.className = "swatch";
    swatch.style.backgroundColor = color.hex;
    meta.className = "palette-meta";
    label.textContent = color.hex;
    detail.textContent = `${formatNumber(color.count)} stitches`;
    symbol.className = "symbol-pill";
    symbol.textContent = color.symbol;

    meta.append(label, detail);
    item.append(swatch, meta, symbol);
    elements.paletteGrid.append(item);
  }
}

function updateStats() {
  const totalStitches = state.patternWidth * state.patternHeight;
  elements.patternSize.textContent = `${state.patternWidth} x ${state.patternHeight}`;
  elements.stitchCount.textContent = formatNumber(totalStitches);
  elements.paletteCount.textContent = String(state.palette.length);
  elements.printPatternSize.textContent = `${state.patternWidth} x ${state.patternHeight}`;
  elements.printStitchCount.textContent = formatNumber(totalStitches);
  elements.printPaletteCount.textContent = String(state.palette.length);
  elements.paletteSummary.textContent = `${state.palette.length} colors`;
  elements.fileName.textContent = state.imageName;
  elements.draftTitle.textContent = state.imageName.replace(/\.[^/.]+$/, "") || "Pattern preview";
}

function generatePattern() {
  if (!state.image) {
    return;
  }

  updateControlLabels();

  const longEdge = Number(elements.longEdge.value);
  const requestedColors = Number(elements.colorCount.value);
  const size = calculatePatternSize(state.image, longEdge);
  const pixels = readScaledPixels(state.image, size.width, size.height);
  const result = quantizePixels(pixels, requestedColors);

  state.patternWidth = size.width;
  state.patternHeight = size.height;
  state.palette = result.palette;
  state.assignments = result.assignments;

  drawPattern();
  renderPalette();
  updateStats();
  elements.printButton.disabled = false;
  persistState();
}

function scheduleGenerate() {
  updateControlLabels();
  window.clearTimeout(generateTimer);
  generateTimer = window.setTimeout(generatePattern, 120);
}

function createPersistentImageDataUrl(image) {
  const maxLongEdge = 1200;
  const longEdge = Math.max(image.naturalWidth, image.naturalHeight);
  const scale = Math.min(1, maxLongEdge / longEdge);
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");

  canvas.width = width;
  canvas.height = height;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);

  return canvas.toDataURL("image/jpeg", 0.88);
}

function restorePan(x, y) {
  window.requestAnimationFrame(() => {
    elements.canvasFrame.scrollLeft = Number.isFinite(x) ? x : 0;
    elements.canvasFrame.scrollTop = Number.isFinite(y) ? y : 0;
  });
}

function loadImageFromUrl(url, name, options = {}) {
  const image = new Image();

  image.onload = () => {
    state.image = image;
    state.imageName = name;
    state.imageDataUrl = options.imageDataUrl || (options.persistImage ? createPersistentImageDataUrl(image) : null);
    drawSourcePreview(image);
    generatePattern();
    restorePan(Number(options.panX), Number(options.panY));
  };

  image.onerror = () => {
    elements.fileName.textContent = "Could not read that image";
  };

  image.src = url;
}

function handleFile(file) {
  if (!file || !file.type.startsWith("image/")) {
    return;
  }

  const reader = new FileReader();

  reader.onload = () => {
    loadImageFromUrl(String(reader.result), file.name, { persistImage: true });
  };

  reader.onerror = () => {
    elements.fileName.textContent = "Could not read that image";
  };

  reader.readAsDataURL(file);
}

function createDemoImage() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  const width = 640;
  const height = 440;

  canvas.width = width;
  canvas.height = height;

  const background = context.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, "#e8f2ee");
  background.addColorStop(0.42, "#f7efe0");
  background.addColorStop(1, "#f2d8d0");
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);

  context.fillStyle = "#1a6f69";
  context.beginPath();
  context.ellipse(328, 245, 132, 172, -0.18, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = "#f4d26a";
  context.beginPath();
  context.arc(264, 206, 76, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = "#cf5b4d";
  context.beginPath();
  context.arc(394, 182, 92, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = "#f7f1e5";
  context.beginPath();
  context.arc(328, 154, 58, 0, Math.PI * 2);
  context.fill();

  context.strokeStyle = "#19443f";
  context.lineWidth = 15;
  context.lineCap = "round";
  context.beginPath();
  context.moveTo(298, 272);
  context.bezierCurveTo(265, 330, 222, 360, 174, 382);
  context.moveTo(350, 270);
  context.bezierCurveTo(385, 326, 432, 356, 486, 374);
  context.stroke();

  context.fillStyle = "#214b45";
  context.beginPath();
  context.ellipse(205, 345, 46, 18, -0.54, 0, Math.PI * 2);
  context.ellipse(455, 346, 52, 20, 0.46, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = "rgba(24, 33, 31, 0.12)";
  context.beginPath();
  context.ellipse(335, 388, 208, 28, 0, 0, Math.PI * 2);
  context.fill();

  return canvas.toDataURL("image/png");
}

function preparePrint() {
  if (!state.palette.length) {
    return;
  }

  window.clearTimeout(generateTimer);
  generatePattern();
}

function printPattern() {
  if (!state.palette.length) {
    return;
  }

  preparePrint();
  window.print();
}

function setZoom(value, options = {}) {
  const nextZoom = clamp(Number(value), MIN_ZOOM, MAX_ZOOM);

  if (!Number.isFinite(nextZoom)) {
    return;
  }

  const previousCellSize = currentCellSize();
  const centerX = elements.canvasFrame.scrollLeft + elements.canvasFrame.clientWidth / 2;
  const centerY = elements.canvasFrame.scrollTop + elements.canvasFrame.clientHeight / 2;

  state.zoom = Math.round(nextZoom * 10) / 10;
  updateZoomLabel();
  drawPattern();

  if (options.preserveCenter !== false && previousCellSize > 0) {
    const ratio = currentCellSize() / previousCellSize;
    elements.canvasFrame.scrollLeft = centerX * ratio - elements.canvasFrame.clientWidth / 2;
    elements.canvasFrame.scrollTop = centerY * ratio - elements.canvasFrame.clientHeight / 2;
  }

  persistState();
}

function resetView() {
  setZoom(1, { preserveCenter: false });
  elements.canvasFrame.scrollLeft = 0;
  elements.canvasFrame.scrollTop = 0;
  persistState();
}

function startPan(event) {
  if (event.button !== 0) {
    return;
  }

  panState.active = true;
  panState.pointerId = event.pointerId;
  panState.startX = event.clientX;
  panState.startY = event.clientY;
  panState.scrollLeft = elements.canvasFrame.scrollLeft;
  panState.scrollTop = elements.canvasFrame.scrollTop;
  elements.canvasFrame.classList.add("is-panning");
  elements.canvasFrame.setPointerCapture(event.pointerId);
}

function panPreview(event) {
  if (!panState.active) {
    return;
  }

  event.preventDefault();
  elements.canvasFrame.scrollLeft = panState.scrollLeft - (event.clientX - panState.startX);
  elements.canvasFrame.scrollTop = panState.scrollTop - (event.clientY - panState.startY);
}

function endPan(event) {
  if (!panState.active) {
    return;
  }

  panState.active = false;
  elements.canvasFrame.classList.remove("is-panning");

  if (panState.pointerId !== null && elements.canvasFrame.hasPointerCapture(panState.pointerId)) {
    elements.canvasFrame.releasePointerCapture(panState.pointerId);
  }

  panState.pointerId = null;
  persistState();
}

function applySavedState(savedState) {
  setRangeValue(elements.longEdge, savedState.longEdge);
  elements.longEdgeValue.value = elements.longEdge.value;
  setRangeValue(elements.colorCount, savedState.colorCount);

  if (typeof savedState.grid === "boolean") {
    elements.gridToggle.checked = savedState.grid;
  }

  if (typeof savedState.symbols === "boolean") {
    elements.symbolToggle.checked = savedState.symbols;
  }

  if (Number.isFinite(Number(savedState.zoom))) {
    state.zoom = Math.round(clamp(Number(savedState.zoom), MIN_ZOOM, MAX_ZOOM) * 10) / 10;
  }

  updateControlLabels();
  updateZoomLabel();
}

function loadInitialState() {
  const savedState = readSavedState();
  const savedImage = typeof savedState.imageDataUrl === "string" && savedState.imageDataUrl.startsWith("data:image/")
    ? savedState.imageDataUrl
    : "";

  applySavedState(savedState);

  if (savedImage) {
    loadImageFromUrl(savedImage, savedState.imageName || "Saved image", {
      imageDataUrl: savedImage,
      panX: Number(savedState.panX),
      panY: Number(savedState.panY)
    });
    return;
  }

  loadImageFromUrl(createDemoImage(), "Demo draft loaded", {
    panX: Number(savedState.panX),
    panY: Number(savedState.panY)
  });
}

elements.imageInput.addEventListener("change", (event) => {
  handleFile(event.target.files[0]);
});

elements.dropZone.addEventListener("dragenter", (event) => {
  event.preventDefault();
  elements.dropZone.classList.add("is-dragging");
});

elements.dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
});

elements.dropZone.addEventListener("dragleave", () => {
  elements.dropZone.classList.remove("is-dragging");
});

elements.dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  elements.dropZone.classList.remove("is-dragging");
  handleFile(event.dataTransfer.files[0]);
});

elements.generateButton.addEventListener("click", () => {
  window.clearTimeout(generateTimer);
  generatePattern();
});
elements.printButton.addEventListener("click", printPattern);
elements.zoomOutButton.addEventListener("click", () => setZoom(state.zoom - ZOOM_STEP));
elements.zoomInButton.addEventListener("click", () => setZoom(state.zoom + ZOOM_STEP));
elements.resetViewButton.addEventListener("click", resetView);
elements.zoomRange.addEventListener("input", () => setZoom(Number(elements.zoomRange.value)));
elements.canvasFrame.addEventListener("pointerdown", startPan);
elements.canvasFrame.addEventListener("pointermove", panPreview);
elements.canvasFrame.addEventListener("pointerup", endPan);
elements.canvasFrame.addEventListener("pointercancel", endPan);
elements.canvasFrame.addEventListener("scroll", schedulePersistState);
window.addEventListener("beforeprint", preparePrint);

elements.longEdge.addEventListener("input", () => {
  elements.longEdgeValue.value = elements.longEdge.value;
  scheduleGenerate();
});
elements.longEdgeValue.addEventListener("input", () => {
  if (elements.longEdgeValue.validity.valid && elements.longEdgeValue.value) {
    elements.longEdge.value = elements.longEdgeValue.value;
    scheduleGenerate();
  }
});
elements.longEdgeValue.addEventListener("blur", () => {
  const previousValue = elements.longEdge.value;
  setRangeValue(elements.longEdge, elements.longEdgeValue.valueAsNumber);
  elements.longEdgeValue.value = elements.longEdge.value;

  if (elements.longEdge.value !== previousValue) {
    scheduleGenerate();
  }
});
elements.longEdgeValue.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    elements.longEdgeValue.blur();
  }
});
elements.colorCount.addEventListener("input", scheduleGenerate);

for (const input of [elements.gridToggle, elements.symbolToggle]) {
  input.addEventListener("input", () => {
    updateControlLabels();
    drawPattern();
    persistState();
  });
}

updateControlLabels();
updateZoomLabel();
loadInitialState();
