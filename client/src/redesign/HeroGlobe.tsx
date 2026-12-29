import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { easeInOut, easeOut, glowSprite, glowTubeVertex, mountHero, type HeroEnv } from "./heroRuntime";

// Option B, "from data to insight": the dotted globe from the new logo spins in the hero;
// as the visitor scrolls, every dot flies out of the globe and lands as part of a 3D bar chart,
// and a gold trend line draws itself across the tops.
const BARS = [0.85, 1.05, 1.2, 1.32, 1.55, 1.7, 1.92, 2.15, 2.42, 2.72, 3.08, 3.55];
const BAR_W = 0.36, BAR_D = 0.62, GAP = 0.2, BASE = -1.75;
const chartWidth = BARS.length * BAR_W + (BARS.length - 1) * GAP;
const barX = (b: number) => -chartWidth / 2 + BAR_W / 2 + b * (BAR_W + GAP);

function build({ mobile, pixelRatio }: HeroEnv) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.25, 0.1, 80);
  const world = new THREE.Group();
  scene.add(world);
  const R = 2.25;
  const rows = mobile ? 34 : 46;
  // Sphere as latitude rings of dots, like the globe on the logo.
  const sphere: number[] = [];
  for (let r = 1; r < rows; r++) {
    const lat = (r / rows) * Math.PI - Math.PI / 2;
    const ringCount = Math.max(6, Math.round(Math.cos(lat) * rows * 2.1 * (mobile ? 1 : 1.05)));
    for (let j = 0; j < ringCount; j++) {
      const lon = (j / ringCount) * Math.PI * 2 + r * 0.13;
      sphere.push(Math.cos(lat) * Math.cos(lon) * R, Math.sin(lat) * R, Math.cos(lat) * Math.sin(lon) * R);
    }
  }
  const N = sphere.length / 3;
  const aChart = new Float32Array(N * 3), aSeed = new Float32Array(N), aDelay = new Float32Array(N), aColor = new Float32Array(N * 3), aColor2 = new Float32Array(N * 3);
  const blue = new THREE.Color(0x3d8bff), cyan = new THREE.Color(0x8fdcff), white = new THREE.Color(0xeaf4ff), gold = new THREE.Color(0xffc65a), barLow = new THREE.Color(0x3f7dff), floorC = new THREE.Color(0x2a4fa8), tmp = new THREE.Color();
  const heightsTotal = BARS.reduce((a, h) => a + h, 0);
  let rnd = 7;
  const random = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < N; i++) {
    aSeed[i] = random();
    const sy = sphere[i * 3 + 1] / R;
    (random() < 0.035 ? gold : random() < 0.22 ? white : tmp.copy(blue).lerp(cyan, (sy + 1) / 2 * 0.7)).toArray(aColor, i * 3);
    if (random() < 0.14) {
      // Floor grid dots, so the chart stands on something.
      const gx = Math.round((random() - .5) * 22) / 22 * (chartWidth + 1.2), gz = Math.round((random() - .5) * 8) / 8 * 2.4;
      aChart.set([gx, BASE, gz], i * 3);
      floorC.toArray(aColor2, i * 3);
      aDelay[i] = random();
      continue;
    }
    // Pick a bar weighted by its surface, then a point on its front, top or side face.
    let pick = random() * heightsTotal, b = 0;
    while (b < BARS.length - 1 && pick > BARS[b]) { pick -= BARS[b]; b++; }
    const h = BARS[b], face = random();
    let x = barX(b), y = BASE, z = 0;
    const u = random() - .5, v = random();
    if (face < 0.6) { x += u * BAR_W; y += v * h; z = BAR_D / 2; }
    else if (face < 0.78) { x += u * BAR_W; y += h; z = (random() - .5) * BAR_D; }
    else if (face < 0.92) { x += BAR_W / 2; y += v * h; z = (random() - .5) * BAR_D; }
    else { x += u * BAR_W; y += v * h; z = -BAR_D / 2; }
    aChart.set([x, y, z], i * 3);
    const top = face >= 0.6 && face < 0.78;
    if (b === BARS.length - 1) tmp.copy(gold).lerp(white, top ? 0.35 : 0);
    else tmp.copy(barLow).lerp(cyan, 0.2 + 0.6 * (y - BASE) / 3.8).lerp(white, top ? 0.5 : 0);
    tmp.toArray(aColor2, i * 3);
    aDelay[i] = b / (BARS.length - 1) * 0.8 + random() * 0.2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(sphere, 3));
  geo.setAttribute("aChart", new THREE.BufferAttribute(aChart, 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(aSeed, 1));
  geo.setAttribute("aDelay", new THREE.BufferAttribute(aDelay, 1));
  geo.setAttribute("aColor", new THREE.BufferAttribute(aColor, 3));
  geo.setAttribute("aColor2", new THREE.BufferAttribute(aColor2, 3));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 8);
  const uniforms = { uP: { value: 0 }, uTime: { value: 0 }, uSpin: { value: 0 }, uIntro: { value: 0 }, uSize: { value: (mobile ? 34 : 30) * pixelRatio } };
  const dots = new THREE.Points(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms,
    vertexShader: `
      uniform float uP, uTime, uSpin, uIntro, uSize;
      attribute vec3 aChart, aColor, aColor2; attribute float aSeed, aDelay;
      varying vec3 vColor; varying float vAlpha;
      vec3 rotY(vec3 v, float a){ float c = cos(a), s = sin(a); return vec3(c*v.x + s*v.z, v.y, -s*v.x + c*v.z); }
      void main(){
        float k = clamp(uP*1.5 - aDelay*0.5, 0.0, 1.0);
        k = k < 0.5 ? 4.0*k*k*k : 1.0 - pow(-2.0*k + 2.0, 3.0)/2.0;
        float intro = clamp(uIntro*1.4 - aSeed*0.4, 0.0, 1.0); intro = 1.0 - pow(1.0 - intro, 4.0);
        vec3 s = rotY(position, uSpin) * (1.0 + (1.0 - intro)*(1.2 + aSeed*2.4));
        vec3 p = mix(s, aChart, k);
        float arc = sin(k*3.14159);
        p.y += arc * (0.5 + aSeed*1.6);
        p.z += arc * (aSeed - 0.5) * 1.6;
        vColor = mix(aColor, aColor2, k);
        // back side of the globe dims so it reads as a sphere
        float facing = mix(0.45 + 0.55*smoothstep(-2.2, 1.8, rotY(position, uSpin).z), 1.0, k);
        float tw = 0.7 + 0.3*sin(uTime*2.2 + aSeed*50.0);
        vAlpha = intro * facing * tw * (1.0 + 0.6*k);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uSize * (0.65 + aSeed*0.5) * (1.0 + 0.3*k) / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vColor; varying float vAlpha;
      void main(){ float d = length(gl_PointCoord - 0.5); if(d > 0.5) discard;
        float a = smoothstep(0.5, 0.05, d);
        gl_FragColor = vec4(vColor * (0.7 + 0.6*a), a * vAlpha); }`,
  }));
  world.add(dots);

  // Gold orbit rings around the globe, fading out as the chart forms.
  const ringMat = new THREE.LineBasicMaterial({ color: 0xffc65a, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
  const rings = new THREE.Group();
  [[R * 1.24, 0.42, 0.9], [R * 1.12, -0.6, 0.35]].forEach(([rad, tilt, op]) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 160; i++) { const a = i / 160 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * rad, 0, Math.sin(a) * rad)); }
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ringMat.clone());
    (line.material as THREE.LineBasicMaterial).opacity = op;
    (line.material as THREE.LineBasicMaterial).userData.base = op;
    line.rotation.x = Math.PI / 2 + tilt; line.rotation.z = tilt * 0.6;
    rings.add(line);
  });
  const satellite = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true }));
  satellite.position.set(R * 1.24, 0, 0);
  rings.children[0].add(satellite);
  world.add(rings);

  // Gold trend line across the bar tops, drawn with the scroll.
  const tops = BARS.map((h, b) => new THREE.Vector3(barX(b), BASE + h + 0.32, BAR_D / 2));
  const trend = new THREE.CatmullRomCurve3(tops, false, "centripetal");
  const trendUniforms = { uReveal: { value: 0 }, uTime: { value: 0 } };
  const trendMat = (core: boolean) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { ...trendUniforms, uCore: { value: core ? 1 : 0 }, uLiftY: { value: 0 } },
    vertexShader: glowTubeVertex,
    fragmentShader: `uniform float uReveal, uTime, uCore; varying float vA; varying vec3 vN; varying vec3 vV;
      void main(){ if(vA > uReveal) discard; float head = exp(-pow((vA - uReveal)*18.0, 2.0));
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.5);
        vec3 g = vec3(1.0, 0.74, 0.26) + head*0.6;
        gl_FragColor = vec4(g, uCore > 0.5 ? 0.95 : (0.45 + head*0.35) * edge); }`,
  });
  world.add(new THREE.Mesh(new THREE.TubeGeometry(trend, 120, 0.028, 6, false), trendMat(true)));
  world.add(new THREE.Mesh(new THREE.TubeGeometry(trend, 120, 0.09, 6, false), trendMat(false)));
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 10), new THREE.MeshBasicMaterial({ color: 0xfff0c8, transparent: true }));
  const tipHalo = glowSprite(0xffb640, 800, pixelRatio);
  world.add(tip, tipHalo);

  const camFrom = new THREE.Vector3(0, 0.2, 9.8), camTo = new THREE.Vector3(4.6, 3.2, 8.6);
  const lookFrom = new THREE.Vector3(0, 0, 0), lookTo = new THREE.Vector3(0.5, 0.1, 0);
  const look = new THREE.Vector3();
  let fit = 1;
  return {
    scene, camera,
    resize: (w: number, h: number) => { fit = Math.max(1, 1.25 / (w / h)); },
    update: ({ time, progress, intro, pointer }: { time: number; progress: number; intro: number; pointer: { x: number; y: number } }) => {
      const p = easeInOut(progress);
      uniforms.uP.value = progress;
      uniforms.uTime.value = time;
      uniforms.uIntro.value = intro;
      uniforms.uSpin.value = time * 0.16 + (1 - easeOut(intro)) * 1.2;
      const ringFade = (1 - easeOut(progress / 0.4)) * easeOut((intro - 0.3) / 0.7);
      rings.children.forEach(l => { const m = (l as THREE.Line).material as THREE.LineBasicMaterial; m.opacity = m.userData.base * ringFade; });
      (satellite.material as THREE.MeshBasicMaterial).opacity = ringFade;
      rings.rotation.y = time * 0.35;
      rings.scale.setScalar(1 + 0.25 * easeOut(progress / 0.4));
      const reveal = easeOut((progress - 0.62) / 0.38);
      trendUniforms.uReveal.value = reveal * 1.001;
      trendUniforms.uTime.value = time;
      const tp = trend.getPoint(Math.max(0.001, Math.min(1, reveal)));
      tip.position.copy(tp); tipHalo.position.copy(tp);
      tip.visible = tipHalo.visible = reveal > 0.01;
      (tipHalo.material as THREE.ShaderMaterial).uniforms.uAlpha.value = 0.85 + 0.15 * Math.sin(time * 4);
      world.rotation.y = pointer.x * 0.22 + Math.sin(time * 0.3) * 0.05 * p;
      world.rotation.x = pointer.y * 0.06;
      camera.position.lerpVectors(camFrom, camTo, p).multiplyScalar(fit);
      look.lerpVectors(lookFrom, lookTo, p);
      camera.lookAt(look);
    },
  };
}

export default function HeroGlobe({ className = "", paused = false }: { className?: string; paused?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(paused);
  const [ready, setReady] = useState(false);
  useEffect(() => { pausedRef.current = paused; (host.current as any)?.__heroStart?.(); }, [paused]);
  useEffect(() => {
    if (!host.current) return;
    return mountHero(host.current, build, { paused: () => pausedRef.current, onReady: () => setReady(true), onLost: () => setReady(false) });
  }, []);
  return <div ref={host} className={className} aria-hidden="true" style={{ position: "relative", width: "100%", aspectRatio: "1.25", isolation: "isolate" }}>
    <div style={{ position: "absolute", inset: "8% 12% 6%", borderRadius: "50%", background: "radial-gradient(circle, rgba(46,120,255,.3), transparent 66%)", pointerEvents: "none" }} />
    {!ready && <div className="af-maze-loading" style={{ position: "absolute", inset: 0 }} />}
  </div>;
}
