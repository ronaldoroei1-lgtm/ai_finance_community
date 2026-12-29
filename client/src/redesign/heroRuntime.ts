import * as THREE from "three";

// Shared plumbing for the home hero scenes: one light renderer, a loop that only
// runs while the hero is on screen, a smoothed scroll progress, and clean disposal.
export type HeroFrame = { time: number; delta: number; progress: number; intro: number; pointer: { x: number; y: number }; still: boolean };
export type HeroBuild = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  update: (frame: HeroFrame) => void;
  resize?: (width: number, height: number) => void;
};
export type HeroEnv = { mobile: boolean; pixelRatio: number };

export const isLowPower = () =>
  typeof window !== "undefined" && (window.matchMedia("(max-width: 760px)").matches || window.matchMedia("(pointer: coarse)").matches);

// Strong ease-out (close to cubic-bezier(.23,1,.32,1)), used for intros and morphs.
export const easeOut = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 4);
export const easeInOut = (t: number) => { t = Math.min(1, Math.max(0, t)); return t < .5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2; };

export function mountHero(container: HTMLElement, make: (env: HeroEnv) => HeroBuild, opts: { paused: () => boolean; onReady: () => void; onLost: () => void }) {
  const mobile = isLowPower();
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: !mobile, alpha: true, powerPreference: mobile ? "low-power" : "high-performance" });
  } catch { return () => {}; }
  const pixelRatio = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 1.75);
  renderer.setPixelRatio(pixelRatio);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  container.appendChild(renderer.domElement);
  const built = make({ mobile, pixelRatio });
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pointer = { x: 0, y: 0 }, target = { x: 0, y: 0 };
  let inView = true, stopped = false, frame = 0, last = 0, time = 0, intro = 0, progress = 0, top0 = -1, lastDraw = 0;
  const snap = !!(window as any).__heroSnap;

  const scrollTarget = () => {
    if ((window as any).__heroProgress !== undefined) return (window as any).__heroProgress as number;
    const rect = container.getBoundingClientRect();
    const vh = window.innerHeight || 800;
    if (top0 < 0) top0 = rect.top + window.scrollY;
    // Desktop: the hero art is on screen at load, so the change starts with the first scroll.
    // Phones: the art sits under the headline, so it changes while it crosses the screen.
    const below = top0 > vh * 0.5;
    const startTop = below ? Math.min(top0, vh * 0.8) : top0;
    return Math.min(1, Math.max(0, (startTop - rect.top) / (vh * (below ? 0.62 : 0.32))));
  };

  const draw = (now: number) => {
    frame = 0;
    if (stopped || !inView || document.hidden) return;
    const delta = Math.min((now - last) / 1000, 0.05);
    last = now;
    const still = reduced.matches || opts.paused();
    // Reduced motion: keep a still first frame, no scroll-driven change.
    const goal = reduced.matches ? 0 : scrollTarget();
    const settling = Math.abs(goal - progress) > 0.0005;
    // Phones redraw the idle loop at ~30fps; scrolling always gets full rate.
    if (mobile && !settling && now - lastDraw < 30 && !still) { frame = requestAnimationFrame(draw); return; }
    lastDraw = now;
    if (!still) { time += delta; intro = Math.min(1, intro + delta / 2.4); }
    else intro = 1;
    if (snap) intro = 1;
    progress = snap || reduced.matches ? goal : progress + (goal - progress) * (1 - Math.exp(-delta * 7));
    pointer.x += (target.x - pointer.x) * (1 - Math.exp(-delta * 4));
    pointer.y += (target.y - pointer.y) * (1 - Math.exp(-delta * 4));
    built.update({ time, delta: still ? 0 : delta, progress, intro, pointer, still });
    renderer.render(built.scene, built.camera);
    if (!still || settling) frame = requestAnimationFrame(draw);
  };
  const start = () => { if (!frame && !stopped && inView && !document.hidden) { last = performance.now(); frame = requestAnimationFrame(draw); } };
  const resize = () => {
    const width = container.clientWidth, height = container.clientHeight;
    if (!width || !height) return;
    built.camera.aspect = width / height;
    built.camera.updateProjectionMatrix();
    built.resize?.(width, height);
    renderer.setSize(width, height, false);
    start();
  };
  const onMove = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    const rect = container.getBoundingClientRect();
    target.x = (event.clientX - rect.left) / rect.width - 0.5;
    target.y = (event.clientY - rect.top) / rect.height - 0.5;
    start();
  };
  const onLeave = () => { target.x = 0; target.y = 0; start(); };
  const onScroll = () => start();
  const onVisibility = () => { if (document.hidden) { cancelAnimationFrame(frame); frame = 0; } else start(); };
  const observer = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    if (inView) start(); else { cancelAnimationFrame(frame); frame = 0; }
  }, { rootMargin: "80px" });
  observer.observe(container);
  const resizer = new ResizeObserver(resize);
  resizer.observe(container);
  window.addEventListener("pointermove", onMove, { passive: true });
  container.addEventListener("pointerleave", onLeave);
  window.addEventListener("scroll", onScroll, { passive: true });
  document.addEventListener("visibilitychange", onVisibility);
  reduced.addEventListener("change", start);
  const lost = (event: Event) => { event.preventDefault(); stopped = true; cancelAnimationFrame(frame); renderer.domElement.style.display = "none"; opts.onLost(); };
  renderer.domElement.addEventListener("webglcontextlost", lost);
  resize();
  opts.onReady();
  (container as any).__heroStart = start;

  return () => {
    stopped = true;
    cancelAnimationFrame(frame);
    observer.disconnect(); resizer.disconnect();
    window.removeEventListener("pointermove", onMove);
    container.removeEventListener("pointerleave", onLeave);
    window.removeEventListener("scroll", onScroll);
    document.removeEventListener("visibilitychange", onVisibility);
    reduced.removeEventListener("change", start);
    renderer.domElement.removeEventListener("webglcontextlost", lost);
    const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>();
    built.scene.traverse(object => {
      const o = object as THREE.Mesh;
      if (o.geometry) geometries.add(o.geometry);
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => materials.add(m));
    });
    geometries.forEach(g => g.dispose());
    materials.forEach(m => m.dispose());
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  };
}

// A soft round dot texture-free point material shared by both scenes.
export function dotMaterial(size: number, pixelRatio: number, extraUniforms: Record<string, THREE.IUniform> = {}, vertexBody?: string) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uSize: { value: size * pixelRatio }, uTime: { value: 0 }, uFade: { value: 1 }, ...extraUniforms },
    vertexShader: vertexBody ?? `
      uniform float uSize; uniform float uTime;
      attribute vec3 aColor; attribute float aSeed;
      varying vec3 vColor; varying float vAlpha;
      void main(){
        vColor = aColor;
        vec4 mv = modelViewMatrix * vec4(position,1.0);
        float tw = 0.65 + 0.35*sin(uTime*2.0 + aSeed*40.0);
        vAlpha = tw;
        gl_PointSize = uSize * tw / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uFade; varying vec3 vColor; varying float vAlpha;
      void main(){
        vec2 c = gl_PointCoord - 0.5; float d = length(c);
        if(d>0.5) discard;
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(vColor * (0.6 + 0.8*a*a), a * vAlpha * uFade);
      }`,
  });
}

// Soft additive glow sprite (one point), reads as light rather than a flat disc.
export function glowSprite(color: number, size: number, pixelRatio: number) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0], 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(color) }, uSize: { value: size * pixelRatio }, uAlpha: { value: 1 } },
    vertexShader: `uniform float uSize; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = uSize / -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uAlpha; void main(){ float d = length(gl_PointCoord-0.5)*2.0; if(d>1.0) discard;
      float core = exp(-d*d*28.0), glow = exp(-d*d*5.0) * (1.0-d);
      gl_FragColor = vec4(mix(uColor, vec3(1.0), core*0.8), (core + glow*0.6) * uAlpha); }`,
  });
  return new THREE.Points(geo, mat);
}

// Fragment/vertex pair for a tube that glows softly at its edges instead of a hard translucent shell.
export const glowTubeVertex = `varying float vA; varying vec3 vN; varying vec3 vV; uniform float uLiftY;
  void main(){ vA = uv.x; vec3 p = position; p.y += uLiftY; vec4 mv = modelViewMatrix * vec4(p,1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`;
