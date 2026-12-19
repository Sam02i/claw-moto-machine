# Claw Machine

Controls:

- **Left/Right arrows** move the carriage smoothly across the cabinet.
- Tap **Down** to run the full automatic grab, lift, carry, release, and reset sequence. Grab attempts can miss.
- Press **R** to switch to an angled view of the 3D prize pit.
- Use **Sound On/Off** for the synthesized motor, contact, grip, and drop sounds. Sounds unlock on first input because browsers require a user gesture.
- Ball prizes glow and twist open at the drop to reveal an encouraging note and a hand-drawn sticker.
- The note unfolds like a little crumpled-paper receipt. Choose **Keep playing** or **Pass it forward** when it appears.
- Use **＋ Add a message ball** to write a note, choose from 16 freebie stickers, and drop your custom ball into the front of the pit. Custom note balls are saved in this browser.

Prize collisions use one Matter.js engine mapped to the Three.js cabinet's 8 × 5 unit interior. All prizes share the same collision space so they support one another in a staggered mound below the claw. Three.js adds perspective scaling and a shallow depth offset; the scene remains 2.5D because Matter.js does not simulate Z depth.

Run locally with Vite:

    npm run dev

Open the local URL printed by Vite.
