import { CylinderGeometry, Group } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { inked, toon } from "../materials";
import type { Palette } from "../palette";

// Weapons, built to sit in a fist. In the wrist's frame the forearm runs along -Y, so a
// blade points along +X ("thumb side"), tilted towards the hand so a hanging arm holds it
// lowered and forward, like a real grip. Its "from down" angle is the wrist's total angle
// + BLADE_OFFSET. Rotate the wrist (pose nWr / fWr) to aim it.

export const BLADE = 50; // blade length, world units
const GRIP_TILT = -1.2;
export const BLADE_OFFSET = Math.PI / 2 + GRIP_TILT;

/** A katana: the runner's blade, and the ninja's. */
export function makeKatana(pal: Palette, blade = pal.paper): Group {
  const g = new Group();
  const steel = toon(blade);
  const wrap = toon(pal.ink);
  const guard = toon(pal.spotA);
  const handle = inked(new RoundedBoxGeometry(14, 3.4, 3.4, 1, 1.2), wrap, 0.8, pal.ink);
  handle.position.x = 1;
  g.add(handle);
  const tsuba = inked(new CylinderGeometry(4.2, 4.2, 1.6, 14), guard, 0.8, pal.ink);
  tsuba.rotation.z = Math.PI / 2;
  tsuba.position.x = 8.5;
  g.add(tsuba);
  const edge = inked(new RoundedBoxGeometry(BLADE, 3, 1.2, 1, 0.5), steel, 1, pal.ink);
  edge.position.x = 9.5 + BLADE / 2;
  // a slight curve: the tip half rises a touch
  edge.rotation.z = 0.03;
  g.add(edge);
  g.position.y = -2.5;
  g.rotation.z = GRIP_TILT;
  return g;
}

/** A baseball bat, held like the katana (same grip, so the same wrist angles aim it). */
export function makeBat(pal: Palette, color = pal.wood): Group {
  const g = new Group();
  const wood = toon(color);
  const tape = toon(pal.ink);
  const grip = inked(new CylinderGeometry(1.7, 1.7, 12, 10), tape, 0.8, pal.ink);
  grip.rotation.z = -Math.PI / 2;
  grip.position.x = 1;
  g.add(grip);
  const barrel = inked(new CylinderGeometry(3.6, 1.9, 42, 12), wood, 1, pal.ink);
  barrel.rotation.z = -Math.PI / 2;
  barrel.position.x = 7 + 21;
  g.add(barrel);
  g.position.y = -2.5;
  g.rotation.z = GRIP_TILT;
  return g;
}
