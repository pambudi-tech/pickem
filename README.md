# PickEm

A Chrome extension that finds every asset on a page, including ones right-click can't save, and downloads them sorted into categories.

## Install
1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose this `pickem` folder.
4. Pin PickEm and click its icon to open the side panel.
5. Optional: to scan local `file://` pages, open the extension's **Details** and turn on **Allow access to file URLs**.

Works in Chrome, Arc, Brave and Edge.

## What it does
- **Side panel scan:** finds images (including the largest `srcset` version and lazy-loaded images), CSS backgrounds and `::before`/`::after` images, inline SVGs and SVG sprite icons, GIFs, canvases, favicons, `og:image`, linked full-size images, videos, fonts and Lottie animations. It also checks iframes and shadow DOM.
- **Categories:** Photos, Thumbnails, Avatars, Icons, Logos & Favicons, SVG, Backgrounds, GIF & Animation, Video & Audio, Fonts.
- **Filters:** search box, minimum-size slider, select all or clear.
- **Sections by file type:** when the view holds 2 or more file types, the panel splits it into one section per type (JPG, PNG, SVG, GIF, MP4…), each with its own **Select** button.
- **Downloads:** everything saves straight into the browser's download folder, never into subfolders. Categories are only for browsing in the panel.
  - **One ZIP:** all chosen files in a single ZIP (no folders inside). Anything that fails is listed in `_failed.txt`.
  - **Separate files:** each file saved on its own.
  - A single file always saves as is, so the **Save as** choice is hidden then.
- **Conversion:** images to PNG, JPG or WebP; SVG to PNG at 1×, 2× or 4×. **Animated images** (WebP, APNG) can be saved as a real **GIF**: PickEm converts them frame by frame, or uses the site's own GIF when there is one (Giphy). GIFs are never converted to stills unless you pick a "still" format.
- **Per-asset buttons:** download, copy the URL or SVG code, open in a new tab.
- **Popup sections by file type:** when the popup (Alt+click, hover button, right-click) finds 2 or more file types, it splits the list into one section per type (SVG, JPG, PNG…), each with an **All** button to download that section.
- **Alt + click** (or **Alt + right-click**) anything on a page to grab what's under the cursor. This works through transparent overlays and when a site replaces or disables right-click. You can turn it off in Settings.
- **Hover button:** rest the mouse on an image or video and a small PickEm button appears in its corner; click it to grab that item. Can be turned off in Settings.
- **Right-click → Grab assets here**, or **Alt+Shift+A** (or the corner icon in the panel) to draw an area and grab everything inside it.
- **3D models:** click a 3D viewer (Alt+click or the hover button) to get the model files it loaded (GLB, glTF, OBJ, FBX, STL, PLY, USDZ…) in a **3D models** category, plus a **View snapshot** image of the viewer. A `.gltf` is downloaded as a ZIP together with its `.bin` and texture files. Protected viewers (Sketchfab) are left alone.
- **Single-file tabs:** when a tab shows just one file (an `.svg`, `.png`, `.mp4`, or a `.m3u8` stream link), PickEm's action card appears on the page automatically, in the top-right corner: size, a choice of formats (SVG → PNG 1×/2×/4×, images → PNG/JPG/WebP), **Copy** and **Download**. Stream links download as one MP4 with sound. Close it with ×; Alt+click or right-click → **Pick asset** brings it back.
- **Original files:** on Wikipedia and other wiki sites, PickEm works out the original behind a resized thumbnail (for example the full SVG behind a `330px-….png`) and lists it first, labeled **Original**. Google-hosted photos (`googleusercontent.com`, for example Maps place photos) are listed at full size too.
- **Google Maps photos:** the Maps photo viewer draws on a canvas, so right-click only gives a snapshot. Alt+click or the hover button on the open photo now lists the real JPG at its original size (read from the page URL) first, with the snapshot after it.
- **Video catcher:** direct video files download as they are. HLS streams (`.m3u8`) are joined into one MP4 in the background, with progress shown on the download button; when a site keeps sound in a separate track (like X), it's merged in. Videos save straight into your Downloads folder, named after the page. If a video streams in pieces, play it for a few seconds, then press **Rescan**.
- **Copy as GIF:** every video (direct files and HLS streams) has a **GIF** button in the popup and the side panel, and a **GIF** format on its single-file tab. It copies the start of the video as a looping GIF (with the Mac helper; without it the GIF is saved to Downloads). Nothing is converted until you click it.

## Optional: Mac helper (copy real GIFs and videos)
Browsers only let extensions put text or PNG images on the clipboard. The small Mac helper in `mac-app/` lets **Copy** put the actual GIF or video file there, so pasting into Slack, Messages, Notion, Figma or Finder gives you the real file. Without it, PickEm still works and Copy falls back to what a browser allows.

- **Install** (once):
  ```bash
  bash mac-app/install.sh
  ```
  It builds the helper (needs Xcode's command line tools), copies it to `~/Library/Application Support/PickEm/` and registers it with Chrome, Arc, Brave, Edge, Chromium and Vivaldi if they're installed. Only PickEm's extension ID (`hgfdekdpnehdcgbnojambggnmekfkjog`) may use it.
- **How it runs:** the browser starts it only when you press Copy, and it stops right after. There's no window, no Dock icon and no network port. Copied files are kept in `~/Library/Caches/PickEm/` for 2 days.
- **Remove:**
  ```bash
  bash mac-app/uninstall.sh
  ```

## Limits
- Encrypted or DRM-protected streams (Netflix, Spotify, paid courses, anything with `#EXT-X-KEY`) are refused.
- DASH (`.mpd`) streams are listed but not downloaded.
- HLS variants with a separate audio track save as two files: a video `.mp4` and an audio `.m4a`.
- Stream downloads happen inside the side panel, so keep it open until the download finishes.
- Chrome blocks extensions on `chrome://` pages and the Chrome Web Store.

## Files
- `manifest.json`: extension setup (Manifest V3).
- `background.js`: network media log, right-click menu, keyboard shortcut, downloads for picked assets.
- `content/scanner.js`: DOM scanner. `content/svg.js`: SVG export. `content/picker.js`: Alt+click, area picker and the in-page popup.
- `panel/`: side panel UI.
- `lib/classify.js`: category rules. `lib/zip.js`: ZIP writer. `lib/hls.js`: stream downloader. `lib/mux.min.js`: mux.js 7.0.3, which converts TS segments to MP4. `lib/dash.js`: videos streamed as byte-range chunks (Instagram, Facebook). `lib/transcode.js`: converts VP9/AV1 pictures to H.264 so Mac apps can play them. `lib/mp4-muxer.min.js`: mp4-muxer 5.1.3 (MIT), writes the converted MP4. `lib/gifenc.js`: animated image → GIF.
