# 影像濾鏡工具箱 Image Filter Toolbox

一句話介紹：照片不用上傳，開網頁就能修圖、看色彩組成、檢查畫質、找人臉和打馬賽克，全部在自己的瀏覽器裡處理（OpenCV.js），不用安裝、不用註冊。

## 執行 URL

https://littlewolf-hlh.github.io/image-filter-toolbox/

（部署步驟見下方「部署（GitHub Pages）」。）

## 功能清單

- **灰階**：RGB 轉灰階，觀察亮度資訊。
- **高斯模糊**：可調核心大小（3–31），即時看模糊程度變化。
- **Canny 邊緣偵測**：可調低／高門檻值，先高斯降噪再偵測邊緣。
- **二值化**：可調門檻值（0–255），將影像分成黑白兩色。
- **HSV 色彩分割**：可調色相 H 範圍與飽和度、明度下限，用 `inRange` 取出指定顏色，再以形態學開運算去噪。
- **亮度／對比調整**：可調亮度（-100～100）與對比（50%–200%）。
- **銳化**：原圖減去模糊圖的差值加回原圖，強度可調。
- **直方圖等化**：重新分配灰階分布，提升對比。
- **色彩空間與直方圖**（期中整合）：RGB 獨立通道／YUV 三分量顯示，各分量附直方圖。
- **自訂卷積與 PSNR**（期中整合）：3×3 卷積核編輯器、預設核（高斯、拉普拉斯銳化、邊緣、浮雕）、正規化開關，顯示 MSE／PSNR。
- **AI 人臉偵測**（期中整合）：OpenCV YuNet ONNX 模型偵測人臉，畫框並顯示置信度與邊界框，門檻可調。模型檔 `assets/face_detection_yunet_2023mar.onnx` 來源：Hugging Face `opencv/face_detection_yunet`。
- **一鍵人臉馬賽克**：偵測到人臉後，把每張臉的區域像素化（縮小再用最近鄰放大），格子大小可調（8–48px），照片要po之前遮臉用，結果可下載 PNG。
- 上傳自己的圖片，或使用內建範例圖（`assets/sample.svg`）。
- 處理前／後即時對照；滑桿調整即時更新。
- 下載處理結果為 PNG。
- 錯誤提示：未選圖、格式錯誤、檔案過大、OpenCV.js 載入中／載入失敗。
- 圖片過大時自動縮放至長邊 1000px 以內，避免瀏覽器當掉。
- 響應式版面，手機亦可操作。

## 版面與操作方式

整個作品是同一個網頁（`index.html`），一頁到底、四個模組並排，共用同一張輸入圖片，頂部導覽列可跳到各模組：

1. 開啟執行 URL，等待上方狀態列顯示「OpenCV.js 已載入」；頁面會自動載入範例圖，四個模組直接有結果可看。
2. 步驟 1 點「上傳圖片」換成自己的圖片，或點「使用範例圖」；換圖後各模組結果自動更新（人臉偵測需重新點偵測）。
3. 模組一「影像濾鏡」：點選 8 種濾鏡、拖滑桿調整參數，前後對照即時更新，滿意後點「下載處理結果 PNG」。
4. 模組二「色彩空間與直方圖」：切換 RGB／YUV，看三分量影像與各自的直方圖。
5. 模組三「自訂卷積與 PSNR」：選預設核或手動編輯 3×3 卷積核、正規化開關，即時顯示 MSE／PSNR。
6. 模組四「AI 人臉偵測與馬賽克」：調置信度門檻後點「開始偵測人臉」（第一次會載入 YuNet 模型，約 233KB），結果畫框並列出置信度與邊界框；偵測到臉後點「一鍵馬賽克」，調整格子大小看強度，滿意後點「下載馬賽克 PNG」。換圖或重新偵測後，舊馬賽克結果會自動作廢。

本機測試：在專案資料夾執行 `python3 -m http.server 8000`，再開啟 `http://localhost:8000`（請勿直接用 `file://` 開啟，瀏覽器可能阻擋範例圖讀取）。

## 使用技術

- HTML / CSS / JavaScript（原生，無框架）
- [OpenCV.js](https://docs.opencv.org/4.x/opencv.js)（WebAssembly 版 OpenCV，經 CDN 非同步載入）
- GitHub Pages（靜態網站部署，路線 A）

檔案結構：

```
image-filter-toolbox/
├─ index.html          ← 程式入口（根目錄）
├─ style.css           ← 樣式
├─ app.js              ← 影像處理邏輯
├─ assets/sample.svg   ← 內建範例圖
├─ assets/face_detection_yunet_2023mar.onnx ← YuNet 人臉偵測模型（來源見功能清單）
├─ docs/               ← 說明文件原稿、影片腳本、對照圖
└─ README.md
```

## 部署（GitHub Pages）

1. 登入 GitHub，建立公開（Public）repository，名稱 `image-filter-toolbox`。
2. 將本專案檔案上傳到 repository 根目錄（網頁拖放或 `git push` 皆可），確認 `index.html` 在根目錄且檔名全小寫。
3. 進入 repository 的 **Settings → Pages**，Source 選 **Deploy from a branch**，Branch 選 `main`、資料夾選 `/ (root)`，按 Save。
4. 等待 1–10 分鐘，取得 URL：`https://littlewolf-hlh.github.io/image-filter-toolbox/`。
5. 用無痕視窗開啟 URL，實際上傳一張圖測試，確認別人也能操作。
6. 把 URL 填回本 README 上方、說明文件 PDF 與繳交表單。

## 截圖

- 處理結果對照圖：見說明文件 PDF
- 部署完成後，建議補上線上版本的實際操作截圖並放在 `docs/screenshots/`。

## AI 工具使用與參考來源（學術誠信註明）

- 本專案在開發過程中使用 AI 工具輔助撰寫程式碼與文件草稿；提交者須逐段理解程式邏輯（尤其是 OpenCV.js 的 Mat 記憶體管理、色彩空間轉換與各濾鏡原理），並能在說明文件與介紹影片中以自己的話解釋。
- 參考來源：OpenCV.js 官方文件（https://docs.opencv.org/4.x/ ）、GitHub Pages 官方文件（https://docs.github.com/zh/pages ）、課程期末作業說明文件。
- 範例圖 `assets/sample.svg` 為 程式繪製的向量範例圖，僅作操作示範；若改用他人圖片，請在此註明來源與授權。
