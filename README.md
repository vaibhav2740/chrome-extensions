# chrome-extensions

Small Chrome extensions (Manifest V3). Load them unpacked; Pawnshot and Zeitnot are also being prepared for the Chrome Web Store.

| Extension | What it does |
|---|---|
| [Pawnshot](board-analyzer) | Floating liquid-glass analysis board with in-browser Stockfish 19 on any page. Reads the board from chess.com / lichess or scans one from any picture or YouTube video (on-device AI, nothing uploaded), can follow a video move by move (or shrink to just an eval bar beside it), shows the best move and lines, and lets you play moves on the panel board. Locks itself during live games and puzzles. Free plan plus a one-time Premium. |
| [Zeitnot](zeitnot) | Live World Chess Championship companion from the free Lichess broadcast: match score, win/draw/loss and title odds, ticking clocks, the stakes of each result, a toolbar badge, spoiler shield and optional alerts. No account, no keys. |
| [regqube-ai-player](regqube-ai-player) | **Krillion Bot** — AI sidekick for Krillion Puffer Party. Reads the category, lines up answers with Groq + Gemini, tracks what others said, and can play your turn automatically. Needs your own API keys (see its README). |

## Install any extension
1. `git clone git@github.com:vaibhav2740/chrome-extensions.git`
2. Open `chrome://extensions`, turn on **Developer mode**
3. **Load unpacked** and pick the extension's folder (e.g. `board-analyzer`, `zeitnot` or `regqube-ai-player`)

## License
GPL-3.0 (the Stockfish engine bundled in `board-analyzer` is GPLv3). Piece graphics are the cburnett set. The board scanner uses MIT-licensed parts (chessimg2pos models, ONNX Runtime Web); see `board-analyzer/scanner/NOTICE.md`.
