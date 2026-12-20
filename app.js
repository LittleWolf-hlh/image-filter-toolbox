'use strict';
/* 影像濾鏡工具箱 — OpenCV.js 前端邏輯
   流程：載入圖片到 canvas → cv.imread 讀成 Mat → 套用濾鏡 → cv.imshow 顯示
   注意：OpenCV.js 的 Mat 佔用 WebAssembly 記憶體，用完必須呼叫 delete() 釋放。 */

const MAX_SIDE = 1000;          // 圖片長邊上限，避免大圖讓瀏覽器當掉
const MAX_FILE_BYTES = 20 * 1024 * 1024;

const FILTERS = [
  { id: 'grayscale', name: '灰階', desc: '把彩色去掉，只留下明暗。', params: [] },
  { id: 'blur', name: '高斯模糊', params: [
    { key: 'ksize', label: '模糊程度（核心大小）', min: 3, max: 31, step: 2, value: 9 },
  ] },
  { id: 'canny', name: 'Canny 邊緣偵測', params: [
    { key: 'low', label: '低門檻值', min: 0, max: 255, step: 1, value: 50 },
    { key: 'high', label: '高門檻值', min: 0, max: 255, step: 1, value: 150 },
  ] },
  { id: 'threshold', name: '二值化', params: [
    { key: 'thresh', label: '門檻值', min: 0, max: 255, step: 1, value: 128 },
  ] },
  { id: 'hsv', name: 'HSV 色彩分割', params: [
    { key: 'hMin', label: '色相 H 下限 (0–179)', min: 0, max: 179, step: 1, value: 35 },
    { key: 'hMax', label: '色相 H 上限 (0–179)', min: 0, max: 179, step: 1, value: 90 },
    { key: 'sMin', label: '飽和度 S 下限', min: 0, max: 255, step: 1, value: 60 },
    { key: 'vMin', label: '明度 V 下限', min: 0, max: 255, step: 1, value: 50 },
  ] },
  { id: 'brightness', name: '亮度／對比', params: [
    { key: 'brightness', label: '亮度', min: -100, max: 100, step: 1, value: 20 },
    { key: 'contrast', label: '對比（%）', min: 50, max: 200, step: 1, value: 110 },
  ] },
  { id: 'sharpen', name: '銳化', params: [
    { key: 'amount', label: '銳化強度（%）', min: 0, max: 200, step: 5, value: 80 },
  ] },
  { id: 'equalize', name: '直方圖等化', desc: '拉開明暗分布，讓對比更明顯。', params: [] },
];

const state = {
  cvReady: false,
  hasImage: false,
  hasResult: false,
  filterId: 'grayscale',
  params: {}, // filterId -> { key: value }
  // 期中整合功能狀態
  colorMode: 'rgb',
  kernelPreset: 'sharpen',
  kernel: [0, -1, 0, -1, 5, -1, 0, -1, 0],
  normalizeKernel: false,
  faceScore: 50,
  faceModelState: 'idle', // idle | loading | ready | error
  faceHasResult: false,
  faceBoxes: [],        // 最近一次偵測到的人臉框 {x,y,w,h}，馬賽克用
  mosaicBlock: 20,      // 馬賽克格子大小（px）
  mosaicHasResult: false,
  processToken: 0,
};
FILTERS.forEach((f) => {
  state.params[f.id] = {};
  f.params.forEach((p) => { state.params[f.id][p.key] = p.value; });
});

const $ = (id) => document.getElementById(id);
const els = {};

function setStatus(text, kind) {
  els.cvStatus.textContent = text;
  els.cvStatus.className = 'status' + (kind ? ' status-' + kind : '');
}
function showMessage(text, kind) {
  els.message.textContent = text || '';
  els.message.className = 'message' + (kind ? ' ' + kind : '');
}

/* ---------- OpenCV.js 載入 ---------- */
let cvPollTimer = null;
let cvWaitedMs = 0;
function onOpenCvScriptLoaded() {
  // script 載入完成不代表 WebAssembly runtime 已初始化，輪詢確認 cv.Mat 可用
  cvPollTimer = setInterval(() => {
    cvWaitedMs += 200;
    if (typeof cv !== 'undefined' && cv.Mat) {
      clearInterval(cvPollTimer);
      state.cvReady = true;
      setStatus('OpenCV.js 已載入，可以開始操作', 'ready');
      if (state.hasImage) processAll();
    } else if (cvWaitedMs > 30000) {
      clearInterval(cvPollTimer);
      setStatus('OpenCV.js 載入逾時，請檢查網路後重新整理頁面', 'error');
      showMessage('OpenCV.js 載入失敗：可能是網路問題，請重新整理頁面再試。', 'error');
    }
  }, 200);
}
function onOpenCvScriptError() {
  setStatus('OpenCV.js 載入失敗，請檢查網路後重新整理頁面', 'error');
  showMessage('OpenCV.js 載入失敗：無法連線到 docs.opencv.org，請檢查網路後重新整理。', 'error');
}
window.onOpenCvScriptLoaded = onOpenCvScriptLoaded;
window.onOpenCvScriptError = onOpenCvScriptError;

/* ---------- 圖片載入 ---------- */
function drawImageToSource(img, label) {
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  els.srcCanvas.width = w;
  els.srcCanvas.height = h;
  els.srcCanvas.getContext('2d').drawImage(img, 0, 0, w, h);
  els.srcPlaceholder.classList.add('hidden');
  els.filterSrcCanvas.width = w;
  els.filterSrcCanvas.height = h;
  els.filterSrcCanvas.getContext('2d').drawImage(img, 0, 0, w, h);
  els.filterSrcPlaceholder.classList.add('hidden');
  state.hasImage = true;
  invalidateFace(); // 換圖後舊偵測結果作廢，避免誤導
  const resized = scale < 1 ? '（已自動縮放至 ' + w + '×' + h + '）' : '';
  showMessage('已載入' + label + resized + '，四個模組已更新；人臉偵測請點「開始偵測人臉」。', 'ok');
  processAll();
}

function loadFromFile(file) {
  if (!file) return;
  if (!file.type || file.type.indexOf('image/') !== 0) {
    showMessage('檔案格式錯誤：請選擇圖片檔案（JPG、PNG、WebP 等）。', 'error');
    return;
  }
  if (file.size > MAX_FILE_BYTES) {
    showMessage('檔案太大了（上限 20MB），請換一張較小的圖片。', 'error');
    return;
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => { drawImageToSource(img, '上傳圖片「' + file.name + '」'); URL.revokeObjectURL(url); };
  img.onerror = () => { showMessage('圖片讀取失敗，檔案可能已損壞，請換一張試試。', 'error'); URL.revokeObjectURL(url); };
  img.src = url;
}

function loadSample() {
  const img = new Image();
  img.onload = () => drawImageToSource(img, '範例圖');
  img.onerror = () => showMessage('範例圖載入失敗（assets/sample.svg），請改用上傳圖片。', 'error');
  img.src = 'assets/sample.svg';
}

/* ---------- 濾鏡處理 ---------- */
function applyFilter(src, filterId, p) {
  // 回傳新的 dst Mat；呼叫端負責 delete。src 為 RGBA Mat。
  const dst = new cv.Mat();
  const tmp = new cv.Mat();
  const tmp2 = new cv.Mat();
  try {
    switch (filterId) {
      case 'grayscale':
        cv.cvtColor(src, dst, cv.COLOR_RGBA2GRAY);
        break;
      case 'blur': {
        const k = p.ksize % 2 === 1 ? p.ksize : p.ksize + 1; // 核心大小必須是奇數
        cv.GaussianBlur(src, dst, new cv.Size(k, k), 0, 0, cv.BORDER_DEFAULT);
        break;
      }
      case 'canny': {
        cv.cvtColor(src, tmp, cv.COLOR_RGBA2GRAY);
        cv.GaussianBlur(tmp, tmp2, new cv.Size(5, 5), 0, 0, cv.BORDER_DEFAULT); // 先降噪
        cv.Canny(tmp2, dst, Math.min(p.low, p.high), Math.max(p.low, p.high));
        break;
      }
      case 'threshold':
        cv.cvtColor(src, tmp, cv.COLOR_RGBA2GRAY);
        cv.threshold(tmp, dst, p.thresh, 255, cv.THRESH_BINARY);
        break;
      case 'hsv': {
        // RGBA → RGB → HSV，再用 inRange 取出指定色相範圍，形態學開運算去噪
        cv.cvtColor(src, tmp, cv.COLOR_RGBA2RGB);
        cv.cvtColor(tmp, tmp2, cv.COLOR_RGB2HSV);
        const mask = new cv.Mat();
        const kernel = cv.Mat.ones(5, 5, cv.CV_8U);
        // OpenCV.js 的 inRange 需要 Mat 形式的上下限（不能直接傳 Scalar）
        const lower = new cv.Mat(tmp2.rows, tmp2.cols, tmp2.type(),
          [Math.min(p.hMin, p.hMax), p.sMin, p.vMin, 0]);
        const upper = new cv.Mat(tmp2.rows, tmp2.cols, tmp2.type(),
          [Math.max(p.hMin, p.hMax), 255, 255, 255]);
        try {
          cv.inRange(tmp2, lower, upper, mask);
          cv.morphologyEx(mask, mask, cv.MORPH_OPEN, kernel);
          cv.bitwise_and(tmp, tmp, dst, mask); // 只保留符合顏色的區域，其餘變黑
        } finally {
          mask.delete();
          kernel.delete();
          lower.delete();
          upper.delete();
        }
        break;
      }
      case 'brightness':
        cv.cvtColor(src, tmp, cv.COLOR_RGBA2RGB);
        tmp.convertTo(dst, -1, p.contrast / 100, p.brightness); // dst = alpha*src + beta
        break;
      case 'sharpen': {
        cv.cvtColor(src, tmp, cv.COLOR_RGBA2RGB);
        cv.GaussianBlur(tmp, tmp2, new cv.Size(0, 0), 3, 3, cv.BORDER_DEFAULT);
        const a = p.amount / 100;
        cv.addWeighted(tmp, 1 + a, tmp2, -a, 0, dst); // 原圖 + a*(原圖-模糊圖)
        break;
      }
      case 'equalize':
        cv.cvtColor(src, tmp, cv.COLOR_RGBA2GRAY);
        cv.equalizeHist(tmp, dst);
        break;
      default:
        src.copyTo(dst);
    }
    return dst;
  } catch (err) {
    dst.delete();
    throw err;
  } finally {
    tmp.delete();
    tmp2.delete();
  }
}

function processAll() {
  // 換圖或 OpenCV 載入完成時，四個模組共用同一張圖一次更新（人臉需手動偵測）
  if (!state.hasImage) return;
  if (!state.cvReady) {
    showMessage('OpenCV.js 還在載入中，載入完成後會自動處理這張圖。', 'error');
    return;
  }
  state.processToken++;
  let src = null;
  try {
    src = cv.imread(els.srcCanvas);
    processFilter(src);
    processColorSpace(src);
    processConvolution(src);
    showMessage('四個模組已更新；人臉偵測請點「開始偵測人臉」。', 'ok');
  } catch (err) {
    console.error(err);
    showMessage('處理失敗：' + err.message + '，請換一張圖片或調整參數再試。', 'error');
  } finally {
    if (src) src.delete();
  }
}

function withSource(fn) {
  if (!state.hasImage) {
    showMessage('尚未選擇圖片：請先上傳圖片，或點「使用範例圖」。', 'error');
    return;
  }
  if (!state.cvReady) {
    showMessage('OpenCV.js 還在載入中，請稍候再試。', 'error');
    return;
  }
  let src = null;
  try {
    src = cv.imread(els.srcCanvas);
    fn(src);
    showMessage('');
  } catch (err) {
    console.error(err);
    showMessage('處理失敗：' + err.message + '，請換一張圖片或調整參數再試。', 'error');
  } finally {
    if (src) src.delete();
  }
}

function processFilter(src) {
  const filter = FILTERS.find((f) => f.id === state.filterId);
  let dst = null;
  try {
    dst = applyFilter(src, state.filterId, state.params[state.filterId]);
    cv.imshow(els.resultCanvas, dst);
    els.convPlaceholder.classList.add('hidden');
    els.resultPlaceholder.classList.add('hidden');
    els.resultLabel.textContent = '— ' + filter.name;
    state.hasResult = true;
  } finally {
    if (dst) dst.delete();
  }
}

/* ---------- 介面建構 ---------- */
function buildFilterButtons() {
  els.filterButtons.innerHTML = '';
  FILTERS.forEach((f) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'filter-btn' + (f.id === state.filterId ? ' active' : '');
    btn.textContent = f.name;
    btn.addEventListener('click', () => {
      if (!state.hasImage) {
        showMessage('尚未選擇圖片：請先上傳圖片，或點「使用範例圖」。', 'error');
      }
      state.filterId = f.id;
      buildFilterButtons();
      buildParamPanel();
      withSource(processFilter);
    });
    els.filterButtons.appendChild(btn);
  });
}

function buildParamPanel() {
  const filter = FILTERS.find((f) => f.id === state.filterId);
  els.paramPanel.innerHTML = '';
  if (filter.desc) {
    const d = document.createElement('p');
    d.className = 'feature-desc';
    d.textContent = filter.desc;
    els.paramPanel.appendChild(d);
  }
  if (filter.params.length === 0) {
    const p = document.createElement('p');
    p.className = 'param-empty';
    p.textContent = '「' + filter.name + '」沒有需要調整的參數，結果已即時顯示。';
    els.paramPanel.appendChild(p);
    return;
  }
  filter.params.forEach((param) => {
    const wrap = document.createElement('div');
    wrap.className = 'param';
    const label = document.createElement('label');
    const name = document.createElement('span');
    name.textContent = param.label;
    const value = document.createElement('span');
    value.className = 'value';
    value.textContent = state.params[filter.id][param.key];
    label.appendChild(name);
    label.appendChild(value);
    const input = document.createElement('input');
    input.type = 'range';
    input.min = param.min;
    input.max = param.max;
    input.step = param.step;
    input.value = state.params[filter.id][param.key];
    input.setAttribute('aria-label', param.label);
    input.addEventListener('input', () => {
      state.params[filter.id][param.key] = Number(input.value);
      value.textContent = input.value;
      withSource(processFilter); // 滑桿調整即時更新
    });
    wrap.appendChild(label);
    wrap.appendChild(input);
    els.paramPanel.appendChild(wrap);
  });
}

function downloadResult() {
  if (!state.hasImage) {
    showMessage('尚未選擇圖片：請先上傳圖片，或點「使用範例圖」。', 'error');
    return;
  }
  if (!state.hasResult) {
    showMessage('還沒有處理結果可下載，請等 OpenCV.js 載入完成後再試。', 'error');
    return;
  }
  els.resultCanvas.toBlob((blob) => {
    if (!blob) {
      showMessage('下載失敗，請再試一次。', 'error');
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'filtered-' + state.filterId + '.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showMessage('已下載處理結果 PNG。', 'ok');
  }, 'image/png');
}

/* ---------- 期中專題整合功能 ---------- */
const KERNEL_PRESETS = {
  custom:    { name: '手動自訂矩陣', values: null, normalize: false },
  sharpen:   { name: '拉普拉斯銳化 (Sharpen)', values: [0,-1,0,-1,5,-1,0,-1,0], normalize: false },
  gaussian:  { name: '高斯平滑 (Gaussian Blur)', values: [1,2,1,2,4,2,1,2,1], normalize: true },
  edge:      { name: '邊緣檢測 (Edge Detection)', values: [-1,-1,-1,-1,8,-1,-1,-1,-1], normalize: false },
  emboss:    { name: '浮雕效果 (Emboss)', values: [-2,-1,0,-1,1,1,0,1,2], normalize: false },
  identity:  { name: '單位核（不改變影像）', values: [0,0,0,0,1,0,0,0,0], normalize: false },
};

function colorCell(title) {
  const cell = document.createElement('div');
  cell.className = 'extra-cell';
  const h = document.createElement('h3');
  h.textContent = title;
  const canvas = document.createElement('canvas');
  cell.appendChild(h);
  cell.appendChild(canvas);
  els.colorGrid.appendChild(cell);
  return canvas;
}

function drawHistogram(canvas, hist, color) {
  canvas.width = 512; canvas.height = 220;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 512, 220);
  const max = Math.max.apply(null, hist) || 1;
  ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.beginPath();
  for (let i = 0; i < 256; i++) {
    const x = i * 2, y = 205 - (hist[i] / max) * 190;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.fillStyle = '#64748b'; ctx.font = '20px sans-serif';
  ctx.fillText('0', 4, 218); ctx.fillText('255', 470, 218);
}

function channelHistogram(mat) {
  const hist = new Array(256).fill(0);
  const data = mat.data;
  for (let i = 0; i < data.length; i++) hist[data[i]]++;
  return hist;
}

/* 色彩空間與動態直方圖（期中：RGB 獨立通道 / YUV） */
function processColorSpace(src) {
  const rgb = new cv.Mat();
  const converted = new cv.Mat();
  const channels = new cv.MatVector();
  const mats = [];
  try {
    cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
    const isYuv = state.colorMode === 'yuv';
    if (isYuv) cv.cvtColor(rgb, converted, cv.COLOR_RGB2YUV);
    else rgb.copyTo(converted);
    cv.split(converted, channels);
    const names = isYuv ? ['Y 亮度', 'U 色度', 'V 色度'] : ['R 紅色通道', 'G 綠色通道', 'B 藍色通道'];
    const colors = isYuv ? ['#334155', '#2563eb', '#dc2626'] : ['#dc2626', '#16a34a', '#2563eb'];
    els.colorGrid.innerHTML = '';
    els.colorInfo.textContent = (isYuv ? 'YUV' : 'RGB') + '：' +
      (isYuv ? 'Y 是亮度、U/V 是色度；下方為各分量影像與其直方圖。'
             : '把影像拆成紅、綠、藍三個通道；下方為各通道影像與其直方圖。');
    const channelCanvases = [];
    for (let i = 0; i < 3; i++) {
      const ch = channels.get(i); mats.push(ch);
      let display;
      if (isYuv) {
        display = ch.clone();
      } else {
        const zeros = cv.Mat.zeros(ch.rows, ch.cols, cv.CV_8U); mats.push(zeros);
        const vec = new cv.MatVector();
        for (let j = 0; j < 3; j++) vec.push_back(j === i ? ch : zeros);
        display = new cv.Mat();
        cv.merge(vec, display);
        vec.delete();
      }
      mats.push(display);
      const imgCanvas = colorCell(names[i]);
      cv.imshow(imgCanvas, display);
      channelCanvases.push(imgCanvas);
      const histCanvas = colorCell(names[i] + ' 直方圖');
      drawHistogram(histCanvas, channelHistogram(ch), colors[i]);
    }
  } finally {
    rgb.delete(); converted.delete(); channels.delete();
    mats.forEach((m) => { try { m.delete(); } catch (e) { /* 已釋放 */ } });
  }
}

/* 自訂 3×3 卷積與 MSE/PSNR（期中） */
function processConvolution(src) {
  const rgb = new cv.Mat();
  const dst = new cv.Mat();
  let kernel = null;
  try {
    cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
    let values = state.kernel.slice();
    if (state.normalizeKernel) {
      const sum = values.reduce((a, b) => a + b, 0);
      if (sum !== 0) values = values.map((v) => v / sum);
    }
    kernel = cv.matFromArray(3, 3, cv.CV_32F, values);
    cv.filter2D(rgb, dst, -1, kernel);
    cv.imshow(els.convCanvas, dst);
    // MSE / PSNR（與期中程式相同公式）
    const a = rgb.data, b = dst.data;
    let se = 0;
    for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; se += d * d; }
    const mse = se / a.length;
    const psnr = mse === 0 ? Infinity : 20 * Math.log10(255 / Math.sqrt(mse));
    const metric = document.getElementById('psnrMetric');
    if (metric) {
      metric.innerHTML = 'MSE：<strong>' + mse.toFixed(2) + '</strong>　PSNR：<strong>' +
        (psnr === Infinity ? '∞ dB（完全無失真）' : psnr.toFixed(2) + ' dB') + '</strong>';
    }
  } finally {
    rgb.delete(); dst.delete();
    if (kernel) kernel.delete();
  }
}

/* AI 人臉偵測：OpenCV YuNet ONNX（期中）
   模型來源：Hugging Face opencv/face_detection_yunet（face_detection_yunet_2023mar.onnx） */
let faceModelPromise = null;
function ensureFaceModel() {
  if (state.faceModelState === 'ready') return Promise.resolve();
  if (faceModelPromise) return faceModelPromise;
  state.faceModelState = 'loading';
  const modelUrls = [
    'assets/face_detection_yunet_2023mar.onnx',
    'https://huggingface.co/opencv/face_detection_yunet/resolve/main/face_detection_yunet_2023mar.onnx',
  ];
  const fetchModel = (i) => fetch(modelUrls[i]).then((r) => {
    if (!r.ok) throw new Error('模型檔下載失敗（HTTP ' + r.status + '）');
    return r.arrayBuffer();
  }).catch((err) => {
    if (i + 1 < modelUrls.length) return fetchModel(i + 1);
    throw err;
  });
  faceModelPromise = fetchModel(0)
    .then((buf) => {
      try {
        cv.FS_createDataFile('/', 'yunet.onnx', new Uint8Array(buf), true, false, false);
      } catch (e) { /* 檔案已存在時忽略 */ }
      state.faceModelState = 'ready';
    })
    .catch((err) => {
      state.faceModelState = 'error';
      faceModelPromise = null;
      throw err;
    });
  return faceModelPromise;
}

function clearMosaic() {
  state.mosaicHasResult = false;
  if (els.mosaicDownloadBtn) els.mosaicDownloadBtn.disabled = true;
  if (els.mosaicPlaceholder) els.mosaicPlaceholder.classList.remove('hidden');
  if (els.mosaicCanvas) {
    const ctx = els.mosaicCanvas.getContext('2d');
    ctx.clearRect(0, 0, els.mosaicCanvas.width, els.mosaicCanvas.height);
  }
}

function invalidateFace() {
  state.faceHasResult = false;
  state.faceBoxes = [];
  state.processToken++;
  if (els.faceList) els.faceList.innerHTML = '';
  if (els.faceInfo) els.faceInfo.textContent = '圖片已更換，請點「開始偵測人臉」重新偵測。';
  if (els.mosaicBtn) els.mosaicBtn.disabled = true;
  clearMosaic();
  if (els.facePlaceholder) els.facePlaceholder.classList.remove('hidden');
  if (els.faceCanvas) {
    const ctx = els.faceCanvas.getContext('2d');
    ctx.clearRect(0, 0, els.faceCanvas.width, els.faceCanvas.height);
  }
}

/* 一鍵馬賽克：把每張臉的區域縮小再用最近鄰放大，變成一格一格的像素塊。
   用原圖（srcCanvas）重新處理，不會把偵測的綠框一起遮進去。 */
function applyMosaic() {
  if (!state.faceBoxes.length) {
    showMessage('還沒偵測到人臉，請先點「開始偵測人臉」。', 'error');
    return;
  }
  if (!state.cvReady || !state.hasImage) return;
  let src = null;
  const rgb = new cv.Mat();
  try {
    src = cv.imread(els.srcCanvas);
    cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
    state.faceBoxes.forEach((b) => {
      const x = Math.max(0, Math.min(b.x, rgb.cols - 1));
      const y = Math.max(0, Math.min(b.y, rgb.rows - 1));
      const w = Math.max(1, Math.min(b.w, rgb.cols - x));
      const h = Math.max(1, Math.min(b.h, rgb.rows - y));
      const roi = rgb.roi(new cv.Rect(x, y, w, h));
      const small = new cv.Mat();
      const big = new cv.Mat();
      try {
        const sw = Math.max(1, Math.round(w / state.mosaicBlock));
        const sh = Math.max(1, Math.round(h / state.mosaicBlock));
        cv.resize(roi, small, new cv.Size(sw, sh), 0, 0, cv.INTER_AREA);
        cv.resize(small, big, new cv.Size(w, h), 0, 0, cv.INTER_NEAREST);
        big.copyTo(roi);
      } finally {
        roi.delete(); small.delete(); big.delete();
      }
    });
    cv.imshow(els.mosaicCanvas, rgb);
    els.mosaicPlaceholder.classList.add('hidden');
    state.mosaicHasResult = true;
    els.mosaicDownloadBtn.disabled = false;
    els.faceInfo.textContent = '已幫 ' + state.faceBoxes.length +
      ' 張人臉打上馬賽克（格子 ' + state.mosaicBlock + 'px），可以下載 PNG。';
  } catch (err) {
    console.error(err);
    showMessage('馬賽克處理失敗：' + err.message, 'error');
  } finally {
    rgb.delete();
    if (src) src.delete();
  }
}

function downloadMosaic() {
  if (!state.mosaicHasResult) {
    showMessage('還沒有馬賽克結果，請先偵測人臉再點「一鍵馬賽克」。', 'error');
    return;
  }
  els.mosaicCanvas.toBlob((blob) => {
    if (!blob) {
      showMessage('下載失敗，請再試一次。', 'error');
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'face-mosaic.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showMessage('已下載馬賽克 PNG。', 'ok');
  }, 'image/png');
}

async function processFace() {
  if (!state.hasImage) {
    showMessage('尚未選擇圖片：請先上傳圖片，或點「使用範例圖」。', 'error');
    return;
  }
  if (!state.cvReady) {
    showMessage('OpenCV.js 還在載入中，請稍候再偵測。', 'error');
    return;
  }
  const token = ++state.processToken;
  els.faceDetectBtn.disabled = true;
  els.faceInfo.textContent = 'YuNet 模型載入中，請稍候…';
  let src = null;
  const rgb = new cv.Mat();
  try {
    src = cv.imread(els.srcCanvas);
    cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
    try {
      await ensureFaceModel();
    } catch (err) {
      if (token !== state.processToken) return;
      cv.imshow(els.faceCanvas, rgb);
      els.facePlaceholder.classList.add('hidden');
      state.faceBoxes = [];
      els.mosaicBtn.disabled = true;
      clearMosaic();
      els.faceInfo.textContent = '模型載入失敗：' + err.message + '。其他模組不受影響，可繼續使用。';
      showMessage('人臉偵測模型載入失敗，其他模組仍可正常使用。', 'error');
      return;
    }
    if (token !== state.processToken) return; // 偵測途中換了圖，舊結果作廢
    const bgr = new cv.Mat();
    const faces = new cv.Mat();
    let detector = null;
    try {
      cv.cvtColor(rgb, bgr, cv.COLOR_RGB2BGR);
      detector = new cv.FaceDetectorYN('yunet.onnx', '',
        new cv.Size(rgb.cols, rgb.rows), state.faceScore / 100, 0.3, 5000);
      detector.detect(bgr, faces);
      const thickness = Math.max(2, Math.round(rgb.cols / 200));
      const results = [];
      const boxes = [];
      for (let i = 0; i < faces.rows; i++) {
        const f = faces.data32F.slice(i * 15, i * 15 + 15);
        const x = Math.max(0, Math.round(f[0])), y = Math.max(0, Math.round(f[1]));
        const w = Math.round(f[2]), h = Math.round(f[3]);
        const conf = f[14];
        cv.rectangle(rgb, new cv.Point(x, y), new cv.Point(x + w, y + h),
          new cv.Scalar(0, 255, 0, 255), thickness);
        cv.putText(rgb, 'Face #' + (i + 1) + ': ' + (conf * 100).toFixed(1) + '%',
          new cv.Point(x, Math.max(y - 8, 18)), cv.FONT_HERSHEY_SIMPLEX, Math.max(0.5, rgb.cols / 600),
          new cv.Scalar(0, 255, 0, 255), 2);
        boxes.push({ x: x, y: y, w: w, h: h });
        results.push('人臉 #' + (i + 1) + '：置信度 ' + (conf * 100).toFixed(1) +
          '%，邊界框 (x, y, w, h) = (' + x + ', ' + y + ', ' + w + ', ' + h + ')');
      }
      cv.imshow(els.faceCanvas, rgb);
      els.facePlaceholder.classList.add('hidden');
      state.faceHasResult = true;
      state.faceBoxes = boxes;
      clearMosaic(); // 重新偵測後，舊馬賽克結果作廢
      els.mosaicBtn.disabled = boxes.length === 0;
      els.faceInfo.textContent = faces.rows > 0
        ? '偵測到 ' + faces.rows + ' 張人臉，要遮臉就點「一鍵馬賽克」。'
        : '未偵測到人臉，可調低置信度門檻再試。';
      els.faceList.innerHTML = '';
      results.forEach((t) => {
        const li = document.createElement('li');
        li.textContent = t;
        els.faceList.appendChild(li);
      });
    } finally {
      bgr.delete(); faces.delete();
      if (detector && detector.delete) detector.delete();
    }
  } catch (err) {
    console.error(err);
    if (token === state.processToken) {
      els.faceInfo.textContent = '人臉偵測失敗：' + err.message + '，其他模組仍可正常使用。';
    }
  } finally {
    rgb.delete();
    if (src) src.delete();
    els.faceDetectBtn.disabled = false;
  }
}

/* 模組二～四控制項（固定顯示在一頁上，不再切換） */
function buildConvControls() {
  const panel = els.convControls;
  panel.innerHTML = '';
  const wrap = document.createElement('div'); wrap.className = 'param';
  const label = document.createElement('label');
  label.innerHTML = '<span>預設濾波核</span>';
  const select = document.createElement('select');
  select.id = 'kernelPresetSelect';
  select.setAttribute('aria-label', '預設濾波核');
  Object.keys(KERNEL_PRESETS).forEach((key) => {
    const opt = document.createElement('option');
    opt.value = key; opt.textContent = KERNEL_PRESETS[key].name;
    select.appendChild(opt);
  });
  select.value = state.kernelPreset;
  select.addEventListener('change', () => {
    state.kernelPreset = select.value;
    const preset = KERNEL_PRESETS[select.value];
    if (preset.values) {
      state.kernel = preset.values.slice();
      state.normalizeKernel = preset.normalize;
    }
    buildConvControls();
    withSource(processConvolution);
  });
  wrap.appendChild(label); wrap.appendChild(select); panel.appendChild(wrap);

  const kLabel = document.createElement('p');
  kLabel.className = 'feature-desc';
  kLabel.textContent = '3×3 卷積核矩陣（可手動編輯）：';
  panel.appendChild(kLabel);
  const grid = document.createElement('div'); grid.className = 'kernel-grid';
  state.kernel.forEach((v, i) => {
    const input = document.createElement('input');
    input.type = 'number'; input.step = 'any'; input.value = v;
    input.setAttribute('aria-label', '卷積核 K[' + Math.floor(i / 3) + ',' + (i % 3) + ']');
    input.addEventListener('input', () => {
      state.kernel[i] = Number(input.value) || 0;
      state.kernelPreset = 'custom';
      const sel = document.getElementById('kernelPresetSelect');
      if (sel) sel.value = 'custom';
      withSource(processConvolution);
    });
    grid.appendChild(input);
  });
  panel.appendChild(grid);

  const checkRow = document.createElement('label');
  checkRow.className = 'check-row';
  const check = document.createElement('input');
  check.type = 'checkbox'; check.checked = state.normalizeKernel;
  check.addEventListener('change', () => {
    state.normalizeKernel = check.checked;
    withSource(processConvolution);
  });
  checkRow.appendChild(check);
  checkRow.appendChild(document.createTextNode('啟用自動正規化（權重總和除為 1，避免亮度過曝）'));
  panel.appendChild(checkRow);

  const metric = document.createElement('div');
  metric.className = 'metric-box'; metric.id = 'psnrMetric';
  metric.textContent = 'MSE／PSNR 將在處理後顯示。';
  panel.appendChild(metric);
}

function buildModuleControls() {
  els.colorModeSelect.addEventListener('change', () => {
    state.colorMode = els.colorModeSelect.value;
    withSource(processColorSpace);
  });
  buildConvControls();
  els.faceScoreRange.addEventListener('input', () => {
    state.faceScore = Number(els.faceScoreRange.value);
    els.faceScoreValue.textContent = els.faceScoreRange.value;
    if (state.faceHasResult) processFace(); // 已偵測過才即時重跑，模型不重載
  });
  els.faceDetectBtn.addEventListener('click', processFace);
  els.mosaicRange.addEventListener('input', () => {
    state.mosaicBlock = Number(els.mosaicRange.value);
    els.mosaicValue.textContent = els.mosaicRange.value;
    if (state.mosaicHasResult) applyMosaic(); // 已打過馬賽克就即時換強度
  });
  els.mosaicBtn.addEventListener('click', applyMosaic);
  els.mosaicDownloadBtn.addEventListener('click', downloadMosaic);
}

document.addEventListener('DOMContentLoaded', () => {
  ['cvStatus', 'message', 'fileInput', 'sampleBtn', 'filterButtons', 'paramPanel',
   'resetParamsBtn', 'downloadBtn', 'srcCanvas', 'filterSrcCanvas', 'resultCanvas',
   'srcPlaceholder', 'filterSrcPlaceholder', 'resultPlaceholder', 'resultLabel',
   'colorModeSelect', 'colorInfo', 'colorGrid', 'convControls', 'convCanvas', 'convPlaceholder',
   'faceScoreRange', 'faceScoreValue', 'faceDetectBtn', 'faceInfo', 'faceList',
   'faceCanvas', 'facePlaceholder', 'mosaicRange', 'mosaicValue', 'mosaicBtn',
   'mosaicDownloadBtn', 'mosaicCanvas', 'mosaicPlaceholder'].forEach((id) => { els[id] = $(id); });

  buildFilterButtons();
  buildParamPanel();
  buildModuleControls();

  els.fileInput.addEventListener('change', (e) => {
    loadFromFile(e.target.files && e.target.files[0]);
    e.target.value = ''; // 允許重選同一檔案
  });
  els.sampleBtn.addEventListener('click', loadSample);
  els.downloadBtn.addEventListener('click', downloadResult);
  els.resetParamsBtn.addEventListener('click', () => {
    const filter = FILTERS.find((f) => f.id === state.filterId);
    filter.params.forEach((p) => { state.params[filter.id][p.key] = p.value; });
    buildParamPanel();
    withSource(processFilter);
    showMessage('參數已重設為預設值。', 'ok');
  });

  loadSample(); // 一開頁就載入範例圖，四個模組直接有結果可看
});
