import * as THREE from "three";

// Animation-only FBXs have joints but no surfaces for WebGL to draw.
// Attach rounded segments in bone-local space so the original rig drives them.
function dressSkeleton(bones: THREE.Bone[]): void {
  const sphere = new THREE.SphereGeometry(1, 16, 12);
  const shell = new THREE.MeshStandardMaterial({ color: 0xe2e5fa });
  const accent = new THREE.MeshStandardMaterial({ color: 0xa487ed });
  const joint = new THREE.MeshStandardMaterial({ color: 0x646889 });
  const up = new THREE.Vector3(0, 1, 0);
  for (const bone of bones) {
    const parent = bone.parent;
    if (!(parent instanceof THREE.Bone)) continue;
    const offset = bone.position;
    const length = offset.length();
    if (!length) continue;
    const head = /HeadTop_End$/i.test(bone.name);
    const torso = /(?:Spine\d*|Neck)$/i.test(bone.name);
    const finger = /Hand(?:Thumb|Index|Middle|Ring|Pinky)/i.test(bone.name);
    const foot = /Toe(Base|_End)$/i.test(bone.name);
    const collar = /Head$/i.test(bone.name);
    const hip = /UpLeg$/i.test(bone.name);
    let radius = length * 0.16;
    if (torso) radius = length * 1.08;
    if (foot || collar || hip || head) radius = length * 0.4;
    const segment = new THREE.Mesh(sphere, torso || hip ? accent : shell);
    segment.position.copy(offset).multiplyScalar(0.5);
    segment.quaternion.setFromUnitVectors(up, offset.clone().normalize());
    segment.scale.set(radius, length * (torso ? 0.9 : 0.58), torso || foot ? radius * 0.68 : radius);
    parent.add(segment);
    if (!finger && !head && !torso) {
      const pivot = new THREE.Mesh(sphere, joint);
      pivot.scale.setScalar(radius * 0.78);
      parent.add(pivot);
    }
  }
}

export function prepareAnimationPreview(object: THREE.Group, size: number) {
  const bones: THREE.Bone[] = [];
  let hasMesh = false;
  object.traverse(child => {
    if (child instanceof THREE.Bone) bones.push(child);
    if (child instanceof THREE.Mesh) hasMesh = true;
  });
  if (hasMesh) return null;
  const clip = object.animations[0];
  if (!bones.length || !clip || !(clip.duration > 0)) throw new Error("No playable model or rig");
  dressSkeleton(bones);
  const mixer = new THREE.AnimationMixer(object);
  mixer.clipAction(clip).play();

  // Follow horizontal root motion while retaining jumps. Fit the entire loop
  // once so the camera doesn't zoom in and out as the pose changes.
  const root = bones[0];
  const frame = new THREE.Group();
  frame.add(object);
  const position = new THREE.Vector3();
  const pose = (seconds: number) => {
    mixer.setTime(seconds % clip.duration);
    frame.worldToLocal(root.getWorldPosition(position));
    frame.position.x = -position.x;
    frame.position.z = -position.z;
    frame.updateMatrixWorld(true);
  };
  const bounds = new THREE.Box3();
  for (let i = 0; i < 24; i++) {
    pose(clip.duration * i / 24);
    bounds.expandByObject(frame);
  }
  const extent = bounds.getSize(new THREE.Vector3());
  const span = Math.max(extent.x, extent.y, extent.z);
  if (!Number.isFinite(span) || span <= 0) throw new Error("Empty animation bounds");
  const view = new THREE.Group();
  view.add(frame);
  view.scale.setScalar(size / span);
  view.position.copy(bounds.getCenter(new THREE.Vector3())).multiplyScalar(-size / span);
  pose(clip.duration / 3);
  return { view, pose, duration: clip.duration };
}
