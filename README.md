# areuagoodcouple ✨

> **Turn your WhatsApp, Telegram & Instagram chats into a private, cinematic visual story.**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-areuagoodcouple.vercel.app-ff85bb?style=for-the-badge&logo=vercel&logoColor=white)](https://areuagoodcouple.vercel.app)

**areuagoodcouple** turns two-person **WhatsApp**, **Telegram**, and **Instagram DM** exports into a scrolling story with milestones, heatmaps, estimated reply times, and memories. Choose your export files, review the import, and assign the two participants to **Her** and **Him**.

You can even upload multiple platforms together or link platforms seamlessly into a **Cross-Platform Unified Story**!

---

## 🌐 Live Application

Experience the app live in your browser:
👉 **[https://areuagoodcouple.vercel.app](https://areuagoodcouple.vercel.app)**

---

## 🔒 Chat data and storage

- Chat exports and analyzed messages stay in browser memory. Refreshing clears your chat. If you choose to remember names, we save those mappings in this browser until you forget them. You can clear them from Settings or the landing FAQ.
- A Web Worker reads and parses exports, computes story statistics, searches keywords, and selects random memories. If the worker cannot start, the same analyzer runs on the browser’s main thread. The page renders the results.
- The page makes requests to Google Fonts for typography. Those requests contain no chat content or participant mappings. System fonts cover the interface when Google Fonts is unavailable.

---

## ✨ Features & Highlights

- **💬 Triple-Platform Support**: Auto-detects **WhatsApp** (`.txt`), **Telegram Desktop** (JSON), and **Instagram DM** (`message_*.json`) exports.
- **🌐 Cross-Platform Unification**: Combine WhatsApp, Telegram, and Instagram conversations into one cohesive relationship history. Features platform presence distributions, platform migration timelines, and liquid glass switchers.
- **🎞️ Instagram Reels Exchange**: Track reel volume, identify who sends the most reels, calculate reel ping-pong alternation streaks, and discover your peak reel-sharing months.
- **📸 Rich Media Breakdown**: Granular visual breakdown of photos, videos, reel shares, and story replies sent by each person.
- **❤️ Reaction Analytics**: Count total reactions sent, measure message reaction rates (how often your messages get reacted to), uncover top reaction emojis, and analyze reaction response speed.
- **🏷️ Interactive Name Mapping**: Easily map chat handles to **Her & Him** per platform on upload or anytime via the floating Settings modal.
- **🎬 Cinematic Dark Atmosphere**: Ambient looping glow background video, frosted glass cards, and fluid GSAP scroll-triggered animations.
- **📈 Milestones & Big Numbers**: Total messages exchanged, words typed, average daily pace, longest consecutive days talking, and your single busiest chat day.
- **📅 Liquid Glass Calendar Heatmap**: GitHub-style year-long contribution grid with active liquid glass platform filtering (All, WhatsApp, Instagram, Telegram).
- **⚡ Estimated Reply Times**: Measures turns within each platform and shows the longest sampled wait and averages for both participants.
- **🌅 Morning & Night Streaks**: Discovers who says "Good morning" and "Good night" first and tracks consecutive streak records.
- **💖 Terms of Endearment**: An affectionate leaderboard tracking pet names, sweet words, and love terms over time.
- **🕐 24/7 Activity Heatmap**: Hour-by-hour punchcard visualizing your loudest chat hours across Monday through Sunday.
- **🔍 Keyword Search**: See occurrences, the number of matching messages, and the median gap between those messages. Enter spelling variants as a comma-separated list.
- **☺ Emoji Split**: Side-by-side comparison of your top go-to emojis.
- **☁️ Word Cloud**: Visual cloud of your most frequently typed words.
- **🎲 Random Memory Bookmark**: Click to roll the dice and freeze frame into an authentic historical chat exchange.
- **📜 Longest Monologue**: Pinpoints the longest single message typed in one breath.
- **🧭 Dynamic Navigation Bar**: Floating quick-jump bar with scroll-spy tracking that automatically adapts to the active platforms and available data.

---

## 📱 How to Export Your Chat

You can select exports from multiple platforms together on the upload page, including multiple Instagram JSON pages from the same conversation. Imports must resolve to two participants per platform after exclusions. The confirmation screen shows the analysis timezone, any WhatsApp date-order override and excluded rows, and the selected Telegram conversation. Review these before confirming. From a story, you can link or replace one platform at a time.

### WhatsApp (.txt)
1. Open WhatsApp on your phone (iOS or Android).
2. Open the 1-on-1 chat you want to analyze.
3. Tap **More (⋮)** (or the contact's name at the top on iOS).
4. Tap **Export Chat**.
5. Select **Without Media** *(creates a lightweight `.txt` export)*.
6. Drop the `.txt` file onto **[areuagoodcouple.vercel.app](https://areuagoodcouple.vercel.app)**!

### Telegram (.json)
1. Open Telegram Desktop on your computer.
2. Open the 1-on-1 chat you want to analyze.
3. Click the top-right menu **(⋮)** → **Export chat history**.
4. Set the format to **Machine-readable JSON** (uncheck media for a fast export).
5. Export and drop the resulting `result.json` onto the upload zone!

You can also use a Telegram Desktop account export in JSON format. If it contains multiple personal chats, the app lets you choose one and preselects the largest.

### Instagram (.json)
1. Go to **Instagram Settings** (on mobile or web) → **Accounts Center**.
2. Select **Your information and permissions** → **Download your information**.
3. Choose **Download or transfer information** → **Some of your information**.
4. Scroll down and select **Messages**.
5. Select **Download to device**:
   - **Format**: **JSON** *(required)*
   - **Media quality**: Low (or omit media for fastest export)
   - **Date range**: All time (or your desired range)
6. Once ready, download and unzip the archive.
7. Navigate to `your_instagram_activity/messages/inbox/<partner_name>/`.
8. Drop `message_1.json` (or select all `message_*.json` files together if paginated) onto the upload zone!
   - *Tip: You can also drop your WhatsApp `.txt` and Instagram `message_*.json` files together to analyze both platforms at once.*

---

## 🛠 Tech Stack

- **Framework**: [React 19](https://react.dev/) + [Vite 8](https://vitejs.dev/)
- **Styling**: [Tailwind CSS v4](https://tailwindcss.com/)
- **Animations**: [GSAP 3](https://greensock.com/gsap/) with [ScrollTrigger](https://greensock.com/scrolltrigger/)
- **Processing**: The analyzer entry point is [`src/lib/analyzerWorker.js`](src/lib/analyzerWorker.js), backed by the same session module used by the main-thread fallback.
- **Typography**: Fraunces, Manrope, Silkscreen, and Noto Sans Kannada, loaded through Google Fonts.
- **Deployment**: [Vercel](https://vercel.com)

---

## 🚀 Local Development

Use Node.js 24 LTS with npm. Clone the repository and install the locked dependencies.

```bash
git clone https://github.com/avinavkaushal/areuagoodcouple.git
cd areuagoodcouple
npm ci
```

Start the Vite development server:

```bash
npm run dev
```

Run unit tests:

```bash
npm test
```

Run the analyzer lint gate. It covers the app, the café launch boundary, and the browser regression script. It treats warnings as failures.

```bash
npm run lint:analyzer
```

`npm run lint` scans the entire repository, including the 3D scene and standalone developer scripts, which have existing lint errors.

Run the browser regressions using a current local Chrome or Chromium installation. The script builds the app, serves it on loopback, and uses synthetic exports. Set `CHROME_BIN` if the executable is in a custom location.

```bash
npm run test:browser
```

Build and preview locally.

```bash
npm run build
npm run preview
```

## Deployment

Deploy the repository with Vercel’s Vite preset. The build command is `npm run build` and the output directory is `dist`. The app and its analyzer worker are served as static assets. This checkout requires no application environment variables or server functions. [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)

---

## 📄 License

MIT © [Avinav Kaushal](https://github.com/avinavkaushal)
