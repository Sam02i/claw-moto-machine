// Front view into a deep cabinet. Prize depth is projected onto the receding floor.

export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

export function makeView(w, h, cw) {
  const ch = cw * 0.78;                             // compact three-prong claw proportions
  const scale = (z) => 1 - 0.28 * z;               // farther prizes shrink toward the back wall
  const top = (z) => lerp(h * 0.015, h * 0.13, z); // ceiling line
  const beamH = (z) => h * 0.032 * scale(z);       // bridge thickness
  const pinY = (z) => top(z) + beamH(z) * 2.3;     // where the cable leaves the trolley
  const floorY = (z) => h * (1.005 - 0.43 * z);    // front row settles into the floor lip
  const lenMin = (z) => h * 0.001 * scale(z);       // parked just below the trolley
  const range = (z) => floorY(0) * 0.985 - pinY(z) - ch * scale(z);
  const cable = (z, hd) => lenMin(z) + hd * Math.max(range(z) - lenMin(z), 0);
  const halfWidth = (z) => (w / 2) * lerp(1, 0.93, z);          // side walls
  const xScreen = (xn, z) => w / 2 + xn * (halfWidth(z) - cw * scale(z) * 0.5);
  return { ch, scale, top, beamH, pinY, floorY, cable, halfWidth, xScreen };
}
