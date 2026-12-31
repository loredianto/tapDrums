# TapDrums

Your keyboard is a drum kit. TapDrums runs in the browser: you see the kit, your hands and the sticks in 3D from a camera on the drummer's chest, and you play with the computer keyboard.

**[Play it now](https://loredianto.github.io/tapDrums/)**

![TapDrums, rock studio](docs/rock.jpg)

| Metal | Jazz |
| :---: | :---: |
| ![Metal bunker](docs/metal.jpg) | ![Jazz room](docs/jazz.jpg) |

[Watch the 10 second promo](promo/tapdrums-promo.mp4)

## Run it

With Docker:

```bash
docker compose up --build
```

Then open <http://localhost:8080>.

With Node 22 or later:

```bash
npm install
npm run dev
```

To serve it from another machine you need HTTPS: browsers only allow the audio thread and shared memory on `localhost` or on a secure origin.

## Keys

| Piece | Left | Right |
| :--- | :--- | :--- |
| Kick (double pedal) | `B` | `Space` |
| Snare | `F` | `J` |
| Rimshot / sidestick | `V` | |
| Hi-hat | `S` | `D` |
| Open hi-hat | | `E` |
| High tom, mid tom | `R` | `T` |
| Floor tom | `G` | `H` |
| Crash left, crash right (china in metal) | `W` | `U` |
| Ride, bell | | `K`, `L` |
| Style: rock, metal, jazz | | `1`, `2`, `3` |

Keys are physical positions, so they work the same on every keyboard language. You can change them from **Keys**, and you can also click or tap the drums.

## How it keeps the lag low

Everything else gives way to the time between the key and the sound.

- **C on the audio thread.** The sampler (`engine/tapdrums.c`) is compiled to a 2.6 KB WebAssembly module and runs inside an `AudioWorklet`, with SIMD mixing and no allocation while it plays. 64 voices take about 0.1% of the time available for a block.
- **Lock-free path.** A key press writes to a ring buffer in shared memory, and the audio thread reads it at the start of its next block (128 frames, 2.7 ms at 48 kHz). If the page is not cross-origin isolated, as on GitHub Pages, it falls back to a message port.
- **Rendering on its own thread.** All the WebGL work happens in a worker with an `OffscreenCanvas`, so a slow frame can never delay a key press. The resolution drops by itself when the frame rate does.
- **Trimmed samples.** Some recordings had up to 13 ms of near silence before the attack; it is removed at load time.

The read-out at the bottom left shows what is measured on your machine. "Input" is the time from the key event to the ring buffer; "output" is what the browser reports for the audio device, and it is the largest part. Use wired headphones or the built-in speakers: Bluetooth alone can add more than 100 ms.

## Project layout

| Path | What it does |
| :--- | :--- |
| `engine/` | C sampler and its build script (needed only to change it: the compiled module is in the repo) |
| `src/audio/` | worklet, ring buffer, sample loading |
| `src/scene/` | kit, drummer, the three rooms (one per style), render worker |
| `src/layout.js` | position of every drum, strike points, key map |
| `src/promo/`, `promo.html` | offline renderer of the promo video: run `npm run dev` and open `/promo.html` |

```bash
npm test
```

runs the tests of the audio engine.

## License

- **Code, music and video:** [0BSD](LICENSE). Do what you want with it, no attribution needed.
- **Drum samples** (`public/kits/`): from [AVL Drumkits](http://www.bandshed.net/avldrumkits/) by Glen MacArthur, [CC BY-SA 3.0](licenses/avl-drumkits/). They were converted to 48 kHz mono, cut, and stored as FLAC. If you redistribute or modify the samples you must credit the author and keep the same license; music you make with them is yours.
- **Hand model** (`public/models/right.glb`): from the [WebXR Input Profiles](https://github.com/immersive-web/webxr-input-profiles), [MIT](licenses/webxr-hands/LICENSE.md).
