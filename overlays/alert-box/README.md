# Alert Box Overlay

A StreamElements custom widget that tells your stream when somebody follows, subscribes, gifts, cheers, tips, raids or redeems a reward. Alerts wait their turn and show one at a time, with your own words, pictures and sounds, and nothing is on screen between them.

<p align="center"><img src="docs/default.png" alt="A soft black rounded card saying Alice cheered 500 bits, with their message underneath" width="420"></p>

## Other layouts

**How it's shown**, in the Look settings, rearranges the card. What it says and every command stay the same.

| Choice | What you see |
|---|---|
| As it is now | The overlay as it has always looked |
| Banner | The picture to one side and the words beside it |
| Polaroid | A white photo card, set at a slight angle |
| Big headline | No card, only large outlined words |

## Features

- Follows, new subs, resubs, gift subs, cheers and Power-ups, tips, raids and channel point redemptions, each with its own switch, wording, picture, sound and volume.
- Six variations that change an alert from a size up, such as a bigger cheer or a raid of a hundred, with their own wording, picture or video and sound.
- Pictures can be videos (`.mp4` or `.webm`).
- One at a time, with a pause between, so a busy moment never talks over itself. A gift to a crowd is one alert at its real size.
- Skip, replay, hold and clear from chat or from the editor's buttons, and a test for every kind.
- Smallest amounts for bits, tips and raids, and a list of the only rewards that should alert.
- Nothing on screen when nothing is happening.
- The same style presets, custom colours, decorations and fonts as the rest of the set.

## Your own look

<p><img src="docs/custom.png" alt="A pink alert in a script font with hearts, saying ten subs were gifted" width="420"></p>

## Style presets

One setting picks the look. The same twenty-three presets, with the same colours, are in every overlay in this set, so overlays from this set match whichever you choose. This is how each one looks in this overlay. The presets are defined once, in the [kit](../../kit), and a test keeps this overlay in step with it.

<p><img src="docs/presets.png" alt="A grid of this overlay in each of the twenty-three style presets: Soft black, Text only, Soft white, Midnight blue, Sunset, Forest, Ocean, Rose, Neon, Cosy cabin, Cosy summer pastel, Celestial, Pastel goth, Pastel pink, Pastel sage, Fae green, Rainbow pride, Trans pride, Bi pride, Pan pride, Non-binary pride, Lesbian pride and Ace pride" width="760"></p>

| Preset | Look |
| --- | --- |
| Soft black (default) | See-through black with white text. |
| Text only (no box) | No box, frame or shadow: just the words, with a soft dark halo so they read over any picture. |
| Soft white | Frosted white with dark text. |
| Midnight blue | Deep navy with a periwinkle accent. |
| Sunset | Deep plum with orange and coral. |
| Forest | Deep green with a mint accent. |
| Ocean | Deep teal with an aqua accent. |
| Rose | Deep berry with a pink accent. |
| Neon | Near black with cyan and magenta. |
| Cosy cabin | Cream and brown, in Chicle. |
| Cosy summer pastel | Warm cream and coral, in Baloo 2. |
| Celestial | Deep purple and gold, in Cinzel. |
| Pastel goth | Charcoal and lilac, in Quicksand. |
| Pastel pink | Soft blush pink with rose, in Fredoka. |
| Pastel sage | Soft sage green with deep green, in Fredoka. |
| Fae green | Mossy green with a firefly lime accent, in Almendra. |
| Rainbow pride | A soft wash of the six rainbow stripes, in Fredoka. |
| Trans pride | Light blue, pink and white. |
| Bi pride | Magenta, purple and blue, with white text. |
| Pan pride | Pink, yellow and light blue. |
| Non-binary pride | Yellow, white, purple and black, softened so the text stays readable. |
| Lesbian pride | The orange to pink stripes. |
| Ace pride | Black, grey, white and purple, softened so the text stays readable. |

The last seven are pride presets, built from the stripes of the rainbow, trans, bi, pan, non-binary, lesbian and ace flags. The card or panel wears the flag as its background, with only as much of a wash over it as the text needs to stay readable, so flags with a black stripe come out softer. A bar is striped like the flag where an overlay has one, and the slices of a wheel and the options of a poll take their colours from the stripes in order. The colours follow each flag's published design,.

Choose **Custom** to use the colour pickers and font instead. They are ignored while a preset is chosen.

## Quick start

1. In StreamElements, add a **Custom widget** to your overlay and open its editor.
2. Paste `widget/widget.html`, `widget/widget.css`, `widget/widget.js` and `widget/fields.json` into the matching tabs, then press **Done**.
3. Give it a box about 420 wide and 220 tall, and press a **Test** button.

In [Stream Machine](../../tools/stream-machine), add **Alert Box** and use its address as a browser source.

## Chat commands

The streamer, and by default moderators, can use these. Viewers cannot.

| Command | What it does | Example |
| --- | --- | --- |
| `!alert skip` | Takes the alert on screen away. | `!alert skip` |
| `!alert replay` | Shows the last alert again. | `!alert replay` |
| `!alert pause` and `!alert resume` | Holds alerts back, then lets them through. | `!alert pause` |
| `!alert clear` | Throws away every alert waiting. | `!alert clear` |
| `!alert test <kind>` | Shows a pretend one: follow, sub, resub, gift, bits, tip, raid or redemption. | `!alert test raid` |

## Local development

```sh
cd overlays/alert-box
npm run dev      # then open http://localhost:8000/dev/
npm test
```

## Compatibility and limitations

- StreamElements decides what it sends. A resub is only sent when the viewer shares it, and bits spent in extensions are not sent as cheers.
- A video plays with its own sound, at the volume set for it. Use `.webm` for a see-through background.
- Reading messages aloud needs Stream Machine, which makes the sound; StreamElements does not send any.
- Sounds need **Control audio via OBS** ticked on the browser source to be mixed in OBS.

## Support

If this saves you time, you can support its development on Ko-fi:

[![Support on Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20me-ff38b8?logo=ko-fi&logoColor=white)](https://ko-fi.com/journeyingjordan)

Thanks for using it.

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](../../CONTRIBUTING.md).

## License

[MIT](../../LICENSE). The copyright notice, including the Ko-fi link, must be kept in copies and substantial portions of the code.
