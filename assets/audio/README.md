# Real engine recording (optional, recommended)
Without this file the intro is silent (the synthesised engine is no longer played). Drop a recording named `rei-engine.mp3` in this folder (build copies it to the site). When present it **replaces** the synthesised engine
and is started in sync with the intro clock — so cut it to the 7-second timeline:

| time  | what the audio should do                         |
|-------|--------------------------------------------------|
| 0–2s  | silence / very low room tone                     |
| 2–3s  | relay click + starter cranking                   |
| 3s    | engine catches and idles                         |
| 3.9–4.5s | one throttle blip (rev up)                    |
| 4.58–5.2s | lift-off: crackle, with the big pop at 4.75s |
| 5.2–6s| idle settles; fade out 6–7s                      |

Use a real recording of the car (phone/mic close to the exhaust, no music/voices). Mono or stereo, 44.1/48 kHz, ~7 s.

## Current file
`rei-engine.mp3` is assembled from two real recordings, both CC0 (public domain, free for commercial use, no attribution required):
- 2.05–3.3 s: starter and catch, "Car engine Start Up 02" from OpenGameArt (https://opengameart.org/node/94039, `engine_start_up_01.wav`).
- 3.1–6.35 s: idle, blip, full rev with crackle and a pop at 4.75 s, from the muted.io "Performance Cars" pack preview (https://muted.io/performance-cars, 37.5–40.75 s).
Replace it with your own recording of a car you have worked on whenever you have one.
