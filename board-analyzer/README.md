# Pawnshot: chess video analysis and position scanner

A floating, draggable analysis board for any page, powered by Stockfish 19 (lite, single-thread WASM) running entirely in your browser. It reads the position on chess.com and lichess, or **scans a board from any picture, screenshot or video (YouTube included)**, then shows the best move, evaluation and top lines in a clean liquid-glass panel. No server, nothing leaves your machine.

It is made for learning, not cheating: it **switches itself off while a game against another person or a rated puzzle is in progress** on chess.com, chesskid.com and lichess (see [Fair play](#fair-play)).

There is a free plan and a one-time Premium (Follow videos without a daily limit, deeper search, more board colours). How to publish it and sell Premium: [PUBLISHING.md](PUBLISHING.md). Privacy policy: [PRIVACY.md](PRIVACY.md).

## Install
1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and pick this folder (`~/personal/chrome-extensions/board-analyzer`; the folder keeps its old name)
4. Pin it via the puzzle-piece icon

## Use
- Click the extension icon (or **Alt+Shift+A**) on any normal web page to show/hide the panel. Drag the top bar to move it.
- **Snapshot**: reads the position from the page or the screen (see below), then shows the best move, eval and top lines.
- **Follow** keeps the panel in step with what you are watching:
  - on a chess.com / lichess analysis board or a finished game, it looks at the board four times a second and re-analyses when it changes (stepping through moves, or a game against the computer);
  - on a page with a video (YouTube and others), it watches the board in the video and plays each new move on the panel board, so the move list stays right. While all is well the button just says **Following**; a strip appears under the board only when there is something to say (no board on screen, behind the video, more than one board). The moves so far are listed under the board; click any move to go there (details in [Following a video](#following-a-video)). The free plan gets 10 minutes of it a day, counted only while the panel is on screen; Premium has no limit.
- **What is on the panel**: the board, the best move with its eval and the engine lines in one card, then **Follow** and **Snapshot**, then small buttons: back / forward, turn the board, edit, read a picture, and **•••** (More). The coloured button is the one to press: Follow where there is a video or a game to follow, Snapshot everywhere else. **More** holds what is needed now and then: a FEN box with **Analyze** (works on every site), the links, depth, number of lines, the plan and the gear.
- **Whose move it is** stands under the best move. Click it to change it. A picture has no "White to move" in it, but it often shows it all the same, from the very first Snapshot: by the two coloured squares of the last move, by the players' clocks (the one that runs is lit, as on chess.com), or because only one side can be to move. If none of that helps and the video is playing, Pawnshot watches the clocks beside the board for a few seconds and takes the one that ticks. Until then the line is amber with a question mark ("White to move?"): the likelier side according to a quick look by the engine, so that is the one to check (details in [Whose move it is](#whose-move-it-is)).
- **Move pieces** like on an analysis board: drag and drop, or click a piece then its destination. Legal moves show as dots, the last move is highlighted, and a picker appears for promotions. Either side can move (the turn follows the piece you move), so a wrongly guessed side-to-move never locks the board. **←** / **→** (or the undo/redo buttons) step through your moves. Playing a move pauses Follow so the page does not overwrite your line; press Snapshot to return to the real position.
- **Lichess / Chess.com / Copy FEN** (in More): continue the exact same position (with the side to move and board orientation you see) on the Lichess or Chess.com analysis board in a new tab, or copy the FEN. These links are built from each site's documented URL pattern.
- Header buttons: the corner-brackets button switches between the **full panel and a compact view** (a smaller board, the best move and one row of buttons: Follow, Snapshot, back, forward, turn; the choice is remembered), and the **eval-bar button** (or a double-click on the header) leaves only the eval bar, **×** hides it and stops everything. The panel opens near the top and always keeps itself fully on screen. Click the toolbar icon (or Alt+Shift+A) to bring it back.
- **Only the eval bar** ([evalbar.js](evalbar.js)): a slim glass bar that stands beside the board in the video, as tall as the board, and goes where it goes (theatre mode, full screen, scrolling). It follows by itself. Drag it anywhere and pull its lower end to resize it; drag it back to an edge of the board and it docks again. The symbol at its top says what it is doing (following, looking for the board, waiting for one, paused, off during a game, a problem); the last number stays, dimmed, while no board is on screen. Rest the pointer on it, or click it, for the best move, the depth and the buttons; double-click it to get the panel back. Its place is remembered, and on the next video the bar opens straight away.
- The gear (in More) opens the **settings page** (also in the extension's right-click menu → Options; after the install it opens once by itself with three steps to start and a position to try): panel **Style** (Auto / Glass / Basic; Basic is a solid panel that is lighter on weak devices or over playing video, Auto picks it for "reduce transparency" users and very low-end devices), board colours, compact view, default depth and lines, the keyboard shortcut, and the Premium key. Changes apply to open panels straight away.
- The panel resizes itself to fit; the glass frame follows the content.
- The design follows Apple's Human Interface Guidelines for [system experiences](https://developer.apple.com/design/human-interface-guidelines/system-experiences), mainly [Live Activities](https://developer.apple.com/design/human-interface-guidelines/live-activities), [widgets](https://developer.apple.com/design/human-interface-guidelines/widgets) and [controls](https://developer.apple.com/design/human-interface-guidelines/controls), as far as they make sense outside iOS: the eval bar is the smallest form and its details are the same thing enlarged, in the same order; every state has its own symbol and not only a colour; corners run parallel to the edge around them; no text is under 11 px; changed numbers roll in for a third of a second and nothing moves when nothing changed, or when the system asks for less motion.

## Snapshot: one button for the page, the video or the screen
**Snapshot** reads the position, whatever you are looking at:
- On chess.com and lichess it reads the page's own board data. That is instant and exact, and the only way to also know whose move it is, castling rights and en passant.
- On a page with a video (YouTube and others) it reads the current picture of the video itself, so the panel does not blink and nothing on top of the video gets in the way. If the site does not allow reading its video, it falls back to the screen.
- Anywhere else (articles, PDFs, a photo of a screen) it takes a picture of the whole screen, finds the board and reads it, then goes **straight to analysis**. No confirmation step. Shift+click always uses the screen.
- Capturing the screen needs one click on the toolbar icon on that tab first (Chrome's `activeTab` rule). The panel hides itself for a moment so it is not in the picture.
- Scans are free and unlimited on both plans, whatever they read.

A picture can be wrong, so the note under the board says what happened and what you can do:
- Squares the reader is unsure about get an orange dashed outline.
- **Edit** opens the edit mode (below). **Wrong way up** appears when the picture cannot say which side is at the bottom (a few pieces look the same either way up). **Select board** lets you draw a box around the board on the picture and read only that.
- If what was read cannot be a real position (a missing king, say) the editor opens on it so you can fix it. If no board is found at all you get a clear message instead of an empty board.

A picture from a file is the side option (the picture button): choose one, or paste or drop an image anywhere on the panel, and it is read the same way.

**Edit** (the pencil) works on any position, from the page, a FEN or a scan: the board becomes editable. Drag pieces anywhere (drop one off the board to remove it), or pick a piece or the eraser and tap squares. Choose who is to move and the castling rights (offered only where king and rook stand on their home squares). **Done** analyses it, and Undo brings back the previous position. Done stays disabled while the position is impossible (missing king, pawn on the last row, side not to move in check...).

How reading a picture works and what to expect:
- A drawn board (a diagram, a site's board, the board in a video) is found by its own grid first: `scanner/grid.js` looks for the 7×7 lattice of points where four squares meet, with plain arithmetic and no neural network, and returns the board's edges to within a pixel. That is what keeps a webcam, an eval bar or a filmed wooden board next to the diagram out of the read, and it works for small boards too (down to about 70 pixels wide). Only when no such grid is found (a photo at an angle, a 3D board) does the neural board finder take over.
- It happens on your device: the `scanner/` folder holds two small neural networks (about 46 MB in total, the open-source [chessimg2pos](https://github.com/mdicio/chessimg2pos) v2 models shrunk to 8-bit) and ONNX Runtime Web. Nothing is uploaded and no account or key is needed.
- It runs in a background worker that is shut down after two idle minutes, so the memory (a few hundred MB while it runs) is only held while you scan. A scan takes about a second on a normal computer; the first one also loads the models.
- Checked offline on 50 still frames taken from real chess videos and broadcasts (commentary with a webcam, tournament streams with player cameras and a filmed board, small boards, no board at all): the grid finder found every one of the 39 drawn boards exactly and nothing in the 11 frames without one, and the reader then read all 39 with no unsure square. Those frames are not in the repo; `test/grid.test.mjs` covers the same cases with synthetic pictures. Real photos at an angle are still the hardest case. Treat the result as a suggestion and check the outlined squares.
- If the worker cannot start (some locked-down browsers), the same code runs on the page instead.
- Licences and how the models were made: `scanner/NOTICE.md`, `scripts/quantize-models.py`.

### Whose move it is
In this order; the first that answers wins:
1. **The last move's two coloured squares** (`scanner/lastmove.js`): who moved, so the other side is to move.
2. **The lit clock** (`scanner/clock.js`, `clockGlow`): two lines of digits of the same size at the right end of the board, one above and one below, one clearly paler than the other. Clocks that are equally bright (most broadcasts) say nothing.
3. **Only one side can be to move**: the other king is in check, or it is the starting position.
4. **The clock that ticks** (`ClockWatch`), in a playing video: about three small grey pictures a second of the board and its surroundings, for at most nine seconds. A clock counts when it changes three times a second apart while its counterpart at the other end of the board stands still; cameras, chats and counters without a counterpart do not.
5. Until one of these answers, **the engine's lean**, marked as a guess: both sides are searched to depth 9 (a few milliseconds each) and the one for which the game is closer to level is taken.

Measured offline: on 30 boards from real videos the coloured squares answered 16 and the lit clock 10, and in the 6 where both spoke they agreed. The engine's lean was right in 401 of 555 positions from real games (72%; a fixed guess is right about half the time). The ticking clock has only been tried on drawn pictures (`test/clock.test.mjs`), not on a real playing video.

## Following a video
Running the board reader (a neural network) on every picture would be slow: about a third of a second per read on a fast laptop and more on a weak one, so quick moves would merge and the fan would spin. Follow avoids it:
- The page looks at a small picture of just the board (160×160 pixels) about nine times a second. That is cheap and needs no AI.
- Only the board itself is watched: a webcam or a chat right beside it does not hold a move back. A pop-up moving over a few squares (a gift on a stream) does not either: a move on the squares in plain sight is played, one that comes from underneath waits until it can be seen.
- When the pieces have moved and the picture has settled (about 0.1 to 0.2 s), the new picture is compared square by square with the last known position, and the legal move that explains the change is played. That takes about a millisecond. Highlights of the last move, coordinates and small video noise are ignored.
- The board reader runs only at the start, when that comparison is unsure (an arrow drawn on the board, a hand or cursor over a square, a promotion, a cut to another game), and every few moves during a quiet moment to double-check. If the check disagrees, the unconfirmed moves are taken back and the right ones found.
- Turning Follow on always looks at the video afresh and finds the board by its grid, so the small picture is cut exactly on the board's edges. The board that is followed gets a green outline over the video for a moment, so you can see what was picked.
- Premoves are not taken for moves. chess.com draws them as if they had been played, on red squares: the board and the score stay with the real position, and the premove is a red arrow until it is played or cancelled. A piece held ready in the hand is not a move either, so the opponent's move shows at once. In a Snapshot a premove is taken back when the picture proves what it covers; otherwise a note says so and one click does it. (lichess leaves the piece where it is, so there is nothing to undo.)
- Moves too quick to see one by one are worked out from the position: up to 4 half-moves are filled in from the two positions on either side.
- Going back in the video goes back in the move list. **←** looks back through the game while new moves keep arriving; **→** at the end catches up. The move list under the board does the same with a click, the strip then says how many moves behind the video you are, and **Catch up** returns to it.
- A game does not turn around between two moves: once it is known which side is at the bottom, a single read that sees it the other way up is not believed unless the position then follows on.
- Broadcasts cut away from the board. When the small picture no longer shows a board's grid, Follow stops reading (it never guesses moves from a camera view), says **No board on screen**, and looks at the whole video about once a second with the grid finder alone until a drawn board is back, wherever it now is. The position and the move list are kept meanwhile, and the moves played in between are filled in.
- An empty board (before a game) shows **Empty board · waiting for the game**; the starting position after it, or after a jump, begins a new move list.
- When the video shows more than one drawn board (a multi-board broadcast), **Next board** in the strip follows the next one. A filmed real board is not a drawn board and is ignored.
- On a weak computer it looks less often, and it looks rarely while the video is paused.
- Videos from a live camera or a screen share are never read (fair play).
- If the wrong thing is picked anyway (a board style whose grid is not found), press Snapshot, then **Select board** and draw a box around it: Follow then watches that area.

On synthetic test boards (5 piece sets, highlights, arrows, noise, a box found 30% off) every move is found or handed to the reader; none is played wrong. The same comparison was run offline on the real frames above, making each legal move by moving the piece's picture inside the frame: 870 of 871 moves were found, one was handed to the reader, none was played wrong. None of this was run in a real browser on a playing video, so check it on a few videos before relying on it.

## Fair play
Engine help against another person is cheating on every chess site ([chess.com's fair-play policy](https://www.chess.com/legal/fair-play)). Pawnshot locks itself, and every way of reading the board (page, video, screen, Follow), while:
- a game against another person is in progress on chess.com or chesskid.com (play, live, daily, variants pages) or on lichess and lichess-like sites, your own or one you are watching;
- a rated puzzle is being solved (chess.com rated puzzles and lichess training until the puzzle is finished; Rush, Battle, Streak, Storm and Racer throughout). When it is finished the lock lifts within two seconds and the panel follows the page's board, so stepping back shows what the engine thinks of each move. On chess.com this is read from the words on the page ("Solved", "Incorrect", and no "White to move" or Hint any more), so with chess.com in another language it stays locked.

It stays open for games against the computer (chess.com bots and coach, lichess's Stockfish), finished games, game review, analysis boards, lessons, practice puzzles and broadcasts.

Whether a chess.com game is over comes from the page's own game object (its result is `*` until the game ends), read again at every Snapshot, so the lock lifts the moment the game ends. Class names on the page are only the fallback, because chess.com renames them. Where people play it still fails closed: if nothing says the game is over, it stays locked. While locked, the whole panel is off on that tab (FEN, pictures and the links too). The rules are in `fairplay.js`.

## Free and Premium
| | Free | Premium |
|---|---|---|
| Analysis board, chess.com / lichess boards, Follow on those boards, edit, links | ✓ | ✓ |
| Picture scans (video, screen, file, paste) | unlimited | unlimited |
| Follow a video | 10 minutes a day | unlimited |
| Depth / lines | 20 / 3 | 30 / 5 |
| Board colours | 2 | 6 |

Limits live in `plan.js`. Premium is a licence key sold through Gumroad (`license.js` also supports Lemon Squeezy); the shop is set in `premium-config.js` (until it is filled in, the settings page says "Premium is coming soon"). The key is checked with the shop when it is entered and then about weekly (`license.js`); Premium keeps working offline for 30 days. To try Premium features without a key, an **unpacked** copy has a "Developer: turn on Premium" switch on the settings page (it does nothing in a store install).

## How the position is read from chess.com and lichess
- chess.com: piece elements (`.piece.wp.square-52`) from the board DOM, plus the page's own `game.getFEN()` (read in the page's JS world) for turn, castling and en passant when it matches what is displayed.
- lichess: piece positions from `cg-board`, plus `lichess.analysis.node.fen` on analysis pages.
- If only the DOM is available, side to move comes from the last-move highlight and castling rights are guessed from home squares. Click the side to move under the best move to change it.

## Permissions
`activeTab` (act on the tab where you click the icon, also what allows the screenshot), `scripting` (insert the panel and read the page's own board object) and `storage` (your settings and, on the free plan, today's minutes of Follow on a video). Optional: `api.gumroad.com`, asked for only when you enter a Premium key, to check it. No other network requests, no analytics.

## Development
```
npm install      # jsdom and pngjs, tests only
npm test         # panel UI, scan sheet, board finder, the real models on test pictures, fair play / plans / video (about 40 s)
npm run pack     # ../pawnshot-<version>.zip for the Chrome Web Store (no tests, node_modules or store docs)
```
The tests run offline in jsdom; they do not open a real browser, so the fair-play markers on the live chess.com and lichess pages and video reading on YouTube still need a check by hand (list in [PUBLISHING.md](PUBLISHING.md#7-check-on-real-pages-before-submitting-you)).

Where things are: `panel.js` wires the panel together. `content.js` is the page side (the panel frame, reading the page's board, the video and Follow on it) and `fairplay.js` decides when it is locked. `options.*` is the settings page; `plan.js`, `license.js` and `premium-config.js` are the Free/Premium side. Small modules do one job each: `engine-client.js` (Stockfish), `board-view.js` (drawing the board), `editor.js` (edit mode), `scan-flow.js` (capture and read), `crop-ui.js` (select the board), `links.js`, `settings.js`, `notation.js`. The reader itself is in `scanner/`: `grid.js` (finds a drawn board by its grid), `core.js` (pure JS pipeline), `engine.js` (ONNX Runtime), `runner.js` + `worker.js` (browser decoding and worker), `client.js` (what the panel talks to). `test/fixtures/` holds a few synthetic boards with their answers.

## Notes
- After editing any file, hit the reload icon on the extension card, then refresh the page.
- Doesn't work on `chrome://` pages, the Web Store or the built-in PDF viewer.
- Chess.com and lichess forbid engine help in live games against real opponents. Pawnshot locks itself there (see Fair play); use it for analysis, review, videos and games you aren't playing.

Pieces: lichess's cburnett set (`pieces/`), GPL-compatible, same as lichess's default look.
