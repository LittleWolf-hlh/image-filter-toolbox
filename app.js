'use strict';
/* 影像濾鏡工具箱 — OpenCV.js 前端邏輯
   流程：載入圖片到 canvas → cv.imread 讀成 Mat → 套用濾鏡 → cv.imshow 顯示
   注意：OpenCV.js 的 Mat 佔用 WebAssembly 記憶體，用完必須呼叫 delete() 釋放。 */

const MAX_SIDE = 1000;          // 圖片長邊上限，避免大圖讓瀏覽器當掉
const MAX_FILE_BYTES = 20 * 1024 * 1024;

const FILTERS = [
  { id: 'grayscale', name: '灰階', params: [] },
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
  { id: 'equalize', name: '直方圖等化', params: [] },
];

const state = {
  cvReady: false,
  hasImage: false,
  hasResult: false,
  filterId: 'grayscale',
  params: {}, // filterId -> { key: value }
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
      if (state.hasImage) processImage();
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
  state.hasImage = true;
  const resized = scale < 1 ? '（已自動縮放至 ' + w + '×' + h + '）' : '';
  showMessage('已載入' + label + resized + '，選擇濾鏡或調整參數即可即時預覽。', 'ok');
  processImage();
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

function processImage() {
  if (!state.hasImage) return;
  if (!state.cvReady) {
    showMessage('OpenCV.js 還在載入中，載入完成後會自動處理這張圖。', 'error');
    return;
  }
  const filter = FILTERS.find((f) => f.id === state.filterId);
  let src = null;
  let dst = null;
  try {
    src = cv.imread(els.srcCanvas);
    dst = applyFilter(src, state.filterId, state.params[state.filterId]);
    cv.imshow(els.resultCanvas, dst);
    els.resultPlaceholder.classList.add('hidden');
    els.resultLabel.textContent = '— ' + filter.name;
    state.hasResult = true;
    showMessage(''); // 處理成功就清掉之前的錯誤訊息
  } catch (err) {
    console.error(err);
    showMessage('處理失敗：' + err.message + '，請換一張圖片或調整參數再試。', 'error');
  } finally {
    if (src) src.delete();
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
      processImage();
    });
    els.filterButtons.appendChild(btn);
  });
}

function buildParamPanel() {
  const filter = FILTERS.find((f) => f.id === state.filterId);
  els.paramPanel.innerHTML = '';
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
      processImage(); // 滑桿調整即時更新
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

document.addEventListener('DOMContentLoaded', () => {
  ['cvStatus', 'message', 'fileInput', 'sampleBtn', 'filterButtons', 'paramPanel',
   'resetParamsBtn', 'downloadBtn', 'srcCanvas', 'resultCanvas',
   'srcPlaceholder', 'resultPlaceholder', 'resultLabel'].forEach((id) => { els[id] = $(id); });

  buildFilterButtons();
  buildParamPanel();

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
    processImage();
    showMessage('參數已重設為預設值。', 'ok');
  });
});
