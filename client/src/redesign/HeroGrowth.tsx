import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { easeInOut, easeOut, glowSprite, glowTubeVertex, mountHero, type HeroEnv } from "./heroRuntime";

// Option A, "from maze to growth": the brand maze sculpture; as the visitor scrolls,
// its walls rise into a skyline of bars and the glowing route lifts into a gold trend line.
const SIZE = 9, STEP = 0.76;

function makeMaze() {
  let seed = 317;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const cells = Array.from({ length: SIZE * SIZE }, () => ({ walls: [true, true, true, true], visited: false }));
  const parents = new Map<number, number>();
  const stack = [0];
  cells[0].visited = true;
  const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  while (stack.length) {
    const cur = stack[stack.length - 1], x = cur % SIZE, z = Math.floor(cur / SIZE);
    const opts = dirs.flatMap(([dx, dz], d) => { const nx = x + dx, nz = z + dz, n = nz * SIZE + nx; return nx >= 0 && nx < SIZE && nz >= 0 && nz < SIZE && !cells[n].visited ? [{ n, d }] : []; });
    if (!opts.length) { stack.pop(); continue; }
    const { n, d } = opts[Math.floor(random() * opts.length)];
    cells[cur].walls[d] = false; cells[n].walls[(d + 2) % 4] = false; cells[n].visited = true; parents.set(n, cur); stack.push(n);
  }
  const route = [SIZE * SIZE - 1];
  while (route[route.length - 1] !== 0) route.push(parents.get(route[route.length - 1])!);
  cells[0].walls[0] = false; cells[SIZE * SIZE - 1].walls[2] = false;
  return { cells, route: route.reverse() };
}

function build({ mobile, pixelRatio }: HeroEnv) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1.25, 0.1, 80);
  const world = new THREE.Group();
  scene.add(world);
  scene.add(new THREE.HemisphereLight(0xc4dcff, 0x061235, 2.1));
  const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(-5, 10, 6); scene.add(key);
  const rim = new THREE.DirectionalLight(0x3fb5ff, 3.4); rim.position.set(6, 3, -7); scene.add(rim);
  const warm = new THREE.PointLight(0xffc65a, 0, 14, 1.6); warm.position.set(1, 5.5, 1); scene.add(warm);

  const span = SIZE * STEP, c = (SIZE - 1) * STEP / 2;
  const floor = new THREE.Mesh(new THREE.BoxGeometry(span + 0.45, 0.22, span + 0.45), new THREE.MeshStandardMaterial({ color: 0x0c2a6e, roughness: 0.4, metalness: 0.6 }));
  floor.position.y = -0.13; world.add(floor);
  const edge = new THREE.LineSegments(new THREE.EdgesGeometry(floor.geometry), new THREE.LineBasicMaterial({ color: 0x7fb6ff, transparent: true, opacity: 0.35 }));
  edge.position.copy(floor.position); world.add(edge);

  const { cells, route } = makeMaze();
  const walls: { x: number; z: number; h: boolean; t: number; grow: number }[] = [];
  const hash = (n: number) => { const s = Math.sin(n * 91.7) * 43758.5453; return s - Math.floor(s); };
  cells.forEach((cell, i) => {
    const x = (i % SIZE) * STEP - c, z = Math.floor(i / SIZE) * STEP - c;
    const add = (wx: number, wz: number, h: boolean) => walls.push({ x: wx, z: wz, h, t: 0, grow: 0 });
    if (cell.walls[0]) add(x, z - STEP / 2, true);
    if (cell.walls[3]) add(x - STEP / 2, z, false);
    if (i % SIZE === SIZE - 1 && cell.walls[1]) add(x + STEP / 2, z, false);
    if (Math.floor(i / SIZE) === SIZE - 1 && cell.walls[2]) add(x, z + STEP / 2, true);
  });
  // Screen-right for this camera is +x -z, so the skyline climbs left to right.
  walls.forEach((w, i) => {
    w.t = Math.min(1, Math.max(0, (w.x - w.z + 2 * c) / (4 * c)));
    w.grow = 0.3 + 3.1 * Math.pow(w.t, 1.55) * (0.72 + 0.56 * hash(i + 3));
  });
  const maxGrow = Math.max(...walls.map(w => w.grow));
  const wallMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.38, emissive: 0x0a2a8a, emissiveIntensity: 0.35 }), walls.length);
  wallMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  world.add(wallMesh);
  const baseBlue = new THREE.Color(0x1f56e0), deep = new THREE.Color(0x173f9e), sky = new THREE.Color(0x67c8ff), gold = new THREE.Color(0xffc65a), tmp = new THREE.Color();
  const dummy = new THREE.Object3D();

  // Route: a tube whose shader lifts it above the skyline and turns it gold.
  const pts = route.map(i => new THREE.Vector3((i % SIZE) * STEP - c, 0.05, Math.floor(i / SIZE) * STEP - c));
  pts.unshift(new THREE.Vector3(-c, 0.05, -span / 2 - 0.25));
  pts.push(new THREE.Vector3(c, 0.05, span / 2 + 0.25));
  const curve = new THREE.CurvePath<THREE.Vector3>();
  pts.slice(1).forEach((p, i) => curve.add(new THREE.LineCurve3(pts[i], p)));
  const routeUniforms = { uLift: { value: 0 }, uReveal: { value: 0 }, uTime: { value: 0 }, uAlpha: { value: 1 } };
  const routeShader = (core: boolean) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: core ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: { ...routeUniforms, uCore: { value: core ? 1 : 0 }, uLiftY: { value: 0 } },
    vertexShader: glowTubeVertex,
    fragmentShader: `uniform float uLift, uReveal, uTime, uCore; varying float vA; varying vec3 vN; varying vec3 vV;
      void main(){ float vAlong = vA; if(vAlong > uReveal) discard;
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.5);
        vec3 cyan = vec3(0.55,0.88,1.0), gold = vec3(1.0,0.78,0.36);
        vec3 col = cyan;
        float pulse = exp(-pow((vAlong - fract(uTime*0.16))*26.0, 2.0));
        col += pulse * 0.9;
        float fade = 1.0 - uLift;
        gl_FragColor = vec4(col * (uCore > 0.5 ? 1.4 : 1.0), fade * (uCore > 0.5 ? 1.0 : (0.35 + pulse*0.3) * edge)); }`,
  });
  const segs = pts.length * 8;
  world.add(new THREE.Mesh(new THREE.TubeGeometry(curve, segs, 0.034, 6, false), routeShader(true)));
  world.add(new THREE.Mesh(new THREE.TubeGeometry(curve, segs, 0.11, 6, false), routeShader(false)));
  // Gold trend line that draws itself across the top of the skyline.
  const envelope = (t: number) => 0.3 + 3.1 * Math.pow(t, 1.55) * 1.12 + 0.55;
  const trendPts: THREE.Vector3[] = [];
  for (let k = 0; k <= 16; k++) { const t = k / 16, u = -c + 2 * c * t; trendPts.push(new THREE.Vector3(u * 1.02, envelope(t), -u * 1.02)); }
  const trend = new THREE.CatmullRomCurve3(trendPts);
  const trendUniforms = { uReveal: { value: 0 } };
  const trendMat = (core: boolean) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { ...trendUniforms, uCore: { value: core ? 1 : 0 }, uLiftY: { value: 0 } },
    vertexShader: glowTubeVertex,
    fragmentShader: `uniform float uReveal, uCore; varying float vA; varying vec3 vN; varying vec3 vV;
      void main(){ if(vA > uReveal) discard; float head = exp(-pow((vA - uReveal)*16.0, 2.0));
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.5);
        gl_FragColor = vec4(vec3(1.0,0.74,0.26) + head*0.6, uCore > 0.5 ? 0.95 : (0.45 + head*0.35) * edge); }`,
  });
  world.add(new THREE.Mesh(new THREE.TubeGeometry(trend, 100, 0.04, 6, false), trendMat(true)));
  world.add(new THREE.Mesh(new THREE.TubeGeometry(trend, 100, 0.13, 6, false), trendMat(false)));
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), new THREE.MeshBasicMaterial({ color: 0xfff0c8 }));
  const tipHalo = glowSprite(0xffb640, 900, pixelRatio);
  world.add(tip, tipHalo);
  const marker = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 10), new THREE.MeshBasicMaterial({ color: 0xf2fbff }));
  world.add(marker);
  const halo = glowSprite(0x4fc3ff, 700, pixelRatio);
  world.add(halo);

  // Data motes drifting up out of the maze.
  const count = mobile ? 140 : 300;
  const motePos = new Float32Array(count * 3), moteCol = new Float32Array(count * 3), moteSeed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    motePos.set([(Math.random() - .5) * span * 1.1, Math.random(), (Math.random() - .5) * span * 1.1], i * 3);
    (Math.random() < 0.12 ? gold : Math.random() < .5 ? sky : new THREE.Color(0xdfeeff)).toArray(moteCol, i * 3);
    moteSeed[i] = Math.random();
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute("position", new THREE.BufferAttribute(motePos, 3));
  moteGeo.setAttribute("aColor", new THREE.BufferAttribute(moteCol, 3));
  moteGeo.setAttribute("aSeed", new THREE.BufferAttribute(moteSeed, 1));
  const moteMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uSize: { value: 70 * pixelRatio }, uFade: { value: 0 } },
    vertexShader: `uniform float uTime, uSize; attribute vec3 aColor; attribute float aSeed; varying vec3 vColor; varying float vAlpha;
      void main(){ vColor = aColor; float life = fract(position.y + uTime*(0.05 + aSeed*0.06));
        vec3 p = vec3(position.x + sin(uTime*0.6 + aSeed*20.0)*0.12, life*5.2, position.z);
        vAlpha = sin(life*3.14159);
        vec4 mv = modelViewMatrix * vec4(p,1.0); gl_PointSize = uSize*(0.5+aSeed*0.7) / -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uFade; varying vec3 vColor; varying float vAlpha;
      void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard; float a = smoothstep(.5,0.,d); gl_FragColor = vec4(vColor, a*a*vAlpha*uFade); }`,
  });
  world.add(new THREE.Points(moteGeo, moteMat));

  const camFrom = new THREE.Vector3(7.6, 10.2, 9.6), camTo = new THREE.Vector3(11.4, 6.4, 11.0);
  const lookFrom = new THREE.Vector3(0, 0.2, 0), lookTo = new THREE.Vector3(0, 1.75, 0);
  const look = new THREE.Vector3();
  let fit = 1, lastP = -1, lastIntro = -1;

  return {
    scene, camera,
    resize: (w: number, h: number) => { fit = Math.max(1, 1.25 / (w / h)) * (mobile ? 1.04 : 1); },
    update: ({ time, progress, intro, pointer }: { time: number; progress: number; intro: number; pointer: { x: number; y: number } }) => {
      const p = easeInOut(progress);
      const build = easeOut(intro / 0.55);
      if (Math.abs(p - lastP) > 1e-4 || Math.abs(intro - lastIntro) > 1e-4) {
        walls.forEach((w, i) => {
          const local = easeOut((p * 1.35) - (1 - w.t) * 0.35);
          const height = (0.5 + (w.grow - 0.5) * local) * build;
          const thick = 0.095 + 0.17 * local;
          dummy.position.set(w.x, Math.max(height, 0.02) / 2 - 0.02, w.z);
          dummy.scale.set(w.h ? STEP + 0.095 - 0.12 * local : thick, Math.max(height, 0.02), w.h ? thick : STEP + 0.095 - 0.12 * local);
          dummy.updateMatrix();
          wallMesh.setMatrixAt(i, dummy.matrix);
          tmp.copy(deep).lerp(baseBlue, 0.6 + 0.4 * (1 - local));
          if (local > 0) tmp.lerp(sky, local * Math.pow(w.grow / maxGrow, 1.3) * 0.75);
          wallMesh.setColorAt(i, tmp);
        });
        wallMesh.instanceMatrix.needsUpdate = true;
        if (wallMesh.instanceColor) wallMesh.instanceColor.needsUpdate = true;
        lastP = p; lastIntro = intro;
      }
      const reveal = easeOut((intro - 0.25) / 0.75);
      routeUniforms.uReveal.value = reveal * 1.001;
      routeUniforms.uLift.value = easeInOut((progress - 0.15) / 0.45);
      routeUniforms.uTime.value = time;
      const tr = easeOut((progress - 0.55) / 0.45);
      trendUniforms.uReveal.value = tr * 1.001;
      const tp = trend.getPoint(Math.max(0.001, Math.min(1, tr)));
      tip.position.copy(tp); tipHalo.position.copy(tp);
      tip.visible = tipHalo.visible = tr > 0.01;
      (tipHalo.material as THREE.ShaderMaterial).uniforms.uAlpha.value = 0.85 + 0.15 * Math.sin(time * 4);
      warm.intensity = 14 * tr;
      moteMat.uniforms.uTime.value = time;
      moteMat.uniforms.uFade.value = 0.35 + 0.65 * build;
      const along = intro < 1 ? reveal : (0.02 + 0.96 * ((time * 0.07) % 1));
      const pt = curve.getPoint(Math.min(1, along));
      pt.y += routeUniforms.uLift.value * 0.35;
      marker.position.copy(pt); halo.position.copy(pt);
      marker.visible = halo.visible = reveal > 0.02 && routeUniforms.uLift.value < 0.95;
      (halo.material as THREE.ShaderMaterial).uniforms.uAlpha.value = 1 - routeUniforms.uLift.value;
      
      world.rotation.y = -0.08 + Math.sin(time * 0.22) * 0.05 * (1 - p) + pointer.x * 0.16;
      world.rotation.x = pointer.y * 0.04;
      camera.position.lerpVectors(camFrom, camTo, p).multiplyScalar(fit * (1.02 - 0.04 * build));
      look.lerpVectors(lookFrom, lookTo, p);
      camera.lookAt(look);
    },
  };
}

export default function HeroGrowth({ className = "", paused = false }: { className?: string; paused?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(paused);
  const [ready, setReady] = useState(false);
  useEffect(() => { pausedRef.current = paused; (host.current as any)?.__heroStart?.(); }, [paused]);
  useEffect(() => {
    if (!host.current) return;
    return mountHero(host.current, build, { paused: () => pausedRef.current, onReady: () => setReady(true), onLost: () => setReady(false) });
  }, []);
  return <div ref={host} className={className} aria-hidden="true" style={{ position: "relative", width: "100%", aspectRatio: "1.25", isolation: "isolate" }}>
    <div style={{ position: "absolute", inset: "10% 4% 6%", borderRadius: "50%", background: "radial-gradient(ellipse, rgba(40,110,255,.28), transparent 68%)", pointerEvents: "none" }} />
    {!ready && <div className="af-maze-loading" style={{ position: "absolute", inset: 0 }} />}
  </div>;
}
