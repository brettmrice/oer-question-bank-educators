# Laboratory Science OER Question Bank

A free, open-access Open Educational Resource (OER) question bank and quiz-building web application designed for **laboratory science educators**, licensed under **CC0 1.0 Universal (Public Domain)**

## Use It Right Now (No Installation Needed)

**Live web apps:**
- **Portal Landing Page:** [https://mlsascp.prof](https://mlsascp.prof)
- **Educator App:** [https://educators.mlsascp.prof](https://educators.mlsascp.prof)
- **Learner Practice & Course Portal:** [https://learners.mlsascp.prof](https://learners.mlsascp.prof)

You do **not** need to install any software, know how to code, or create an account to use the question bank:

- **Private by default:** Your quizzes, saved questions, custom edits (remixes), search history, and practice attempts stay in your own browser on your device
- **Free forever:** There are no subscriptions, paywalls, or logins required to browse, build quizzes, or export exams
- **Optional GitHub sign-in:** If you choose to sign in with GitHub, you can bring over your saved browser work into a signed-in workspace and participate in optional community feedback (reporting errata, discussing questions, or sharing pre-built quizzes)

## What You Can Do

- **Browse, Filter & Smart Search:** Filter questions by discipline, topic, and certification content guideline. Search by keyword, or opt into meaning-based (semantic) search to find conceptually related questions even when the exact wording differs
- **Build Balanced Quizzes:** Organize multiple quizzes in one workspace, track topic coverage with live blueprint balance meters, and edit or remix questions locally for your own courses
- **Export to Your LMS or Classroom:** Download quizzes with one click in ready-to-use formats:
  - **D2L Brightspace** (CSV import and course package)
  - **QTI** (for Canvas, Blackboard, and other compatible LMS platforms)
  - **Aiken** (plain-text quiz import format)
  - **Microsoft Word (`.docx`)**
  - **Printable exams and answer keys**
- **Pre-Built Quizzes, Student Self-Practice & Adaptive Exams:** Share read-only self-practice links with students, remix curated pre-built quizzes into your own workspace, or run adaptive exam simulations with score reports
- **Linked Courses, Assignments & Anonymous Benchmarks:** Educators with verified institutional emails (`*.edu` or NAACLS-affiliated domains) can create courses with invite codes, assign quizzes to learners, export **D2L Brightspace** and **Canvas** gradebook CSVs, and view de-identified anonymous peer benchmarks (minimum sample threshold `n ≥ 10`)
- **Optional Community Collaboration:** Suggest corrections (errata), join question discussions, or submit pre-built quizzes for other laboratory science educators via GitHub

## Run Your Own Copy (No Coding Experience Required)

You do not need to run this project yourself to use it—most educators should simply visit [https://educators.mlsascp.prof](https://educators.mlsascp.prof). If you would like your own copy to experiment with or customize, choose either option below

### Option A: Run on Your Own Computer

This runs the web app on your computer while connecting to the public, hosted question bank—no database setup required

1. **Install Node.js (one time):**
   Download and install the **LTS** (Long-Term Support) version from [https://nodejs.org](https://nodejs.org). Node.js is a free tool that lets your computer run modern web apps

2. **Download this project:**
   - **Easiest (no extra tools):** Near the top of this repository page on GitHub, click the green **Code** button, choose **Download ZIP**, and unzip the downloaded folder somewhere easy to find (like your Documents folder)
   - **Or, if you have Git installed:**
     ```bash
     git clone https://github.com/brettmrice/mls-oer-question-bank.git
     cd mls-oer-question-bank
     ```

3. **Connect it to the hosted question bank:**
   Inside the project folder (the same folder that contains `package.json`), create a plain text file named `.env.local` with this single line:
   ```env
   VITE_DATA_BASE_URL=https://data-educators.mlsascp.prof
   ```
   > **Why this matters:** Without this file, local mode looks for a separate local data server on your computer instead of the public question bank
   >
   > *Tip on Windows:* In Notepad, choose **Save as type: All Files** and name it `.env.local` (with the leading dot and no `.txt` at the end)

4. **Open a terminal in the project folder:**
   - **Windows:** Open the project folder in File Explorer, click the address bar, type `powershell`, and press **Enter**
   - **macOS:** Right-click the project folder in Finder and choose **New Terminal at Folder** (or open Terminal and type `cd ` followed by dragging the folder into the window, then press **Enter**)

5. **Install dependencies (first time only) and start the app:**
   Type these two commands one at a time, pressing **Enter** after each:
   ```bash
   npm install
   npm run dev
   ```
   When it finishes starting, hold **Ctrl** (or **Cmd** on macOS) and click the `http://localhost:5173` link shown in the terminal, or copy it into your web browser. Leave the terminal window open while you use the app; press `Ctrl + C` when you are done

*(Optional)* If you want to create a ready-to-host production build instead of the live preview server, run `npm run build` (which creates a `dist/` folder) and `npm run preview` to inspect it locally

### Option B: Host Your Own Free Copy on GitHub Pages (No Terminal Needed)

If you have a free GitHub account, you can publish your own copy directly in your web browser:

1. Sign in to GitHub and click **Fork** near the top-right corner of this repository to make your own copy
2. In your new forked repository, open **Settings → Pages**
3. Under **Build and deployment**, set **Source** to **GitHub Actions**
4. Open the **Actions** tab (click **I understand my workflows, go ahead and enable them** if prompted)
5. Select **Deploy Static SPA to GitHub Pages** in the left sidebar, click **Run workflow**, and confirm

GitHub will build and publish your copy for free using the public question bank data (`https://data-educators.mlsascp.prof`)

## For Developers & Technical Contributors

Under the hood, this is a zero-cost, static-first application combining a dual-mode React 19 + TypeScript + Vite single-page app (`src/` for educators and `src/learner/` built via `--mode learner`), client-side DuckDB-WASM querying over ZSTD-compressed Parquet shards cached in the browser Cache API with SHA-256 verification, gzipped `int8` quantized embeddings (`vectors/*.vec.bin.gz`), a Python ETL pipeline (`pipeline/`), a local HTTP `206 Partial Content` testing harness (`local.py`), and two optional Cloudflare Workers: a stateless GitHub OAuth relay (`workers/github-oauth-relay/`) and an optional D1-backed Learner API (`workers/learner-api/`)

For the architecture diagram, data pipeline, local ETL harness, testing commands, environment variables, optional GitHub/Giscus setup, and CI/CD workflows, see the **[Developer & Architecture Guide](docs/DEVELOPER.md)**

## License

This project is dedicated to the public domain under **CC0 1.0 Universal**. See [LICENSE](LICENSE) for details
