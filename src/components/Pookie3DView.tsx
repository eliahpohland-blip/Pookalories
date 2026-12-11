import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { RefreshCw, RotateCw } from 'lucide-react';
import * as THREE from 'three';

type EquippedItems = Partial<Record<'head' | 'face' | 'outfit' | 'effect', string>>;
type Props = { equippedItems: EquippedItems; compact?: boolean; onTap?: () => void };

function sphere(parent: THREE.Group, color: string, position: [number, number, number], scale: [number, number, number], segments = 28) {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, segments, Math.max(12, Math.floor(segments * 0.7))),
    new THREE.MeshStandardMaterial({ color, roughness: 0.48, metalness: 0.02 }),
  );
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  parent.add(mesh);
  return mesh;
}
function torus(parent: THREE.Group, color: string, position: [number, number, number], radius: number, tube: number, rotation: [number, number, number] = [0, 0, 0]) {
  const mesh = new THREE.Mesh(
    new THREE.TorusGeometry(radius, tube, 10, 48),
    new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.14 }),
  );
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  parent.add(mesh);
  return mesh;
}
function addCrown(parent: THREE.Group, color: string) {
  const gold = new THREE.MeshStandardMaterial({ color, metalness: 0.58, roughness: 0.28 });
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.075, 10, 40), gold);
  band.position.y = 1.1;
  parent.add(band);
  for (let index = 0; index < 5; index += 1) {
    const x = (index - 2) * 0.22;
    const point = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.36, 4), gold);
    point.position.set(x, 1.29 + (index % 2) * 0.04, 0.01);
    point.rotation.y = Math.PI / 4;
    parent.add(point);
    sphere(parent, '#FFF3B0', [x, 1.43 + (index % 2) * 0.04, 0.06], [0.055, 0.055, 0.055], 14);
  }
}
function createPookie(equipped: EquippedItems) {
  const root = new THREE.Group();
  const purple = new THREE.MeshStandardMaterial({ color: '#A78BFA', roughness: 0.58 });
  const earPurple = new THREE.MeshStandardMaterial({ color: '#9675EA', roughness: 0.56 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 36), purple);
  body.scale.set(1.02, 1.16, 0.78);
  body.position.y = -0.02;
  root.add(body);

  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), earPurple);
    ear.position.set(side * 0.77, 0.87, -0.02);
    ear.scale.set(0.28, 0.54, 0.24);
    ear.rotation.z = side * -0.42;
    root.add(ear);
    sphere(root, '#E9D5FF', [side * 0.78, 0.88, 0.19], [0.115, 0.31, 0.045], 18);
    sphere(root, '#F2D8EA', [side * 0.38, -0.92, 0.22], [0.29, 0.16, 0.3], 20);
    sphere(root, '#A78BFA', [side * 0.9, -0.46, 0.02], [0.22, 0.29, 0.25], 20);
  }

  sphere(root, '#33264D', [-0.32, 0.16, 0.69], [0.075, 0.12, 0.065], 22);
  sphere(root, '#33264D', [0.32, 0.16, 0.69], [0.075, 0.12, 0.065], 22);
  sphere(root, '#FFFFFF', [-0.34, 0.21, 0.745], [0.022, 0.03, 0.018], 12);
  sphere(root, '#FFFFFF', [0.30, 0.21, 0.745], [0.022, 0.03, 0.018], 12);
  sphere(root, '#F4B6D2', [-0.59, -0.12, 0.57], [0.16, 0.09, 0.045], 20);
  sphere(root, '#F4B6D2', [0.59, -0.12, 0.57], [0.16, 0.09, 0.045], 20);
  const smileCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.15, -0.25, 0.69),
    new THREE.Vector3(0, -0.34, 0.74),
    new THREE.Vector3(0.15, -0.25, 0.69),
  ]);
  root.add(new THREE.Mesh(new THREE.TubeGeometry(smileCurve, 18, 0.025, 8, false), new THREE.MeshStandardMaterial({ color: '#33264D', roughness: 0.7 })));
  sphere(root, '#E9D5FF', [0, -0.62, 0.67], [0.34, 0.13, 0.035], 22);

  const head = equipped.head;
  if (head === 'star-crown' || head === 'cosmic-crown') addCrown(root, head === 'cosmic-crown' ? '#F5C45E' : '#E8C56A');
  if (head === 'mint-bow') {
    sphere(root, '#80DCCB', [-0.56, 0.98, 0.41], [0.22, 0.15, 0.12], 22);
    const bow = sphere(root, '#80DCCB', [-0.3, 0.98, 0.43], [0.22, 0.15, 0.12], 22);
    bow.rotation.z = -0.3;
    sphere(root, '#F8E8B8', [-0.43, 0.98, 0.54], [0.09, 0.09, 0.07], 18);
  }
  if (head === 'flower-crown') {
    torus(root, '#6DBD8A', [0, 0.91, 0.02], 0.61, 0.055, [0.2, 0, 0]);
    for (let index = 0; index < 7; index += 1) {
      const angle = Math.PI * (0.12 + index * 0.76 / 6);
      const x = Math.cos(angle) * 0.64;
      const y = 0.91 + Math.sin(angle) * 0.33;
      sphere(root, index % 2 ? '#FFE08A' : '#F6AFCB', [x, y, 0.32], [0.12, 0.12, 0.08], 16);
      sphere(root, '#FFF6D6', [x, y + 0.01, 0.4], [0.045, 0.045, 0.035], 12);
    }
  }
  if (head === 'little-cap') {
    sphere(root, '#5F74C9', [0, 1.08, 0.02], [0.69, 0.28, 0.52], 24);
    const brim = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshStandardMaterial({ color: '#4357AB', roughness: 0.5 }));
    brim.position.set(0, 0.98, 0.43);
    brim.scale.set(0.56, 0.065, 0.24);
    root.add(brim);
  }

  if (equipped.face === 'moon-glasses') {
    torus(root, '#E8C56A', [-0.32, 0.16, 0.77], 0.19, 0.035);
    torus(root, '#E8C56A', [0.32, 0.16, 0.77], 0.19, 0.035);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.035), new THREE.MeshStandardMaterial({ color: '#E8C56A', metalness: 0.5 }));
    bridge.position.set(0, 0.16, 0.78);
    root.add(bridge);
  }
  if (equipped.face === 'pixel-headphones') {
    torus(root, '#5D5BD6', [0, 0.21, 0.04], 0.91, 0.085, [0, 0, 0]);
    sphere(root, '#4D4ACB', [-0.91, 0.14, 0.17], [0.2, 0.27, 0.18], 20);
    sphere(root, '#4D4ACB', [0.91, 0.14, 0.17], [0.2, 0.27, 0.18], 20);
    sphere(root, '#A5A0FF', [-0.94, 0.14, 0.3], [0.09, 0.14, 0.06], 16);
    sphere(root, '#A5A0FF', [0.94, 0.14, 0.3], [0.09, 0.14, 0.06], 16);
  }

  if (equipped.outfit === 'rainbow-scarf') {
    torus(root, '#F5A5CC', [0, -0.36, 0], 0.7, 0.13, [0.08, 0, 0]);
    const tail = sphere(root, '#F5A5CC', [0.43, -0.73, 0.57], [0.16, 0.37, 0.07], 18);
    tail.rotation.z = -0.22;
    sphere(root, '#F9D38A', [0.43, -0.86, 0.635], [0.1, 0.06, 0.025], 14);
  }
  if (equipped.outfit === 'berry-hoodie' || equipped.outfit === 'cloud-sweater') {
    const outfitColor = equipped.outfit === 'berry-hoodie' ? '#B86FBA' : '#DDE8F8';
    torus(root, outfitColor, [0, -0.63, 0.01], 0.68, 0.15, [0, 0, 0]);
    sphere(root, outfitColor, [0, -0.78, 0.53], [0.44, 0.22, 0.1], 20);
    if (equipped.outfit === 'berry-hoodie') {
      sphere(root, '#F6D6F0', [-0.18, -0.75, 0.62], [0.035, 0.13, 0.02], 12);
      sphere(root, '#F6D6F0', [0.18, -0.75, 0.62], [0.035, 0.13, 0.02], 12);
    }
  }

  if (equipped.effect === 'rainbow-wings' || equipped.effect === 'galaxy-wings') {
    const wingColor = equipped.effect === 'galaxy-wings' ? '#5966C9' : '#F29CCB';
    for (const side of [-1, 1]) {
      const wing = sphere(root, wingColor, [side * 0.95, 0.15, -0.36], [0.48, 0.32, 0.13], 24);
      wing.rotation.z = side * -0.42;
      sphere(root, equipped.effect === 'galaxy-wings' ? '#D8C3FF' : '#FFD77F', [side * 1.12, 0.22, -0.23], [0.2, 0.16, 0.1], 16);
    }
  }
  if (equipped.effect === 'sparkle-aura' || equipped.effect === 'starlight-aura') {
    const auraColor = equipped.effect === 'starlight-aura' ? '#F4CF78' : '#C7B5FF';
    torus(root, auraColor, [0, -0.02, 0], 1.18, 0.035, [Math.PI / 2.55, 0.12, 0]);
    for (let index = 0; index < 5; index += 1) {
      const angle = index * Math.PI * 0.4;
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.075), new THREE.MeshStandardMaterial({ color: auraColor, metalness: 0.3, roughness: 0.3 }));
      star.position.set(Math.cos(angle) * 1.15, Math.sin(angle) * 0.82, 0.35 + (index % 2) * 0.08);
      root.add(star);
    }
  }
  return root;
}

export default function Pookie3DView({ equippedItems, compact = false, onTap }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<THREE.Group | null>(null);
  const dragRef = useRef<{ startX: number; startYaw: number; moved: boolean } | null>(null);
  const autoRotateRef = useRef(false);
  const [autoRotate, setAutoRotate] = useState(false);
  const [webglError, setWebglError] = useState(false);
  const [dragging, setDragging] = useState(false);
  const signature = ['head', 'face', 'outfit', 'effect'].map(slot => equippedItems[slot as keyof EquippedItems] || '').join('|');

  useEffect(() => { autoRotateRef.current = autoRotate; }, [autoRotate]);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return undefined;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch {
      setWebglError(true);
      return undefined;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, compact ? 1.35 : 1.7));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
    camera.position.set(0, 0.05, compact ? 4.65 : 5.1);
    const ambient = new THREE.HemisphereLight('#FFFFFF', '#8A75B5', 2.0);
    scene.add(ambient);
    const keyLight = new THREE.DirectionalLight('#FFFFFF', 3.0);
    keyLight.position.set(-3, 4, 5);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight('#B5D9FF', 18, 10);
    rimLight.position.set(3, 1, -3);
    scene.add(rimLight);

    const floorShadow = new THREE.Mesh(
      new THREE.CircleGeometry(1, 48),
      new THREE.MeshBasicMaterial({ color: '#8D76C3', transparent: true, opacity: 0.11 }),
    );
    floorShadow.rotation.x = -Math.PI / 2;
    floorShadow.scale.set(1.0, 0.38, 1);
    floorShadow.position.y = -1.12;
    scene.add(floorShadow);

    const root = createPookie(Object.fromEntries(['head', 'face', 'outfit', 'effect'].map((slot, index) => [slot, signature.split('|')[index]])) as EquippedItems);
    rootRef.current = root;
    scene.add(root);

    const resize = () => {
      if (!host.isConnected) return;
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(host);
    if (!observer) window.addEventListener('resize', resize);

    let animationFrame = 0;
    const animate = (time: number) => {
      if (autoRotateRef.current && !dragRef.current) root.rotation.y += 0.006;
      root.position.y = Math.sin(time * 0.0016) * 0.035;
      renderer.render(scene, camera);
      animationFrame = window.requestAnimationFrame(animate);
    };
    animationFrame = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      observer?.disconnect();
      if (!observer) window.removeEventListener('resize', resize);
      rootRef.current = null;
      scene.traverse(object => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach(material => material.dispose());
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentElement === host) host.removeChild(renderer.domElement);
    };
  }, [signature, compact]);

  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('button')) return;
    if (event.button !== 0) return;
    dragRef.current = { startX: event.clientX, startYaw: rootRef.current?.rotation.y ?? 0, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const delta = event.clientX - drag.startX;
    if (Math.abs(delta) > 3) drag.moved = true;
    if (drag.moved && rootRef.current) rootRef.current.rotation.y = drag.startYaw + delta * 0.012;
  }
  function pointerUp(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setDragging(false);
    if (!drag.moved) onTap?.();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function resetView() {
    if (rootRef.current) rootRef.current.rotation.y = 0;
    setAutoRotate(false);
  }

  return <div className={'pookie-3d-shell' + (compact ? ' is-compact' : '')}>
    <div
      className={'pookie-3d-stage' + (dragging ? ' is-dragging' : '')}
      ref={mountRef}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={pointerUp}
      onPointerCancel={() => { dragRef.current = null; setDragging(false); }}
      onPointerLeave={() => { if (dragRef.current && !dragRef.current.moved) dragRef.current = null; }}
      onPointerMoveCapture={event => { if (dragRef.current && Math.abs(event.clientX - dragRef.current.startX) > 3) setDragging(true); }}
      aria-label="Pookie in 3D. Ziehe nach links oder rechts, um ihn um 360 Grad zu drehen."
    >
      {webglError && <div className="pookie-3d-fallback"><span>💜</span><b>Pookie möchte sich gerade nicht drehen.</b><small>WebGL ist auf diesem Gerät nicht verfügbar.</small></div>}
    </div>
    {!compact && <div className="pookie-3d-controls">
      <span><RotateCw size={13}/> Ziehen zum Drehen</span>
      <button type="button" className={autoRotate ? 'active' : ''} onClick={() => setAutoRotate(value => !value)}><RefreshCw size={13}/>{autoRotate ? 'Drehung stoppen' : '360°-Modus'}</button>
      <button type="button" onClick={resetView}>Zurücksetzen</button>
    </div>}
  </div>;
}
