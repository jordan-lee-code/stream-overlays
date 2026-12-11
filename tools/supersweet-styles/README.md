# Super Sweet Bot Styles

Three stylesheets for Super Sweet Bot's browser sources: the **timer**, the **info** panels and the **task list**. They give you a clean, simple look in the overlays' Midnight blue and put everything you would want to change in one block of named settings at the top of each file, so you can make them yours without reading the rest.

- `supersweet-timer.css`
- `supersweet-info.css`
- `supersweet-task-list.css`
- `supersweet-combined.css`, for the browser source that shows the whole bot at once (see below)

## The whole bot in one browser source

Super Sweet Bot also has one address that shows the task list, the timer and the info panel together. That page is not one widget: it holds the three in frames of their own, and a stylesheet cannot reach into a frame. So `supersweet-combined.css`, which goes in that browser source's custom CSS box in OBS, can arrange and finish the three widgets as a whole, but it cannot change what is inside them.

It can:

- keep every widget a set distance from the edges of the source (`--ss-edge`),
- nudge the task list, the timer and the info panel separately, on top of the corners you chose in Super Sweet Bot's setup,
- make the widgets a little see-through (`--ss-opacity`),
- put a shadow or other effect round them (`--ss-filter`), and
- hide one of them, or round their outer edge, with the ideas in the comments at the bottom of the file.

It cannot change colours, fonts, corners or sparkles inside the widgets. For those, use the three stylesheets above, each in a browser source of its own, or the colour schemes in Super Sweet Bot's own setup. The style maker only fills in those three, because they are where the design lives.

## Matching your overlays

If you already use these overlays, the **style maker** (the button on this tool's page on the website) brings in a design from them, and gives you all three stylesheets with its font, colours, corners and sparkles already filled in, so Super Sweet Bot looks like the rest of your stream. It reads a design from:

- the **profiles folder** your overlays' dev pages save to, if your browser can open a folder (Chrome or Edge), or
- a **design file** or a whole `fields.json` exported from any overlay, or
- text you paste in, or a **style preset** picked from the list.

It shows what it made and a small sketch of the look (a sketch, not Super Sweet Bot itself), and you can turn the sparkles on or off or make everything lowercase before you copy or download the files. Everything happens in your browser: nothing is uploaded.

A theme saved in Stream Machine works too: download it from the theme editor and choose it as a design file.

A few things do not carry over, because these stylesheets are simpler than the overlays. Sparkles are the only decoration, so hearts, stars and the others become sparkles. A flag preset's stripes are used as the box's background, and a widget that can only take one colour shows that colour. The soft glow of the style with no box is not included. The style maker lists anything like this under **What it makes**.

## Using one

1. In Super Sweet Bot, open the widget you want to style and find its custom CSS box.
2. Paste in the whole of the matching file, replacing what is there.
3. Change the values in the block marked `CUSTOMISE`, save, and refresh the browser source in OBS.

## What you can change

Each file starts with a block like this. Change the value after the colon, and leave the rest alone.

| Setting | What it does | Plain default |
| --- | --- | --- |
| `--ss-font` | The font. Use any font installed on your computer, or add a web font (see below). | your system's font |
| `--ss-weight` | How bold the words are. 400 is regular, 700 bold, 800 extra bold. | 700 |
| `--ss-heading-weight` | How bold the headings are. | 800 |
| `--ss-text` | The colour of the words. | pale blue |
| `--ss-panel` | The box behind everything. The last number is how see-through it is, from 0 to 1. | midnight blue at 72% |
| `--ss-accent` | The task boxes and the rings round the backlog numbers. | periwinkle |
| `--ss-line` | The line under each heading. | a faint blue |
| `--ss-corner` | How round the corners are. Bigger is rounder, 0 is square. | square |
| `--ss-bar`, `--ss-bar-color` | A stripe down the left of the box, and its colour. 0 for no stripe. | a periwinkle stripe |
| `--ss-heading-band` | A block of colour behind a heading. | a faint blue |
| `--ss-underline` | How thick the line under a heading is. | 0 |
| `--ss-heading-case` | Capital letters in headings. | uppercase |
| `--ss-tick-corner`, `--ss-ring-corner` | The shape of the task boxes and the backlog numbers: 50% is a circle, 0 is square. | circles and squares |
| `--ss-sparkle-shape` | The picture each sparkle is cut to. | a dot |
| `--ss-letter-spacing` | The space between the letters of a heading. | a little |
| `--ss-sparkles` | `none` for no sparkles, `block` to turn on drifting sparkles behind the words. | `none` |
| `--ss-sparkle-color` | The colour of the sparkles. | periwinkle |
| `--ss-sparkle-opacity` | How bright the sparkles get, 0 to 1. | 0.84 |

Not every setting is in every file, because not every widget has every part.

## A few ideas

A soft pastel panel with rounded corners and sparkles:

```css
--ss-panel: rgba(255, 224, 240, 0.85);
--ss-text: #5a2a44;
--ss-accent: #e0559a;
--ss-line: #f2a6cb;
--ss-corner: 2rem;
--ss-sparkles: block;
--ss-sparkle-color: #ffffff;
```

No box at all, just words over your scene:

```css
--ss-panel: transparent;
```

Square, serious and bold:

```css
--ss-corner: 0;
--ss-weight: 800;
--ss-letter-spacing: 0.1em;
```

## Using a web font

Add a line like this above the first rule of the file (an `@import` has to come before the rules), then put the font's name at the start of `--ss-font`:

```css
@import url("https://fonts.googleapis.com/css2?family=Quicksand:wght@600;800&display=swap");
```

```css
--ss-font: "Quicksand", system-ui, sans-serif;
```

## Capital letters

Super Sweet Bot's own capital letters are left as they are. To force all lowercase, uppercase or capitalised words, find the commented block at the bottom of the file, remove the slashes and stars round the rule, and choose `lowercase`, `uppercase` or `capitalize`.

## A note on how these were made

These keep every selector and workaround from a design that was made for one channel, so they target the same parts of the widgets, and only the look has been made plain and adjustable. Look for anything unusual after your first paste, because Super Sweet Bot can change its pages, and a rule that has stopped matching something does nothing.
