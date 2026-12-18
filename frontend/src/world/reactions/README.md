# Santa reaction recordings

Select **Christmas → Sound on**. The audio is opt-in. **Replay** requests the current reaction again and enables sound. **Mute** cancels the active clip and its queue. **CC** controls contextual captions in English and Hindi. Select **हिन्दी** and **आवाज़ चालू करें** for Hindi. Changing the language stops the active clip and cancels its queue. Use **फिर सुनें** to hear the current reaction in Hindi. No reaction replays automatically just because the language changed. No audio is sent to a speech service.

## Hindi recordings · 19 December 2026

The owner supplied five files named as below with an extra `.mpeg` suffix. All Hindi cues use this set exclusively. The English MP3s retained their original SHA-256 hashes. No public distribution rights were inferred from the local demo request.

| Clip | Event | Caption | Seconds |
|---|---|---|---:|
| [hi-welcome.mp3](hi-welcome.mp3) | Welcome and celebration | हो हो हो! बल्ले बल्ले! | 2.22 |
| [hi-disruption.mp3](hi-disruption.mp3) | Delayed inbound truck | ओ तेरी! | 1.05 |
| [hi-thinking.mp3](hi-thinking.mp3) | Pending comparison or solve | हम्म… | 1.17 |
| [hi-recommendation.mp3](hi-recommendation.mp3) | Recommended spare | चलो जी, चलो! | 0.99 |
| [hi-success.mp3](hi-success.mp3) | Confirmed approval | वधिया जी, वधिया! | 1.13 |

FFmpeg trimmed edge silence, applied a 60 Hz high-pass and brief edge fades, then adjusted gain without changing voice pitch or tempo. All five mono 48 kHz, 112 kb/s exports measured −18.1 LUFS integrated, matching the median of the original English clips. Hindi true peaks stayed at or below −3.3 dBTP. The files total 96,316 bytes.

The Hindi mouth animation follows the measured syllable groups and pauses of each clip. On-screen speech starts with actual media playback. The regular mission text returns after the cue. If playback fails the app shows the localized caption with no cross-language voice substitution. [Watch the Hindi mission](../../../../docs/world/hindi-reactions.webm).

## English source and edits

The owner supplied two MPEG files on 18 December 2026 for integration into the local FogChain demo. The original files remain outside the project. No separate file named `santaaa.mp3` was found with them. No external stock audio or synthesized voices were added. The recordings do not include a separate licensing or performer-consent record. Confirm redistribution rights before public release.

- Take A is `WhatsApp Audio 2026-12-18 at 17.52.15.mpeg`, 4.34 seconds.
- Take B is `WhatsApp Audio 2026-12-18 at 17.52.33.mpeg`, 17.16 seconds.

| File | Source interval in seconds | Length | Reaction |
|---|---|---:|---|
| [ho-ho-ho.mp3](ho-ho-ho.mp3) | A 0.198–1.850 | 1.66 s | Welcome wave and celebration after the approval cue |
| [oh-no.mp3](oh-no.mp3) | B 4.988–6.440 | 1.33 s | Concerned reaction at the disruption |
| [hmm.mp3](hmm.mp3) | B 7.055–7.850 | 0.76 s | Thinking during a pending request |
| [lets-go.mp3](lets-go.mp3) | B 8.755–10.499 | 1.22 s | Pointing at a recommended spare |
| [wonderful.mp3](wonderful.mp3) | B 11.045–12.700 | 1.53 s | Jump on a confirmed approval |

The stronger opening laugh was reused. The longer holiday greeting, duplicate laughs and excess pauses were omitted. The sustained vowel in “Let’s go” was shortened with a 42 ms phase-matched crossfade between 9.470 and 9.929 seconds. Processing used a 76 Hz high-pass, gentle warmth around 225 Hz, a small cut around 420 Hz, a presence lift near 3.2 kHz, smooth compression and short edge fades. Take A was slightly lowered in pitch. Take B clips were tightened by 5–9% with pitch preserved. FFmpeg encoded mono 48 kHz, 112 kb/s MP3s. The decoded clips measured roughly −19.2 to −18.1 dBFS RMS with oversampled peaks at or below −2.1 dBFS. No decoder or processing package is required at runtime.

## Fallback and timing

No clean “Aha!” or “Oh dear!” was present. These slots remain caption-only. Optional replacements are `aha.mp3` and `oh-dear.mp3` in this directory, with a similar voice and levels and 0.5–1.5 seconds per cue. Include usage rights. A missing first cue cannot suppress the next recorded cue.

The browser waits for Santa to reach the waypoint before playing a reaction. If the request completes first, the superseded thinking cue is skipped or cancelled. The app never delays a response to finish a sound. A media playing event restarts the relevant gesture and starts mouth motion. This is gesture-level synchronization. Reduced motion keeps the pose static. The browser test checks real decoded samples against changing joint transforms and briefly holds a comparison request in the test harness to exercise the thinking state.
