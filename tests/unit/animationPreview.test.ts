import { expect, it } from "vitest";
import * as THREE from "three";
import { prepareAnimationPreview } from "../../src/renderer/lib/animationPreview";

it("renders a bare rig, follows horizontal movement and loops the original poses", () => {
  const rig = new THREE.Group();
  const hips = new THREE.Bone();
  hips.name = "Hips";
  const spine = new THREE.Bone();
  spine.name = "Spine";
  spine.position.y = 10;
  hips.add(spine);
  rig.add(hips);
  rig.animations = [new THREE.AnimationClip("Jump", 1, [
    new THREE.VectorKeyframeTrack("Hips.position", [0, 0.5, 1], [0, 0, 0, 50, 10, 10, 100, 0, 20])
  ])];
  const animation = prepareAnimationPreview(rig, 2)!;
  const center = (time: number) => {
    animation.pose(time);
    return new THREE.Box3().setFromObject(animation.view).getCenter(new THREE.Vector3());
  };
  const start = center(0);
  const jump = center(0.5);
  expect(jump.y).toBeGreaterThan(start.y);
  expect(jump.x).toBeCloseTo(start.x);
  expect(jump.z).toBeCloseTo(start.z);
  expect(center(1).sub(start).length()).toBeCloseTo(0);
});

it("keeps existing meshes and rejects empty scenes", () => {
  const model = new THREE.Group();
  expect(() => prepareAnimationPreview(model, 2)).toThrow();
  model.add(new THREE.Mesh(new THREE.BufferGeometry(), new THREE.Material()));
  expect(prepareAnimationPreview(model, 2)).toBeNull();
});
