# Knockout 3D

The game creates the arena and both fighters locally with WebGL 2. [The link preview](web/assets/knockout-3d.jpg) is a capture from the invite room.

- [Boxer](web/game/boxer.js) constructs the helmet, optical sensors, armor and articulated joints. Surfaces that move together are merged by material.
- [Gloves](web/game/glove.js) models the knuckles, palms, thumbs and wrist straps. Canvas textures supply the leather grain, seams, padding and Sunline insignia.
- [Motion](web/game/kinematics.js) projects the pose landmarks into the ring. It solves the spine, shoulders and arms independently and animates impact recoil from direction, power and contact height. A single camera estimates reach. The keyboard follows curved paths for straight punches, hooks, uppercuts and body shots.
- [Contact](web/game/physics.js) uses the same world coordinates for both glove pairs and the moving targets. A padded surface limits visual penetration without altering the measured path.
- [Effects](web/game/effects.js) draws glove trails, sweat and impact waves in a single pooled geometry buffer. [Sound](web/sound.js) pans the synthesized swing and impact to follow the glove.
- [Arena](web/game/arena.js) creates the ring, crowd, signs and overhead lighting. [Studio lights](web/game/light.js) use a reflection probe generated once per session.
- [Renderer](web/game/ring.js) uses a perspective camera and pools the impact particles. [Software rendering](web/game/low-cost.js) uses simpler vertex lighting and a texture atlas for the stands. Both paths share the same skeleton and timing.

[Three.js r180](web/game/three-LICENSE.txt) is served locally. The browser modules come from the npm package `three@0.180.0`. The main module is `three.module.min.js` renamed to `three.js`. The geometry utilities are `BufferGeometryUtils.js` and `RoundedBoxGeometry.js` with their imports redirected to the local module.
