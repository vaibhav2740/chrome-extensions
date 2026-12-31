# Publishing Pawnshot and selling Premium

Everything needed to put Pawnshot on the Chrome Web Store (and Edge Add-ons) and start selling Premium.
Steps marked **(you)** need your accounts; the code side is done.

## 1. What is free and what is Premium

| | Free | Premium |
|---|---|---|
| Analysis board, Stockfish 19 on the device | ✓ | ✓ |
| Read chess.com / lichess boards (exact, with turn and castling) | ✓ | ✓ |
| Picture scans (video frame, screenshot, file, paste) | Unlimited | Unlimited |
| Follow a chess.com / lichess board | ✓ | ✓ |
| **Follow a video** (the board keeps up with the video by itself, move by move) | 10 minutes a day | Unlimited |
| Search depth / lines | 20 / 3 | 30 / 5 |
| Board colours | 2 | 6 |
| Edit position, FEN, open on Lichess / Chess.com, compact view | ✓ | ✓ |

Why this split:
- The market leader (chessvision.ai) gives its extension's scans away free and without a limit. A scan limit would
  only cost us installs and reviews, so scans are unlimited.
- Following a video by itself is the one thing the others don't do, so that is what Premium sells. 10 free minutes a
  day is about one typical game-analysis video: enough to see it work and get used to it. People who watch long
  streams or many videos are the ones who pay. The minutes count only while the panel is on screen and the tab is
  visible.
- Nothing costs us money per user (it all runs on the device), so Premium has no running costs.

The numbers live in `plan.js` (`FREE_LIMITS`, `PREMIUM_LIMITS`, `THEMES`): change them there.

**Price: one-time, no subscription. $6.99 lifetime at launch, $9.99 once there are about 20 reviews.**
- chessvision.ai's membership is $5.99 a month or $45.99 a year and ScanChess is $4.99 a month or $29.99 a year
  (third-party figures; check their sites). "Pay once, $6.99, no account" is an easy yes next to those, and it is
  fair because Pawnshot has no servers to pay for.
- Under $10 is an impulse buy. Gumroad keeps about 10% + 50¢, so $6.99 leaves you about $5.80 before payout fees.
- Don't start with a subscription: a monthly fee for a tool that costs nothing to run invites "greedy" 1-star reviews,
  and renewals and refunds add work. For a launch push, use a discount code (say 30% off for the first week) rather
  than changing the price.
- Honest expectations: browser extensions usually convert 1–3% of active users to paid. At 5,000 weekly users and 2%,
  that is about 100 sales, around $600, then a trickle as new people install. More than pocket money needs tens of
  thousands of users, and those come from a good demo and reviews (section 6), not from the price.

**Honest caveat:** Pawnshot is GPL-3.0 (it has to be, because it ships Stockfish) and the repo is public, so anyone may
build a copy without the paywall. That is allowed and normal for GPL software; people pay for the convenience of the
store version, updates and support. Don't add licence terms that forbid redistribution (the GPL doesn't allow that).

## 2. Payments: Gumroad (done)

Premium is sold on Gumroad (Lemon Squeezy was not taking new sign-ups): https://vaibhavster44.gumroad.com/l/pawnshot,
$6.99 one-time, licence keys on. `premium-config.js` holds the checkout link and the product ID, and the manifest's
only optional host permission is `https://api.gumroad.com/*`. Gumroad is the merchant of record (it charges sales
tax / VAT for you) and keeps about 10% + 50¢ a sale; check its pricing page.

Good to know about Gumroad keys:
- Every activation uses up one of the key's uses, and removing a key from a browser does not give it back (Gumroad
  has no per-browser slots). `maxActivations` is 5 so that a buyer who reinstalls a couple of times is not locked out.
  If someone does run out, the simple fix is a fresh key: a 100%-off code for a new "purchase".
- Checking a key by hand with Gumroad's verify API also uses one up, unless the request sends
  `increment_uses_count=false`.
- Never put a real key in the repo, the listing, a screenshot or a public post. For the store's reviewers, make a
  separate key (section 3, Test instructions).

How it works for a buyer: ••• → ★ Premium in the panel → settings page → **Get Premium** (opens the Gumroad page) → the key
arrives by email → paste it → Chrome asks once for permission to talk to api.gumroad.com → Premium is on. The key is
re-checked about weekly; offline use keeps working for 30 days. A refunded or disabled key turns Premium off at the
next check. For testing features without a key, the settings page of an **unpacked** copy has a
"Developer: turn on Premium" switch (it does nothing in a store install).

## 3. Chrome Web Store dashboard, tab by tab (you)

One-time developer registration fee: **$5** (done). Edge Add-ons is free to publish on.

**Before you can submit:** 2-Step Verification on for the Google account, contact email verified, publisher name, and a
physical address (asked of items that sell something). A new publisher may have two published extensions.

**The short way:** `python3 scripts/release-folder.py ../../pawnshot-release` (any folder) builds the package, the artwork,
demo pages to photograph, double-click files for every shot, and `fields.html`: each text below with a Copy button.

**From January 2027** Google changes the Privacy tab (an "I do not collect any user data" choice, an "Other user data"
type, and a privacy policy for everyone). Read any new question there before answering.

**Package:** `npm test` (every suite must pass), then `npm run pack` → `../pawnshot-2.4.1.zip` (~35 MB). Upload it to
the item (Package → Upload new package) and submit it for review again; the version must be higher than the live one
(2.3.4 has been live since December 2026). New since 2.2.0: whose move it is from the first look (last-move colours, the players' clocks), Follow
plays moves sooner and no longer says it is behind when it is not, and eval bar and panel follow Apple's guide for
system experiences. 2.3.1: the panel no longer turns white on dark sites such as X. 2.3.2: a finished rated puzzle
on chess.com can be analysed. 2.3.3: the engine runs on lichess's puzzle, game and analysis
pages too (they isolate themselves, and Chrome refused the engine there). 2.3.4: new icon. 2.4.0: premoves and
pieces held ready are not taken for moves, so the other side's move no longer waits for them.
2.4.1: new settings and welcome page.

**Store listing:**

| Field | What to put |
|---|---|
| Title, Summary | come from the package; nothing to type |
| Description | paste all of `store/description.txt` (keep the "Fast enough for blitz" sentence only if section 7 bears it out) |
| Category | **Education** (it is a learning tool, which also fits the fair-play story); Tools if you prefer |
| Language | English |
| Store icon | `store/icon-128.png` |
| Global promo video | the YouTube link of the demo (section 5) |
| Screenshots | `store/screenshots/1-…5-….png`, in that order (section 5) |
| Small promo tile | `store/promo-small-440x280.png` (items without one are listed after items that have one) |
| Marquee promo tile | `store/promo-marquee-1400x560.png` (only used if Google features the item) |
| Official URL | leave empty: it needs a website you have verified in Google Search Console |
| Homepage URL | `https://github.com/vaibhav2740/chrome-extensions/tree/main/board-analyzer` |
| Support URL | `https://github.com/vaibhav2740/chrome-extensions/issues` |
| Mature content | No |

**Privacy:** section 4.

**Distribution:** Visibility **Public**, **All regions**.

**Test instructions** (optional, but Google suggests it for paid features, so the reviewer can try Premium):

```
No account is needed. Click the toolbar icon on any page to open the panel.
Free features: Snapshot on a chess video or picture, the analysis board, chess.com / lichess boards.
Premium (unlimited Follow on a video, depth 30, 5 lines, more board colours) is unlocked with a Gumroad licence key:
panel "..." (More) -> gear icon -> settings page -> "Plan" -> paste the key -> Activate. Chrome then asks once for permission
to contact api.gumroad.com, which checks the key.
Test key: <a separate key made for the reviewers, not your own>
Fair play: the panel locks itself on a chess.com or lichess game in progress against another person ("Game in progress"); that is intended.
```

**Account → trader status (EU):** you declared Non-Trader. The EU rule says a trader is someone acting "for purposes
relating to [their] trade, business, craft or profession", and Pawnshot sells Premium, so the safer reading is
Trader. A trader's name, phone number and address are verified and shown to EU users on the listing, which is the
privacy cost. The purchase itself happens on Gumroad (the merchant of record), so the case is not clear-cut either
way; Google leaves the declaration to you. Decide before submitting: switching later is allowed.

## 4. Privacy tab

- **Single purpose:** "Shows a chess analysis board on web pages: reads a chess position from the page, a video or a
  picture and analyses it with an on-device chess engine."
- **activeTab:** "To read the chess position or take a screenshot of the tab, only after the user clicks the toolbar
  icon on that tab."
- **scripting:** "To show the analysis panel on the tab the user opened it on, and to read the chess site's own board
  data there."
- **storage:** "To remember the user's settings, the Premium licence status and, on the free plan, how many minutes
  of video following were used today."
- **Host permission (optional, api.gumroad.com):** "Requested only when the user activates a Premium licence key, to
  check the key with Gumroad, the shop that sold it."
- **Remote code:** No.
- **Data usage:** Google counts data that is only processed on the device too, so tick:
  - **Website content**: the board on the page, the video picture or a screenshot is read to find the position
    (on the device; nothing is sent anywhere);
  - **Authentication information**: the Premium licence key, sent only to Gumroad to check it;
  - **Personally identifiable information**: the buyer's email address that Gumroad returns with a valid key, shown
    on the settings page and kept only on the device.
  Nothing else. Then tick the three certifications (not sold, not used for unrelated purposes, not used for credit).
- **Privacy policy URL:** `https://github.com/vaibhav2740/chrome-extensions/blob/main/board-analyzer/PRIVACY.md`

## 5. Screenshots, demo video and artwork (you)

Ready in `store/` (redo them with `python3 scripts/store-art.py`): `icon-128.png` (also the package icon now:
96 px of artwork with 16 px clear around it, as the store asks), `promo-small-440x280.png`,
`promo-marquee-1400x560.png`. They show the Opera game just before Morphy's Qb8+.
The pictures behind them are in `store/art/` (made with ChatGPT, without text or a position; the script adds those).

**Screenshots** (5, 1280×800, no transparency). `scripts/store-shot.py` sizes the Chrome window, captures it at the
exact size and adds a caption band over Chrome's tab bar:

1. Build the release folder (section 3) and double-click `Start server.command`. Its pages are our own, made to look like a
   lesson site: `demo.html` plays
   Morphy's Opera game (made by `scripts/store-demo.py`) and stops by itself at two good positions, `article.html` has a
   diagram to scan. No channel, face or stream of anybody else is in the advert.
2. Make a **new Chrome profile** without an account, load the unpacked `extension` folder there and pin the icon: no other
   tabs, email or licence key can show. Hide the bookmarks bar (Cmd+Shift+B).
3. `Window size.command` once, then set up each scene and double-click its file. Chrome comes to the front and the picture
   is taken 4 seconds later (`python3 scripts/store-shot.py <name> "<caption>" --delay 8` for more time).

| # | Scene | File |
|---|---|---|
| 1 | `demo.html`, Follow on, "Play to move 15": move list, eval bar and the best move Qb8+ | `Shot 1-follow` |
| 2 | `article.html`, panel after Snapshot with the lines showing | `Shot 2-snapshot` |
| 3 | `demo.html`, Follow on, "Play to move 8", then only the eval bar, docked beside the board | `Shot 3-bar` |
| 4 | https://lichess.org/training, not signed in: "Puzzle in progress" (no need to play a real game for it) | `Shot 4-fairplay` |
| 5 | ••• → ★ Premium: what Premium adds (not the settings page: an unpacked copy shows its developer switch there) | `Shot 5-plans` |

**Demo video** (worth doing: it is the most convincing thing on the page). 30–60 s, uploaded to YouTube as Public,
then the link goes in "Global promo video". `Record video.command` records the same window for 60 seconds (with clicks
shown) to `upload/demo.mov`; Cmd+Shift+5 works too. On `demo.html`, with the panel open: click Follow video, Play all, wait
for the quick run of moves (at 20 s) to go by, then shrink the panel to the eval bar.

## 6. How Pawnshot competes, and after publishing

Who is there (checked November 2026):
- **chessvision.ai**: the leader, about 100K users and 4.6★ from about 780 ratings. Its extension scans are free and
  unlimited: pause, scan, get the analysis. The picture is read on its server. It also has phone apps and an ebook
  reader; membership $5.99 a month or $45.99 a year (third-party figures).
- **ScanChess**: picture scans with credits, $4.99 a month or $29.99 a year, nothing for video.
- A few small ones (ChessRadarPro, which is paid; ChessInsights AI; ChessExpert).

Don't fight chessvision.ai on scanning: it has years of reviews and a reader trained on far more real pictures. Win
where it is not:
1. **Follows a video by itself, move by move.** None of the others say they do. Lead with it everywhere: the name, the
   first screenshot, the demo video, every post.
2. **Private and offline.** Nothing uploaded, no account.
3. **Pay once.** No subscription.
4. **Fair play built in**, which matters to communities that ban cheating tools.

Weak spots, and be upfront about them: new, with no reviews yet; no phone app or ebook reader; a 35 MB download; Follow
is tested on synthetic boards, not yet on many real videos.

After publishing:
- **Edge Add-ons** (free): https://partner.microsoft.com/dashboard/microsoftedge → upload the same zip. Fewer
  competitors there.
- **Reviews move the ranking most.** Ask the first users directly (friends, the people who reply to your posts).
- Post where learners are: r/chess and r/chessbeginners (as "I made a free tool that follows chess videos; it locks
  itself during live games"), chess Discord servers, and the demo video as a YouTube Short. Read each community's rules
  on self-promotion first.

## 7. Check on real pages before submitting (you)

These can only be checked in a real browser, which I don't drive for you:

- **Fair-play lock** on chess.com: start a 1-minute game against a person: the panel must show "Game in progress"
  and Snapshot must do nothing. When the game ends the lock should lift within two seconds, and stay off in game
  review. A game against a bot must not lock at all. Also check lichess: an ongoing game against a person, one against
  Stockfish (not locked), a finished one, /analysis, a puzzle (locked until solved).
- **Engine on lichess**: open the panel on https://lichess.org/analysis and on a finished puzzle. A best move must appear,
  never "Engine error: failed to load". Then Shift+click Snapshot there: the picture reader must work too.
- **Rated puzzle** on chess.com: locked while you solve it. Within two seconds of "Solved" the panel should come back,
  showing the board; step back with chess.com's arrows and the best move should appear. The next puzzle locks it again.
  Try one you get wrong as well: if it stays locked then, send me a screenshot.
- **Video frames** on YouTube: Snapshot on a paused chess video should not blink the panel. On a site that forbids
  reading its video it falls back to a screenshot.
- **Follow video, normal speed**: a few minutes on a game-analysis video. Watch the moves arrive; going back in the
  video should go back in the move list. Full-screen the video too (needs Chrome 133+ for the panel to come along).
- **Follow video, blitz and bullet**: a streamer's screen with a big board, for a few minutes. Count missed or wrong
  moves. A wrong move should fix itself within a few seconds (the reader double-checks in quiet moments). Note
  whether the laptop gets hot. Send me what goes wrong, with the time in the video.
- **Premoves and held pieces**: a bullet or blitz stream on chess.com. When the streamer premoves, the pieces on the
  panel should stay where they really are, with a red arrow for the premove and "premove …, not played yet" in the strip;
  the arrow goes when it is played or cancelled. When the streamer holds a piece ready and the opponent moves, that move
  should show at once, not when the piece is put down. A miss: send me a screenshot of the stream with the panel.
- **The eval bar**: press the bar button in the header on a playing video. The bar should stand beside the board, as tall
  as the board, and stay there in theatre mode, full screen and while scrolling. Leave it for a few minutes and compare
  its number with the full panel (double-click the bar). Drag it away and back to the board's edge: it should dock.
- **Whose move**: Snapshot in the middle of a video game. "White to move" / "Black to move" under the best move should be
  right; an amber "?" means Pawnshot is guessing. Try a stream with chess.com clocks (right at once, no "?") and a
  broadcast whose clocks look the same (keep it playing: the "?" should go within about five seconds, and the side should
  be the one whose clock runs). If a clock is read wrong, send me a screenshot with the board and both clocks.
- **Never behind**: Follow a video from its start without touching the panel. The strip under the board should not say
  "Behind the video" at any time; moves should show within a fraction of a second, with a webcam or chat beside the board
  as well.
- **Dark sites**: open the panel on x.com (dark mode) and on YouTube in dark and light theme. The panel must be dark glass
  with readable text and a visible Snapshot button on all of them, never white.
- **The look**: rest the pointer on the eval bar in all its states (following, "No board on screen", paused). The details
  should read in the same order as the bar, nothing should be cut off with a long move such as exd8=Q+, and a new number
  should roll in once without flicker. Then switch on "Reduce motion" in the system settings: nothing should roll.
- **Commentary video with a webcam** (the case that used to go wrong): turn Follow on at the starting position. A
  green outline should flash exactly around the board in the video, the button should say "Following", and the panel
  should show the starting position.
- **Broadcast with a filmed board and a small diagram**: a tournament stream. Follow should outline the drawn
  diagram, not the real board. When the stream cuts to the players the strip should say "No board on screen" and the
  position should stay; when the diagram is back the strip should go away and the moves should fill in. With two diagrams
  on screen, **Next board** should switch between them. If a diagram is never found, send me a screenshot of it
  (that board style needs adding to the tests); meanwhile Snapshot → **Select board** still works.
- **Move list**: click a move in the list while the video goes on: the strip should count "N moves behind" and
  **Catch up** should return to the video's position.
- **Free minutes**: on the free plan, Follow a video and check that the plan line (in •••) counts down and that Follow stops
  with the Premium sheet when the 10 minutes are used.
- **Licence**: one real (100%-discounted) purchase, activate, remove, activate again.
- **Low-end check**: if you have an old laptop or Chromebook, open the panel on a playing video with Basic style and
  Follow on.
