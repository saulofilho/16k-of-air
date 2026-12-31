# 16K of Air

A study of early-eighties sampling, in the browser. One sound is 16,384 bytes: 128 segments of 128 steps, 8 bits each. You draw it, open it from a file, or take it apart into harmonics. Then you play it on eight voice cards.

![A voice drawn as land: 128 slices, one behind the other](docs/img/land.png)

**Play it: <https://saulofilho.github.io/16k-of-air/>**

## Install it

16K of Air is an app: install it from the browser menu ("Install", or "Add to Home Screen" on a phone) and it opens in its own window, also without internet. `sw.js` lists the files it keeps; it is generated, and needs a rebuild when a file is added, renamed or removed.

## Run it

```
python3 -m http.server 9563 --directory docs
```

Then open <http://localhost:9563>. There is no build step. `npm test` checks the sound without a browser. `node tools/browser.mjs` checks the page in Chrome, and `swift tools/webkit.swift` in Safari's engine (macOS).

## The six pages

1. **Voices.** Twelve sounds to start from, and the eight cards. Record with the microphone: it waits for a sound, and stops by itself. Or drop a WAV, MP3, `.VC` or `.VCD` file anywhere to open it.
2. **Harmonics.** Draw how loud each of the 32 harmonics is from start to end.
3. **Wave.** Draw the bytes of one segment, or of all of them. Mark a segment, go to another, and merge turns one into the other.
4. **Land.** The whole sound as a landscape. The orange line is the segment being read. Drag to tilt.
5. **Card.** Envelope, filter, vibrato, and the part that repeats.
6. **Pattern.** Eight cards, sixteen steps, eight patterns and a song. Saves a WAV.

![Drawing a harmonic](docs/img/harmonics.png)
![The pattern page](docs/img/pattern.png)

| Key | Does |
|---|---|
| 1 to 6 | change the page |
| A to L | play notes (W E T Y U are the black keys) |
| Z, X | octave down, up |
| Space | play, stop |
| Up, down | another voice |
| Left, right | another segment |
| Cmd or Ctrl Z | undo |

Your work is kept in this browser only. **Save project** puts every voice and the song in one `.16k` file. Drop it back to open it.

On a phone, turn it on its side. The keys take more than one finger.

## How the sound works

- **The clock moves, not the maths.** A modern sampler reads every sound at one fixed speed and fills in the missing points. Here each card reads its bytes faster for a higher note and slower for a lower one, and holds each byte until the next. Low notes get the grain of the old converters.
- **1024 speeds an octave.** The clock starts from the 34.291712 MHz crystal of the original. Divided by 512 it is 66,976 Hz, which is 128 steps of the C above middle C.
- **The filter follows the octave.** Four poles, fixed resonance. The setting is one byte, added to the octave being played.
- **8 bits for the envelope and the level too.** Long fades move in small steps.
- **Segments change only at their end.** Every drawn harmonic starts at zero, so segments always meet.

What is not like the original: the room reverb, the swing, the level curve of the release, and 48 kHz output. The filter curve comes from MAME's reading of the service manual. It was not measured against a real machine.

## Where it comes from

The idea of the pages comes from the Fairlight CMI IIx (1983) and from Adam Strange's [QasarBeach](https://adamstrange.itch.io/qasarbeach), a complete recreation of it. If you want the real workflow, use that. No code, sound, font or picture from either is used here. Not connected to Fairlight.

The clock and filter numbers come from MAME's driver by Phil Bennett. See [THIRD-PARTY.md](THIRD-PARTY.md).
