import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Button } from "@/components/ui/button";
import { prepareAnimationPreview } from "@/lib/animationPreview";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { MTLLoader, type MaterialCreator } from "three/addons/loaders/MTLLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { artifactAssetUrl, artifactUrl, type ArtifactRecord } from "@/lib/api";
import {
  addPreviewLighting,
  applyPreviewDiffuseTextureFallback,
  disposeMaterial,
  ensurePreviewGeometryNormals,
  getModelArtifactMetadata,
  modelArtifactFormat,
  normalizePreviewObject,
  preparePreviewMaterials,
  selectDiffuseTextureFileName,
  waitForPreviewAssets,
  waitForPreviewTextures
} from "@/lib/modelPreview";

export function ModelViewer({ artifact }: { artifact: ArtifactRecord }): JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [animated, setAnimated] = useState(false);
  const [paused, setPaused] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const pausedRef = useRef(paused);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let frameId = 0;
    setStatus("loading");
    setAnimated(false);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 1000);
    camera.position.set(0, 1.2, 3.2);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 0, 0);

    addPreviewLighting(scene, camera);

    const resize = () => {
      const { width, height } = container.getBoundingClientRect();
      const nextWidth = Math.max(1, Math.floor(width));
      const nextHeight = Math.max(1, Math.floor(height));
      renderer.setSize(nextWidth, nextHeight);
      camera.aspect = nextWidth / nextHeight;
      camera.updateProjectionMatrix();
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    resize();

    let animation: ReturnType<typeof prepareAnimationPreview> = null;
    let elapsed = 0;
    let last = performance.now();
    const animate = () => {
      const now = performance.now();
      if (animation && !pausedRef.current) {
        elapsed += (now - last) / 1000;
        animation.pose(elapsed);
      }
      last = now;
      controls.update();
      renderer.render(scene, camera);
      frameId = window.requestAnimationFrame(animate);
    };
    animate();

    void loadModelArtifact(artifact).then(object => {
      if (disposed) return;
      animation = prepareAnimationPreview(object, 2.2);
      if (animation) {
        elapsed = animation.duration / 3;
        setAnimated(true);
      } else {
        ensurePreviewGeometryNormals(object);
        normalizePreviewObject(object);
        preparePreviewMaterials(object);
      }
      scene.add(animation?.view ?? object);
      setStatus("ready");
    }).catch(() => {
      if (!disposed) setStatus("error");
    });

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.dispose();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          disposeMaterial(object.material);
        }
      });
      renderer.domElement.remove();
    };
  }, [artifact]);

  return (
    <div className="relative h-[32rem] min-h-96 overflow-hidden rounded-md bg-muted">
      <div ref={containerRef} className="h-full w-full" />
      {animated && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="absolute bottom-3 left-3"
          onClick={() => {
            pausedRef.current = !paused;
            setPaused(!paused);
          }}
        >
          {paused ? "Play animation" : "Pause animation"}
        </Button>
      )}
      {status === "loading" ? (
        <div className="absolute inset-0 flex items-center justify-center bg-background/55 text-sm text-muted-foreground">
          Loading model...
        </div>
      ) : null}
      {status === "error" ? (
        <div className="absolute inset-0 flex items-center justify-center bg-background/80 p-4 text-center text-sm text-muted-foreground">
          3D model preview unavailable.
        </div>
      ) : null}
    </div>
  );
}

async function loadModelArtifact(artifact: ArtifactRecord): Promise<THREE.Group> {
  const format = modelArtifactFormat(artifact);
  if (format === "obj") return loadObjArtifact(artifact);
  if (format === "fbx") return loadFbxArtifact(artifact);
  throw new Error(`Unsupported model artifact: ${artifact.name}`);
}

async function loadObjArtifact(artifact: ArtifactRecord): Promise<THREE.Group> {
  const metadata = getModelArtifactMetadata(artifact.metadata);
  const objUrl = metadata.objFileName ? await artifactAssetUrl(artifact.id, metadata.objFileName) : await artifactUrl(artifact.id);
  const mtlUrl = metadata.mtlFileName ? await artifactAssetUrl(artifact.id, metadata.mtlFileName) : null;
  const fallbackTextureFileName = selectDiffuseTextureFileName(metadata.textureFileNames);
  const fallbackTextureUrl = fallbackTextureFileName ? await artifactAssetUrl(artifact.id, fallbackTextureFileName) : null;
  const manager = new THREE.LoadingManager();
  const objLoader = new OBJLoader(manager);
  let assetsLoaded = waitForPreviewAssets(manager);

  if (mtlUrl) {
    const materials = await new Promise<MaterialCreator>((resolve, reject) => {
      new MTLLoader(manager).load(mtlUrl, resolve, undefined, reject);
    });
    assetsLoaded = waitForPreviewAssets(manager);
    materials.preload();
    objLoader.setMaterials(materials);
  }

  const object = await new Promise<THREE.Group>((resolve, reject) => {
    objLoader.load(objUrl, resolve, undefined, reject);
  });
  await applyPreviewDiffuseTextureFallback(object, fallbackTextureUrl, manager);
  await assetsLoaded;
  await waitForPreviewTextures(object);
  return object;
}

async function loadFbxArtifact(artifact: ArtifactRecord): Promise<THREE.Group> {
  const fbxUrl = await artifactUrl(artifact.id);
  const manager = new THREE.LoadingManager();
  const assetsLoaded = waitForPreviewAssets(manager);
  const object = await new Promise<THREE.Group>((resolve, reject) => {
    new FBXLoader(manager).load(fbxUrl, resolve, undefined, reject);
  });
  await assetsLoaded;
  await waitForPreviewTextures(object);
  return object;
}
