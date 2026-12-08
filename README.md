# spatialwave

A 3D spatial audio simulator that runs in the browser. Place sounds around a virtual head, drag them in 3D, make them orbit or fly past, and hear the result as binaural audio (headphones) or stereo panning (speakers).

It is a static site with no build step, ready for GitHub Pages.

## Features

- 3D scene (three.js): a low-poly listener head with coloured ear markers (blue = left, red = right) and a floor grid in metres
- Drag sounds to move them. Hold **Shift** while dragging, or turn on **↕ Height drag**, to move them up and down
- **Headphones** mode uses HRTF binaural rendering. **Speakers** mode uses equal-power stereo panning
- 24 built-in sounds synthesized in code: musical loops in the same key (drums, bass, acoustic guitar, synth arp, pad, bells, shaker, hand claps, marimba) and everyday / nature sounds (clock, phone, footsteps, keyboard typing, helicopter, heartbeat, birds, owl, crickets, rain, ocean waves, water drips, campfire, wind chimes, beeper), plus your own audio files (upload or drag and drop)
- Everything plays in sync on a shared 120 BPM clock: sounds you add or change mid-play join on the beat
- Per-sound volume, pitch, direction, elevation, distance, distance falloff, mute and solo
- Motion paths: orbit around the head, loop over the head, wander, and fly-by
- Head turn (listener rotation), reverb, master volume and level meter
- Record the spatial mix to an audio file
- Camera presets: 3D, Top, Behind, Side

Keyboard: `Space` play/stop · `Delete` remove the selected sound · `Esc` deselect.
