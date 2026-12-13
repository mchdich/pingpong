# Knockout

[Start a ring on Sunline](https://sunline.club). Copy the invite link and send it to one friend. Opening the link connects the second player directly. No sign-in or pairing is required.

## Play

[**Fight the bot**](https://sunline.club/?bot=1) with your camera or keyboard. The countdown starts as soon as your controls are ready. The bot throws combinations, slips and counters, and aims low against sustained cover. Win by knockout or finish the 60-second round with more health. Press **Rematch** for another round.

Solo matches run in the browser and pause when you switch tabs or lose tracking. Choosing **Fight bot** during warm-up leaves the friend room. **Leave ring** takes you back to your invite.

Use a browser with WebGL 2. Enable graphics acceleration for the best frame rate. Allow the camera, step back until the preview shows your face, shoulders and both hands, then hold still to calibrate. Leave room to move. While you wait for your friend, try punching the sparring partner. It moves, guards and punches back. Copy the invite link at any time. When your friend connects, the partner steps out and you can check your camera movements in the mirror. Hold both fists near your cheeks until the gloves glow cyan and the ready bar fills, or click **I'm ready**. The round starts when both players are ready.

| Move | Camera | Keyboard |
| --- | --- | --- |
| Jab | Extend the left hand and pull back | J |
| Cross | Extend the right hand and pull back | K |
| Hook | Swing across from the side | U / I |
| Uppercut | Drive the glove up and forward from below | N / M |
| Body shot | Aim under the raised gloves | Shift + J / K |
| Slip | Lean when the other glove flashes | A / D or left / right arrows |
| Duck | Lower your head | S or down arrow |
| Guard | Keep both fists by your cheeks | Space |

- **Power** comes from the speed of your punch, adjusted for camera distance. Watch the percentage after you strike. Gold gloves signal a power shot. Keyboard straights and body shots use medium power. Hooks and uppercuts take longer and hit harder.
- **Guard** absorbs high hits while your gloves glow cyan. Each block uses some of the yellow stamina bar. Lower your hands to recover faster. You’re exposed while punching.
- **Counter** by punching within 1.4 seconds of a successful dodge for four bonus damage if the punch lands. A hook can catch a sideways lean. A low shot can connect with a ducking opponent.

Press C or click the crosshair on your preview to recenter. A knockout ends the match immediately. Otherwise, whoever has more health after 60 seconds wins. Both players can request a rematch in the same ring.

## Run

Use Node 24. Run `npm ci`, `npm test`, and `npm start`. Open [localhost](http://localhost:8080) in two windows or share an HTTPS deployment. Set PORT to change the port.

One Node process serves the client and the /play WebSocket. The server resolves strikes, health and timers. Rooms are temporary and restart with the process. Treat an invite as a private link. A link can be reused once the ring empties. A disconnect ends the current round.

The [referee](web/game/bout.js) and [renderer](web/game/kinematics.js) share [3D glove paths and target geometry](web/game/physics.js). Every punch sweeps the measured glove between successive samples against the moving head, torso and cover. Contact resolves at the first intersection. A miss does no damage, and the hand must retract before scoring again. Practice runs the same code locally.

Webcam frames stay in the browser. MediaPipe tracks the head, shoulders, elbows and hands in a worker when supported. Reach is estimated from a single view, so keep both hands visible. The game sends a 46-byte pose per sample along with separate gameplay events. Your browser draws the latest local pose immediately and smooths movement between updates. It reduces rendering resolution and camera workload on slower devices. Audio effects are synthesized locally. No microphone is requested.

## Deploy

The included Fly configuration targets the existing single-machine Sunline app. Run `fly deploy --remote-only --ha=false` from the repo root after authenticating with Fly. The existing volume is preserved and the game does not read or write it.

## Credits

- [MediaPipe runtime and model](web/tracking/mediapipe/NOTICE.txt) with [license](web/tracking/mediapipe/LICENSE.txt)
- Anton and Space Grotesk under the [SIL Open Font License](web/assets/fonts)
- [Original 3D models and arena](ART.md) built with [Three.js](web/game/three-LICENSE.txt)
