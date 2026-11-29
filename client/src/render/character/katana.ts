import { CylinderGeometry, Group } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { inked, toon } from "../materials";
import type { Palette } from "../palette";

// A katana, built to sit in a fist: in the wrist's frame the forearm runs along -Y, so the
// blade points along +X ("thumb side"), tilted towards the hand so a hanging arm holds it
// lowered and forward, like a real grip. Its "from down" angle is the wrist's total angle
// + BLADE_OFFSET. Rotate the wrist (pose nWr / fWr) to aim it.

export const BLADE = 50; // blade length, world units
const GRIP_TILT = -1.2;
export const BLADE_OFFSET = Math.PI / 2 + GRIP_TILT;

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
