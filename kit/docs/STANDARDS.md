# Standards

These are the patterns the overlays in this set follow, written down so a new overlay, or a change to an old one, can follow them too. Where an older overlay differs, that is said plainly under [Known differences](#known-differences).

## Style presets

Every overlay offers the same twenty-two presets, with the same colours and fonts, in the same order, under a setting called `themePreset` whose default is `midnight` (Midnight blue). The last choice is `custom`, which uses the overlay's own colour pickers and font instead. The colour pickers are ignored for every other choice.

The table lives in [`src/presets.js`](../src/presets.js). Each overlay holds a generated copy in its widget, in the shape its own code reads, and the sync tool keeps the two in step.

### Contrast

Every preset has to meet these, which `overlay-kit check-contrast` checks and CI enforces:

| What | Needs | Why |
| --- | --- | --- |
| Text against its panel | 4.5 or better | WCAG AA for body text. |
| Accent against its panel | 3.5 or better | The accent colours headings, big numbers and bars, which are large. |

A see-through panel sits over whatever is on stream, which is not known, so it is tried over both a dark and a light backdrop and the worse result counts.

### Pride presets

The seven pride presets (rainbow, trans, bi, pan, non-binary, lesbian and ace) are designed from the stripes of their flags, taken from each flag's published design.

- The panel's background is the flag as a soft gradient, with a scrim over it. The scrim is the weakest one that keeps the text at 4.6 or better against every stripe, worked out in `designPanel`, in white or dark text as the flag needs. Trans, bi and pan need no scrim. A flag with a black stripe, such as ace and non-binary, needs a lighter wash.
- A plain solid colour stays as the fallback, so anything that only understands a colour is unaffected.
- A bar is striped like the flag, with a thin dark outline so a pale stripe keeps its edge, and only the pride presets get either.
- A wheel's slices and a poll's options take their colours from the stripes in order.

## Settings

A setting that more than one overlay needs has the same name, label and group everywhere.

| Setting | Meaning |
| --- | --- |
| `command` | The command word, for example `!count`. |
| `whoCanManage` | `broadcaster` or `mods`. The broadcaster can always manage. |
| `title`, `showTitle` | The heading text and whether to show it. |
| `themePreset` | One of the presets above, or `custom`. |
| `fontFamily` | A Google font, used when the preset is Custom. |
| `weight`, `radius`, `pad` | Boldness, corner roundness and padding. |
| `borderWidth`, `borderColor`, `shadow` | The outline and the shadow. |
| `animate` | One switch for all motion. When it is off, nothing moves or eases. |
| `fit` | Shrinks the whole card until it fits the box it is given, and never enlarges it. |
| `colorPanel`, `panelOpacity`, `cText`, `cAccent`, `cTrack`, `cWarn` | The Custom colours. |
| `usePanelOpacity` | A checkbox, off by default, that makes the Panel opacity apply to the style preset's panel too, and not only to Custom. A flag's stripes fade with it, while the frame and the decorations keep the flag's own colours. |
| `usePanelGradient`, `panelGradient`, `panelGradientSway` | A checkbox, off by default, and a colour. Ticked, that colour is blended into the Custom panel, a little at the top left and mostly at the bottom right. `panelGradientSway`, off by default, slowly swings its light end to the bottom left and back, and it holds still with `animate` off. It follows the Panel opacity, and style presets ignore it. |
| `decoration`, `decorationCount`, `decorationSize`, `decorationMotion`, `decorationPlacement`, `decorationColor`, `decorationTint`, `decorationOpacity` | The decorations behind a panel's words: which shape (`none` by default), how many, how big, how they move, where they go (scattered, along the inside of the edges, in the corners, or on the border), their colour (the accent, the text colour, both in turn, or the tint picked) and how solid they are. |
| `mute` | Silences every sound. |
| `debug` | Logs every event to the browser-source console. |

Groups are named **Commands**, then the overlay's own groups, then **Look**, **Custom colours**, **Manual controls**, **Sounds** and **Troubleshooting**.

Every setting has a plain label that says what it does, and a Custom colour's label says that it applies only when the preset is Custom. Every button has a **Test** or **Manual controls** home, and every button does something.

### Shared helpers

The small functions every widget needs (`str`, `txt`, `num`, `bool`, `clamp`, `pad2`, `byId`, `rgba` and `rolesOf`) are one block in [`shared/common.js`](../shared/common.js), between the lines `shared by every overlay in this set` and `end of the shared primitives`. Every overlay carries a copy, `overlay-kit sync-presets` keeps the copies identical, and `check-presets` fails if one has drifted, so a fix to a helper is made once and spread. Each overlay's own code goes outside the block.

### Checking it

`overlay-kit check-settings` runs on every overlay as part of `npm test`. An overlay need not have every setting above, but one that has a setting with a standard name must give it the standard type and default, every setting must be in a group, and a second command word is refused (there is one `command` and verbs after it), and the older names for the same ideas (`animations`, `soundsEnabled`, `colorText`, `colorAccent`, `colorTrack`, `colorBg` and `boxOpacity`) are refused, with a message that says what replaced them.

An overlay can keep a deliberate difference by naming it in its `package.json`, with the reason:

```json
"overlay-kit": { "exceptions": { "debug": "Why this overlay differs." } }
```

An exception with no reason is itself an error, so a difference is always explained. The Subathon has one, a second command word, because it is two widgets in one (goals and clock). The Spin Wheel has one for its join words, `!enter` and `!join`, because joining is what viewers type most. The Rage Bar has another: its `debug` starts on, because channel point redemptions are not documented for custom widgets and the first real one needs capturing.

### A blank is a blank

StreamElements sends an empty string for a field the streamer has cleared. A wording field where empty is a real choice, such as a tag, a currency symbol, a suffix or a title, must treat `""` as empty and use the default only when the setting is missing. The helper is `txt()`. A command word or a reward title is the opposite: blank cannot mean anything, so it falls back to its default.

## Commands

- Every command is `!overlay action [what] [value]`: one word of the overlay's own, an action word, then what it acts on and how much, as in `!reminder add 15m clean room`, `!hype add 50` and `!leaderboard reset bits`. The word on its own does nothing. `COMMANDS.md` lists them all.
- The bare base word is safe for anyone and does something harmless, such as making the title pop. Everything else needs `whoCanManage`.
- The base word matches whole words only, so `!sax` is not `!sa`.
- Anything unreadable changes nothing and says nothing.
- A widget cannot write to chat, so it never pretends to. Where chat should see something, the README says how to add a chatbot command.

## Events

- A gift bomb is counted once, at its real size. StreamElements sends one announcement with `bulkGifted` and the real `amount`, then one follow-up per recipient with `isCommunityGift` whose `amount` is a streak figure such as 170. Only the announcement counts, credited to the gifter.
- A single gifted sub counts one, whatever its `amount` says. Someone subscribing for themselves is not a gift.
- Anonymous gifters and cheerers are left out, or counted together under a name, by a setting.
- Empty and negative amounts count for nothing.

## State

- State is saved with `SE_API.store` under a key like `reminder_v1`, so a change in its shape can move to `_v2` without reading old data wrongly.
- Reading it back must tolerate anything: missing fields, the wrong types, an old shape. A bad save never breaks the widget.
- Anything that depends on time is saved as a point in time and not as a number of seconds left, so a refresh, or the overlay being closed, does the right thing.

## Look

- A widget fills the box it is given and sizes its text in container query units (`cqw`) from a **size** setting, so it looks the same at any box size. The container is an outer root, because a container's own `cqw` resolves against its parent.
- Colours reach the CSS through custom properties set from the settings: `--w-bg`, `--w-text`, `--w-accent`, `--w-track`, `--w-alarm`, `--w-bgimg`, `--w-flag` and `--w-edge`.
- The **animate** switch adds a `no-motion` class that removes every animation and transition.
- A widget fits the box it is given, at any size and shape. The text scales with the box's width, and the **fit** switch covers the height: when the card is taller than the box it is shrunk until it fits, with CSS `zoom` so that it stays full width and its text, padding and corners shrink together, and it is never enlarged. The zoom is searched for and not calculated, because the height does not shrink in step with it as the text wraps differently. The shared `fitToBox` and `watchFit` do this, and re-fit when the box is resized, when the content changes and when the font has loaded. A card that shares its box with something else gives `watchFit` a `share` of the box, and a function to call when the zoom changes. CSS `zoom` is supported by Chromium, which OBS and StreamElements use, and by current Firefox; a browser without it simply does not shrink the card. A card that already fills its box (a chat feed) has nothing to shrink, and a widget with its own fitting (the poll, the sub goals, the wheel) keeps it.

- **A panel fills the height of its box.** A card-style panel is as tall as the box it is drawn in, so it stays where it was put in OBS as entries come and go and does not grow from the top. The setting is `fillBox` (a checkbox, on by default, in the Look group): the shared theme code adds a `fill` class to the root, and the stylesheet gives the panel `flex: 1 1 auto` under `.fill`, centring what is inside. If there is more than the box can hold, the **fit** switch shrinks it. Untick it for the older panel that is as tall as its content. Full-screen and fixed-shape overlays (Start Countdown, End Credits, the Camera window, the Spin Wheel, Squat Tracker and Rage Bar) do not need it, and Now Playing sets its own card height. `npm test` checks that every overlay that has the setting has the rule.
- **Only the box sets the size.** Every overlay either **fills its box** (a card: its panel takes the box's shape) or **scales to fit** it (a fixed shape such as a wheel, a camera window or a sticker: it keeps its own proportions and grows until one side meets the box). Either way, nothing that happens while it is live may change the outer shape or move it. `node scripts/check-steady.js` presses every demo control on every dev page and watches for this, and CI runs it.
- **Everything inside scales with the box.** Text, the frame and the corners all grow and shrink with it. The `radius` setting is the corner's size in a box 420 wide (`calc(radius * 100cqw / 420)`); an overlay that measures its corners as a share of its type or its box already does the same.
- **Headings are sized by the box, not by the list.** A heading, a timer, a total and a foot line keep their size and place when rows are added or removed. Only the rows re-fit.
- **Words fit the space, not the other way round.** Text too long for its place is made smaller there. It never widens or lengthens the panel.
- **Parts hold their places.** A line that comes and goes while live, such as a paused note or a banner, keeps its space while it is away (a `keep` class and `visibility: hidden`) as long as its setting is on. A list starts at the top of its panel, so the heading stays still as rows come and go, and anything below the list stays at the foot. Status pills sit on one line that scales down and never wraps; the ones that are always there keep steady widths, and the ones that come and go have a row of their own. Rows in a list, bars filling and animations are meant to move.
- **Content stays inside rounded corners.** A panel makes room for a large corner radius: its padding is at least 0.36 times the radius beyond the default (24px in most overlays), on every side the content reaches, which keeps the corner of any rectangle inside the curve for the radii the settings allow. In CSS, `--w-inset: max(0px, calc((var(--w-radius) - 24px) * 0.36))` and `padding: max(<the usual padding>, var(--w-inset, 0px))`. At the default radius the inset is nothing, so the usual look and size do not change, and a large radius, such as one carried over from another overlay with the design panel, does not let a bar or a line run out past the curve. The Now Playing card and the Subathon clock do this sideways only, since the card's height is a setting its text and art are sized to and the clock's words are centred, and the End Credits panel is a window that scrolls, so its words are meant to pass behind the corners. `npm test` checks that every overlay with a radius does it.
- Every widget has an **outer frame**, the setting `outerFrame` (a checkbox, on by default): a border round the main panel in the preset's accent colour, as thick as the **outline** setting (`borderWidth`) says, or, left at 0, a default of `max(2px, 0.6cqw)` that grows with the box. In a pride preset the frame is the flag's stripes, drawn as a ring on the panel (`::after`, or `::before` where that is taken) by masking a gradient to the border's width, so it follows the corners, and the border is then transparent and only takes the room. Unticked, it is the plain outline the outline settings describe, if there is one, exactly as before, so `borderColor` is only used then. In Custom the frame is the accent picker's colour. A widget that fits its card by measuring it draws the frame as an `outline` pulled inside the card's edge (`outline-offset` the negative of its width) and not as a `border`, because a border takes room from what it holds, and its thickness is rounded to whole pixels at each scale, which put the measurement out by a pixel or two. The shared mock has `checkFrame`, which every overlay that uses the shared theme runs.

## Decorations

Every overlay can draw small shapes (sparkles, hearts, stars, flowers, moons, snowflakes, falling snow, bubbles, butterflies, clouds, leaves, paw prints, music notes, bows, or a mix of the first three) behind the words of its panel, in the settings group **Decorations**. They are off by default.

- The shapes are drawn by one shared block of code, [`shared/decor.js`](../shared/decor.js), and one shared block of stylesheet, [`shared/decor.css`](../shared/decor.css), which `overlay-kit sync-presets` keeps identical in every overlay and puts in where there is none yet. They are masks of small SVG pictures filled with a colour, so they need no font and no image to load.
- By default they take the accent colour, or in a pride preset the colours of its flag in turn. A setting can ask for the text colour, the two in turn, or a colour picked for the purpose. Where they go is one more setting: scattered by a fixed recipe, along the inside of the edges, in the corners in rings of four, a little way in from the corners (top right and bottom right first, then the left two, then rings further in, so two shapes make a diagonal pair), or on the border itself with half of each shape outside the panel. That last one lets the layer out (`.w-deco.outside` is not clipped) and centres each shape on its point, and it needs room round the widget in its box, since a widget shows only what is inside the box it is given. A panel that fills its box would show only the inner half, so the countdown and the credits pull in a little when the shapes are on the border, and the chat feed stops clipping them. They sit behind the words and above the panel's own background: the panel becomes its own stacking context (`isolation: isolate`) and the layer is `z-index: -1`.
- Their places come from a fixed recipe and not from chance, so they are the same every time the widget loads, and a test can say where they are.
- A shape's size is a share of its panel's width, never more than a share of the box's, so a small sticker and a wide card both get shapes that suit them.
- They twinkle in place, drift upwards or stay still, and with Animate off they stay still. The motion is in the stylesheet, and a `still` class on the layer ends it, so it does not depend on how an overlay switches its other motion off.
- The panel is the part with a background. The Camera puts them on the nameplate and never over the camera's window, the Spin Wheel scatters them round the wheel, and the Subathon draws them on the clock and the goals together.
- The shared test mock has `checkDecor`, which every overlay that uses it runs. The six overlays with their own test pages (Chat Poll, Rage Bar, Spin Wheel, Squat Tracker, Sub Goals and Subathon) carry their own version.

## Pictures

Every picture a README shows has a scene in `docs/gallery.json`, under `pictures`: its file name, its size, the settings and the script that put the widget in that state, and optionally `"base": "fields"` or `"base": "scene"` to start from the default scene. `overlay-kit pictures <dir>` renders them all, `--only a.png,b.png` just some, so a change of look is shown again with one command and no picture depends on a script that was never kept. A test checks that every picture in a `docs` folder has a scene, apart from the preset grid and the card, which `gallery` makes.

## Tests

Each overlay's tests run its real `widget/widget.js` headlessly against a small mock of the page and StreamElements, with a clock the test controls, and drive it through `onWidgetLoad` and `onEventReceived`. The shared mock is [`shared/mock.js`](../shared/mock.js). A newer overlay's test checks, as well as its own behaviour:

- every preset's label, panel, text, accent, font, flag and background image against the shared table, and that Custom uses the colour pickers;
- that every setting is read by the widget and every button is handled;
- that every setting is in a group;
- that the licence notice is present and the docs use no em or en dashes.

### Time in tests

A test never waits on the real clock. A suite that sleeps through a widget's timers takes minutes, and one that waits a fixed time can fail on a slow machine when the wait turns out to be a little short. The shared [`shared/clock.js`](../shared/clock.js) is a pretend clock: the widget's `setTimeout` and `setInterval` run on it, and `await clock.advance(ms)` runs every timer that falls due in that time, in order, and returns at once. Promises settle between timers, so the store and the pretend network answer as they would have.

- A suite that gives the widget a still date and moves it by hand (a countdown, a day number) keeps its own `Date` and uses the clock only for timers.
- A suite whose widget measures elapsed time with `Date.now()` gives it `clock.Date`, whose time is the clock's.
- A test that needs something to have happened waits for it with `advance` in a short loop, and never for a fixed time that is merely long enough.

The kit copies `clock.js` into each overlay's `test/` folder with `sync-presets`, next to the mock, so a copy that differs is reported.

`scripts/check-scaling.js` draws every overlay in headless Chromium in boxes of four shapes and fails if any of what is visible runs outside its box. It is its own job in CI, because it needs a browser. A box of 400 by 90 is left out on purpose: it cannot hold a clock and a list of goals together, whatever the widget does.

One exception is a test that needs a real browser. The Chat Poll's layout test measures real layout in headless Chromium, so it runs its scenarios side by side and waits for the browsers, not for time.

## The dev harness

Each overlay has a harness for trying it without going live: it fires the events StreamElements would send, including the per-recipient follow-ups of a gift bomb, sends chat commands as a viewer, moderator or broadcaster, shows the saved state, and generates an **Every setting** panel from `fields.json`. Where time matters it has a time machine. At the top, **Look and export** switches the style preset on the live widget and downloads or copies a `fields.json` with the current settings as its defaults. The template is in [`shared/`](../shared).

Every dev page also loads [`shared/copy-panel.js`](../shared/copy-panel.js), which adds a panel of four buttons at the top, one for each tab of StreamElements' custom widget editor: `widget.html`, `widget.css`, `widget.js` and `fields.json` with the settings as they are configured on the page, preset included. The page's own script offers its settings to the panel as `window.__exportFields`, which is its existing export, and the panel fetches the other three files from the widget folder. The kit copies the panel into each overlay's `dev/` folder, and a test checks that every dev page loads it.

The look of the page is shared in the same way. [`shared/dev.css`](../shared/dev.css) styles the stage on its transparency check and the controls beside it, including the older class names (`.field`, `.alt`, `.go`), so every dev page looks alike, and a page adds only the width and height of its own stage in one short style block. [`shared/box-size.js`](../shared/box-size.js) adds the box-size bar at the bottom of the stage pane: width and height in pixels, a list of common sizes that includes the ones the scaling check uses, and a reset, remembered per overlay. It only changes the size of the box the widget is drawn in, as dragging the widget's handles does in StreamElements, so no harness needs a stage-size control of its own. A page that scales its stage to fit the pane listens for the window's `resize` event, which the bar sends after each change. The kit copies both files into each overlay's `dev/` folder, and tests check that every dev page loads them and has no panel styles or stage-size control of its own.

## The website

GitHub Pages serves each overlay's dev page and widget files, so nobody has to download the repository: `scripts/build-site.js` copies `widget/` and `dev/` from each overlay, adds a landing page with a card for each, sorted into groups, and the Pages workflow publishes it whenever `main` changes. A card's picture is `docs/card.png`, drawn from the overlay's `docs/gallery.json` scene with `overlay-kit gallery <dir> --card`, and every overlay needs one. Every dev page also loads `design-panel.js` (kept by the kit, like the copy panel), which saves the design settings, applies them to another overlay's page, and copies, downloads or reads them as a small JSON file. The harness offers it `window.__importFields(values)`, which sets only settings the overlay has and never presses a button, and the list of what counts as design is `DESIGN_KEYS` in the panel, all standard settings, plus any setting whose name starts with `decoration`. A design file is read forwards: whatever it holds that an overlay does not have is left alone and the rest still applies, so a design saved after a new setting arrives works in an older overlay's dev page, and one from an older overlay works in a newer one, with anything missing staying as it was. Each overlay names its group in its `package.json` as `category` (`goals`, `chat`, `info` or `start-end`, listed in `scripts/build-site.js`), and the landing page shows a heading and a card for each, with a link to each group at the top. The site is dark by default, with a button to switch to light that is remembered in the visitor's browser, and the dev pages follow the same choice. Text on a card comes from the overlay's `package.json` and README title and is escaped, never run as markup.

## Releases

- The repository has one version, and a release is a git tag on it. Each overlay's `package.json` carries the same version.
- The one exception is the song request app in `tools/song-requests`, which is not a widget and updates itself from its releases, so it has its own version in its `VERSION` file and its own tags, `song-requests-vX.Y.Z`. Tagging it does not release the overlays, and the overlays' version does not move when it does.
- A change anyone pasting a widget into StreamElements would care about gets a line in the root `CHANGELOG.md`, because they decide by that whether to update.
- The Subathon is built from the Sub Goals overlay next to it, so a fix to the goals reaches the subathon the next time it is built.

## Known differences

The standards above came from the newer overlays, and the older ones have been brought towards them. These differences remain, and are deliberate or not yet done:

- **Richer colour settings.** The Spin Wheel, Chat Poll, Rage Bar, Squat Tracker and Sub Goals overlays let you set the colour of each part separately (the wheel alone has about thirty), as well as the standard `colorPanel`, `cText`, `cAccent` and `cTrack`. Those extra settings are additions, not conflicts, and they are not in the standard.
- **The wheel's pills** carry the flag as a background but are small, so a flag shows only as colour on them.
