# Knockout

[Start a ring on Sunline](https://sunline.club). Copy the invite link and send it to one friend. Opening the link connects the second player directly. No sign-in or pairing is required.

## Play

Allow the camera, step back until the preview shows your face, shoulders and both hands, then hold still to calibrate. Leave room to move. Raise both fists near your cheeks for a moment or click **I'm ready**. The round starts when both players are ready.

| Move | Camera | Keyboard |
| --- | --- | --- |
| Jab | Extend the left hand and pull back | J |
| Cross | Extend the right hand and pull back | K |
| Slip | Lean when the other glove flashes | A / D or left / right arrows |
| Duck | Lower your head | S or down arrow |
| Guard | Keep both fists by your cheeks | Space |

Press C or click the crosshair on your preview to recenter. The yellow bar shows stamina. Drop your guard to recover more quickly. An opponent can aim at a held lean, so time each dodge. A knockout ends the match immediately. Otherwise, whoever has more health after 60 seconds wins. Both players can request a rematch in the same ring.

## Run

Use Node 24. Run `npm ci`, `npm test`, and `npm start`. Open [localhost](http://localhost:8080) in two windows or share an HTTPS deployment. Set PORT to change the port.

One Node process serves the client and the /play WebSocket. The server resolves strikes, health and timers. Rooms are temporary and restart with the process. Treat an invite as a private link. A link can be reused once the ring empties. A disconnect ends the current round.

Webcam frames stay in the browser. MediaPipe runs in a worker when supported. Only the derived head offsets, glove positions, guard and gameplay events travel to the game server. Audio effects are synthesized locally. No microphone is requested.

## Deploy

The included Fly configuration targets the existing single-machine Sunline app. Run `fly deploy --remote-only --ha=false` from the repo root after authenticating with Fly. The existing volume is preserved and the game does not read or write it.

## Credits

- [MediaPipe runtime and model](web/tracking/mediapipe/NOTICE.txt) with [license](web/tracking/mediapipe/LICENSE.txt)
- Jersey 10, Press Start 2P and Space Grotesk under the [SIL Open Font License](web/assets/fonts)
- [Original background artwork](ART.md) and hand-coded boxing sprites
