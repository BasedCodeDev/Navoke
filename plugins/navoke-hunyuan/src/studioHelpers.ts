export type Topology = "Quads" | "Triangles";
export const currentModelText = (body: string): string => body.split(/\bAssets\s+Layer\s+Property\b/)[0];
export const isModelRunning = (body: string): boolean => /Generating|Queuing|\d+%/.test(currentModelText(body));
export function modelFailure(body: string): string | null {
  const current = currentModelText(body);
  return /failed|exhausted|insufficient|server is overloaded/i.test(current) ? current : null;
}
export function isModelReady(body: string): boolean {
  const current = currentModelText(body);
  return !/Generating|Queuing|Loading|\d+%/.test(current) && /Vertex Count\s*\d+/.test(current);
}
export function manualActionReason(body: string, url = ""): string | null {
  const current = currentModelText(body);
  if (/captcha|verify (?:that )?you(?:'re| are) human|human verification|security verification|complete.*verification/i.test(current)) {
    return "Complete the Hunyuan verification in the visible Navoke browser, then resume.";
  }
  if (/^https:\/\/hy3d\.tencent\.ai\/login(?:[/?#]|$)/i.test(url) || /sign in to|log in to|login required|session expired|sign in with|log in with|enter (?:your )?(?:email|verification code)/i.test(current)) {
    return "Sign in to Hunyuan in the visible Navoke browser, then resume.";
  }
  return null;
}

export function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const stop = () => { clearTimeout(timer); reject(signal.reason ?? new Error("Cancelled")); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });
}

export function referenceUrls(images: Array<{ src: string }>): string[] {
  return [...new Set(images.map((image) => image.src).filter((src) => /_[a-f0-9]{32}\.png(?:[?#]|$)/i.test(src)))];
}
export function requireCompletedPhases(completed: readonly string[], required: readonly string[]): void {
  if (!required.every((phase, index) => completed[index] === phase)) {
    throw new Error(`Required Hunyuan phases have not completed in order: ${required.join(", ")}.`);
  }
}

interface Gltf {
  meshes?: Array<{ primitives: Array<{ attributes: { POSITION?: number }; indices?: number; mode?: number }> }>;
  accessors?: Array<{ count: number }>;
  materials?: unknown[];
  textures?: Array<{ source?: number }>;
  images?: Array<{ bufferView?: number; uri?: string }>;
  bufferViews?: Array<{ buffer: number; byteOffset?: number; byteLength: number }>;
  buffers?: Array<{ byteLength: number; uri?: string }>;
}
/** Inspect actual exported geometry; requested face count is not an output measurement. */
export function inspectGlb(data: Buffer): { meshes: number; materials: number; embeddedImages: number; vertexCount: number; triangleCount: number; bytes: number } {
  const invalid = () => new Error("Invalid GLB download.");
  if (data.length < 28 || data.toString("ascii", 0, 4) !== "glTF" || data.readUInt32LE(4) !== 2 || data.readUInt32LE(8) !== data.length) throw invalid();
  let offset = 12;
  let gltf: Gltf | undefined;
  let binBytes = 0;
  while (offset < data.length) {
    if (offset + 8 > data.length) throw invalid();
    const length = data.readUInt32LE(offset);
    const type = data.readUInt32LE(offset + 4);
    if (length % 4 !== 0 || offset + 8 + length > data.length) throw invalid();
    if (offset === 12) {
      if (type !== 0x4e4f534a) throw invalid();
      try { gltf = JSON.parse(data.subarray(offset + 8, offset + 8 + length).toString("utf8")); } catch { throw invalid(); }
    } else if (type === 0x004e4942) {
      if (binBytes) throw invalid();
      binBytes = length;
    }
    offset += 8 + length;
  }
  if (!gltf || !gltf.meshes?.length || !gltf.images?.length || !gltf.materials?.length || !gltf.textures?.length || !binBytes) {
    throw new Error("GLB lacks embedded mesh textures.");
  }
  for (const image of gltf.images) {
    const view = image.bufferView === undefined ? undefined : gltf.bufferViews?.[image.bufferView];
    if (image.uri || !view || view.buffer !== 0 || !Number.isInteger(view.byteLength) || view.byteLength <= 0 || (view.byteOffset ?? 0) < 0 || (view.byteOffset ?? 0) + view.byteLength > binBytes || gltf.buffers?.[0]?.uri) {
      throw new Error("GLB lacks valid embedded image data.");
    }
  }
  let vertexCount = 0;
  let triangleCount = 0;
  const positions = new Set<number>();
  const count = (index: number | undefined): number => {
    const value = index === undefined ? undefined : gltf.accessors?.[index]?.count;
    if (!Number.isSafeInteger(value) || value! <= 0) throw new Error("GLB has invalid geometry accessors.");
    return value!;
  };
  for (const mesh of gltf.meshes) {
    if (!mesh.primitives?.length) throw new Error("GLB has no mesh primitives.");
    for (const primitive of mesh.primitives) {
      const position = primitive.attributes?.POSITION;
      const vertices = count(position);
      if (!positions.has(position!)) { positions.add(position!); vertexCount += vertices; }
      const elements = primitive.indices === undefined ? vertices : count(primitive.indices);
      const mode = primitive.mode ?? 4;
      if (mode === 4 && elements % 3 === 0) triangleCount += elements / 3;
      else if ((mode === 5 || mode === 6) && elements >= 3) triangleCount += elements - 2;
      else throw new Error("GLB has unsupported or invalid triangle geometry.");
    }
  }
  return { meshes: gltf.meshes.length, materials: gltf.materials.length, embeddedImages: gltf.images.length, vertexCount, triangleCount, bytes: data.length };
}

export interface ReferenceInput { frontImage: string; backImage: string; leftImage?: string; rightImage?: string; topImage?: string }
export function referenceViews(input: ReferenceInput): Array<{ slot: number; file: string; label: string }> {
  return [
    { slot: 2, file: input.frontImage, label: "Front View" },
    { slot: 3, file: input.backImage, label: "Back View" },
    ...(input.leftImage ? [{ slot: 4, file: input.leftImage, label: "Left View" }] : []),
    ...(input.rightImage ? [{ slot: 5, file: input.rightImage, label: "Right View" }] : []),
    ...(input.topImage ? [{ slot: 6, file: input.topImage, label: "Top View" }] : [])
  ];
}

export function modelMetadata(input: ReferenceInput & { topology: Topology }, data: Buffer, completedPhases: readonly string[]) {
  requireCompletedPhases(completedPhases, ["geometry", "retopology", "texture"]);
  return {
    source: "hunyuan-global-studio", frontImage: input.frontImage, backImage: input.backImage,
    ...(input.leftImage ? { leftImage: input.leftImage } : {}),
    ...(input.rightImage ? { rightImage: input.rightImage } : {}),
    ...(input.topImage ? { topImage: input.topImage } : {}),
    requestedGeometryFaces: 50000, topology: input.topology,
    retopology: { type: input.topology, density: "Low", completed: true },
    format: "glb", ...inspectGlb(data)
  };
}
