// ========================================
// CONFIGURACIÓN Y FORMAS DISPONIBLES
// ========================================

const SHAPES = {
  empty: {
    name: 'Vacío',
    rotations: 1,
    draw: () => {}
  },

  square: {
    name: 'Cuadrado',
    rotations: 1,
    draw: (ctx, x, y, s, _rotation, color = '#000000') => {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, s, s);
    }
  },

  circle: {
    name: 'Círculo',
    rotations: 1,
    draw: (ctx, x, y, s, _rotation, color = '#000000') => {
      ctx.beginPath();
      ctx.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
  },

  quarter: {
    name: '1/4 Círculo',
    rotations: 4,
    draw: (ctx, x, y, s, rotation, color = '#000000') => {
      ctx.save();
      ctx.translate(x + s / 2, y + s / 2);
      ctx.rotate((rotation * Math.PI) / 2);
      ctx.translate(-s / 2, -s / 2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, s, 0, Math.PI / 2);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.restore();
    }
  }
};

// ========================================
// HISTORIAL (UNDO / REDO)
// ========================================

const MAX_HISTORY = 50;
const undoStack = [];
const redoStack = [];

// Copia de la grilla, la paleta y el dibujo guardado que se está editando
function snapshot() {
  return {
    grid: state.grid.map(row => row.map(cell => ({ ...cell }))),
    palette: [...state.palette],
    shapes: state.shapes.map(cloneShape),
    drawingId: state.currentDrawingId
  };
}

function pushHistory() {
  if (state.selection) commitSelection(); // la selección flotante no está en la grilla
  undoStack.push(snapshot());
  if (undoStack.length > MAX_HISTORY) undoStack.shift();
  redoStack.length = 0; // un cambio nuevo invalida lo rehecho
}

function undo() {
  if (state.selection) commitSelection();
  if (undoStack.length === 0) return;
  redoStack.push(snapshot());
  restoreSnapshot(undoStack.pop());
}

function redo() {
  if (state.selection) commitSelection();
  if (redoStack.length === 0) return;
  undoStack.push(snapshot());
  restoreSnapshot(redoStack.pop());
}

function restoreSnapshot(snap) {
  state.grid = snap.grid;
  state.palette = snap.palette;
  state.shapes = snap.shapes;
  shapeEditSession = null;
  refreshShapeSelection();
  state.hoverShapeId = null;
  updateShapeControls();
  savePalette();
  renderPalette();
  // Evita que "Guardar cambios" sobrescriba otro dibujo después de deshacer una carga
  state.currentDrawingId = snap.drawingId;
  renderGallery();
  syncGridDimensions();
}

// Ajustar controles y lienzo al tamaño de state.grid (puede haber cambiado)
function syncGridDimensions() {
  state.rows = state.grid.length;
  state.cols = state.grid[0]?.length ?? state.cols;
  colsValue.value = state.cols;
  rowsValue.value = state.rows;
  setupCanvas();
  if (state.selectedCell) {
    const { row, col } = state.selectedCell;
    if (row >= state.rows || col >= state.cols) state.selectedCell = null;
  }
  updateCellControls();
  renderEditor();
}

// ========================================
// ESTADO GLOBAL
// ========================================

const state = {
  grid: [],
  cols: 8,
  rows: 8,
  hoveredCell: null,
  selectedCell: null,
  brushMode: false,
  brushColor: '#000000',
  brushShape: 'square',
  brushRotation: 0,
  recolorMode: false,
  recolorPendingHistory: false,
  palette: [],
  isPainting: false,
  isErasing: false,
  rightErasing: false,
  selectMode: false,
  // Selección flotante (Ctrl/⌘ + A o por área): celdas levantadas de la grilla y su desplazamiento
  selection: null, // { cells: [{ row, col, cell }], box: { minRow, maxRow, minCol, maxCol }, dRow, dCol }
  dragSelection: null, // { startRow, startCol, baseDRow, baseDCol }
  marquee: null, // rectángulo que se está arrastrando en modo seleccionar: { startRow, startCol, endRow, endCol }
  // Modo formas: capa de formas libres encima de la grilla
  shapesMode: false,
  shapes: [], // ver FORMAS LIBRES
  selectedShapeIds: [], // formas seleccionadas (Ctrl/⌘ + A selecciona todas)
  groupFrame: null, // marco de manejadores cuando hay varias seleccionadas
  editNodesId: null, // trazado cuyos puntos se están editando
  activeNode: null,
  penId: null, // trazado que se está dibujando con la pluma
  penHover: null,
  eyedropper: false,
  hoverShapeId: null,
  shapeDrag: null, // { kind: 'create' | 'move' | 'resize' | 'rotate', ... }
  freeShapeType: 'rect',
  shapeStyle: { fill: 'solid', colors: ['#000000', '#e63946'], angle: 90, stroke: '#000000', strokeWidth: 0 }, // estilo de la próxima forma
  activeStop: 0, // color del degradado que pinta la paleta (0 = A, 1 = B)
  snapShapes: true,
  snapStep: 1, // paso del ajuste a grilla, en celdas: 1 o 0.5
  // Galería de dibujos guardados
  drawings: [],
  currentDrawingId: null,
};

// Pincel o recolorear: ambos pintan arrastrando y desactivan la selección
function isPaintMode() {
  return state.brushMode || state.recolorMode;
}

// Ningún modo activo: click selecciona celda, click derecho abre el menú de formas
function isCellEditMode() {
  return !isPaintMode() && !state.selectMode && !state.shapesMode;
}

// Inicializar grilla vacía
function initGrid(cols, rows) {
  const grid = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      row.push({ shape: 'empty', rotation: 0, color: '#000000' });
    }
    grid.push(row);
  }
  return grid;
}

state.grid = initGrid(state.cols, state.rows);

// ========================================
// ELEMENTOS DEL DOM
// ========================================

const editorCanvas = document.getElementById('editorCanvas');
const editorCtx = editorCanvas.getContext('2d');
const contextMenu = document.getElementById('contextMenu');
const contextMenuContent = contextMenu.querySelector('.context-menu-content');

const btnDecCols = document.getElementById('btnDecCols');
const btnIncCols = document.getElementById('btnIncCols');
const btnDecRows = document.getElementById('btnDecRows');
const btnIncRows = document.getElementById('btnIncRows');
const colsValue = document.getElementById('colsValue');
const rowsValue = document.getElementById('rowsValue');

const cellControls = document.getElementById('cellControls');
const noCellSelected = document.getElementById('noCellSelected');
const shapeSelect = document.getElementById('shapeSelect');
const btnRotate = document.getElementById('btnRotate');

const toggleBrush = document.getElementById('toggleBrush');
const brushControls = document.getElementById('brushControls');
const brushColor = document.getElementById('brushColor');
const brushShapePicker = document.getElementById('brushShapePicker');

const toggleRecolor = document.getElementById('toggleRecolor');
const paletteGrid = document.getElementById('paletteGrid');
const paletteCount = document.getElementById('paletteCount');
const paletteImageInput = document.getElementById('paletteImageInput');

const toggleSelect = document.getElementById('toggleSelect');

const toggleShapes = document.getElementById('toggleShapes');
const shapesControls = document.getElementById('shapesControls');
const freeShapePicker = document.getElementById('freeShapePicker');
const fillTypePicker = document.getElementById('fillTypePicker');
const fillPreview = document.getElementById('fillPreview');
const stopInputs = [document.getElementById('stopColor0'), document.getElementById('stopColor1')];
const btnSwapStops = document.getElementById('btnSwapStops');
const angleRow = document.getElementById('angleRow');
const gradientAngle = document.getElementById('gradientAngle');
const gradientAngleValue = document.getElementById('gradientAngleValue');
const toggleSnap = document.getElementById('toggleSnap');
const snapStepPicker = document.getElementById('snapStepPicker');
const shapeSelectedControls = document.getElementById('shapeSelectedControls');
const shapeRotation = document.getElementById('shapeRotation');
const colorsRow = document.getElementById('colorsRow');
const strokeColor = document.getElementById('strokeColor');
const strokeWidth = document.getElementById('strokeWidth');
const btnEyedropper = document.getElementById('btnEyedropper');
const penHint = document.getElementById('penHint');
const shapeSelectionInfo = document.getElementById('shapeSelectionInfo');
const btnShapeToPath = document.getElementById('btnShapeToPath');

const galleryList = document.getElementById('galleryList');
const galleryEmpty = document.getElementById('galleryEmpty');
const btnSaveDrawing = document.getElementById('btnSaveDrawing');
const btnSaveAsNew = document.getElementById('btnSaveAsNew');

// ========================================
// PALETA
// ========================================

const PALETTE_KEY = 'modular-drawing-palette-v1';
const DEFAULT_PALETTE = [
  '#000000', '#ffffff', '#e63946', '#f4a261',
  '#e9c46a', '#2a9d8f', '#457b9d', '#1d3557'
];

function loadPalette() {
  try {
    const saved = JSON.parse(localStorage.getItem(PALETTE_KEY));
    if (Array.isArray(saved)) return saved;
  } catch (e) {}
  return [...DEFAULT_PALETTE];
}

function savePalette() {
  try {
    localStorage.setItem(PALETTE_KEY, JSON.stringify(state.palette));
  } catch (e) {}
}

function setActiveColor(color) {
  state.brushColor = color;
  brushColor.value = color;
  renderPalette();
  renderEditor();
}

function renderPalette() {
  paletteGrid.innerHTML = '';
  state.palette.forEach((color, index) => {
    const swatch = document.createElement('button');
    swatch.className = 'palette-swatch' + (color === state.brushColor ? ' active' : '');
    swatch.style.background = color;
    swatch.title = color;
    swatch.addEventListener('click', () => {
      setActiveColor(color);
      if (state.shapesMode) setStopColor(color);
    });
    swatch.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      pushHistory();
      state.palette.splice(index, 1);
      savePalette();
      renderPalette();
    });
    paletteGrid.appendChild(swatch);
  });

  const addBtn = document.createElement('button');
  addBtn.className = 'palette-swatch palette-add';
  addBtn.textContent = '+';
  addBtn.title = 'Guardar color activo';
  addBtn.addEventListener('click', () => {
    if (!state.palette.includes(state.brushColor)) {
      pushHistory();
      state.palette.push(state.brushColor);
      savePalette();
      renderPalette();
    }
  });
  paletteGrid.appendChild(addBtn);
}

// Extrae una paleta de una imagen con median cut
function paletteFromImage(img, count) {
  const MAX_SIDE = 120; // reducir la imagen acelera el cálculo sin perder colores dominantes
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;

  const pixels = [];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue; // ignorar transparentes
    pixels.push([data[i], data[i + 1], data[i + 2]]);
  }
  if (pixels.length === 0) return [];

  const channelRange = (box, ch) => {
    let min = 255, max = 0;
    for (const p of box) {
      if (p[ch] < min) min = p[ch];
      if (p[ch] > max) max = p[ch];
    }
    return max - min;
  };

  // Dividir siempre la caja con mayor rango ponderado por cantidad de pixeles
  let boxes = [pixels];
  while (boxes.length < count) {
    let best = -1, bestScore = 0, bestCh = 0;
    boxes.forEach((box, i) => {
      if (box.length < 2) return;
      for (let ch = 0; ch < 3; ch++) {
        const score = channelRange(box, ch) * box.length;
        if (score > bestScore) { bestScore = score; best = i; bestCh = ch; }
      }
    });
    if (best === -1) break; // no quedan cajas divisibles
    const box = boxes[best].sort((a, b) => a[bestCh] - b[bestCh]);
    const mid = box.length >> 1;
    boxes.splice(best, 1, box.slice(0, mid), box.slice(mid));
  }

  const average = (group) => {
    const sum = group.reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]);
    return sum.map(v => v / group.length);
  };

  // Refinar con k-means: median cut mezcla colores vecinos, k-means los separa
  let centers = boxes.map(average);
  for (let iter = 0; iter < 8; iter++) {
    const groups = centers.map(() => []);
    for (const p of pixels) {
      let nearest = 0, nearestDist = Infinity;
      centers.forEach((c, i) => {
        const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
        if (d < nearestDist) { nearestDist = d; nearest = i; }
      });
      groups[nearest].push(p);
    }
    centers = groups.map((group, i) => group.length ? average(group) : centers[i]);
  }

  const toHex = (v) => Math.round(v).toString(16).padStart(2, '0');
  const colors = centers.map(([r, g, b]) => (
    { hex: `#${toHex(r)}${toHex(g)}${toHex(b)}`, lum: 0.299 * r + 0.587 * g + 0.114 * b }
  ));

  // Ordenar de oscuro a claro y quitar duplicados
  colors.sort((a, b) => a.lum - b.lum);
  return [...new Set(colors.map(c => c.hex))];
}

function loadPaletteFromFile(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const count = Math.min(24, Math.max(2, parseInt(paletteCount.value, 10) || 8));
    paletteCount.value = count;
    const colors = paletteFromImage(img, count);
    URL.revokeObjectURL(url);
    if (colors.length === 0) return;
    pushHistory();
    state.palette = colors;
    savePalette();
    setActiveColor(colors[0]);
  };
  img.onerror = () => URL.revokeObjectURL(url);
  img.src = url;
}

// ========================================
// GALERÍA DE DIBUJOS
// ========================================

const DRAWINGS_KEY = 'modular-drawing-gallery-v1';

function loadDrawings() {
  try {
    const saved = JSON.parse(localStorage.getItem(DRAWINGS_KEY));
    if (Array.isArray(saved)) return saved;
  } catch (e) {}
  return [];
}

function persistDrawings() {
  try {
    localStorage.setItem(DRAWINGS_KEY, JSON.stringify(state.drawings));
    return true;
  } catch (e) {
    alert('No se pudo guardar: el almacenamiento del navegador está lleno. Borra algunos dibujos e inténtalo de nuevo.');
    state.drawings = loadDrawings(); // volver a lo que sí quedó guardado
    return false;
  }
}

// Solo se guardan las celdas con forma: [fila, columna, forma, rotación, color], y las formas libres
function serializeGrid() {
  const cells = [];
  state.grid.forEach((row, r) => row.forEach((cell, c) => {
    if (cell.shape !== 'empty') cells.push([r, c, cell.shape, cell.rotation, cell.color]);
  }));
  return { cols: state.cols, rows: state.rows, cells, shapes: state.shapes.map(cloneShape) };
}

function gridFromDrawing(drawing) {
  const grid = initGrid(drawing.cols, drawing.rows);
  drawing.cells.forEach(([r, c, shape, rotation, color]) => {
    grid[r][c] = { shape, rotation, color };
  });
  return grid;
}

function saveDrawing(asNew) {
  if (state.selection) commitSelection();
  const data = serializeGrid();
  if (data.cells.length === 0 && data.shapes.length === 0) {
    alert('El lienzo está vacío.');
    return;
  }

  const existing = !asNew && state.drawings.find(d => d.id === state.currentDrawingId);
  if (existing) {
    Object.assign(existing, data, { updatedAt: Date.now() });
  } else {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const drawing = { id, ...data, updatedAt: Date.now() };
    state.drawings.unshift(drawing);
    state.currentDrawingId = drawing.id;
  }
  if (!persistDrawings() && !existing) state.currentDrawingId = null;
  renderGallery();
}

function openDrawing(id) {
  const drawing = state.drawings.find(d => d.id === id);
  if (!drawing || id === state.currentDrawingId) return;
  pushHistory(); // Ctrl+Z vuelve a lo que había antes de abrirlo
  state.grid = gridFromDrawing(drawing);
  state.shapes = (drawing.shapes || []).map(cloneShape);
  resetShapeSelection();
  state.currentDrawingId = id;
  state.selectedCell = null;
  syncGridDimensions();
  renderGallery();
}

function newDrawing() {
  pushHistory();
  state.grid = initGrid(state.cols, state.rows);
  state.shapes = [];
  resetShapeSelection();
  state.currentDrawingId = null;
  state.selectedCell = null;
  updateCellControls();
  renderEditor();
  renderGallery();
}

function deleteDrawing(id) {
  if (!confirm('¿Borrar este dibujo guardado?')) return;
  state.drawings = state.drawings.filter(d => d.id !== id);
  if (state.currentDrawingId === id) state.currentDrawingId = null;
  persistDrawings();
  renderGallery();
}

function drawThumbnail(canvas, drawing) {
  const dpr = window.devicePixelRatio || 1;
  const width = 160;
  const cellSize = width / drawing.cols;
  const height = cellSize * drawing.rows;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  canvas.style.aspectRatio = `${drawing.cols} / ${drawing.rows}`;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  drawing.cells.forEach(([r, c, shape, rotation, color]) => {
    SHAPES[shape]?.draw(ctx, c * cellSize, r * cellSize, cellSize, rotation, color);
  });
  (drawing.shapes || []).forEach(s => drawFreeShape(ctx, s, cellSize));
}

function renderGallery() {
  const current = state.drawings.find(d => d.id === state.currentDrawingId);
  btnSaveDrawing.textContent = current ? 'Guardar cambios' : 'Guardar dibujo';
  btnSaveAsNew.style.display = current ? 'block' : 'none';
  galleryEmpty.style.display = state.drawings.length ? 'none' : 'block';

  galleryList.innerHTML = '';
  state.drawings.forEach(drawing => {
    const item = document.createElement('div');
    item.className = 'gallery-item' + (drawing.id === state.currentDrawingId ? ' active' : '');
    item.title = 'Abrir para editar';
    item.addEventListener('click', () => openDrawing(drawing.id));

    const thumb = document.createElement('canvas');
    drawThumbnail(thumb, drawing);
    item.appendChild(thumb);

    const caption = document.createElement('div');
    caption.className = 'gallery-caption';
    caption.textContent = `${drawing.cols}×${drawing.rows}`;
    item.appendChild(caption);

    const del = document.createElement('button');
    del.className = 'gallery-delete';
    del.textContent = '×';
    del.title = 'Borrar dibujo';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteDrawing(drawing.id);
    });
    item.appendChild(del);

    galleryList.appendChild(item);
  });
}

// ========================================
// INICIALIZACIÓN
// ========================================

function init() {
  setupCanvas();
  populateShapeSelect();
  populateBrushShapeSelect();
  setupShapeControls();
  state.palette = loadPalette();
  renderPalette();
  state.drawings = loadDrawings();
  renderGallery();
  renderEditor();
  setupEventListeners();
}

function setupCanvas() {
  const dpr = window.devicePixelRatio || 1;
  const base = 800;
  const ratio = state.cols / state.rows;
  const physW = ratio >= 1 ? base : Math.round(base * ratio);
  const physH = ratio >= 1 ? Math.round(base / ratio) : base;
  editorCanvas.width = physW * dpr;
  editorCanvas.height = physH * dpr;
  editorCtx.scale(dpr, dpr);
  const container = editorCanvas.parentElement;
  // Espacio disponible del editor (sin padding) para que el lienzo siempre quepa centrado
  const editor = container.parentElement;
  const style = getComputedStyle(editor);
  const maxW = editor.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const maxH = editor.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  container.style.maxWidth = Math.floor(Math.min(800, maxW, maxH * ratio)) + 'px';
  container.style.aspectRatio = `${state.cols} / ${state.rows}`;
}

function populateShapeSelect() {
  shapeSelect.innerHTML = '';
  Object.entries(SHAPES).forEach(([shapeId, shape]) => {
    const option = document.createElement('option');
    option.value = shapeId;
    option.textContent = shape.name;
    shapeSelect.appendChild(option);
  });
}

const SHAPE_ICONS = {
  square:  `<svg viewBox="0 0 20 20" fill="currentColor"><rect x="2" y="2" width="16" height="16"/></svg>`,
  circle:  `<svg viewBox="0 0 20 20" fill="currentColor"><circle cx="10" cy="10" r="8"/></svg>`,
  quarter: `<svg viewBox="0 0 20 20" fill="currentColor"><path d="M2,2 L18,2 A16,16,0,0,1 2,18 Z"/></svg>`,
};

function populateBrushShapeSelect() {
  if (!brushShapePicker) return;
  brushShapePicker.innerHTML = '';
  Object.entries(SHAPES).forEach(([shapeId, shape]) => {
    if (shapeId === 'empty') return;
    const btn = document.createElement('button');
    btn.className = 'shape-btn' + (shapeId === state.brushShape ? ' active' : '');
    btn.dataset.shape = shapeId;
    btn.title = shape.name;
    btn.innerHTML = SHAPE_ICONS[shapeId] ?? shape.name;
    btn.addEventListener('click', () => {
      state.brushShape = shapeId;
      state.brushRotation = 0;
      brushShapePicker.querySelectorAll('.shape-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderEditor();
    });
    brushShapePicker.appendChild(btn);
  });
}

// ========================================
// RENDERIZADO
// ========================================

// cleanRender: sin contornos ni manejadores (para exportar PNG)
let cleanRender = false;

// opts.clean: sin contornos ni manejadores; opts.noGrid: sin líneas de grilla;
// opts.exclude: ids de formas libres que no se dibujan (el cuentagotas lee el dibujo sin ellas)
function renderEditor(opts = {}) {
  const clean = cleanRender || !!opts.clean;
  const canvas = editorCanvas;
  const ctx = editorCtx;
  const w = canvas.width / (window.devicePixelRatio || 1);
  const h = canvas.height / (window.devicePixelRatio || 1);
  
  ctx.clearRect(0, 0, w, h);
  
  const cellSize = w / state.cols;

  // Grilla
  ctx.strokeStyle = '#d0d0d0';
  ctx.lineWidth = 1;
  for (let i = 0; i <= state.cols && !opts.noGrid; i++) {
    ctx.beginPath();
    ctx.moveTo(i * cellSize, 0);
    ctx.lineTo(i * cellSize, h);
    ctx.stroke();
  }
  for (let i = 0; i <= state.rows && !opts.noGrid; i++) {
    ctx.beginPath();
    ctx.moveTo(0, i * cellSize);
    ctx.lineTo(w, i * cellSize);
    ctx.stroke();
  }

  // Guías de media celda (modo formas con ajuste a ½ celda), si las celdas no son muy chicas
  if (state.shapesMode && state.snapShapes && state.snapStep < 1 && !clean && !opts.noGrid
      && 1 / cellsPerPx() >= 16) { // px de pantalla por celda
    ctx.save();
    ctx.strokeStyle = '#e4e4e4';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    for (let i = 0; i < state.cols; i++) {
      ctx.moveTo((i + 0.5) * cellSize, 0);
      ctx.lineTo((i + 0.5) * cellSize, h);
    }
    for (let i = 0; i < state.rows; i++) {
      ctx.moveTo(0, (i + 0.5) * cellSize);
      ctx.lineTo(w, (i + 0.5) * cellSize);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Formas
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';

  state.grid.forEach((row, rowIndex) => {
    row.forEach((cell, colIndex) => {
      const shape = SHAPES[cell.shape];
      if (shape && cell.shape !== 'empty') {
        const x = colIndex * cellSize;
        const y = rowIndex * cellSize;
        shape.draw(ctx, x, y, cellSize, cell.rotation, cell.color);
      }
    });
  });

  // Formas libres (capa encima de la grilla)
  state.shapes.forEach(s => {
    if (!opts.exclude?.has(s.id)) drawFreeShape(ctx, s, cellSize);
  });

  // Celda seleccionada
  if (state.selectedCell && isCellEditMode()) {
    const { row, col } = state.selectedCell;
    const x = col * cellSize;
    const y = row * cellSize;
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 2, y + 2, cellSize - 4, cellSize - 4);
  }

  // Hover (solo si no está en modo pincel ni recolorear)
  if (state.hoveredCell && !state.selectedCell && isCellEditMode() && !state.selection) {
    const { row, col } = state.hoveredCell;
    const x = col * cellSize;
    const y = row * cellSize;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.05)';
    ctx.fillRect(x + 4, y + 4, cellSize - 8, cellSize - 8);
  }

  // Preview del pincel
  if (state.hoveredCell && state.brushMode && !state.isPainting && !state.selection) {
    const { row, col } = state.hoveredCell;
    const x = col * cellSize;
    const y = row * cellSize;

    ctx.save();
    ctx.globalAlpha = 0.4;
    const shape = SHAPES[state.brushShape];
    if (shape) {
      shape.draw(ctx, x, y, cellSize, state.brushRotation, state.brushColor);
    }
    ctx.restore();
  }

  // Preview de recolorear: la forma de la celda con el color activo
  if (state.hoveredCell && state.recolorMode && !state.isPainting && !state.selection) {
    const { row, col } = state.hoveredCell;
    const cell = state.grid[row][col];
    const shape = SHAPES[cell.shape];
    if (shape && cell.shape !== 'empty') {
      ctx.save();
      ctx.globalAlpha = 0.6;
      shape.draw(ctx, col * cellSize, row * cellSize, cellSize, cell.rotation, state.brushColor);
      ctx.restore();
    }
  }

  // Selección flotante: formas desplazadas + contorno punteado
  if (state.selection) {
    const { cells, dRow, dCol } = state.selection;
    cells.forEach(({ row, col, cell }) => {
      SHAPES[cell.shape]?.draw(ctx, (col + dCol) * cellSize, (row + dRow) * cellSize, cellSize, cell.rotation, cell.color);
    });

    drawSelectionBox(ctx, selectionBounds(), cellSize);
  }

  // Área que se está seleccionando
  if (state.marquee) {
    drawSelectionBox(ctx, marqueeBox(state.marquee), cellSize);
  }

  if ((state.shapesMode || state.hoverShapeId) && !clean) drawShapeOverlay(ctx, cellSize);
}

// Contorno punteado blanco/negro para que se vea sobre cualquier color
function drawSelectionBox(ctx, b, cellSize) {
  const x = b.minCol * cellSize;
  const y = b.minRow * cellSize;
  const bw = (b.maxCol - b.minCol + 1) * cellSize;
  const bh = (b.maxRow - b.minRow + 1) * cellSize;
  ctx.save();
  ctx.fillStyle = 'rgba(0, 120, 255, 0.06)';
  ctx.fillRect(x, y, bw, bh);
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = '#ffffff';
  ctx.strokeRect(x + 1, y + 1, bw - 2, bh - 2);
  ctx.lineDashOffset = 5;
  ctx.strokeStyle = '#000000';
  ctx.strokeRect(x + 1, y + 1, bw - 2, bh - 2);
  ctx.restore();
}

// ========================================
// PINCEL
// ========================================

function eraseCell(row, col) {
  state.grid[row][col] = { shape: 'empty', rotation: 0, color: '#000000' };
  renderEditor();
}

function paintCell(row, col) {
  if (state.isErasing) {
    eraseCell(row, col);
    return;
  }
  state.grid[row][col] = {
    shape: state.brushShape,
    rotation: state.brushRotation,
    color: state.brushColor
  };
  renderEditor();
}

function recolorCell(row, col) {
  const cell = state.grid[row][col];
  if (cell.shape === 'empty' || cell.color === state.brushColor) return;
  // Guardar historial solo al primer cambio real del trazo
  if (state.recolorPendingHistory) {
    pushHistory();
    state.recolorPendingHistory = false;
  }
  cell.color = state.brushColor;
  renderEditor();
}

// ========================================
// SELECCIÓN (Ctrl/⌘ + A o por área)
// ========================================

// Levanta las celdas con forma dentro de box a una capa flotante que se puede mover.
// Devuelve false si el área no tiene nada que levantar.
function liftArea(box) {
  if (state.selection) commitSelection();
  const cells = [];
  for (let r = box.minRow; r <= box.maxRow; r++) {
    for (let c = box.minCol; c <= box.maxCol; c++) {
      const cell = state.grid[r][c];
      if (cell.shape !== 'empty') cells.push({ row: r, col: c, cell });
    }
  }
  if (cells.length === 0) return false;

  pushHistory(); // Ctrl+Z deshace el movimiento completo
  cells.forEach(({ row, col }) => {
    state.grid[row][col] = { shape: 'empty', rotation: 0, color: '#000000' };
  });
  state.selection = { cells, box, dRow: 0, dCol: 0 };
  state.selectedCell = null;
  updateCellControls();
  renderEditor();
  return true;
}

// Ctrl/⌘ + A: el contorno se ajusta a lo dibujado
function selectAll() {
  if (state.selection) commitSelection();
  const box = { minRow: Infinity, maxRow: -1, minCol: Infinity, maxCol: -1 };
  state.grid.forEach((row, r) => row.forEach((cell, c) => {
    if (cell.shape === 'empty') return;
    box.minRow = Math.min(box.minRow, r);
    box.maxRow = Math.max(box.maxRow, r);
    box.minCol = Math.min(box.minCol, c);
    box.maxCol = Math.max(box.maxCol, c);
  }));
  if (box.maxRow === -1) return;
  liftArea(box);
}

// Rectángulo del marquee normalizado y limitado al lienzo
function marqueeBox(m) {
  return {
    minRow: Math.max(0, Math.min(m.startRow, m.endRow)),
    maxRow: Math.min(state.rows - 1, Math.max(m.startRow, m.endRow)),
    minCol: Math.max(0, Math.min(m.startCol, m.endCol)),
    maxCol: Math.min(state.cols - 1, Math.max(m.startCol, m.endCol))
  };
}

function selectionBounds() {
  const { box, dRow, dCol } = state.selection;
  return {
    minRow: box.minRow + dRow, maxRow: box.maxRow + dRow,
    minCol: box.minCol + dCol, maxCol: box.maxCol + dCol
  };
}

function isInsideSelection(row, col) {
  if (!state.selection) return false;
  const b = selectionBounds();
  return row >= b.minRow && row <= b.maxRow && col >= b.minCol && col <= b.maxCol;
}

function moveSelection(dRow, dCol) {
  state.selection.dRow += dRow;
  state.selection.dCol += dCol;
  renderEditor();
}

// Deja caer la selección en la grilla; lo que queda fuera del lienzo se pierde
function commitSelection() {
  const { cells, dRow, dCol } = state.selection;
  cells.forEach(({ row, col, cell }) => {
    const r = row + dRow;
    const c = col + dCol;
    if (r >= 0 && r < state.rows && c >= 0 && c < state.cols) {
      state.grid[r][c] = cell;
    }
  });
  state.selection = null;
  state.dragSelection = null;
  editorCanvas.style.cursor = '';
  renderEditor();
}

function deleteSelection() {
  state.selection = null;
  state.dragSelection = null;
  editorCanvas.style.cursor = '';
  renderEditor();
}

// ========================================
// FORMAS LIBRES (modo formas)
// ========================================
// Capa encima de la grilla. Posición y tamaño en unidades de celda, así acompañan a la grilla:
// { id, type, x, y (centro), w, h, rot (radianes),
//   fill: 'none' | 'solid' | 'linear' | 'radial', colors: [A, B], angle (grados),
//   stroke (color del trazo), strokeWidth (celdas; 0 = sin trazo),
//   nodes, closed (solo los trazados de pluma, type 'path') }
// Nodos de un trazado: { x, y, ix, iy, ox, oy, smooth } en celdas, relativos al centro de la forma y sin
// rotar. (ix, iy) y (ox, oy) son los manejadores de entrada y salida; si coinciden con el punto, es una esquina.

// Path SVG de un trazado de pluma; k convierte celdas a las unidades de dibujo
function pathD(s, k) {
  const n = s.nodes;
  if (!n || !n.length) return '';
  const f = v => +(v * k).toFixed(3);
  const seg = (a, b) => ` C${f(a.ox)},${f(a.oy)} ${f(b.ix)},${f(b.iy)} ${f(b.x)},${f(b.y)}`;
  let d = `M${f(n[0].x)},${f(n[0].y)}`;
  for (let i = 1; i < n.length; i++) d += seg(n[i - 1], n[i]);
  if (s.closed && n.length > 1) d += seg(n[n.length - 1], n[0]) + ' Z';
  return d;
}

// Cada forma es un path SVG centrado en 0,0: sirve para el canvas (Path2D) y para exportar SVG
const FREE_SHAPES = {
  rect: {
    name: 'Rectángulo',
    icon: `<svg viewBox="0 0 20 20" fill="currentColor"><rect x="2" y="4" width="16" height="12"/></svg>`,
    d: (w, h) => { const a = w / 2, b = h / 2; return `M${-a},${-b} H${a} V${b} H${-a} Z`; }
  },
  ellipse: {
    name: 'Elipse',
    icon: `<svg viewBox="0 0 20 20" fill="currentColor"><circle cx="10" cy="10" r="8"/></svg>`,
    d: (w, h) => { const a = w / 2, b = h / 2; return `M${-a},0 A${a},${b} 0 1 1 ${a},0 A${a},${b} 0 1 1 ${-a},0 Z`; }
  },
  triangle: {
    name: 'Triángulo',
    icon: `<svg viewBox="0 0 20 20" fill="currentColor"><path d="M10,2 L18,18 L2,18 Z"/></svg>`,
    d: (w, h) => { const a = w / 2, b = h / 2; return `M0,${-b} L${a},${b} L${-a},${b} Z`; }
  },
  quarter: {
    name: '1/4 Círculo',
    icon: `<svg viewBox="0 0 20 20" fill="currentColor"><path d="M2,2 L18,2 A16,16,0,0,1 2,18 Z"/></svg>`,
    d: (w, h) => { const a = w / 2, b = h / 2; return `M${-a},${-b} L${a},${-b} A${w},${h} 0 0 1 ${-a},${b} Z`; }
  },
  half: {
    name: 'Semicírculo',
    icon: `<svg viewBox="0 0 20 20" fill="currentColor"><path d="M2,15 A8,8,0,0,1 18,15 Z"/></svg>`,
    d: (w, h) => { const a = w / 2, b = h / 2; return `M${-a},${b} A${a},${h} 0 0 1 ${a},${b} Z`; }
  },
  // Trazado de pluma: no aparece en el selector (se crea con la herramienta pluma)
  path: {
    name: 'Trazado',
    hidden: true,
    d: (w, h, s) => pathD(s, w / s.w)
  }
};

const PEN_TOOL = {
  name: 'Pluma (trazados con curvas)',
  icon: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M3 17 C6 6, 14 14, 17 3"/><rect x="1.5" y="15.5" width="3" height="3" fill="currentColor" stroke="none"/><rect x="15.5" y="1.5" width="3" height="3" fill="currentColor" stroke="none"/></svg>`
};

const ACCENT = '#0078ff';
const HANDLE_SIZE = 8;   // px de pantalla
const ROTATE_DIST = 22;  // distancia del manejador de rotación al borde, px de pantalla
const MIN_SHAPE = 0.05;  // tamaño mínimo en celdas
const DEFAULT_PEN_STROKE = 0.1; // grosor de un trazado nuevo si el estilo no tiene trazo, en celdas
const HANDLES = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] };
const CORNERS = ['nw', 'ne', 'se', 'sw'];
const ROTATE_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round">' +
  '<path d="M6 13a6.5 6.5 0 1 1 2 4.6" stroke="#fff" stroke-width="4"/>' +
  '<path d="M6 13a6.5 6.5 0 1 1 2 4.6" stroke="#000" stroke-width="1.6"/>' +
  '<path d="M2.5 10.5 L6 14.5 L9.5 10.5 Z" fill="#000" stroke="#fff" stroke-width="1"/></svg>'
)}") 12 12, crosshair`;
const EYEDROPPER_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" stroke-linejoin="round">' +
  '<path d="M3 21 L4.5 16.5 L13 8 L16 11 L7.5 19.5 Z" fill="#fff" stroke="#000" stroke-width="1.5"/>' +
  '<path d="M12 7 L15.5 3.5 A2.1 2.1 0 0 1 20.5 8.5 L17 12 Z" fill="#000" stroke="#fff" stroke-width="1"/></svg>'
)}") 3 21, crosshair`;

const hitCtx = document.createElement('canvas').getContext('2d');
let shapeEditSession = null; // agrupa en un solo Ctrl+Z los cambios seguidos de un mismo control

function cloneShape(s) {
  const copy = { ...s, colors: [...s.colors] };
  if (s.nodes) copy.nodes = s.nodes.map(n => ({ ...n }));
  return copy;
}

function newShapeId() {
  return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function styleOf(s) {
  return {
    fill: s.fill || 'solid', colors: [...s.colors], angle: s.angle ?? 90,
    stroke: s.stroke || '#000000', strokeWidth: s.strokeWidth || 0
  };
}

function makeShape(type, x, y, w, h) {
  return { id: newShapeId(), type, x, y, w, h, rot: 0, ...styleOf(state.shapeStyle) };
}

function isGradient(fill) {
  return fill === 'linear' || fill === 'radial';
}

// Degradado en el espacio local de la forma: rota y escala con ella
function gradientGeometry(s, w, h) {
  if (s.fill === 'linear') {
    const a = (s.angle * Math.PI) / 180;
    const dx = Math.cos(a), dy = Math.sin(a);
    const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2; // cubre la caja completa, como en CSS
    return { x1: -dx * half, y1: -dy * half, x2: dx * half, y2: dy * half };
  }
  return { r: Math.max(w, h) / 2 };
}

function shapePath2D(s, w, h) {
  return new Path2D(FREE_SHAPES[s.type].d(w, h, s));
}

function drawFreeShape(ctx, s, cellSize) {
  const def = FREE_SHAPES[s.type];
  if (!def) return;
  const w = s.w * cellSize, h = s.h * cellSize;
  const path = shapePath2D(s, w, h);
  ctx.save();
  ctx.translate(s.x * cellSize, s.y * cellSize);
  ctx.rotate(s.rot);
  const fill = s.fill || 'solid';
  if (fill !== 'none') {
    if (fill === 'solid') {
      ctx.fillStyle = s.colors[0];
    } else {
      const g = gradientGeometry(s, w, h);
      const grad = fill === 'linear'
        ? ctx.createLinearGradient(g.x1, g.y1, g.x2, g.y2)
        : ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(g.r, 0.001));
      grad.addColorStop(0, s.colors[0]);
      grad.addColorStop(1, s.colors[1]);
      ctx.fillStyle = grad;
    }
    ctx.fill(path);
  }
  if (s.strokeWidth > 0) {
    ctx.lineWidth = s.strokeWidth * cellSize;
    ctx.strokeStyle = s.stroke;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke(path);
  }
  ctx.restore();
}

// Estilo CSS equivalente (vista previa del panel)
function fillCSS(st) {
  if (st.fill === 'none') return 'repeating-linear-gradient(45deg, #fff 0 4px, #eee 4px 8px)';
  if (st.fill === 'solid') return st.colors[0];
  if (st.fill === 'linear') return `linear-gradient(${st.angle + 90}deg, ${st.colors[0]}, ${st.colors[1]})`;
  return `radial-gradient(circle, ${st.colors[0]}, ${st.colors[1]})`;
}

// --- Geometría ---

// Punto del mouse en unidades de celda (puede caer fuera del lienzo)
function pointFromEvent(e) {
  const rect = editorCanvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) / (rect.width / state.cols),
    y: (e.clientY - rect.top) / (rect.height / state.rows)
  };
}

// Celdas por px de pantalla: los manejadores miden lo mismo con cualquier zoom o grilla
function cellsPerPx() {
  return state.cols / editorCanvas.getBoundingClientRect().width;
}

function toLocal(s, p) {
  const dx = p.x - s.x, dy = p.y - s.y;
  const c = Math.cos(-s.rot), sn = Math.sin(-s.rot);
  return { x: dx * c - dy * sn, y: dx * sn + dy * c };
}

function toWorld(s, l) {
  const c = Math.cos(s.rot), sn = Math.sin(s.rot);
  return { x: s.x + l.x * c - l.y * sn, y: s.y + l.x * sn + l.y * c };
}

function isRightAngle(rot) {
  return Math.abs(Math.sin(2 * rot)) < 1e-6;
}

// Mitad del ancho/alto de la caja alineada a la grilla que contiene la forma rotada
function aabbHalf(s) {
  const c = Math.abs(Math.cos(s.rot)), sn = Math.abs(Math.sin(s.rot));
  return { hx: (s.w * c + s.h * sn) / 2, hy: (s.w * sn + s.h * c) / 2 };
}

function normalizeAngle(rot) {
  return Math.atan2(Math.sin(rot), Math.cos(rot));
}

function snapActive(e) {
  return state.snapShapes !== !!e.altKey;
}

// Redondear y truncar al paso de ajuste (celda completa o media celda)
function snapRound(v) {
  return Math.round(v / state.snapStep) * state.snapStep;
}

function snapFloor(v) {
  return Math.floor(v / state.snapStep) * state.snapStep;
}

function snapPoint(p, e) {
  return snapActive(e) ? { x: snapRound(p.x), y: snapRound(p.y) } : p;
}

// Las esquinas siempre; los lados solo si caben sin taparse
function visibleHandles(s, pc) {
  const minSide = (HANDLE_SIZE * 3) * pc;
  return Object.keys(HANDLES).filter(id => {
    if (CORNERS.includes(id)) return true;
    return id === 'n' || id === 's' ? s.w >= minSide : s.h >= minSide;
  });
}

// Relleno o trazo bajo el punto (las formas sin relleno se toman por su contorno)
function pointInShape(s, p) {
  const l = toLocal(s, p);
  const path = shapePath2D(s, s.w, s.h);
  if (s.fill !== 'none' && hitCtx.isPointInPath(path, l.x, l.y)) return true;
  if (!(s.strokeWidth > 0) && s.fill !== 'none') return false;
  hitCtx.lineWidth = (s.strokeWidth || 0) + 8 * cellsPerPx();
  hitCtx.lineJoin = 'round';
  hitCtx.lineCap = 'round';
  return hitCtx.isPointInStroke(path, l.x, l.y);
}

function pointInBox(s, p) {
  const l = toLocal(s, p);
  return Math.abs(l.x) <= s.w / 2 && Math.abs(l.y) <= s.h / 2;
}

function shapeAt(p) {
  for (let i = state.shapes.length - 1; i >= 0; i--) {
    if (pointInShape(state.shapes[i], p)) return state.shapes[i];
  }
  return null;
}

// --- Curvas (trazados de pluma) ---

function lerp(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

// Punto de la curva entre los nodos a y b
function bezierPoint(a, b, t) {
  const p0 = { x: a.x, y: a.y }, p1 = { x: a.ox, y: a.oy }, p2 = { x: b.ix, y: b.iy }, p3 = { x: b.x, y: b.y };
  const q0 = lerp(p0, p1, t), q1 = lerp(p1, p2, t), q2 = lerp(p2, p3, t);
  return lerp(lerp(q0, q1, t), lerp(q1, q2, t), t);
}

// Segmentos como pares de índices [desde, hasta]
function pathSegments(s) {
  const segs = [];
  for (let i = 1; i < s.nodes.length; i++) segs.push([i - 1, i]);
  if (s.closed && s.nodes.length > 1) segs.push([s.nodes.length - 1, 0]);
  return segs;
}

function moveNode(n, dx, dy) {
  n.x += dx; n.ix += dx; n.ox += dx;
  n.y += dy; n.iy += dy; n.oy += dy;
}

// Ajusta x, y, w, h a la caja real de la curva, dejando los nodos centrados (sin mover el dibujo)
function fitPathBox(s) {
  if (!s.nodes.length) return;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (p) => {
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
  };
  s.nodes.forEach(add);
  pathSegments(s).forEach(([i, j]) => {
    for (let k = 1; k < 24; k++) add(bezierPoint(s.nodes[i], s.nodes[j], k / 24));
  });
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  s.nodes.forEach(n => moveNode(n, -cx, -cy));
  const c = toWorld(s, { x: cx, y: cy });
  s.x = c.x;
  s.y = c.y;
  s.w = Math.max(MIN_SHAPE, x1 - x0);
  s.h = Math.max(MIN_SHAPE, y1 - y0);
}

// Escala los nodos de s según cuánto cambió su tamaño respecto de o (la forma original)
function scaleNodes(s, o) {
  if (!o.nodes) return;
  const fx = s.w / o.w, fy = s.h / o.h;
  s.nodes = o.nodes.map(n => ({
    ...n, x: n.x * fx, ix: n.ix * fx, ox: n.ox * fx, y: n.y * fy, iy: n.iy * fy, oy: n.oy * fy
  }));
}

// --- Convertir formas geométricas en trazados ---

const KAPPA = 0.5522847498; // largo de los manejadores de una curva que aproxima un cuarto de elipse

function pathNode(x, y, ix = x, iy = y, ox = x, oy = y, smooth = false) {
  return { x, y, ix, iy, ox, oy, smooth };
}

// Nodos equivalentes a cada forma (en celdas, centrados en 0,0, igual que su path SVG)
function shapeToNodes(s) {
  const a = s.w / 2, b = s.h / 2;
  switch (s.type) {
    case 'rect':
      return [pathNode(-a, -b), pathNode(a, -b), pathNode(a, b), pathNode(-a, b)];
    case 'triangle':
      return [pathNode(0, -b), pathNode(a, b), pathNode(-a, b)];
    case 'ellipse': {
      const ka = a * KAPPA, kb = b * KAPPA;
      return [
        pathNode(0, -b, -ka, -b, ka, -b, true),
        pathNode(a, 0, a, -kb, a, kb, true),
        pathNode(0, b, ka, b, -ka, b, true),
        pathNode(-a, 0, -a, kb, -a, -kb, true)
      ];
    }
    case 'quarter': // arco con centro en la esquina superior izquierda y radios w, h
      return [
        pathNode(-a, -b),
        pathNode(a, -b, a, -b, a, -b + s.h * KAPPA, -b),
        pathNode(-a, b, -a + s.w * KAPPA, b, -a, b)
      ];
    case 'half': { // media elipse con centro abajo al medio, radios a y h
      const kh = s.h * KAPPA;
      return [
        pathNode(-a, b, -a, b, -a, b - kh),
        pathNode(0, -b, -a * KAPPA, -b, a * KAPPA, -b, true),
        pathNode(a, b, a, b - kh, a, b)
      ];
    }
    default:
      return null;
  }
}

// Convierte la forma en un trazado de pluma sin cambiar cómo se ve (conserva estilo, rotación y capa)
function convertShapeToPath(s) {
  const nodes = shapeToNodes(s);
  if (!nodes) return false;
  s.type = 'path';
  s.nodes = nodes;
  s.closed = true;
  fitPathBox(s);
  return true;
}

function convertSelectedToPaths() {
  const targets = selectedShapes().filter(s => s.type !== 'path');
  if (!targets.length) return;
  pushHistory();
  shapeEditSession = null;
  targets.forEach(convertShapeToPath);
  const sel = selectedShapes();
  if (sel.length === 1) enterNodeEdit(sel[0]);
  else {
    refreshShapeSelection();
    updateShapeControls();
    renderEditor();
  }
}

// --- Selección (una o varias formas) ---
// Con una forma, el marco de los manejadores es la forma misma; con varias es state.groupFrame,
// una caja { x, y, w, h, rot } que se transforma junto con ellas.

function selectedShapes() {
  const ids = state.selectedShapeIds;
  return state.shapes.filter(s => ids.includes(s.id)); // en orden de capas
}

function isShapeSelected(s) {
  return state.selectedShapeIds.includes(s.id);
}

// La última forma agregada a la selección: su estilo es el que muestra el panel
function primaryShape() {
  const ids = state.selectedShapeIds;
  return state.shapes.find(s => s.id === ids[ids.length - 1]) || null;
}

function selectionFrame() {
  const sel = selectedShapes();
  if (sel.length === 0) return null;
  return sel.length === 1 ? sel[0] : state.groupFrame;
}

function copyFrame(f) {
  return { x: f.x, y: f.y, w: f.w, h: f.h, rot: f.rot };
}

// Caja alineada a la grilla que envuelve a las formas
function boundsFrame(shapes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  shapes.forEach(s => {
    const { hx, hy } = aabbHalf(s);
    x0 = Math.min(x0, s.x - hx); x1 = Math.max(x1, s.x + hx);
    y0 = Math.min(y0, s.y - hy); y1 = Math.max(y1, s.y + hy);
  });
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: Math.max(MIN_SHAPE, x1 - x0), h: Math.max(MIN_SHAPE, y1 - y0), rot: 0 };
}

// Quita de la selección lo que ya no existe y recalcula el marco del grupo
function refreshShapeSelection() {
  state.selectedShapeIds = state.selectedShapeIds.filter(id => state.shapes.some(s => s.id === id));
  const sel = selectedShapes();
  state.groupFrame = sel.length > 1 ? boundsFrame(sel) : null;
  // (también se sale si la forma ya no es un trazado, p. ej. al deshacer una conversión)
  if (state.editNodesId && !(sel.length === 1 && sel[0].id === state.editNodesId && sel[0].type === 'path')) {
    state.editNodesId = null;
    state.activeNode = null;
  }
  if (state.penId && !penShape()) state.penId = null;
}

function setShapeSelection(ids) {
  state.selectedShapeIds = [...ids];
  refreshShapeSelection();
  const p = primaryShape();
  if (p) {
    // La próxima forma hereda el estilo (y el tipo, salvo con la pluma) de la seleccionada
    if (state.freeShapeType !== 'pen' && p.type !== 'path') state.freeShapeType = p.type;
    state.shapeStyle = styleOf(p);
    if (!isGradient(p.fill)) state.activeStop = 0;
  }
  updateShapeControls();
  renderEditor();
}

function selectShape(id) {
  setShapeSelection(id ? [id] : []);
}

function selectAllShapes() {
  finishPen();
  setShapeSelection(state.shapes.map(s => s.id));
}

// Sale de la pluma, de la edición de nodos y del cuentagotas, y suelta la selección
// (al cambiar de modo, abrir un dibujo o limpiar)
function resetShapeSelection() {
  const pen = penShape();
  if (pen && pen.nodes.length < 2) state.shapes = state.shapes.filter(s => s !== pen);
  state.penId = null;
  state.penHover = null;
  state.selectedShapeIds = [];
  state.groupFrame = null;
  state.editNodesId = null;
  state.activeNode = null;
  state.hoverShapeId = null;
  state.shapeDrag = null;
  setEyedropper(false, false);
  updateShapeControls();
}

// Aplica fn a las formas seleccionadas guardando historial una vez por "sesión" de edición
function editSelected(key, fn) {
  const sel = selectedShapes();
  if (!sel.length) return false;
  if (shapeEditSession !== key) {
    pushHistory();
    shapeEditSession = key;
  }
  sel.forEach(fn);
  return true;
}

// Cambios de estilo: a las formas seleccionadas y al estilo de las próximas
function editShapeStyle(key, fn) {
  editSelected(key, fn);
  fn(state.shapeStyle);
  updateShapeControls();
  renderEditor();
}

// Color de la paleta: al color marcado (A/B); sin relleno, al trazo
function setStopColor(color) {
  shapeEditSession = null;
  editShapeStyle('stop-color', st => {
    if (st.fill === 'none') st.stroke = color;
    else st.colors[state.activeStop] = color;
  });
}

function deleteShapes(list) {
  if (!list.length) return;
  pushHistory();
  shapeEditSession = null;
  state.shapes = state.shapes.filter(s => !list.includes(s));
  state.hoverShapeId = null;
  refreshShapeSelection();
  updateShapeControls();
  renderEditor();
}

function deleteSelectedShapes() {
  deleteShapes(selectedShapes());
}

function duplicateSelectedShapes() {
  const sel = selectedShapes();
  if (!sel.length) return;
  pushHistory();
  shapeEditSession = null;
  const offset = state.snapShapes ? state.snapStep : 0.5;
  const copies = sel.map(s => ({ ...cloneShape(s), id: newShapeId(), x: s.x + offset, y: s.y + offset }));
  state.shapes.push(...copies);
  setShapeSelection(copies.map(c => c.id));
}

// dir = 1 sube una capa, -1 la baja (cada forma seleccionada salta a la vecina no seleccionada)
function reorderSelectedShapes(dir) {
  const ids = new Set(state.selectedShapeIds);
  if (!ids.size) return;
  const next = [...state.shapes];
  let changed = false;
  const swap = (i, j) => { [next[i], next[j]] = [next[j], next[i]]; changed = true; };
  if (dir > 0) {
    for (let i = next.length - 2; i >= 0; i--) {
      if (ids.has(next[i].id) && !ids.has(next[i + 1].id)) swap(i, i + 1);
    }
  } else {
    for (let i = 1; i < next.length; i++) {
      if (ids.has(next[i].id) && !ids.has(next[i - 1].id)) swap(i, i - 1);
    }
  }
  if (!changed) return;
  pushHistory();
  shapeEditSession = null;
  state.shapes = next;
  renderEditor();
}

// Lleva las formas de drag.children (copias originales) del marco drag.orig al marco nf.
// Sirve para mover, escalar y rotar una forma o un grupo con la misma cuenta.
function applyFrame(drag, nf) {
  if (!state.groupFrame) {
    const o = drag.children[0];
    const s = state.shapes.find(x => x.id === o.id);
    if (!s) return;
    Object.assign(s, { x: nf.x, y: nf.y, w: nf.w, h: nf.h, rot: nf.rot });
    scaleNodes(s, o);
    return;
  }
  const of = drag.orig;
  const sx = nf.w / of.w, sy = nf.h / of.h, dRot = nf.rot - of.rot;
  drag.children.forEach(o => {
    const s = state.shapes.find(x => x.id === o.id);
    if (!s) return;
    const l = toLocal(of, o);
    const c = toWorld(nf, { x: l.x * sx, y: l.y * sy });
    // Escala del grupo vista desde los ejes de cada forma (exacta sin rotación o con giros de 90°)
    const rel = o.rot - of.rot;
    const cos = Math.cos(rel), sin = Math.sin(rel);
    s.x = c.x;
    s.y = c.y;
    s.rot = normalizeAngle(o.rot + dRot);
    s.w = Math.max(MIN_SHAPE, o.w * Math.hypot(sx * cos, sy * sin));
    s.h = Math.max(MIN_SHAPE, o.h * Math.hypot(sx * sin, sy * cos));
    scaleNodes(s, o);
  });
  Object.assign(state.groupFrame, copyFrame(nf));
}

// Transformación desde el teclado o el panel (rotar, mover con flechas)
function transformSelection(key, makeFrame) {
  const frame = selectionFrame();
  if (!frame) return;
  if (shapeEditSession !== key) {
    pushHistory();
    shapeEditSession = key;
  }
  const drag = { orig: copyFrame(frame), children: selectedShapes().map(cloneShape) };
  applyFrame(drag, makeFrame(copyFrame(frame)));
  updateShapeControls();
  renderEditor();
}

function startFrameDrag(kind, extra = {}) {
  state.shapeDrag = {
    kind, orig: copyFrame(selectionFrame()), children: selectedShapes().map(cloneShape), pending: true, ...extra
  };
}

// Qué toma un click: la selección (si cae en su marco sin una forma no seleccionada encima) o la forma de más arriba
function pickAt(p) {
  const top = shapeAt(p);
  const frame = selectionFrame();
  if (frame && pointInBox(frame, p)) {
    const maxSel = Math.max(...selectedShapes().map(s => state.shapes.indexOf(s)));
    if (!top || isShapeSelected(top) || state.shapes.indexOf(top) < maxSel) return { selection: true, top };
  }
  return top ? { shape: top } : null;
}

// Qué manejador del marco hay bajo el punto: id de HANDLES, 'rotate' o null
function hitHandle(s, p) {
  const pc = cellsPerPx();
  const l = toLocal(s, p);
  const a = s.w / 2, b = s.h / 2;
  const rotY = -b - ROTATE_DIST * pc;
  if (Math.hypot(l.x, l.y - rotY) <= (HANDLE_SIZE * 0.9) * pc) return 'rotate';

  const tol = (HANDLE_SIZE / 2 + 2) * pc;
  const ids = visibleHandles(s, pc).sort((x, y) => CORNERS.includes(y) - CORNERS.includes(x));
  for (const id of ids) {
    const [fx, fy] = HANDLES[id];
    if (Math.abs(l.x - fx * a) <= tol && Math.abs(l.y - fy * b) <= tol) return id;
  }

  // Justo fuera de una esquina también rota (sirve si el círculo queda fuera del lienzo)
  const outside = Math.abs(l.x) > a || Math.abs(l.y) > b;
  if (outside && CORNERS.some(id => Math.hypot(l.x - HANDLES[id][0] * a, l.y - HANDLES[id][1] * b) <= 18 * pc)) {
    return 'rotate';
  }
  return null;
}

function resizeCursor(s, handleId) {
  const [fx, fy] = HANDLES[handleId];
  const deg = (Math.atan2(fy, fx) + s.rot) * 180 / Math.PI;
  const bucket = ((Math.round(deg / 45) % 4) + 4) % 4;
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][bucket];
}

// --- Cuentagotas ---

function setEyedropper(on, render = true) {
  state.eyedropper = on;
  btnEyedropper.classList.toggle('active', on);
  if (state.shapesMode) editorCanvas.style.cursor = on ? EYEDROPPER_CURSOR : 'crosshair';
  state.hoverShapeId = null;
  if (render) renderEditor();
}

// La forma de más arriba bajo el punto que no esté seleccionada (de ahí se toma el color)
function eyedropperTarget(p) {
  for (let i = state.shapes.length - 1; i >= 0; i--) {
    const s = state.shapes[i];
    if (!isShapeSelected(s) && pointInShape(s, p)) return s;
  }
  return null;
}

// Color exacto del dibujo en el punto, sin la selección ni la grilla
function samplePixel(p) {
  renderEditor({ clean: true, noGrid: true, exclude: new Set(state.selectedShapeIds) });
  const px = Math.min(editorCanvas.width - 1, Math.max(0, Math.floor(p.x / state.cols * editorCanvas.width)));
  const py = Math.min(editorCanvas.height - 1, Math.max(0, Math.floor(p.y / state.rows * editorCanvas.height)));
  const d = editorCtx.getImageData(px, py, 1, 1).data;
  renderEditor();
  const a = d[3] / 255; // sobre el fondo blanco del lienzo
  const ch = v => Math.round(v * a + 255 * (1 - a)).toString(16).padStart(2, '0');
  return `#${ch(d[0])}${ch(d[1])}${ch(d[2])}`;
}

// Click con el cuentagotas: un degradado se copia completo; un color va al color marcado
// (A/B, o al trazo si la forma no tiene relleno). Shift toma el color exacto del pixel.
function pickColorAt(p, e) {
  const target = e.shiftKey ? null : eyedropperTarget(p);
  shapeEditSession = null;
  let color;
  if (target && isGradient(target.fill)) {
    editShapeStyle('eyedropper', st => {
      st.fill = target.fill;
      st.colors = [...target.colors];
      st.angle = target.angle;
    });
    color = target.colors[state.activeStop];
  } else {
    color = target ? (target.fill === 'none' ? target.stroke : target.colors[0]) : samplePixel(p);
    editShapeStyle('eyedropper', st => {
      if (st.fill === 'none') st.stroke = color;
      else st.colors[state.activeStop] = color;
    });
  }
  // También queda como color activo de la paleta
  state.brushColor = color;
  brushColor.value = color;
  renderPalette();
  setEyedropper(false);
}

// --- Pluma ---

function penShape() {
  return state.shapes.find(s => s.id === state.penId) || null;
}

function startPen() {
  pushHistory();
  shapeEditSession = null;
  const s = makeShape('path', 0, 0, MIN_SHAPE, MIN_SHAPE);
  if (!(s.strokeWidth > 0)) s.strokeWidth = DEFAULT_PEN_STROKE;
  s.nodes = [];
  s.closed = false;
  state.shapes.push(s);
  state.penId = s.id;
  // Seleccionado mientras se dibuja: el panel edita su estilo
  state.selectedShapeIds = [s.id];
  state.groupFrame = null;
  state.editNodesId = null;
  updateShapeControls();
  return s;
}

// Termina el trazado (cerrado o abierto); con menos de 2 puntos se descarta
function finishPen(close = false) {
  const s = penShape();
  state.penId = null;
  state.penHover = null;
  if (!s) return;
  if (s.nodes.length < 2) {
    state.shapes = state.shapes.filter(x => x !== s);
    refreshShapeSelection();
    updateShapeControls();
    renderEditor();
    return;
  }
  s.closed = close;
  fitPathBox(s);
  selectShape(s.id);
}

// Ctrl+Z o Supr mientras se dibuja: quita el último punto
function penUndo() {
  const s = penShape();
  if (!s) return;
  s.nodes.pop();
  if (!s.nodes.length) {
    finishPen();
    return;
  }
  fitPathBox(s);
  renderEditor();
}

function penMouseDown(e, p) {
  let s = penShape();
  const tol = 8 * cellsPerPx();
  if (s && s.nodes.length) {
    const l = toLocal(s, p);
    const first = s.nodes[0], last = s.nodes[s.nodes.length - 1];
    // Click en el primer punto cierra; en el último (o doble click) termina abierto
    if (s.nodes.length >= 2 && Math.hypot(l.x - first.x, l.y - first.y) <= tol) {
      finishPen(true);
      return;
    }
    if (Math.hypot(l.x - last.x, l.y - last.y) <= tol) {
      finishPen(false);
      return;
    }
  }
  if (!s) s = startPen();
  const l = toLocal(s, snapPoint(p, e));
  const node = { x: l.x, y: l.y, ix: l.x, iy: l.y, ox: l.x, oy: l.y, smooth: false };
  s.nodes.push(node);
  // Arrastrar desde el punto nuevo saca sus manejadores (curva)
  state.shapeDrag = { kind: 'pen-handle', node };
  renderEditor();
}

// --- Edición de nodos ---

function editNodesShape() {
  return state.shapes.find(s => s.id === state.editNodesId) || null;
}

function enterNodeEdit(s) {
  finishPen();
  selectShape(s.id);
  state.editNodesId = s.id;
  state.activeNode = null;
  updateShapeControls();
  renderEditor();
}

function exitNodeEdit() {
  state.editNodesId = null;
  state.activeNode = null;
  updateShapeControls();
  renderEditor();
}

function handlePos(n, part) {
  return part === 'in' ? { x: n.ix, y: n.iy } : { x: n.ox, y: n.oy };
}

function hasHandle(n, part) {
  const h = handlePos(n, part);
  return Math.hypot(h.x - n.x, h.y - n.y) > 1e-6;
}

// Punto o manejador bajo el mouse: { index, part: 'anchor' | 'in' | 'out' }
function nodeHit(s, p) {
  const l = toLocal(s, p);
  const tol = 6 * cellsPerPx();
  for (let i = s.nodes.length - 1; i >= 0; i--) {
    const n = s.nodes[i];
    for (const part of ['out', 'in']) {
      const h = handlePos(n, part);
      if (hasHandle(n, part) && Math.hypot(l.x - h.x, l.y - h.y) <= tol) return { index: i, part };
    }
  }
  for (let i = s.nodes.length - 1; i >= 0; i--) {
    const n = s.nodes[i];
    if (Math.hypot(l.x - n.x, l.y - n.y) <= tol) return { index: i, part: 'anchor' };
  }
  return null;
}

// Punto más cercano de la curva: { seg: [i, j], t } si está a menos de unos px
function segmentHit(s, p) {
  const l = toLocal(s, p);
  let best = null, bestDist = 6 * cellsPerPx();
  pathSegments(s).forEach(seg => {
    for (let k = 1; k < 48; k++) {
      const t = k / 48;
      const q = bezierPoint(s.nodes[seg[0]], s.nodes[seg[1]], t);
      const d = Math.hypot(l.x - q.x, l.y - q.y);
      if (d < bestDist) { bestDist = d; best = { seg, t }; }
    }
  });
  return best;
}

// Parte el segmento en t sin cambiar la curva (de Casteljau). Devuelve el índice del punto nuevo.
function splitSegment(s, [i, j], t) {
  const a = s.nodes[i], b = s.nodes[j];
  const p0 = { x: a.x, y: a.y }, p1 = { x: a.ox, y: a.oy }, p2 = { x: b.ix, y: b.iy }, p3 = { x: b.x, y: b.y };
  const q0 = lerp(p0, p1, t), q1 = lerp(p1, p2, t), q2 = lerp(p2, p3, t);
  const r0 = lerp(q0, q1, t), r1 = lerp(q1, q2, t);
  const m = lerp(r0, r1, t);
  const curved = hasHandle(a, 'out') || hasHandle(b, 'in');
  const node = curved
    ? { x: m.x, y: m.y, ix: r0.x, iy: r0.y, ox: r1.x, oy: r1.y, smooth: true }
    : { x: m.x, y: m.y, ix: m.x, iy: m.y, ox: m.x, oy: m.y, smooth: false };
  if (curved) {
    a.ox = q0.x; a.oy = q0.y;
    b.ix = q2.x; b.iy = q2.y;
  }
  const at = j === 0 ? s.nodes.length : j;
  s.nodes.splice(at, 0, node);
  return at;
}

// Doble click en un punto: esquina ↔ curva suave
function toggleNodeSmooth(s, i) {
  pushHistory();
  const n = s.nodes[i];
  if (hasHandle(n, 'in') || hasHandle(n, 'out')) {
    Object.assign(n, { ix: n.x, iy: n.y, ox: n.x, oy: n.y, smooth: false });
  } else {
    const count = s.nodes.length;
    const prev = s.nodes[i - 1] || (s.closed ? s.nodes[count - 1] : null);
    const next = s.nodes[i + 1] || (s.closed ? s.nodes[0] : null);
    const from = prev || n, to = next || n;
    let dx = to.x - from.x, dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const lin = prev ? Math.hypot(n.x - prev.x, n.y - prev.y) / 3 : 0;
    const lout = next ? Math.hypot(next.x - n.x, next.y - n.y) / 3 : 0;
    Object.assign(n, { ix: n.x - dx * lin, iy: n.y - dy * lin, ox: n.x + dx * lout, oy: n.y + dy * lout, smooth: true });
  }
  fitPathBox(s);
  renderEditor();
}

function deleteActiveNode() {
  const s = editNodesShape();
  if (!s || state.activeNode == null) return;
  if (s.nodes.length <= 2) {
    exitNodeEdit();
    deleteShapes([s]);
    return;
  }
  pushHistory();
  s.nodes.splice(state.activeNode, 1);
  state.activeNode = null;
  fitPathBox(s);
  renderEditor();
}

// Devuelve true si el click quedó en la edición de nodos
function nodeEditMouseDown(e, p) {
  const s = editNodesShape();
  if (!s) return false;
  const hit = nodeHit(s, p);
  if (hit) {
    state.activeNode = hit.index;
    if (hit.part === 'anchor' && e.detail >= 2) {
      toggleNodeSmooth(s, hit.index);
      return true;
    }
    state.shapeDrag = {
      kind: 'node', part: hit.part, index: hit.index, start: p,
      orig: { ...s.nodes[hit.index] }, pending: true
    };
    renderEditor();
    return true;
  }
  const seg = segmentHit(s, p);
  if (seg) {
    // Click en la curva: punto nuevo, que se puede arrastrar de inmediato
    pushHistory();
    const index = splitSegment(s, seg.seg, seg.t);
    state.activeNode = index;
    state.shapeDrag = { kind: 'node', part: 'anchor', index, start: p, orig: { ...s.nodes[index] }, pending: false };
    renderEditor();
    return true;
  }
  exitNodeEdit();
  return false;
}

function dragNode(drag, e, p) {
  const s = editNodesShape();
  if (!s) return;
  const n = s.nodes[drag.index];
  const o = drag.orig;
  if (drag.part === 'anchor') {
    const l = toLocal(s, snapPoint(p, e));
    const dx = l.x - o.x, dy = l.y - o.y;
    if (n.x === o.x + dx && n.y === o.y + dy) return;
    beginDragChange(drag);
    Object.assign(n, o);
    moveNode(n, dx, dy);
  } else {
    const l = toLocal(s, p);
    beginDragChange(drag);
    const [hx, hy, ox, oy] = drag.part === 'in' ? ['ix', 'iy', 'ox', 'oy'] : ['ox', 'oy', 'ix', 'iy'];
    n[hx] = l.x;
    n[hy] = l.y;
    if (e.altKey) n.smooth = false; // Alt separa los manejadores
    if (n.smooth) {
      // El manejador opuesto sigue la dirección, con su propio largo (o simétrico si no tenía)
      const dx = l.x - n.x, dy = l.y - n.y;
      const len = Math.hypot(dx, dy) || 1;
      const other = Math.hypot(o[ox] - o.x, o[oy] - o.y) || len;
      n[ox] = n.x - (dx / len) * other;
      n[oy] = n.y - (dy / len) * other;
    }
  }
}

// --- Mouse ---

function shapesMouseDown(e) {
  if (state.selection) commitSelection();
  shapeEditSession = null;
  const p = pointFromEvent(e);

  if (state.eyedropper) {
    if (e.button === 0) pickColorAt(p, e);
    else setEyedropper(false);
    return;
  }

  // Click derecho: termina el trazado en curso, o borra la forma (o la selección) bajo el mouse
  if (e.button === 2) {
    if (state.penId) {
      finishPen();
      return;
    }
    const hit = shapeAt(p);
    if (hit) deleteShapes(isShapeSelected(hit) ? selectedShapes() : [hit]);
    return;
  }
  if (e.button !== 0) return;

  if (state.penId) {
    penMouseDown(e, p);
    return;
  }
  if (state.editNodesId && nodeEditMouseDown(e, p)) return;

  // Doble click en una forma: editar sus puntos (antes que los manejadores del marco, que pueden taparla).
  // Si es una forma geométrica, primero se convierte en trazado.
  if (e.detail >= 2 && !e.shiftKey) {
    const top = shapeAt(p);
    if (top) {
      if (top.type !== 'path') {
        selectShape(top.id);
        convertSelectedToPaths();
      } else {
        enterNodeEdit(top);
      }
      return;
    }
  }

  const frame = selectionFrame();
  if (frame && !e.shiftKey) {
    const handle = hitHandle(frame, p);
    if (handle === 'rotate') {
      startFrameDrag('rotate', { startAngle: Math.atan2(p.y - frame.y, p.x - frame.x) });
      return;
    }
    if (handle) {
      startFrameDrag('resize', { handle });
      return;
    }
  }

  const pick = pickAt(p);
  // Shift + click suma o quita una forma de la selección
  if (e.shiftKey && pick && (pick.shape || pick.top)) {
    const target = pick.shape || pick.top;
    const ids = state.selectedShapeIds;
    setShapeSelection(ids.includes(target.id) ? ids.filter(id => id !== target.id) : [...ids, target.id]);
    return;
  }
  if (pick) {
    if (pick.shape && !isShapeSelected(pick.shape)) setShapeSelection([pick.shape.id]);
    // Doble click dentro de la caja de la forma seleccionada (fuera de su línea): editar sus puntos
    const sel = selectedShapes();
    if (e.detail >= 2 && sel.length === 1) {
      if (sel[0].type === 'path') enterNodeEdit(sel[0]);
      else convertSelectedToPaths();
      return;
    }
    startFrameDrag('move', { start: p });
    editorCanvas.style.cursor = 'move';
    return;
  }

  // Espacio vacío
  const hadSelection = state.selectedShapeIds.length > 0;
  if (state.freeShapeType === 'pen') {
    if (hadSelection) setShapeSelection([]);
    penMouseDown(e, p);
    return;
  }
  // Arrastrar crea una forma; un click suelta la selección o pone una forma de 1 celda
  state.shapeDrag = { kind: 'create', start: p, startClient: { x: e.clientX, y: e.clientY }, hadSelection, shape: null };
  if (hadSelection) setShapeSelection([]);
}

// Guarda historial justo antes del primer cambio real (un click sin mover no ensucia Ctrl+Z)
function beginDragChange(drag) {
  if (!drag.pending) return;
  pushHistory();
  drag.pending = false;
}

function creationBox(start, p, e) {
  let x0, y0, x1, y1;
  if (snapActive(e)) {
    // Casillas completas (celdas o medias celdas) desde la inicial hasta la actual, como el área de seleccionar
    const g = state.snapStep;
    const cx = snapFloor(start.x), cy = snapFloor(start.y);
    let dx = snapFloor(p.x) - cx, dy = snapFloor(p.y) - cy;
    if (e.shiftKey) {
      const m = Math.max(Math.abs(dx), Math.abs(dy));
      dx = (dx < 0 ? -1 : 1) * m;
      dy = (dy < 0 ? -1 : 1) * m;
    }
    x0 = Math.min(cx, cx + dx); x1 = Math.max(cx, cx + dx) + g;
    y0 = Math.min(cy, cy + dy); y1 = Math.max(cy, cy + dy) + g;
  } else {
    let dx = p.x - start.x, dy = p.y - start.y;
    if (e.shiftKey) {
      const m = Math.max(Math.abs(dx), Math.abs(dy));
      dx = (dx < 0 ? -1 : 1) * m;
      dy = (dy < 0 ? -1 : 1) * m;
    }
    x0 = Math.min(start.x, start.x + dx); x1 = Math.max(start.x, start.x + dx);
    y0 = Math.min(start.y, start.y + dy); y1 = Math.max(start.y, start.y + dy);
  }
  return {
    x: (x0 + x1) / 2, y: (y0 + y1) / 2,
    w: Math.max(MIN_SHAPE, x1 - x0), h: Math.max(MIN_SHAPE, y1 - y0)
  };
}

function shapesDragMove(e) {
  const drag = state.shapeDrag;
  const p = pointFromEvent(e);

  if (drag.kind === 'create') {
    if (!drag.shape) {
      const moved = Math.hypot(e.clientX - drag.startClient.x, e.clientY - drag.startClient.y);
      if (moved < 4) return;
      pushHistory();
      drag.shape = makeShape(state.freeShapeType, 0, 0, 1, 1);
      state.shapes.push(drag.shape);
      state.selectedShapeIds = [drag.shape.id];
      state.groupFrame = null;
      updateShapeControls();
    }
    Object.assign(drag.shape, creationBox(drag.start, p, e));
    renderEditor();
    return;
  }

  if (drag.kind === 'pen-handle') {
    const s = penShape();
    if (!s) return;
    const n = drag.node;
    const l = toLocal(s, p);
    const dx = l.x - n.x, dy = l.y - n.y;
    if (Math.hypot(dx, dy) < 3 * cellsPerPx()) {
      Object.assign(n, { ix: n.x, iy: n.y, ox: n.x, oy: n.y, smooth: false });
    } else {
      Object.assign(n, { ox: l.x, oy: l.y, ix: n.x - dx, iy: n.y - dy, smooth: true });
    }
    renderEditor();
    return;
  }

  if (drag.kind === 'node') {
    dragNode(drag, e, p);
    renderEditor();
    return;
  }

  const o = drag.orig;
  const cur = selectionFrame();
  if (!cur) return;
  let nf;

  if (drag.kind === 'move') {
    let dx = p.x - drag.start.x, dy = p.y - drag.start.y;
    if (e.shiftKey) { // solo horizontal o vertical
      if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0;
    }
    let x = o.x + dx, y = o.y + dy;
    if (snapActive(e)) {
      const { hx, hy } = aabbHalf(o);
      x = snapRound(x - hx) + hx;
      y = snapRound(y - hy) + hy;
    }
    nf = { ...o, x, y };
  }

  if (drag.kind === 'resize') {
    const snapped = snapActive(e) && isRightAngle(o.rot) ? { x: snapRound(p.x), y: snapRound(p.y) } : p;
    const l = toLocal(o, snapped);
    const [fx, fy] = HANDLES[drag.handle];
    const a = o.w / 2, b = o.h / 2;
    // El lado o la esquina opuesta queda fija
    let minX = -a, maxX = a, minY = -b, maxY = b;
    let edgeX = fx ? l.x : 0, edgeY = fy ? l.y : 0;
    const anchorX = -fx * a, anchorY = -fy * b;
    if (fx && fy && e.shiftKey) { // esquina con Shift: mantener proporción
      const scale = Math.max(Math.abs(edgeX - anchorX) / o.w, Math.abs(edgeY - anchorY) / o.h);
      edgeX = anchorX + Math.sign(edgeX - anchorX || fx) * o.w * scale;
      edgeY = anchorY + Math.sign(edgeY - anchorY || fy) * o.h * scale;
    }
    if (fx) { minX = Math.min(anchorX, edgeX); maxX = Math.max(anchorX, edgeX); }
    if (fy) { minY = Math.min(anchorY, edgeY); maxY = Math.max(anchorY, edgeY); }
    const center = toWorld(o, { x: (minX + maxX) / 2, y: (minY + maxY) / 2 });
    nf = {
      ...o, x: center.x, y: center.y,
      w: Math.max(MIN_SHAPE, maxX - minX), h: Math.max(MIN_SHAPE, maxY - minY)
    };
  }

  if (drag.kind === 'rotate') {
    let rot = o.rot + Math.atan2(p.y - o.y, p.x - o.x) - drag.startAngle;
    if (e.shiftKey) rot = Math.round(rot / (Math.PI / 12)) * (Math.PI / 12);
    nf = { ...o, rot: normalizeAngle(rot) };
    editorCanvas.style.cursor = ROTATE_CURSOR;
  }

  if (!nf || ['x', 'y', 'w', 'h', 'rot'].every(k => nf[k] === cur[k])) return;
  beginDragChange(drag);
  applyFrame(drag, nf);
  if (drag.kind === 'rotate') updateShapeControls();
  renderEditor();
}

function shapesMouseUp(e) {
  const drag = state.shapeDrag;
  state.shapeDrag = null;
  if (drag.kind === 'create' && !drag.shape && !drag.hadSelection) {
    // Click simple: 1 celda centrada en el mouse, con la esquina en la grilla (o media grilla)
    const p = pointFromEvent(e);
    pushHistory();
    const shape = snapActive(e)
      ? makeShape(state.freeShapeType, snapRound(p.x - 0.5) + 0.5, snapRound(p.y - 0.5) + 0.5, 1, 1)
      : makeShape(state.freeShapeType, p.x, p.y, 1, 1);
    state.shapes.push(shape);
    selectShape(shape.id);
    return;
  }
  if (drag.kind === 'pen-handle') {
    const s = penShape();
    if (s) fitPathBox(s);
  }
  if (drag.kind === 'node') {
    const s = editNodesShape();
    if (s) fitPathBox(s);
  }
  shapesHover(e);
  renderEditor();
}

// Cursor y contorno según lo que hay bajo el mouse
function shapesHover(e) {
  const p = pointFromEvent(e);
  let cursor = 'crosshair';
  let hoverId = null;

  if (state.eyedropper) {
    cursor = EYEDROPPER_CURSOR;
    hoverId = eyedropperTarget(p)?.id || null;
  } else if (state.penId) {
    const s = penShape();
    state.penHover = snapPoint(p, e);
    if (s && s.nodes.length >= 2) {
      const l = toLocal(s, p);
      if (Math.hypot(l.x - s.nodes[0].x, l.y - s.nodes[0].y) <= 8 * cellsPerPx()) cursor = 'pointer';
    }
    editorCanvas.style.cursor = cursor;
    renderEditor();
    return;
  } else {
    const s = editNodesShape();
    const frame = selectionFrame();
    const handle = !s && frame && hitHandle(frame, p);
    if (s && nodeHit(s, p)) cursor = 'move';
    else if (s && segmentHit(s, p)) cursor = 'copy';
    else if (handle === 'rotate') cursor = ROTATE_CURSOR;
    else if (handle) cursor = resizeCursor(frame, handle);
    else {
      const pick = pickAt(p);
      if (pick) {
        cursor = 'move';
        if (pick.shape && !isShapeSelected(pick.shape)) hoverId = pick.shape.id;
      }
    }
  }
  editorCanvas.style.cursor = cursor;
  if (hoverId !== state.hoverShapeId) {
    state.hoverShapeId = hoverId;
    renderEditor();
  }
}

// --- Dibujo de contornos y manejadores ---

function withShapeTransform(ctx, s, cellSize, fn) {
  ctx.save();
  ctx.translate(s.x * cellSize, s.y * cellSize);
  ctx.rotate(s.rot);
  fn();
  ctx.restore();
}

function strokeOutline(ctx, s, cellSize) {
  withShapeTransform(ctx, s, cellSize, () => {
    ctx.stroke(shapePath2D(s, s.w * cellSize, s.h * cellSize));
  });
}

function drawAnchor(ctx, x, y, size, filled) {
  ctx.fillStyle = filled ? ACCENT : '#ffffff';
  ctx.fillRect(x - size / 2, y - size / 2, size, size);
  ctx.strokeRect(x - size / 2, y - size / 2, size, size);
}

function drawNodeHandles(ctx, n, cellSize, k) {
  ['in', 'out'].forEach(part => {
    if (!hasHandle(n, part)) return;
    const h = handlePos(n, part);
    ctx.beginPath();
    ctx.moveTo(n.x * cellSize, n.y * cellSize);
    ctx.lineTo(h.x * cellSize, h.y * cellSize);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(h.x * cellSize, h.y * cellSize, 3.5 * k, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.stroke();
  });
}

function drawShapeOverlay(ctx, cellSize) {
  const k = cellSize * cellsPerPx(); // px del lienzo por px de pantalla
  ctx.save();
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = k;

  const hover = state.shapes.find(s => s.id === state.hoverShapeId && !isShapeSelected(s));
  if (hover && !state.shapeDrag) {
    ctx.lineWidth = 1.5 * k;
    strokeOutline(ctx, hover, cellSize);
    ctx.lineWidth = k;
  }

  const sel = selectedShapes();
  const pen = penShape();
  const editing = editNodesShape();

  // Trazado en curso: puntos, manejadores del último y tramo hasta el mouse
  if (pen) {
    withShapeTransform(ctx, pen, cellSize, () => {
      const nodes = pen.nodes;
      const last = nodes[nodes.length - 1];
      if (last && state.penHover && !state.shapeDrag) {
        const h = toLocal(pen, state.penHover);
        ctx.save();
        ctx.setLineDash([4 * k, 3 * k]);
        ctx.beginPath();
        ctx.moveTo(last.x * cellSize, last.y * cellSize);
        ctx.bezierCurveTo(last.ox * cellSize, last.oy * cellSize, h.x * cellSize, h.y * cellSize, h.x * cellSize, h.y * cellSize);
        ctx.stroke();
        ctx.restore();
      }
      if (last) drawNodeHandles(ctx, last, cellSize, k);
      nodes.forEach((n, i) => drawAnchor(ctx, n.x * cellSize, n.y * cellSize, (i === 0 ? 8 : 6) * k, i === nodes.length - 1));
    });
    ctx.restore();
    return;
  }

  // Edición de nodos: contorno, puntos y manejadores
  if (editing) {
    strokeOutline(ctx, editing, cellSize);
    withShapeTransform(ctx, editing, cellSize, () => {
      editing.nodes.forEach(n => drawNodeHandles(ctx, n, cellSize, k));
      editing.nodes.forEach((n, i) => drawAnchor(ctx, n.x * cellSize, n.y * cellSize, 7 * k, i === state.activeNode));
    });
    ctx.restore();
    return;
  }

  // Varias formas: el contorno de cada una
  if (sel.length > 1) sel.forEach(s => strokeOutline(ctx, s, cellSize));

  const frame = selectionFrame();
  if (frame) {
    const w = frame.w * cellSize, h = frame.h * cellSize;
    ctx.translate(frame.x * cellSize, frame.y * cellSize);
    ctx.rotate(frame.rot);
    ctx.strokeRect(-w / 2, -h / 2, w, h);

    if (!state.shapeDrag || state.shapeDrag.kind === 'rotate') {
      // Rotador
      const rotY = -h / 2 - ROTATE_DIST * k;
      ctx.beginPath();
      ctx.moveTo(0, -h / 2);
      ctx.lineTo(0, rotY);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, rotY, (HANDLE_SIZE / 2 + 0.5) * k, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.stroke();

      // Tamaño
      const hs = HANDLE_SIZE * k;
      ctx.fillStyle = '#ffffff';
      visibleHandles(frame, k / cellSize).forEach(id => {
        const [fx, fy] = HANDLES[id];
        const hx = (fx * w) / 2 - hs / 2, hy = (fy * h) / 2 - hs / 2;
        ctx.fillRect(hx, hy, hs, hs);
        ctx.strokeRect(hx, hy, hs, hs);
      });
    }
  }
  ctx.restore();
}

// --- Panel ---

function populateFreeShapePicker() {
  freeShapePicker.innerHTML = '';
  const tools = Object.entries(FREE_SHAPES).filter(([, def]) => !def.hidden);
  tools.push(['pen', PEN_TOOL]);
  tools.forEach(([type, def]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'shape-btn';
    btn.dataset.shape = type;
    btn.title = def.name;
    btn.innerHTML = def.icon;
    btn.addEventListener('click', () => {
      if (type !== 'pen') finishPen();
      state.freeShapeType = type;
      shapeEditSession = null;
      // Cambia la forma de las seleccionadas (los trazados de pluma se quedan como están)
      if (type !== 'pen') editSelected('type', s => { if (s.type !== 'path') s.type = type; });
      updateShapeControls();
      renderEditor();
    });
    freeShapePicker.appendChild(btn);
  });
}

function updateShapeControls() {
  const primary = primaryShape();
  const sel = selectedShapes();
  const st = primary ? styleOf(primary) : state.shapeStyle;
  freeShapePicker.querySelectorAll('.shape-btn').forEach(b => b.classList.toggle('active', b.dataset.shape === state.freeShapeType));
  fillTypePicker.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.fill === st.fill));
  fillPreview.style.background = fillCSS(st);

  const gradient = isGradient(st.fill);
  if (!gradient) state.activeStop = 0;
  colorsRow.style.display = st.fill === 'none' ? 'none' : '';
  stopInputs.forEach((input, i) => {
    input.value = st.colors[i];
    input.classList.toggle('active', gradient && state.activeStop === i);
  });
  stopInputs[1].style.display = gradient ? '' : 'none';
  btnSwapStops.style.display = gradient ? '' : 'none';

  angleRow.style.display = st.fill === 'linear' ? '' : 'none';
  gradientAngle.value = st.angle;
  gradientAngleValue.textContent = st.angle + '°';

  strokeColor.value = st.stroke;
  if (document.activeElement !== strokeWidth) strokeWidth.value = +st.strokeWidth.toFixed(2);

  snapStepPicker.style.display = state.snapShapes ? '' : 'none';
  snapStepPicker.querySelectorAll('button').forEach(b => {
    b.classList.toggle('active', parseFloat(b.dataset.step) === state.snapStep);
  });

  // Ayuda de la pluma o de la edición de nodos
  if (state.editNodesId) {
    penHint.innerHTML = '<b>Editando puntos.</b> Arrastra puntos y manejadores (<b>Alt</b> los separa). Doble click en un punto: curva ↔ esquina. Click en la curva: punto nuevo. <b>Supr</b> quita el punto; <b>Esc</b> o <b>Enter</b> termina.';
  } else if (state.freeShapeType === 'pen') {
    penHint.innerHTML = '<b>Click</b>: punto recto. <b>Arrastrar</b>: curva. Click en el primer punto cierra; en el último, <b>Enter</b> o <b>Esc</b> termina. <b>Ctrl/⌘+Z</b> quita el último punto. Doble click en un trazado edita sus puntos.';
  }
  penHint.style.display = state.editNodesId || state.freeShapeType === 'pen' ? '' : 'none';

  shapeSelectedControls.style.display = sel.length && !state.penId ? '' : 'none';
  shapeSelectionInfo.textContent = sel.length > 1 ? `${sel.length} formas seleccionadas` : '';
  shapeSelectionInfo.style.display = sel.length > 1 ? '' : 'none';
  btnShapeToPath.style.display = sel.some(s => s.type !== 'path') ? '' : 'none';
  const frame = selectionFrame();
  if (frame && document.activeElement !== shapeRotation) {
    shapeRotation.value = Math.round(((frame.rot * 180) / Math.PI + 360) % 360) % 360;
  }
}

function setupShapeControls() {
  populateFreeShapePicker();

  fillTypePicker.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
      shapeEditSession = null;
      editShapeStyle('fill', st => {
        st.fill = btn.dataset.fill;
        // Sin relleno ni trazo la forma sería invisible
        if (st.fill === 'none' && !(st.strokeWidth > 0)) st.strokeWidth = DEFAULT_PEN_STROKE;
      });
    });
  });

  stopInputs.forEach((input, i) => {
    const activate = () => {
      if (state.activeStop === i) return;
      state.activeStop = i;
      updateShapeControls();
    };
    input.addEventListener('focus', activate);
    input.addEventListener('click', activate);
    input.addEventListener('input', () => {
      state.activeStop = i;
      editShapeStyle('color' + i, st => { st.colors[i] = input.value; });
    });
    input.addEventListener('change', () => { shapeEditSession = null; });
  });

  btnSwapStops.addEventListener('click', () => {
    shapeEditSession = null;
    editShapeStyle('swap', st => { st.colors.reverse(); });
  });

  gradientAngle.addEventListener('input', () => {
    const angle = parseInt(gradientAngle.value, 10) || 0;
    editShapeStyle('angle', st => { st.angle = angle; });
  });
  gradientAngle.addEventListener('change', () => { shapeEditSession = null; });

  strokeColor.addEventListener('input', () => {
    editShapeStyle('stroke-color', st => {
      st.stroke = strokeColor.value;
      if (!(st.strokeWidth > 0)) st.strokeWidth = DEFAULT_PEN_STROKE; // elegir color activa el trazo
    });
  });
  strokeColor.addEventListener('change', () => { shapeEditSession = null; });

  strokeWidth.addEventListener('input', () => {
    const value = parseFloat(strokeWidth.value);
    if (isNaN(value)) return;
    editShapeStyle('stroke-width', st => { st.strokeWidth = Math.max(0, Math.min(10, value)); });
  });
  strokeWidth.addEventListener('change', () => {
    shapeEditSession = null;
    updateShapeControls();
  });

  btnEyedropper.addEventListener('click', () => setEyedropper(!state.eyedropper));

  toggleSnap.addEventListener('change', () => {
    state.snapShapes = toggleSnap.checked;
    updateShapeControls();
    renderEditor();
  });

  snapStepPicker.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
      state.snapStep = parseFloat(btn.dataset.step);
      updateShapeControls();
      renderEditor();
    });
  });

  shapeRotation.addEventListener('input', () => {
    const deg = parseFloat(shapeRotation.value);
    if (isNaN(deg)) return;
    transformSelection('rotation-input', f => ({ ...f, rot: normalizeAngle((deg * Math.PI) / 180) }));
  });
  shapeRotation.addEventListener('change', () => {
    shapeEditSession = null;
    updateShapeControls();
  });

  btnShapeToPath.addEventListener('click', convertSelectedToPaths);
  document.getElementById('btnShapeDuplicate').addEventListener('click', duplicateSelectedShapes);
  document.getElementById('btnShapeDelete').addEventListener('click', deleteSelectedShapes);
  document.getElementById('btnShapeForward').addEventListener('click', () => reorderSelectedShapes(1));
  document.getElementById('btnShapeBackward').addEventListener('click', () => reorderSelectedShapes(-1));

  updateShapeControls();
}

// Atajos del modo formas. Devuelve true si consumió la tecla.
function handleShapeKey(e, key) {
  const mod = e.ctrlKey || e.metaKey;

  if (state.penId) {
    if (!mod && (key === 'delete' || key === 'backspace')) {
      e.preventDefault();
      penUndo();
      return true;
    }
    if (key === 'enter' || key === 'escape') {
      finishPen();
      return true;
    }
  }
  if (mod && key === 'a') {
    e.preventDefault();
    selectAllShapes();
    return true;
  }
  if (!mod && !e.altKey && key === 'i') {
    setEyedropper(!state.eyedropper);
    return true;
  }
  if (key === 'escape' && state.eyedropper) {
    setEyedropper(false);
    return true;
  }
  if (state.editNodesId) {
    if (key === 'escape' || key === 'enter') {
      exitNodeEdit();
      return true;
    }
    if ((key === 'delete' || key === 'backspace') && state.activeNode != null) {
      e.preventDefault();
      deleteActiveNode();
      return true;
    }
  }

  const sel = selectedShapes();
  if (!sel.length) return false;
  if (mod && key === 'd') {
    e.preventDefault();
    duplicateSelectedShapes();
    return true;
  }
  if (mod || e.altKey) return false;

  if (key === 'enter' && sel.length === 1 && sel[0].type === 'path') {
    enterNodeEdit(sel[0]);
    return true;
  }
  if (key === 'delete' || key === 'backspace') {
    e.preventDefault();
    deleteSelectedShapes();
    return true;
  }
  if (key === 'escape' || key === 'enter') {
    shapeEditSession = null;
    selectShape(null);
    return true;
  }
  const step = state.snapShapes ? state.snapStep * (e.shiftKey ? 5 : 1) : (e.shiftKey ? 1 : 0.1);
  const arrows = { arrowup: [0, -step], arrowdown: [0, step], arrowleft: [-step, 0], arrowright: [step, 0] };
  if (arrows[key]) {
    e.preventDefault();
    const [dx, dy] = arrows[key];
    transformSelection('nudge', f => ({ ...f, x: f.x + dx, y: f.y + dy }));
    return true;
  }
  if (key === ']' || key === '[') {
    reorderSelectedShapes(key === ']' ? 1 : -1);
    return true;
  }
  if (key === 'r') {
    shapeEditSession = null;
    const delta = (e.shiftKey ? -1 : 1) * Math.PI / 2;
    transformSelection('rotate-key', f => ({ ...f, rot: normalizeAngle(f.rot + delta) }));
    return true;
  }
  return false;
}

// ========================================
// MENÚ CONTEXTUAL
// ========================================

function showContextMenu(x, y, row, col) {
  contextMenuContent.innerHTML = '';
  
  const emptyItem = createContextMenuItem('empty', 0);
  emptyItem.addEventListener('click', () => {
    pushHistory();
    state.grid[row][col] = { shape: 'empty', rotation: 0, color: '#000000' };
    hideContextMenu();
    renderEditor();
  });
  contextMenuContent.appendChild(emptyItem);
  
  Object.entries(SHAPES).forEach(([shapeId, shape]) => {
    if (shapeId === 'empty') return;
    
    for (let rotation = 0; rotation < shape.rotations; rotation++) {
      const item = createContextMenuItem(shapeId, rotation);
      item.addEventListener('click', () => {
        pushHistory();
        state.grid[row][col] = { shape: shapeId, rotation, color: '#000000' };
        hideContextMenu();
        state.selectedCell = { row, col };
        updateCellControls();
        renderEditor();
      });
      contextMenuContent.appendChild(item);
    }
  });
  
  contextMenu.style.display = 'block';
  contextMenu.style.left = x + 'px';
  contextMenu.style.top = y + 'px';
  
  const rect = contextMenu.getBoundingClientRect();
  if (rect.right > window.innerWidth) {
    contextMenu.style.left = (x - rect.width) + 'px';
  }
  if (rect.bottom > window.innerHeight) {
    contextMenu.style.top = (y - rect.height) + 'px';
  }
}

function createContextMenuItem(shapeId, rotation) {
  const item = document.createElement('div');
  item.className = 'context-menu-item';
  
  const canvas = document.createElement('canvas');
  canvas.width = 50;
  canvas.height = 50;
  const ctx = canvas.getContext('2d');
  
  ctx.strokeStyle = '#000000';
  ctx.fillStyle = '#000000';
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  
  const shape = SHAPES[shapeId];
  if (shape) {
    shape.draw(ctx, 5, 5, 40, rotation);
  }
  
  item.appendChild(canvas);
  return item;
}

function hideContextMenu() {
  contextMenu.style.display = 'none';
}

// ========================================
// CONTROLES
// ========================================

function updateCellControls() {
  if (state.selectedCell && isCellEditMode()) {
    const { row, col } = state.selectedCell;
    const cell = state.grid[row][col];
    cellControls.style.display = 'flex';
    noCellSelected.style.display = 'none';
    shapeSelect.value = cell.shape;
  } else {
    cellControls.style.display = 'none';
    noCellSelected.style.display = 'block';
  }
}

function resizeGrid(newCols, newRows) {
  pushHistory();
  const oldGrid = state.grid;
  const newGrid = [];
  
  for (let r = 0; r < newRows; r++) {
    const row = [];
    for (let c = 0; c < newCols; c++) {
      if (r < oldGrid.length && c < oldGrid[r].length) {
        row.push(oldGrid[r][c]);
      } else {
        row.push({ shape: 'empty', rotation: 0, color: '#000000' });
      }
    }
    newGrid.push(row);
  }
  
  state.grid = newGrid;
  state.cols = newCols;
  state.rows = newRows;
  
  if (state.selectedCell) {
    const { row, col } = state.selectedCell;
    if (row >= newRows || col >= newCols) {
      state.selectedCell = null;
    }
  }
  
  colsValue.value = newCols;
  rowsValue.value = newRows;
  setupCanvas();
}

// Celda bajo el mouse, aunque esté fuera del lienzo (para arrastrar la selección)
function getRawCellFromEvent(e) {
  const rect = editorCanvas.getBoundingClientRect();
  return {
    row: Math.floor((e.clientY - rect.top) / (rect.height / state.rows)),
    col: Math.floor((e.clientX - rect.left) / (rect.width / state.cols))
  };
}

function getCellFromEvent(e) {
  const { row, col } = getRawCellFromEvent(e);

  if (row >= 0 && row < state.rows && col >= 0 && col < state.cols) {
    return { row, col };
  }

  return null;
}

// ========================================
// EXPORTAR
// ========================================

function exportPNG() {
  if (state.selection) commitSelection(); // sin el contorno punteado
  const link = document.createElement('a');
  link.download = 'dibujo-modular.png';
  cleanRender = true;
  renderEditor();
  link.href = editorCanvas.toDataURL();
  cleanRender = false;
  renderEditor();
  link.click();
}

function exportSVG() {
  if (state.selection) commitSelection();
  const dpr = window.devicePixelRatio || 1;
  const w = editorCanvas.width / dpr;
  const h = editorCanvas.height / dpr;
  const cellSize = w / state.cols;

  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('xmlns', ns);
  svg.setAttribute('width', w);
  svg.setAttribute('height', h);
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

  // Fondo blanco
  const bg = document.createElementNS(ns, 'rect');
  bg.setAttribute('width', w);
  bg.setAttribute('height', h);
  bg.setAttribute('fill', '#ffffff');
  svg.appendChild(bg);

  // Grupo de formas
  const shapesGroup = document.createElementNS(ns, 'g');
  state.grid.forEach((row, rowIndex) => {
    row.forEach((cell, colIndex) => {
      if (cell.shape === 'empty') return;
      const x = colIndex * cellSize;
      const y = rowIndex * cellSize;
      const s = cellSize;
      const color = cell.color || '#000000';
      let el;

      if (cell.shape === 'square') {
        el = document.createElementNS(ns, 'rect');
        el.setAttribute('x', x);
        el.setAttribute('y', y);
        el.setAttribute('width', s);
        el.setAttribute('height', s);
        el.setAttribute('fill', color);

      } else if (cell.shape === 'circle') {
        el = document.createElementNS(ns, 'circle');
        el.setAttribute('cx', x + s / 2);
        el.setAttribute('cy', y + s / 2);
        el.setAttribute('r', s / 2);
        el.setAttribute('fill', color);

      } else if (cell.shape === 'quarter') {
        // Arco desde (x+s, y) hasta (x, y+s) pasando por el cuadrante inferior-derecho
        // con rotación aplicada alrededor del centro de la celda
        el = document.createElementNS(ns, 'path');
        el.setAttribute('d', `M ${x},${y} L ${x + s},${y} A ${s},${s} 0 0,1 ${x},${y + s} Z`);
        el.setAttribute('fill', color);
        if (cell.rotation !== 0) {
          el.setAttribute('transform', `rotate(${cell.rotation * 90}, ${x + s / 2}, ${y + s / 2})`);
        }
      }

      if (el) shapesGroup.appendChild(el);
    });
  });
  svg.appendChild(shapesGroup);

  // Grilla
  const gridGroup = document.createElementNS(ns, 'g');
  gridGroup.setAttribute('stroke', '#d0d0d0');
  gridGroup.setAttribute('stroke-width', '1');
  for (let i = 0; i <= state.cols; i++) {
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', i * cellSize);
    line.setAttribute('y1', 0);
    line.setAttribute('x2', i * cellSize);
    line.setAttribute('y2', h);
    gridGroup.appendChild(line);
  }
  for (let i = 0; i <= state.rows; i++) {
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', 0);
    line.setAttribute('y1', i * cellSize);
    line.setAttribute('x2', w);
    line.setAttribute('y2', i * cellSize);
    gridGroup.appendChild(line);
  }
  svg.appendChild(gridGroup);

  // Formas libres con sus degradados
  if (state.shapes.length) {
    const defs = document.createElementNS(ns, 'defs');
    const freeGroup = document.createElementNS(ns, 'g');
    state.shapes.forEach((s, i) => {
      const def = FREE_SHAPES[s.type];
      if (!def) return;
      const sw = s.w * cellSize, sh = s.h * cellSize;
      const el = document.createElementNS(ns, 'path');
      el.setAttribute('d', def.d(sw, sh, s));
      el.setAttribute('transform', `translate(${s.x * cellSize} ${s.y * cellSize}) rotate(${(s.rot * 180) / Math.PI})`);
      if (s.strokeWidth > 0) {
        el.setAttribute('stroke', s.stroke);
        el.setAttribute('stroke-width', s.strokeWidth * cellSize);
        el.setAttribute('stroke-linejoin', 'round');
        el.setAttribute('stroke-linecap', 'round');
      }
      if (s.fill === 'none') {
        el.setAttribute('fill', 'none');
      } else if (s.fill === 'solid' || !s.fill) {
        el.setAttribute('fill', s.colors[0]);
      } else {
        const g = gradientGeometry(s, sw, sh);
        const grad = document.createElementNS(ns, s.fill === 'linear' ? 'linearGradient' : 'radialGradient');
        grad.setAttribute('id', `grad${i}`);
        grad.setAttribute('gradientUnits', 'userSpaceOnUse');
        if (s.fill === 'linear') {
          ['x1', 'y1', 'x2', 'y2'].forEach(k => grad.setAttribute(k, g[k]));
        } else {
          grad.setAttribute('cx', 0);
          grad.setAttribute('cy', 0);
          grad.setAttribute('r', g.r);
        }
        s.colors.forEach((color, j) => {
          const stop = document.createElementNS(ns, 'stop');
          stop.setAttribute('offset', j);
          stop.setAttribute('stop-color', color);
          grad.appendChild(stop);
        });
        defs.appendChild(grad);
        el.setAttribute('fill', `url(#grad${i})`);
      }
      freeGroup.appendChild(el);
    });
    svg.appendChild(defs);
    svg.appendChild(freeGroup);
  }

  const serializer = new XMLSerializer();
  const svgStr = serializer.serializeToString(svg);
  const blob = new Blob([svgStr], { type: 'image/svg+xml' });
  const link = document.createElement('a');
  link.download = 'dibujo-modular.svg';
  link.href = URL.createObjectURL(blob);
  link.click();
  URL.revokeObjectURL(link.href);
}

// ========================================
// EVENT LISTENERS
// ========================================

// Las formas libres se pueden tomar sin modo activo o en Seleccionar
// (no en pincel/recolorear, que pintan la grilla, ni dentro de una selección de celdas flotante)
function canGrabShapesFromGrid(e) {
  if (!isCellEditMode() && !state.selectMode) return false;
  if (state.selection) {
    const cell = getCellFromEvent(e);
    if (cell && isInsideSelection(cell.row, cell.col)) return false;
  }
  return true;
}

function setupEventListeners() {
  // Canvas - clic derecho (menú de formas solo sin modo activo)
  editorCanvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!isCellEditMode()) return;

    const cell = getCellFromEvent(e);
    if (cell) {
      showContextMenu(e.pageX, e.pageY, cell.row, cell.col);
    }
  });
  
  // Canvas - mousedown
  editorCanvas.addEventListener('mousedown', (e) => {
    if (state.shapesMode) {
      shapesMouseDown(e);
      return;
    }
    if (e.button === 0 && canGrabShapesFromGrid(e) && shapeAt(pointFromEvent(e))) {
      setMode('shapes');
      shapesMouseDown(e); // selecciona la forma y empieza a arrastrarla
      return;
    }
    const cell = getCellFromEvent(e);
    if (!cell) return;

    // Con selección flotante: arrastrar desde dentro, o soltarla al hacer click fuera
    if (state.selection) {
      if (e.button === 0 && isInsideSelection(cell.row, cell.col)) {
        state.dragSelection = {
          startRow: cell.row,
          startCol: cell.col,
          baseDRow: state.selection.dRow,
          baseDCol: state.selection.dCol
        };
        return;
      }
      commitSelection();
      // En modo seleccionar, el mismo click empieza un área nueva
      if (!state.selectMode || e.button !== 0) return;
    }

    // Modo seleccionar: arrastrar dibuja el área a levantar
    if (state.selectMode) {
      if (e.button !== 0) return;
      state.marquee = { startRow: cell.row, startCol: cell.col, endRow: cell.row, endCol: cell.col };
      renderEditor();
      return;
    }

    // Click derecho borra en pincel y recolorear (arrastrando borra varias)
    if (e.button === 2 && isPaintMode()) {
      pushHistory();
      state.isPainting = true;
      state.isErasing = true;
      state.rightErasing = true;
      eraseCell(cell.row, cell.col);
      return;
    }
    if (e.button !== 0) return;

    if (state.brushMode) {
      pushHistory();
      state.isPainting = true;
      state.isErasing = e.shiftKey;
      paintCell(cell.row, cell.col);
    } else if (state.recolorMode) {
      const target = state.grid[cell.row][cell.col];
      if (e.altKey) {
        // Cuentagotas: tomar el color de la celda
        if (target.shape !== 'empty') setActiveColor(target.color);
        return;
      }
      state.isPainting = true;
      state.recolorPendingHistory = true;
      recolorCell(cell.row, cell.col);
    } else {
      state.selectedCell = cell;
      updateCellControls();
      renderEditor();
    }
  });
  
  // Canvas - mouseup
  document.addEventListener('mouseup', (e) => {
    if (state.shapeDrag) shapesMouseUp(e);
    state.isPainting = false;
    state.rightErasing = false;
    state.dragSelection = null;
    if (state.marquee) {
      const box = marqueeBox(state.marquee);
      state.marquee = null;
      if (!liftArea(box)) renderEditor(); // área vacía: solo borrar el contorno
    }
  });

  // Arrastre del área y de la selección: en document para poder salir del lienzo
  document.addEventListener('mousemove', (e) => {
    if (state.shapeDrag) {
      shapesDragMove(e);
      return;
    }
    if (state.marquee) {
      const { row, col } = getRawCellFromEvent(e);
      if (row !== state.marquee.endRow || col !== state.marquee.endCol) {
        state.marquee.endRow = row;
        state.marquee.endCol = col;
        renderEditor();
      }
      return;
    }

    const drag = state.dragSelection;
    if (!drag || !state.selection) return;
    const { row, col } = getRawCellFromEvent(e);
    const dRow = drag.baseDRow + row - drag.startRow;
    const dCol = drag.baseDCol + col - drag.startCol;
    if (dRow !== state.selection.dRow || dCol !== state.selection.dCol) {
      moveSelection(dRow - state.selection.dRow, dCol - state.selection.dCol);
    }
  });

  // Canvas - mousemove
  editorCanvas.addEventListener('mousemove', (e) => {
    if (state.shapesMode) {
      if (!state.shapeDrag) shapesHover(e);
      return;
    }

    // Sin modo activo o en Seleccionar: avisar que la forma bajo el mouse se puede tomar
    const grabbable = !state.marquee && !state.dragSelection && canGrabShapesFromGrid(e);
    const hit = grabbable ? shapeAt(pointFromEvent(e)) : null;
    const hoverId = hit ? hit.id : null;
    if (hoverId !== state.hoverShapeId) {
      state.hoverShapeId = hoverId;
      if (!hit) editorCanvas.style.cursor = '';
      renderEditor();
    }
    if (hit) {
      editorCanvas.style.cursor = 'move';
      if (state.hoveredCell) {
        state.hoveredCell = null;
        renderEditor();
      }
      return;
    }
    const cell = getCellFromEvent(e);

    if (state.selection) {
      const overSelection = state.dragSelection || (cell && isInsideSelection(cell.row, cell.col));
      editorCanvas.style.cursor = overSelection ? 'move' : (state.selectMode ? 'crosshair' : '');
      return;
    }
    if (state.selectMode) {
      editorCanvas.style.cursor = 'crosshair';
      return;
    }

    if (cell) {
      state.hoveredCell = cell;

      // Pintar si está en modo pincel y arrastrando
      if (state.brushMode && state.isPainting) {
        state.isErasing = e.shiftKey || state.rightErasing;
        paintCell(cell.row, cell.col);
      } else if (state.recolorMode && state.isPainting) {
        if (state.rightErasing) eraseCell(cell.row, cell.col);
        else recolorCell(cell.row, cell.col);
      } else {
        renderEditor();
      }
    } else {
      if (state.hoveredCell) {
        state.hoveredCell = null;
        renderEditor();
      }
    }
  });
  
  editorCanvas.addEventListener('mouseleave', () => {
    state.hoverShapeId = null;
    if (!state.shapesMode && !state.selection) editorCanvas.style.cursor = '';
    state.hoveredCell = null;
    state.isPainting = false;
    state.rightErasing = false;
    renderEditor();
  });
  
  // Cerrar menú contextual
  document.addEventListener('click', (e) => {
    if (!contextMenu.contains(e.target) && e.target !== editorCanvas) {
      hideContextMenu();
    }
  });
  
  // Pincel, recolorear, seleccionar y formas son excluyentes: mode es 'brush', 'recolor', 'select', 'shapes' o null
  function setMode(mode) {
    if (state.selection) commitSelection();
    state.brushMode = mode === 'brush';
    state.recolorMode = mode === 'recolor';
    state.selectMode = mode === 'select';
    state.shapesMode = mode === 'shapes';
    toggleBrush.checked = state.brushMode;
    toggleRecolor.checked = state.recolorMode;
    toggleSelect.checked = state.selectMode;
    toggleShapes.checked = state.shapesMode;
    brushControls.style.display = state.brushMode ? 'block' : 'none';
    shapesControls.style.display = state.shapesMode ? 'flex' : 'none';
    editorCanvas.style.cursor = state.shapesMode ? 'crosshair' : '';
    if (!state.shapesMode) resetShapeSelection();

    if (!isCellEditMode()) {
      state.selectedCell = null;
      updateCellControls();
    }

    renderEditor();
  }

  toggleBrush.addEventListener('change', (e) => {
    setMode(e.target.checked ? 'brush' : null);
  });

  toggleRecolor.addEventListener('change', (e) => {
    setMode(e.target.checked ? 'recolor' : null);
  });

  toggleSelect.addEventListener('change', (e) => {
    setMode(e.target.checked ? 'select' : null);
  });

  toggleShapes.addEventListener('change', (e) => {
    setMode(e.target.checked ? 'shapes' : null);
  });

  // Galería
  btnSaveDrawing.addEventListener('click', () => saveDrawing(false));
  btnSaveAsNew.addEventListener('click', () => saveDrawing(true));
  document.getElementById('btnNewDrawing').addEventListener('click', newDrawing);

  // Paleta desde imagen
  document.getElementById('btnPaletteFromImage').addEventListener('click', () => {
    paletteImageInput.click();
  });

  paletteImageInput.addEventListener('change', () => {
    const file = paletteImageInput.files[0];
    if (file) loadPaletteFromFile(file);
    paletteImageInput.value = ''; // permitir subir la misma imagen otra vez
  });

  // Color activo (pincel y recolorear)
  brushColor.addEventListener('input', (e) => {
    state.brushColor = e.target.value;
    if (state.shapesMode) {
      editShapeStyle('active-color', st => { st.colors[state.activeStop] = e.target.value; });
    }
    renderPalette();
    renderEditor();
  });
  brushColor.addEventListener('change', () => { shapeEditSession = null; });
  
  // Atajos: R rota el pincel, P/V cambian de modo, Ctrl+Z deshace, Ctrl+Shift+Z o Ctrl+Y rehace
  document.addEventListener('keydown', (e) => {
    // toLowerCase: con Shift o Bloq Mayús la tecla llega como 'Z'
    const key = e.key.toLowerCase();
    if (state.penId && (e.ctrlKey || e.metaKey) && key === 'z' && !e.shiftKey) {
      e.preventDefault();
      penUndo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
      return;
    }
    if (e.ctrlKey && key === 'y') {
      e.preventDefault();
      redo();
      return;
    }

    // En campos de texto/número, dejar los atajos nativos (seleccionar texto, flechas).
    // Toggles y color no cuentan: tras hacerles click quedan con el foco.
    if (e.target.closest?.('input:not([type=checkbox]):not([type=color]):not([type=file]), select, textarea')) return;

    if (state.shapesMode && handleShapeKey(e, key)) return;

    if ((e.ctrlKey || e.metaKey) && key === 'a') {
      e.preventDefault();
      // Sin celdas dibujadas pero con formas: seleccionarlas todas en el modo formas
      const hasCells = state.grid.some(row => row.some(cell => cell.shape !== 'empty'));
      if (!hasCells && state.shapes.length) {
        setMode('shapes');
        selectAllShapes();
        return;
      }
      selectAll();
      return;
    }

    // P = pincel, V = seleccionar, F = formas (sin modificadores: Ctrl/⌘ + P/V/F son imprimir/pegar/buscar)
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (key === 'f') {
        setMode(state.shapesMode ? null : 'shapes');
        return;
      }
      if (key === 'p') {
        setMode(state.brushMode ? null : 'brush');
        return;
      }
      if (key === 'v') {
        setMode(state.selectMode ? null : 'select');
        return;
      }
    }

    if (state.selection) {
      const step = e.shiftKey ? 5 : 1;
      const arrows = {
        arrowup: [-step, 0], arrowdown: [step, 0],
        arrowleft: [0, -step], arrowright: [0, step]
      };
      if (arrows[key]) {
        e.preventDefault();
        moveSelection(...arrows[key]);
        return;
      }
      if (key === 'enter' || key === 'escape') {
        commitSelection();
        return;
      }
      if (key === 'delete' || key === 'backspace') {
        e.preventDefault();
        deleteSelection();
        return;
      }
    }
    if (e.key === 'r' || e.key === 'R') {
      if (state.brushMode) {
        const shape = SHAPES[state.brushShape];
        if (shape) {
          state.brushRotation = (state.brushRotation + 1) % shape.rotations;
          renderEditor();
        }
      }
    }
  });
  
  // Controles de grilla
  btnIncCols.addEventListener('click', () => {
    if (state.cols < 100) {
      resizeGrid(state.cols + 1, state.rows);
      renderEditor();
    }
  });
  
  btnDecCols.addEventListener('click', () => {
    if (state.cols > 2) {
      resizeGrid(state.cols - 1, state.rows);
      updateCellControls();
      renderEditor();
    }
  });
  
  btnIncRows.addEventListener('click', () => {
    if (state.rows < 100) {
      resizeGrid(state.cols, state.rows + 1);
      renderEditor();
    }
  });
  
  btnDecRows.addEventListener('click', () => {
    if (state.rows > 2) {
      resizeGrid(state.cols, state.rows - 1);
      updateCellControls();
      renderEditor();
    }
  });
  
  // Input numérico de columnas y filas
  function applyInputValue(input, getCurrent, applyFn) {
    const val = parseInt(input.value, 10);
    if (!isNaN(val) && val >= 2 && val <= 100) {
      applyFn(val);
    } else {
      input.value = getCurrent();
    }
  }

  colsValue.addEventListener('change', () => {
    applyInputValue(colsValue, () => state.cols, (val) => {
      resizeGrid(val, state.rows);
      updateCellControls();
      renderEditor();
    });
  });

  rowsValue.addEventListener('change', () => {
    applyInputValue(rowsValue, () => state.rows, (val) => {
      resizeGrid(state.cols, val);
      updateCellControls();
      renderEditor();
    });
  });

  // Controles de celda
  shapeSelect.addEventListener('change', (e) => {
    if (state.selectedCell) {
      pushHistory();
      const { row, col } = state.selectedCell;
      state.grid[row][col].shape = e.target.value;
      state.grid[row][col].rotation = 0;
      renderEditor();
    }
  });
  
  btnRotate.addEventListener('click', () => {
    if (state.selectedCell) {
      const { row, col } = state.selectedCell;
      const cell = state.grid[row][col];
      const shape = SHAPES[cell.shape];

      if (shape && shape.rotations > 1) {
        pushHistory();
        cell.rotation = (cell.rotation + 1) % shape.rotations;
        renderEditor();
      }
    }
  });
  
  // Botones
  document.getElementById('btnClear').addEventListener('click', () => {
    if (confirm('¿Limpiar todo el lienzo?')) {
      pushHistory();
      state.grid = initGrid(state.cols, state.rows);
      state.shapes = [];
      resetShapeSelection();
      state.selectedCell = null;
      updateCellControls();
      renderEditor();
    }
  });
  
  // Reajustar el lienzo al cambiar el tamaño de la ventana
  window.addEventListener('resize', () => {
    setupCanvas();
    renderEditor();
  });

  document.getElementById('btnExport').addEventListener('click', exportPNG);
  document.getElementById('btnExportSVG').addEventListener('click', exportSVG);
}

// ========================================
// INICIO
// ========================================

init();