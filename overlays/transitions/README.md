# Transitions Overlay

Sometimes a stream needs a moment between one thing and the next: the screen going from the game to a break, or hiding a menu you would rather nobody read. This is a StreamElements custom widget that covers the screen with curtains, a wipe or something sillier, and then gets out of the way.

Add it as large as your canvas, above everything else. It is completely invisible until it is asked for.

## The transitions

| Choice | What you see |
|---|---|
| Theatre curtains | Two curtains that draw together |
| Colour wipe | A panel that sweeps across and carries on out of the other side |
| Diagonal swoosh | Three slanted stripes, one after another |
| Iris closing to a circle | The picture shrinks to a point you choose, such as your face |
| Window blinds | Ten slats that turn shut |
| Pixel dissolve | Squares that fill in at random |
| Old TV static | A screen of snow |

## Commands

For you and your moderators.

| Command | What happens |
|---|---|
| `!transition` | Plays your usual one: closes, waits, opens |
| `!transition show curtains 10` | Plays that one, covered for 10 seconds |
| `!transition close iris` | Covers and stays covered |
| `!transition open` | Uncovers |

The names to type are `curtains`, `wipe`, `swoosh`, `iris`, `blinds`, `pixels` and `static`. A cover left closed opens by itself after ten minutes, in case the second command is forgotten.

## Install

1. In StreamElements, make a new overlay at your canvas size and add **Static / Custom**, then **Custom widget**.
2. Open its editor and paste `widget/widget.html`, `widget/widget.css`, `widget/widget.js` and `widget/fields.json` into the matching tabs.
3. Stretch it over the whole canvas and put it on top.

## Good to know

In Stream Machine, **Stop everything** also uncovers the screen.

A transition covers the stream but does not move any of your sources. If you want the picture itself to slide aside, that is what **Scene moves** in Stream Machine does.
