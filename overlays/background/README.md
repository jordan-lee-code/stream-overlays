# Background Overlay

A stream often needs something simple to sit behind everything else: behind your camera while you chat, behind a starting screen, or in the space a window leaves. This is a StreamElements custom widget that fills its box with a quietly moving background in the same colours as the rest of your overlays.

Add it as large as your canvas, **below** your other sources.

## The backgrounds

| Choice | What you see |
|---|---|
| Slow turning colour | Two soft patches of your accent colour, turning very slowly |
| Soft wandering lights | Three large glows that drift about |
| Rising bubbles | Bubbles floating up |
| Moving stripes | Wide diagonal stripes |
| Drifting grid | A fine grid on the move |
| Plain colour | Nothing but your theme's colour |

You can use a picture of your own instead, which is trimmed to fill the box, and darken it so that text over it stays readable. The decorations from the other overlays, such as sparkles and hearts, work here too.

## Install

1. In StreamElements, make a new overlay at your canvas size and add **Static / Custom**, then **Custom widget**.
2. Open its editor and paste `widget/widget.html`, `widget/widget.css`, `widget/widget.js` and `widget/fields.json` into the matching tabs.
3. Stretch it over the whole canvas and put it at the bottom.

## Good to know

Only the position of each shape changes as it moves, which keeps the work for your computer small. Turn **Animate** off for a still picture.
