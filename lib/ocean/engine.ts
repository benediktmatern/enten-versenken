import { duckCells, duckMesh } from "./duck";
import { solidMesh, type Mesh } from "./mesh";
import { type Giant, createRange, facing, turned, type Dart, type Range } from "./range";
import { BLASTER, CHAMBERS, CRATE, DART, DRUM, GULL, PUMP } from "./toys";
import { createFleet, FAR as REACH, FLEET, MIRRORED, NEAR, seaAt, type Duck, type Fleet, type Kind, type Vec3 } from "./float";
import { HORIZON } from "./scene";
import moon from "./moon.webp";
import type { Mood } from "@/lib/sky/modes";
import { heading, LENS, lightFor } from "./light";
import { ATMOSPHERE_FRAG, DOWN_FRAG, DROP_FRAG, DROP_VERT, DUCK_FRAG, DUCK_VERT, FOCUS_FRAG, GLITCH_FRAG, GRADE_FRAG, PROBE_FRAG, QUAD_VERT, SEA_FRAG, SEA_VERT, SKY_FRAG, STIR_FRAG, STIR_VERT, TOY_FRAG, TOY_VERT, UP_FRAG, WAKE_FRAG, WAVES, WAVES_FRAG } from "./shaders";

export type Frame = {
  time: number;
  /** Seconds since the last frame. 0 holds the water still. */
  dt: number;
  /** The moment and place to show */
  ms: number;
  lat: number;
  lon: number;
  mood: Mood;
  reveal: number;
  /** While aiming, everything is in focus and the cursor leaves the water alone. */
  aiming: boolean;
  /** Seconds since the last frame for things that never slow down, such as the hand */
  real: number;
  /** Darts in the right and the left blaster, whether there are two, and how far reloading has got (0 to 1) */
  shells: readonly [number, number];
  akimbo: boolean;
  loading: number;
  /** Hyperfocus, how badly the picture glitches, and the heartbeat, all from 0 to 1 */
  rush: readonly [number, number, number];
  /** Parts of the picture that break on their own: middle and half the size, y pointing up */
  zones: readonly { x: number; y: number; w: number; h: number; power: number }[];
  /** Drunken sight from 0 to 1. `steady` leaves out the staggering. */
  haze: number;
  steady: boolean;
  /** The boss: how far it has risen, come closer and gone down for good, whether it is beaten, and the pain of the last hit. How deep it has dived for now, to which side it has moved (-1 to 1), and how angry it is (0 to 2) */
  boss: { up: number; near: number; down: number; beaten: boolean; hurt: number; dive: number; side: number; rage: number } | null;
  /** 1, or almost 0 in the instant a dart strikes home */
  flow: number;
};
export type Strike = { kind: "duck" | "gull" | "boss" | "bomb"; /** Which duck, and how many more darts it takes */ what?: Kind; left?: number; distance: number; air: boolean; /** Hits to the head of the boss */ head?: boolean; x: number; y: number; worth: number };
type Events = {
  /** There is something new to see: the moon, a first duck, or finally every model. */
  ready: (what?: "sky" | "toys") => void;
  splash: (power: number, distance: number) => void;
  thunder: () => void;
  /** A dart has reached its target. */
  strike: (s: Strike) => void;
  /** Something the boss has hurled has got through to the player. */
  struck: () => void;
};
/** What each kind looks like to the shader and in the water. The fourth number leaves out head and beak. */
const LOOK: Record<Kind, { id: number; tone: [number, number, number, number] }> = {
  plain: { id: 0, tone: [0.95, 0.66, 0.024, 0] },
  gold: { id: 1, tone: [1, 0.6, 0.1, 0] },
  steel: { id: 2, tone: [0.3, 0.33, 0.37, 0] },
  white: { id: 3, tone: [0.85, 0.8, 0.78, 0] },
  crate: { id: 0, tone: [0.1, 0.115, 0.07, 1] },
};
const BOMB = 4;

const TILE = 256;
const WAKE = 512;
const BLOOM = 6;
const FAR = 0.012; // Default focus, as 1 / metres
const AIR = { w: 192, h: 64 };
const PATCH = { x: 0, z: -20, size: 36 };

/** A repeatable random sequence, so the sea looks the same on every visit. */
function random(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/** Picks waves from a wind-driven spectrum: long ones run with the wind, short ones scatter. */
function spectrum(seed: number, size: number, low: number, high: number, steepness: number, spread: number) {
  const next = random(seed);
  const waves = new Float32Array(WAVES * 4);
  let total = 0;
  for (let i = 0; i < WAVES; i++) {
    const wanted = low * (high / low) ** ((i + next() * 0.8) / WAVES);
    const angle = 1.18 + (next() + next() - 1) * spread; // Mostly towards the camera, slightly across
    let x = Math.round(Math.cos(angle) * wanted);
    const z = Math.round(Math.sin(angle) * wanted);
    if (!x && !z) x = 1;
    const k = (2 * Math.PI * Math.hypot(x, z)) / size;
    const amplitude = k ** -1.55 * (0.55 + next() * 0.9);
    waves.set([x, z, amplitude, next() * Math.PI * 2], i * 4);
    total += (amplitude * k) ** 2 / 2;
  }
  const scale = steepness / Math.sqrt(total);
  for (let i = 0; i < WAVES; i++) waves[i * 4 + 2] *= scale;
  return waves;
}

/** Returns null when the device cannot run it. The card then shows a plain tone. The rest is told through `tell`. */
export function createOcean(canvas: HTMLCanvasElement, tell: Events) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, powerPreference: "high-performance" });
  if (!gl || !(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"))) return null;
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");

  const program = (vert: string, frag: string) => {
    const p = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(gl.getShaderInfoLog(shader));
      gl.attachShader(p, shader);
    }
    gl.bindAttribLocation(p, 0, "a");
    gl.linkProgram(p);
    const found: Record<string, WebGLUniformLocation | null> = {};
    return { p, at: (name: string) => (found[name] ??= gl.getUniformLocation(p, name)) };
  };
  const waves = program(QUAD_VERT, WAVES_FRAG);
  const wake = program(QUAD_VERT, WAKE_FRAG);
  const sky = program(QUAD_VERT, SKY_FRAG);
  const sea = program(SEA_VERT, SEA_FRAG);
  const down = program(QUAD_VERT, DOWN_FRAG);
  const up = program(QUAD_VERT, UP_FRAG);
  const focus = program(QUAD_VERT, FOCUS_FRAG);
  const atmosphere = program(QUAD_VERT, ATMOSPHERE_FRAG);
  const grade = program(QUAD_VERT, GRADE_FRAG);
  const glitch = program(QUAD_VERT, GLITCH_FRAG);
  const toys = { stir: program(STIR_VERT, STIR_FRAG), probe: program(QUAD_VERT, PROBE_FRAG), duck: program(DUCK_VERT, DUCK_FRAG), toy: program(TOY_VERT, TOY_FRAG), drop: program(DROP_VERT, DROP_FRAG) };
  if (![waves, wake, sky, sea, down, up, grade, focus, atmosphere, ...Object.values(toys)].every(({ p }) => gl.getProgramParameter(p, gl.LINK_STATUS))) return null;

  const texture = (size: number, tiled: boolean, high = size) => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, tiled ? Math.log2(size) + 1 : 1, gl.RGBA16F, size, high);
    const wrap = tiled ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, tiled ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (tiled && aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return t;
  };
  const target = (textures: WebGLTexture[]) => {
    const f = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    textures.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    return f;
  };

  // Three scales of water: swell, wind waves and fine chop.
  const tiles = [
    { size: 74, calm: 0.5, storm: 1.55, data: spectrum(11, 74, 1.4, 13, 0.085, 0.9) },
    { size: 15.3, calm: 0.42, storm: 1.6, data: spectrum(29, 15.3, 2, 18, 0.1, 1.5) },
    { size: 3.1, calm: 0.55, storm: 1.5, data: spectrum(47, 3.1, 2, 20, 0.115, 2.6) },
  ].map((tile) => {
    const offset = texture(TILE, true);
    const slope = texture(TILE, true);
    return { ...tile, offset, slope, target: target([offset, slope]) };
  });
  let pool = [0, 1].map(() => {
    const t = texture(WAKE, false);
    return { t, target: target([t]) };
  });
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return null;
  for (const { target } of pool) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  // The rendered light, followed by ever smaller copies for the bloom
  type Film = { t: WebGLTexture; target: WebGLFramebuffer; w: number; h: number };
  let film: Film[] = [];
  let tape: Film[] = []; // The finished picture and the last two broken ones
  let rolling = false; // Whether the tape holds the frame before this one
  let soft: Film | null = null; // The scene as the lens blurs it
  // Several samples per pixel, so wave crests get clean edges
  const samples = Math.min(4, gl.getExtension("EXT_color_buffer_float") ? ((gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) as Int32Array | null)?.[0] ?? 0) : 0);
  const smoothed = samples ? { buffer: gl.createRenderbuffer()!, target: gl.createFramebuffer()! } : null;
  const near = gl.createRenderbuffer()!; // Depth, so waves and ducks can cover each other
  let worn: Film[] = []; // Replaced by the last resize
  /** Only after a frame without them: Chrome on Macs draws nothing but black once textures are deleted before new ones take their place. */
  const discard = () => {
    for (const { t, target } of worn) {
      gl.deleteTexture(t);
      gl.deleteFramebuffer(target);
    }
    worn = [];
  };
  const load = () => {
    if (soft) worn.push(...film, ...tape, soft);
    const make = (i: number, format: number = gl.RGBA16F): Film => {
      const w = Math.max(1, canvas.width >> i);
      const h = Math.max(1, canvas.height >> i);
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
      for (const [key, value] of [
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      ])
        gl.texParameteri(gl.TEXTURE_2D, key, value);
      return { t, target: target([t]), w, h };
    };
    film = Array.from({ length: BLOOM + 1 }, (_, i) => make(i));
    soft = make(1);
    tape = [0, 0, 0].map((i) => make(i, gl.RGBA8));
    rolling = false;
    gl.bindRenderbuffer(gl.RENDERBUFFER, near);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, canvas.width, canvas.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, smoothed?.target ?? film[0].target);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, near);
    if (!smoothed) return;
    gl.bindRenderbuffer(gl.RENDERBUFFER, smoothed.buffer);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA16F, canvas.width, canvas.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, smoothed.target);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, smoothed.buffer);
  };

  // The colour of the air, for every direction
  const [air, haze] = [texture(AIR.w, false, AIR.h), texture(AIR.w, false, AIR.h)];
  const airTarget = target([air, haze]);

  // NASA's map and elevation data of the near side: brightness, then slope across and up
  const face = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, face);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
  const photo = new Image();
  photo.onload = () => {
    if (gl.isContextLost()) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, face);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, photo);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    tell.ready("sky");
  };
  photo.onerror = () => tell.ready("sky"); // Without its picture the moon is a plain disc.
  photo.src = moon.src;

  const quad = gl.createVertexArray();
  gl.bindVertexArray(quad);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // The surface, listed from the horizon to the camera so near waves cover far ones.
  const cols = 240;
  const rows = 260;
  const points = new Float32Array((cols + 1) * (rows + 1) * 2);
  const index = new Uint32Array(cols * rows * 6);
  for (let r = 0, i = 0, j = 0; r <= rows; r++)
    for (let c = 0; c <= cols; c++) {
      points[i++] = (c / cols) * 2 - 1;
      points[i++] = r / rows;
      if (r < rows && c < cols) {
        const q = r * (cols + 1) + c;
        index.set([q, q + 1, q + cols + 1, q + 1, q + cols + 2, q + cols + 1], j);
        j += 6;
      }
    }
  const mesh = gl.createVertexArray();
  gl.bindVertexArray(mesh);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);

  // Everything solid
  const SPRAY = 900;
  type Drop = { p: Vec3; v: Vec3; size: number };
  type Model = { vao: WebGLVertexArrayObject; count: number };
  type Toys = { fleet: Fleet; range: Range; drops: Drop[]; echo: WebGLTexture; echoTarget: WebGLFramebuffer; asked: { sync: WebGLSync; pack: WebGLBuffer; ducks: Fleet["ducks"] } | null };
  let ducks: Toys | null = null;
  const dents: { x: number; z: number; push: number; foam: number }[] = []; // Darts that hit the water
  const layout = (sizes: number[]) => {
    const stride = sizes.reduce((a, b) => a + b) * 4;
    sizes.forEach((n, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride, sizes.slice(0, i).reduce((a, b) => a + b, 0) * 4);
    });
  };
  const model = ({ points, index }: Mesh): Model => {
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
    layout([3, 3, 1, 3]);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: index.length };
  };
  // A speck that stands in for every model in the very first frame: drivers prepare a material only when it is used.
  let speck: Model | null = model({ points: new Float32Array(10), index: new Uint16Array(3) });
  const models: Partial<Record<"duck" | "gull" | "dart" | "blaster" | "drum" | "pump" | "crate", Model>> = {};
  const mist = { vao: gl.createVertexArray()!, buffer: gl.createBuffer()! };
  gl.bindVertexArray(mist.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, mist.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, SPRAY * 16, gl.DYNAMIC_DRAW);
  layout([4]);
  gl.bindVertexArray(null);
  void (async () => {
    for (const [name, build] of [["duck", duckMesh], ["dart", () => solidMesh(DART)], ["drum", () => solidMesh(DRUM)], ["pump", () => solidMesh(PUMP)], ["blaster", () => solidMesh(BLASTER)], ["gull", () => solidMesh(GULL)], ["crate", () => solidMesh(CRATE)]] as const) {
      const built = await build();
      if (gl.isContextLost()) return;
      models[name] = model(built);
      if (name !== "duck") continue;
      const size = 0.12;
      const echo = texture(FLEET, false, 1);
      const fleet = createFleet(duckCells(size), size);
      ducks = { fleet, range: createRange(fleet), drops: [], echo, echoTarget: target([echo]), asked: null };
      tell.ready();
    }
    tell.ready("toys");
  })();

  // A blaster in each hand, the right one first
  const hands = [1, -1].map((side) => ({ side, up: 0, kick: 0, punch: 0, twist: 0, spin: 0, aim: [0, 0, -1] as Vec3 }));
  type Hand = (typeof hands)[number];
  let awake = 0; // Real seconds
  let boss: Giant | null = null;
  /** How the drunken view staggers. Aiming follows it, so shots still go where they seem to. */
  const reel = { x: 0, y: 0, turn: 0, zoom: 1 };
  /** From a point on the screen to the same point of the upright picture, and back. y points down. */
  const upright = (x: number, y: number) => {
    const [a, b] = [(x - 0.5) * wide, 0.5 - y];
    const [c, s] = [Math.cos(reel.turn), Math.sin(reel.turn)];
    return { x: ((c * a - s * b) * reel.zoom) / wide + 0.5 + reel.x, y: 0.5 - (s * a + c * b) * reel.zoom - reel.y };
  };
  const staggered = (p: { x: number; y: number }) => {
    const [a, b] = [((p.x - 0.5 - reel.x) * wide) / reel.zoom, (0.5 - p.y - reel.y) / reel.zoom];
    const [c, s] = [Math.cos(reel.turn), Math.sin(reel.turn)];
    return { x: (c * a + s * b) / wide + 0.5, y: 0.5 - (c * b - s * a) };
  };
  const GRIP = 1.2; // Its size
  const grip = (hold: Hand) => {
    const small = canvas.clientWidth < 768;
    const dip = 1 - hold.up;
    return [hold.side * (small ? Math.min(0.24, wide * 0.44) : 0.3), (small ? -0.37 : -0.325) - dip * 0.5, small ? -0.98 : -0.8] as Vec3;
  };
  const muzzle = (hold: Hand): Vec3 => {
    const tip = turned(facing(hold.aim), [0.36 * GRIP, 0.045 * GRIP, 0]);
    return grip(hold).map((v, i) => v + tip[i] + [cam.x, cam.y, cam.z][i]) as Vec3;
  };
  /** Where a point of the world shows up in the picture, from 0 to 1 */
  const seen = (p: Vec3) => {
    const w = Math.max(cam.z - p[2], 0.05);
    return staggered({ x: 0.5 + (p[0] - cam.x) / w / (LENS * wide), y: 1 - HORIZON - (p[1] - cam.y) / w / LENS });
  };

  const cam = { x: 0, y: 2.7, z: 0 };
  const look = { x: 0.5, y: 0.5 };
  const gust = { x: 0, z: -14, radius: 5, strength: 0 };
  type Spot = { x: number; z: number; d: number };
  let cursor: Spot | null = null;
  let hull: Spot | null = null; // Trails the cursor with a little weight, which keeps its path smooth
  let last: Spot | null = null;
  let owed = 0;
  let wide = 1;
  let mood: Mood | null = null; // Eases towards the weather of the mode
  let yaw = 0;
  let pan = 0; // Left over from turning to face another light
  let lead = "";
  let clock = 0;
  let focal = FAR; // 1 / distance in focus
  let iris = 0.09; // How far the lens opens
  let idle = 0;
  let still = { time: 0, wind: 0 };
  const swell = (wind: number) => tiles.slice(0, 2).map(({ size, calm, storm, data }) => ({ size, data, power: calm + (storm - calm) * Math.min(wind / 18, 1.2) }));
  const slope = () => 0.5 * wide * LENS;
  /** Water thrown up at a spot, in a ring as wide as what hit it */
  const spray = (x: number, y: number, z: number, count: number, power: number, ring: number, up: number) => {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const out = (0.5 + Math.random() * 1.6) * power * (0.3 + ring * 1.8);
      const [cx, cz] = [Math.cos(a), Math.sin(a)];
      ducks!.drops.push({ p: [x + cx * ring, y + 0.02, z + cz * ring], v: [cx * out, (0.8 + Math.random() ** 1.6 * up) * power, cz * out], size: 0.012 + Math.random() ** 3 * 0.05 });
    }
  };
  const drift = [0, 0];
  const bolt = { next: 6, at: 0, power: 0 };

  const bind = (unit: number, t: WebGLTexture, at: WebGLUniformLocation | null) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1i(at, unit);
  };

  return {
    /** Where the pointer is */
    look: look as Readonly<typeof look>,
    /** x and y run from 0 to 1, from the top left of the canvas. */
    point(x: number, y: number) {
      idle = 0;
      look.x = x;
      look.y = y;
      const below = HORIZON - (1 - y);
      if (below < 0.03) {
        cursor = hull = last = null; // Pointing at the sky
        return;
      }
      const d = cam.y / (LENS * below);
      cursor = { x: (x - 0.5) * wide * LENS * d + cam.x, z: cam.z - d, d };
    },
    leave() {
      cursor = hull = last = null;
    },
    /** Ducks still afloat or in the air, all of them or one kind */
    count: (kind?: Kind) => (ducks ? ducks.fleet.ducks.filter((d) => !d.hole && (!kind || d.kind === kind)).length : 0),
    /** Sends a duck across the picture, swimming or with a leap. */
    spawn(leaping: boolean, speed: number, kind: Kind = "plain") {
      if (!ducks || ducks.fleet.ducks.length >= FLEET) return;
      const pace = speed * (kind === "gold" ? 2.3 : kind === "steel" ? 0.75 : 1);
      const near = canvas.clientWidth < 768 ? 11 : NEAR;
      const d = near + Math.random() ** 1.15 * (REACH - 1 - near);
      const side = Math.random() < 0.5 ? -1 : 1;
      const edge = d * slope() + 1.2;
      const course = [side * pace * (0.7 + d / 20) * (0.8 + Math.random() * 0.5), (Math.random() - 0.5) * 0.3] as const;
      if (leaping) {
        const seconds = 1.5 + Math.random() * 0.4 + d / 40;
        ducks.fleet.leap([-side * edge, -0.2, -d], side * edge * (Math.random() * 0.9 - 0.3), -d - Math.random() * 2, seconds, course, kind);
      } else ducks.fleet.swim(-side * edge, -d, course, swell(still.wind), still.time, kind);
    },
    /** A duck bursts out of the water, right in view. */
    burst(pace: number, kind: Kind = "plain") {
      if (!ducks || ducks.fleet.ducks.length >= FLEET) return;
      const d = NEAR + 1.5 + Math.random() * (REACH - 4 - NEAR);
      const wide = d * slope() * 0.86;
      const x = (Math.random() * 2 - 1) * wide;
      const to = Math.max(Math.min(x + (Math.random() - 0.5) * 7, wide), -wide);
      ducks.fleet.leap([x, 0.15, -d], to, -d + (Math.random() - 0.5) * 2, 0.85 + Math.random() * 0.6 + d / 60, [(Math.sign(to - x) || 1) * pace * 0.9, 0], kind);
      spray(x, 0, -d, 46, 0.9, 0.36, 4);
      tell.splash(0.45, d);
    },
    /** The boss throws a duckling. */
    spit() {
      if (!ducks || !boss || ducks.fleet.ducks.length >= FLEET) return;
      const d = NEAR + 2 + Math.random() * 14;
      const x = (Math.random() * 2 - 1) * d * slope() * 0.8;
      const beak = turned(boss.m, [0.6 * boss.size, 0.42 * boss.size, 0]);
      ducks.fleet.leap(boss.p.map((v, i) => v + beak[i]) as Vec3, x, -d, 1.5 + Math.random() * 0.4, [Math.sign(x) || 1, 0]);
    },
    /** The boss hurls one right at the player. */
    hurl(seconds: number) {
      if (!ducks || !boss) return;
      const beak = turned(boss.m, [0.6 * boss.size, 0.42 * boss.size, 0]);
      ducks.range.hurl(boss.p.map((v, i) => v + beak[i]) as Vec3, [cam.x + (Math.random() - 0.5) * 0.7, cam.y - 0.25, -1.8], seconds);
    },
    /** Sends out a gull, unless enough are in the air. */
    release(most: number) {
      if (ducks && ducks.range.gulls.filter((g) => !g.hit).length < most) ducks.range.release(slope());
    },
    /** A shot at x, y. Says at once whether it will hit. The strike follows when the dart arrives. `dent` means the armour takes the dart, `white` that it should have been spared, `again` that the target was already taken. `hit` multiplies the points, `hand` is 0 for the right and 1 for the left blaster. */
    shoot(x: number, y: number, slack: number, { hit, hand }: { hit: number; hand: 0 | 1 }): "hit" | "dent" | "white" | "again" | "boss" | "miss" {
      if (!ducks) return "miss";
      const { range } = ducks;
      const from: Vec3 = [cam.x, cam.y, cam.z];
      const at = upright(x, y);
      const along: Vec3 = [(at.x - 0.5) * wide * LENS, (1 - at.y - HORIZON) * LENS, -1];
      const hold = hands[hand];
      const start = muzzle(hold);
      hold.kick = 1;
      hold.punch = Math.min(hold.punch * 0.6 + 1, 1.7);
      hold.twist = (Math.random() - 0.5) * 2;
      hold.spin += Math.PI / 4;
      const aim = range.aim(from, along, slack);
      // Where the line meets the water. Wave crests give cover.
      let wet = 0;
      if (along[1] < 0) {
        const flat = -cam.y / along[1];
        const waves = swell(still.wind);
        const end = Math.min(flat * 1.5, 60);
        for (let t = Math.min(flat * 0.6, end); t <= end && !wet; t += end / 60) if (cam.y + along[1] * t < seaAt(cam.x + along[0] * t, -t, still.time, waves).h) wet = t;
      }
      const depth = aim ? cam.z - aim.target.it.p[2] : 0;
      const clear = aim && !(wet && wet < depth - 1.1);
      if (boss && !boss.deep && !(clear && !aim.again)) {
        const met = range.meet(boss, from, along, slack);
        if (met && !(wet && wet < met.reach - 3)) {
          range.send(start, { kind: "boss", it: boss }, met.at, along, met.reach, hit);
          return "boss";
        }
      }
      if (clear) {
        const { kind, it } = aim.target;
        const what = aim.again ? "again" : kind === "duck" && it.kind === "white" ? "white" : range.needs(aim.target) > 1 ? "dent" : "hit";
        range.send(start, aim.target, aim.at, along, aim.reach, hit);
        return what;
      }
      // Towards the point the crosshair covers, not parallel to the view
      const goal = along.map((v, i) => from[i] + v * (wet || 45) - start[i]) as Vec3;
      range.waste(start, goal);
      return "miss";
    },
    resize(scale: number) {
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale));
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale));
      wide = canvas.width / canvas.height;
      load();
    },
    draw(f: Frame) {
      const { dt } = f;
      const ease = (rate: number) => 1 - Math.exp(-rate * dt);
      cam.x += ((look.x - 0.5) * 1.5 - cam.x) * ease(1.8);
      cam.y += (2.7 + (0.5 - look.y) * 0.7 - cam.y) * ease(1.8);
      if (cursor) {
        hull ??= { ...cursor };
        hull = {
          x: hull.x + (cursor.x - hull.x) * ease(9),
          z: hull.z + (cursor.z - hull.z) * ease(9),
          d: hull.d + (cursor.d - hull.d) * ease(9),
        };
        gust.x += (cursor.x - gust.x) * ease(2.6);
        gust.z += (cursor.z - gust.z) * ease(2.6);
        gust.radius += (Math.min(cursor.d * 0.24, 14) - gust.radius) * ease(2.6);
      }
      const swift = (rate: number) => 1 - Math.exp(-rate * f.real);
      awake += f.real;
      const drunk = f.haze > 0.005 ? f.haze : 0;
      const roam = f.steady ? 0 : drunk;
      reel.x = roam * (Math.sin(awake * 0.93) * 0.017 + Math.sin(awake * 1.71) * 0.008);
      reel.y = roam * (Math.sin(awake * 0.77 + 1) * 0.015 + Math.sin(awake * 1.9) * 0.006);
      reel.turn = roam * (Math.sin(awake * 0.86 + 2) * 0.062 + Math.sin(awake * 1.37) * 0.02);
      reel.zoom = 1 - roam * (0.13 + Math.sin(awake * 1.1) * 0.02);
      const aimed = upright(look.x, look.y);
      const reach: Vec3 = [(aimed.x - 0.5) * wide * LENS * 14, (1 - aimed.y - HORIZON) * LENS * 14, -14];
      for (const hold of hands) {
        const at = grip(hold);
        hold.up += (Number(f.aiming && (hold.side > 0 || f.akimbo)) - hold.up) * swift(7);
        hold.kick *= 1 - swift(9);
        hold.punch *= 1 - swift(10);
        hold.aim = hold.aim.map((v, i) => v + ((reach[i] - at[i]) / 14 - v) * swift(20 - 15 * roam)) as Vec3; // Drunk, the hand trails behind.
      }
      gust.strength += ((cursor && !f.aiming ? 1 : 0) - gust.strength) * ease(1.4);

      // Weather changes gradually, unless this is the first frame or a still one.
      const target = f.mood;
      if (!mood || !dt) mood = { ...target };
      else for (const key of Object.keys(mood) as (keyof Mood)[]) mood[key] += (target[key] - mood[key]) * ease(1.5);

      const small = canvas.clientWidth < 768;
      const view = heading(f.ms, f.lat, f.lon);
      const ahead = view.azimuth - Math.atan(((small ? 0.64 : 0.76) - 0.5) * wide * LENS); // Keeps the light right of the headline
      if (lead && lead !== view.lead) pan = yaw - ahead;
      lead = view.lead;
      pan = dt ? Math.atan2(Math.sin(pan), Math.cos(pan)) * (1 - ease(2.6)) : 0;
      yaw = ahead + pan;
      const light = lightFor(view, yaw, mood, wide);

      // Clouds run with the wind, and race when time does.
      const blowing = ((mood.windFrom + 180) * Math.PI) / 180 - yaw;
      const past = Math.abs(f.ms - clock);
      const leap = past < 72e5 ? past * 2.5e-8 : 0; // Longer jumps only swap one day for another.
      clock = f.ms;
      const speed = dt * (0.004 + 0.0016 * mood.wind) + leap;
      drift[0] -= Math.sin(blowing) * speed;
      drift[1] += Math.cos(blowing) * speed;

      // Lightning: a soft double flicker every few seconds, also in slow motion
      if (mood.storm < 0.5) bolt.next = 0.4;
      else if (dt && (bolt.next -= f.real) < 0) {
        bolt.next = 2 + Math.random() * 4.5;
        bolt.at = (Math.random() - 0.5) * wide;
        bolt.power = 1;
        tell.thunder();
      }
      bolt.power *= Math.exp(-3.2 * f.real);

      gl.disable(gl.BLEND);
      gl.bindVertexArray(quad);

      // 1. Open sea
      gl.useProgram(waves.p);
      gl.viewport(0, 0, TILE, TILE);
      gl.uniform1f(waves.at("uT"), f.time);
      for (const tile of tiles) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, tile.target);
        gl.uniform4fv(waves.at("uWaves"), tile.data);
        gl.uniform1f(waves.at("uSize"), tile.size);
        gl.uniform1f(waves.at("uPower"), tile.calm + (tile.storm - tile.calm) * Math.min(mood.wind / 18, 1.2));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        for (const t of [tile.offset, tile.slope]) {
          gl.bindTexture(gl.TEXTURE_2D, t);
          gl.generateMipmap(gl.TEXTURE_2D);
        }
      }

      // 2. Wake, in fixed steps so it behaves the same at any frame rate
      owed = Math.min(owed + dt * 120, 5);
      const steps = Math.floor(owed);
      owed -= steps;
      const hand = last && hull && dt && !f.aiming ? { x: hull.x, z: hull.z, vx: (hull.x - last.x) / dt, vz: (hull.z - last.z) / dt } : null;
      if (steps) {
        gl.useProgram(wake.p);
        gl.viewport(0, 0, WAKE, WAKE);
        const from = last ?? hull;
        const moved = hull && from ? Math.hypot(hull.x - from.x, hull.z - from.z) : 0;
        const radius = hull ? Math.min(Math.max(0.42, hull.d * 0.042), 1.2) : 1;
        // Pressure follows distance, not time, so lingering never digs a hole.
        const push = moved > 0.001 && !f.aiming ? 0.022 * Math.min(moved / steps, radius) : 0;
        const at = (w: { x: number; z: number }) => [(w.x - PATCH.x) / PATCH.size + 0.5, (w.z - PATCH.z) / PATCH.size + 0.5];
        for (let i = 0; i < steps; i++) {
          // Spread the stroke over the steps so fast moves leave one clean line.
          const mix = (t: number) => (hull && from ? at({ x: from.x + (hull.x - from.x) * t, z: from.z + (hull.z - from.z) * t }) : [-9, -9]);
          gl.bindFramebuffer(gl.FRAMEBUFFER, pool[1].target);
          bind(0, pool[0].t, wake.at("uWake"));
          const [ax, ay] = mix(i / steps);
          const [bx, by] = mix((i + 1) / steps);
          gl.uniform4f(wake.at("uStroke"), ax, ay, bx, by);
          gl.uniform2f(wake.at("uPush"), radius / PATCH.size, push);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          pool = [pool[1], pool[0]];
        }
        last = hull;
      }

      // The boss swims by its own clock, straight at the player.
      if (f.boss) {
        const { up, near, down, beaten, hurt, dive, side } = f.boss;
        boss ??= { p: [0, 0, 0], m: new Float32Array(9), size: canvas.clientWidth < 768 ? 17 : 26, gone: false, deep: false };
        const { size } = boss;
        const heave = Math.sin(awake * 1.1) * 0.012 + Math.sin(awake * 1.7) * 0.008;
        const depth = (1 - up) ** 2 * 1.05 + down ** 2 * (beaten ? 1.25 : 1.05) + dive * 1.05;
        const far = 100 - 51 * near;
        boss.deep = dive > 0.6;
        boss.p = [Math.sin(awake * 0.4) * size * 0.32 * (1 - near * 0.6) + side * Math.max(far * slope() - size * 0.85, size * 0.12), size * (0.05 + heave - depth), -far];
        const sway = Math.sin(awake * 0.55) * 0.55 * (1 - near * 0.5);
        boss.m = facing([Math.sin(sway), Math.sin(awake * 1.1 + 1) * 0.05 + hurt * 0.05 + (1 - up) * 0.4 + (beaten ? down * 0.9 : -down * 0.8) - Math.sin(dive * Math.PI) * 0.6, Math.cos(sway)], Math.sin(awake * 0.8) * 0.06 + hurt * Math.sin(awake * 40) * 0.03 + (beaten ? down * 1.5 : 0));
        // It ploughs through the sea and throws up water, most of all when it comes and goes.
        const wild = Math.min((1 - up) * 4, 1) + (down > 0 && down < 0.9 ? 1 : 0) + (dive > 0.02 ? (dive < 0.98 ? 1 : 0.4) : 0); // Also while it is under water, so one can guess where it will come up
        const amount = f.real * (70 + wild * 620);
        for (let n = Math.floor(amount) + Number(Math.random() < amount % 1); ducks && n > 0; n--) {
          const a = Math.random() * Math.PI * 2;
          const [cx, cz] = [Math.cos(a) * size * 0.46, Math.sin(a) * size * 0.4];
          ducks.drops.push({ p: [boss.p[0] + cx, 0, boss.p[2] + cz], v: [cx * 0.3, (3 + Math.random() ** 2 * 9) * (0.7 + wild * 0.8), cz * 0.3 + 2], size: 0.06 + Math.random() ** 3 * 0.26 });
        }
      } else if (boss) {
        boss.gone = true;
        boss = null;
      }

      // Ducks float on the same waves, feel the ripples and make their own.
      still = { time: f.time, wind: mood.wind };
      const fleet = ducks?.fleet.ducks ?? [];
      if (ducks && dt) {
        const waves = swell(mood.wind);
        const { fleet: swimmers, range } = ducks;
        const strike = (dart: Dart) => {
          const t = dart.target!;
          if (t.kind === "boss") {
            const { size } = t.it;
            if (!t.it.gone) tell.strike({ kind: "boss", distance: -t.it.p[2], air: false, head: dart.spot[1] > 0.3 * size, ...seen(dart.p), worth: dart.worth });
            return;
          }
          const known = range.spent(t);
          if (t.kind === "bomb") {
            if (known) return;
            t.it.hit = true;
            t.it.v = [t.it.v[0] * 0.3 + (Math.random() - 0.5) * 5, 3.5, -7 - Math.random() * 4];
            tell.strike({ kind: "bomb", distance: -t.it.p[2], air: true, ...seen(dart.p), worth: dart.worth });
          } else if (t.kind === "duck") {
            const air = !t.it.landed || t.it.wet < 0.01;
            if (!known) {
              swimmers.pierce(t.it, dart.spot, turned(t.it.m, dart.way));
              tell.strike({ kind: "duck", what: t.it.kind, left: t.it.lives, distance: -t.it.p[2], air, ...seen(dart.p), worth: dart.worth });
            }
          } else if (!known) {
            t.it.hit = true;
            const push = turned(t.it.m, dart.way);
            const l = Math.hypot(...push);
            t.it.v = t.it.v.map((v, i) => v * 0.6 + (push[i] / l) * 3 + (i === 1 ? 2.2 : 0)) as Vec3;
            tell.strike({ kind: "gull", distance: -t.it.p[2], air: true, ...seen(dart.p), worth: dart.worth });
          }
        };
        const splash = ([x, y, z]: Vec3, power: number) => {
          spray(x, y, z, 60 * power, 0.5 + power * 0.6, 0.06 + power * 0.25, 4);
          dents.push({ x, z, push: 0.05 * power, foam: 0.7 * power });
          tell.splash(power, -z);
        };
        // Darts take part in slow motion only halfway, so the hand never waits for them.
        if (!f.boss || f.boss.down > 0) for (const b of range.bombs) b.hit = true; // Without the boss they just fall into the sea.
        range.step({ dt: (dt + f.real * f.flow) / 2, slope: slope(), sea: (x, z) => seaAt(x, z, f.time, waves), strike, splash, struck: tell.struck });
      }
      if (ducks && (fleet.length || ducks.drops.length || dents.length)) {
        const patch = (d: { p: Vec3 }) => [(d.p[0] - PATCH.x) / PATCH.size + 0.5, (d.p[2] - PATCH.z) / PATCH.size + 0.5];
        // The answer to an earlier question, if the graphics card has got to it
        if (ducks.asked && gl.getSyncParameter(ducks.asked.sync, gl.SYNC_STATUS) === gl.SIGNALED) {
          const back = new Float32Array(FLEET * 4);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, ducks.asked.pack);
          gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, back);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          gl.deleteBuffer(ducks.asked.pack);
          gl.deleteSync(ducks.asked.sync);
          ducks.asked.ducks.forEach((d, i) => (d.ripple = [back[i * 4], back[i * 4 + 1], back[i * 4 + 2]]));
          ducks.asked = null;
        }
        const splashes = ducks.fleet.step(dt, swell(mood.wind), { time: f.time, wind: [Math.sin(blowing) * mood.wind, -Math.cos(blowing) * mood.wind], hand, slope: slope() });
        for (const s of splashes) {
          const power = Math.min(s.speed / 7, 1.2);
          spray(s.x, s.y, s.z, 90 * power, power, 0.38, 4.2);
          tell.splash(power, -s.z);
        }
        for (const d of ducks.drops) {
          d.v[1] -= 9.81 * dt;
          for (let i = 0; i < 3; i++) d.p[i] += d.v[i] * dt;
        }
        ducks.drops = ducks.drops.filter((d) => d.p[1] > -0.4).slice(-SPRAY);

        gl.bindFramebuffer(gl.FRAMEBUFFER, pool[0].target);
        gl.viewport(0, 0, WAKE, WAKE);
        gl.useProgram(toys.stir.p);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        const press = (x: number, z: number, radius: number, push: number, foam: number) => {
          gl.uniform3f(toys.stir.at("uSpot"), ...(patch({ p: [x, 0, z] }) as [number, number]), radius / PATCH.size);
          gl.uniform2f(toys.stir.at("uStir"), push, foam);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        };
        for (const { x, z, push, foam } of dents.splice(0)) press(x, z, 0.24, push, foam);
        if (steps)
          for (const d of fleet) {
            if (d.wet < 0.02) continue;
            const slide = Math.hypot(d.v[0] - d.water.u[0], d.v[2] - d.water.u[2]);
            const push = Math.max(Math.min(-d.fall * 0.0035 * Math.min(d.wet * 3, 1) + slide * 0.0006, 0.014), -0.008) * steps;
            const bubbles = d.hole ? 0.012 * Math.random() : 0;
            press(d.p[0], d.p[2], 0.46, push, (Math.max(-d.fall - 1.2, 0) * 0.035 + bubbles) * steps);
          }
        gl.disable(gl.BLEND);

        if (!ducks.asked && fleet.length && dt) {
          gl.useProgram(toys.probe.p);
          gl.bindFramebuffer(gl.FRAMEBUFFER, ducks.echoTarget);
          gl.viewport(0, 0, FLEET, 1);
          bind(0, pool[0].t, toys.probe.at("uWake"));
          gl.uniform2fv(toys.probe.at("uSpots"), Float32Array.from({ length: FLEET * 2 }, (_, i) => (fleet[i >> 1] ? patch(fleet[i >> 1])[i & 1] : 0)));
          gl.uniform1f(toys.probe.at("uReach"), 0.34 / PATCH.size);
          gl.uniform1f(toys.probe.at("uSize"), PATCH.size);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          const pack = gl.createBuffer()!;
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack);
          gl.bufferData(gl.PIXEL_PACK_BUFFER, FLEET * 16, gl.STREAM_READ);
          gl.readPixels(0, 0, FLEET, 1, gl.RGBA, gl.FLOAT, 0);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          ducks.asked = { sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!, pack, ducks: [...fleet] };
        }
      }

      // 3. The colour of the air at this height of the sun and moon
      gl.useProgram(atmosphere.p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, airTarget);
      gl.viewport(0, 0, AIR.w, AIR.h);
      gl.uniform2f(atmosphere.at("uAltitude"), light.altitudes[0], light.altitudes[1]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 4. The light: sky, then the water in front of it
      const { deck, high, rain, snow, fog } = mood;
      const flash = bolt.power * (0.75 + 0.25 * Math.sin(bolt.power * 24)) * (f.steady ? 0.8 : 4);
      const scene = ({ p, at }: typeof sky) => {
        gl.useProgram(p);
        gl.uniform2f(at("uRes"), canvas.width, canvas.height);
        gl.uniform1f(at("uT"), f.time);
        for (const [name, body] of [["uSun", light.sun], ["uMoon", light.moon]] as const) {
          gl.uniform3f(at(name), body.x, body.y, body.r);
          gl.uniform3fv(at(`${name}Dir`), body.dir);
        }
        for (const key of ["sunLow", "sunHigh", "moonLow", "sunDisc", "moonDisc"] as const) gl.uniform3fv(at(`u${key[0].toUpperCase()}${key.slice(1)}`), light[key]);
        gl.uniform3fv(at("uSky"), light.sky);
        gl.uniform4f(at("uCloud"), deck, high, rain, snow);
        gl.uniform1f(at("uFog"), fog);
        gl.uniform2f(at("uGlint"), light.glint[0], light.glint[1]);
        gl.uniform1f(at("uNight"), light.night);
        gl.uniform1f(at("uVisible"), mood!.visibility);
        gl.uniform2f(at("uDrift"), drift[0], drift[1]);
        gl.uniform2f(at("uFlash"), flash, bolt.at);
        bind(6, air, at("uAir"));
        bind(7, haze, at("uHaze"));
      };
      const into = (i: number) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, film[i].target);
        gl.viewport(0, 0, film[i].w, film[i].h);
      };
      into(0);
      if (smoothed) gl.bindFramebuffer(gl.FRAMEBUFFER, smoothed.target);
      scene(sky);
      bind(0, face, sky.at("uFace"));
      gl.uniform3fv(sky.at("uFaceLight"), light.face);
      gl.uniform1f(sky.at("uLean"), light.lean);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      scene(sea);
      gl.uniform3f(sea.at("uCam"), cam.x, cam.y, cam.z);
      gl.uniform2f(sea.at("uGrid"), cols, rows);
      gl.uniform1f(sea.at("uWind"), mood.wind);
      gl.uniform4f(sea.at("uGust"), gust.x, gust.z, Math.max(gust.radius, 0.5), gust.strength);
      bind(0, tiles[0].offset, sea.at("uOffA"));
      bind(1, tiles[1].offset, sea.at("uOffB"));
      bind(2, tiles[0].slope, sea.at("uSlopeA"));
      bind(3, tiles[1].slope, sea.at("uSlopeB"));
      bind(4, tiles[2].slope, sea.at("uSlopeC"));
      bind(5, pool[0].t, sea.at("uWake"));
      const spots = fleet.map(ducks?.fleet.origin ?? (() => [0, 0, 0] as Vec3));
      const mirrored = fleet.map((_, i) => i).sort((a, b) => fleet[b].p[2] - fleet[a].p[2]).slice(0, MIRRORED);
      gl.uniform1i(sea.at("uDucks"), mirrored.length);
      if (mirrored.length) {
        gl.uniform3fv(sea.at("uDuckAt"), mirrored.flatMap((i) => spots[i]));
        gl.uniform4fv(sea.at("uDuckTone"), mirrored.flatMap((i) => LOOK[fleet[i].kind].tone));
        gl.uniformMatrix3fv(sea.at("uDuckTurn"), false, mirrored.flatMap((i) => [...fleet[i].m]));
      }
      gl.uniform4f(sea.at("uGiant"), ...(boss?.p ?? ([0, 0, 0] as Vec3)), boss?.size ?? 0);
      if (boss) gl.uniformMatrix3fv(sea.at("uGiantTurn"), false, boss.m);
      // The water draws from far to near, so it only has to leave its depth behind.
      gl.enable(gl.DEPTH_TEST);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.depthFunc(gl.ALWAYS);
      gl.bindVertexArray(mesh);
      gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_INT, 0);
      gl.depthFunc(gl.LESS);
      const solid = (which: typeof sky, m: Model, p: Vec3, turn: Float32Array, tag: 0 | 1 | 2 | 3) => {
        gl.uniform3fv(which.at("uAt"), p);
        gl.uniformMatrix3fv(which.at("uTurn"), false, turn);
        gl.uniform1f(which.at("uTag"), tag);
        gl.bindVertexArray(m.vao);
        gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
      };
      const eye = (which: typeof sky) => {
        scene(which);
        gl.uniform3f(which.at("uCam"), cam.x, cam.y, cam.z);
      };
      const toy = (m: Model | null | undefined, p: Vec3, turn: Float32Array, tag: 0 | 1 | 2, size = 1, wings: readonly [number, number] = [0, 0], shine = 0.6) => {
        if (!m) return;
        gl.uniform1f(toys.toy.at("uSize"), size);
        gl.uniform2f(toys.toy.at("uWings"), ...wings);
        gl.uniform1f(toys.toy.at("uShine"), shine);
        solid(toys.toy, m, p, turn, tag);
      };
      const about = (which: typeof sky, d: Duck) => {
        gl.uniform3f(which.at("uWater"), d.water.h, d.water.sx, d.water.sz);
        gl.uniform2f(which.at("uAt2"), d.p[0], d.p[2]);
      };
      // Grey in hyperfocus: what is already hit, and what should be spared
      const tag = (d: Duck) => (d.hole || d.kind === "white" ? 0 : 1);
      const bombs = ducks?.range.bombs ?? [];
      if ((boss || fleet.length || bombs.length) && models.duck) {
        eye(toys.duck);
        gl.uniform1f(toys.duck.at("uGrow"), 1);
        gl.uniform3f(toys.duck.at("uRage"), 0, 0, 0);
        fleet.forEach((d, i) => {
          if (d.kind === "crate") return;
          about(toys.duck, d);
          gl.uniform2f(toys.duck.at("uKind"), LOOK[d.kind].id, d.lives);
          solid(toys.duck, models.duck!, spots[i], d.m, tag(d));
        });
        if (bombs.length) {
          gl.uniform3f(toys.duck.at("uWater"), -99, 0, 0);
          gl.uniform2f(toys.duck.at("uKind"), BOMB, 1);
          gl.uniform3f(toys.duck.at("uRage"), 1, 0, 2);
          for (const b of bombs) solid(toys.duck, models.duck, b.p, b.m, b.hit ? 0 : 1);
        }
        if (boss) {
          gl.uniform3f(toys.duck.at("uWater"), 0, 0, 0);
          gl.uniform1f(toys.duck.at("uGrow"), boss.size);
          gl.uniform2f(toys.duck.at("uKind"), 0, 1);
          gl.uniform3f(toys.duck.at("uRage"), 1, f.boss!.hurt, f.boss!.rage);
          solid(toys.duck, models.duck, boss.p, boss.m, 3);
        }
      }
      eye(toys.toy);
      fleet.forEach((d, i) => {
        if (d.kind !== "crate") return;
        about(toys.toy, d);
        toy(models.crate, spots[i], d.m, tag(d) as 0 | 1, 1, [0, 0], 0.3);
      });
      gl.uniform3f(toys.toy.at("uWater"), -99, 0, 0); // Dry
      if (ducks) {
        for (const g of ducks.range.gulls) toy(models.gull, g.p, g.m, g.hit ? 0 : 1, 1.15, g.wings, 0.12);
        for (const d of ducks.range.darts()) toy(models.dart, d.p, d.m, 0, d.size, [0, 0], 0.2);
      }
      if (speck) {
        toy(speck, [0, 0, 99], new Float32Array(9), 0);
        eye(toys.duck);
        solid(toys.duck, speck, [0, 0, 99], new Float32Array(9), 0);
        speck = null;
      }
      if (ducks?.drops.length) {
        scene(toys.drop);
        gl.uniform3f(toys.drop.at("uCam"), cam.x, cam.y, cam.z);
        gl.bindVertexArray(mist.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, mist.buffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(ducks.drops.flatMap((d) => [...d.p, d.size])));
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); // Alpha keeps the distance
        gl.depthMask(false);
        gl.drawArrays(gl.POINTS, 0, ducks.drops.length);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
      // In front of everything, however high the waves
      gl.clear(gl.DEPTH_BUFFER_BIT);
      eye(toys.toy);
      gl.uniform3f(toys.toy.at("uWater"), -99, 0, 0);
      for (const hold of hands) {
        if (hold.up < 0.02) continue;
        const { side } = hold;
        const at = grip(hold);
        const load = Math.sin(Math.min(Math.max(f.loading, 0), 1) * Math.PI); // Down and up again while reloading
        const sway = [Math.sin(awake * 1.3 + side) * 0.004, Math.sin(awake * 2.1 + side) * 0.003];
        const { kick, punch, twist } = hold;
        const turn = facing([hold.aim[0] - side * load * 0.25 + punch * twist * 0.05, hold.aim[1] + punch * 0.27 - load * 0.35, hold.aim[2]], side * (-0.05 - load * 0.5) + punch * twist * 0.16);
        const hand = [cam.x + at[0] + sway[0], cam.y + at[1] + sway[1] - load * 0.05 + punch * 0.012, cam.z + at[2] + punch * 0.12] as const;
        const part = (o: Vec3): Vec3 => turned(turn, [o[0] * GRIP, o[1] * GRIP, o[2] * GRIP]).map((v, i) => v + hand[i]) as Vec3;
        toy(models.blaster, part([0, 0, 0]), turn, 2, GRIP);
        toy(models.pump, part([0.215 - 0.07 * Math.max(kick * 1.2 - 0.2, load), -0.026, 0]), turn, 2, GRIP);
        const roll = hold.spin - kick * (Math.PI / 4) + f.loading * Math.PI * 2;
        const [c, n] = [Math.cos(roll), Math.sin(roll)];
        const drum = new Float32Array(9);
        for (let i = 0; i < 3; i++) {
          drum[i] = turn[i];
          drum[3 + i] = turn[3 + i] * c + turn[6 + i] * n;
          drum[6 + i] = turn[6 + i] * c - turn[3 + i] * n;
        }
        toy(models.drum, part([0, 0, 0]), drum, 2, GRIP);
        for (let i = 0; i < f.shells[side > 0 ? 0 : 1]; i++) {
          // The next one sits on top, in line with the barrel.
          const a = roll + ((i + 1) * Math.PI) / 4 - Math.round(hold.spin / (Math.PI / 4)) * (Math.PI / 4);
          toy(models.dart, part([0.052, Math.cos(a) * CHAMBERS, Math.sin(a) * CHAMBERS]), drum, 2, GRIP * 0.3, [0, 0], 0.2);
        }
      }
      gl.disable(gl.DEPTH_TEST);

      if (smoothed) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, smoothed.target);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, film[0].target);
        gl.blitFramebuffer(0, 0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      }

      // The lens focuses far out by default. Pointing at nearer water pulls the focus in, resting lets it go again.
      idle += dt;
      // While aiming the lens closes far enough to keep every duck sharp.
      const nearness = f.aiming ? 0.055 : cursor && idle < 2.2 ? FAR + (1 / cursor.d - FAR) * 0.5 : FAR;
      iris += ((f.aiming ? 0.018 : 0.09) - iris) * ease(1.6);
      focal += (nearness - focal) * ease(idle < 2.2 ? 2.4 : 1.1);
      const lens = ({ at }: typeof sky) => {
        gl.uniform2f(at("uLens"), iris, focal);
        gl.uniform1f(at("uBlear"), drunk * (0.0085 + (f.steady ? 0 : Math.sin(awake * 1.45) * 0.0045)));
      };
      gl.bindVertexArray(quad);
      gl.useProgram(focus.p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, soft!.target);
      gl.viewport(0, 0, soft!.w, soft!.h);
      lens(focus);
      bind(0, film[0].t, focus.at("uImage"));
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 5. Bloom: shrink the image step by step, then add the steps back together
      gl.bindVertexArray(quad);
      gl.useProgram(down.p);
      for (let i = 1; i <= BLOOM; i++) {
        into(i);
        gl.uniform1f(down.at("uFirst"), i === 1 ? 1 : 0);
        bind(0, film[i - 1].t, down.at("uImage"));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.useProgram(up.p);
      gl.enable(gl.BLEND);
      gl.blendColor(0.55, 0.55, 0.55, 1);
      gl.blendFunc(gl.ONE, gl.CONSTANT_COLOR);
      for (let i = BLOOM - 1; i >= 1; i--) {
        into(i);
        bind(0, film[i + 1].t, up.at("uImage"));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.disable(gl.BLEND);

      // 6. Develop
      const mad = f.steady ? 0 : Math.min(f.rush[1], 1);
      const failing = !f.steady && (mad > 0.02 || f.zones.length > 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, failing ? tape[0].target : null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      scene(grade);
      gl.uniform1f(grade.at("uEmber"), light.ember);
      gl.uniform1f(grade.at("uSlant"), Math.sin(blowing) * Math.min(mood.wind / 22, 0.7));
      gl.uniform1f(grade.at("uReveal"), f.reveal);
      gl.uniform3f(grade.at("uRush"), ...f.rush);
      gl.uniform4f(grade.at("uReel"), reel.x, reel.y, reel.turn, reel.zoom);
      gl.uniform3f(grade.at("uDrunk"), drunk, f.steady ? 0 : 0.0085 + Math.sin(awake * 1.2) * 0.006, roam * Math.max(Math.sin(awake * 1.9) - 0.72, 0) * 2.6);
      // Red brackets around whatever comes flying at the player
      const threats = bombs.filter((b) => !b.hit).sort((a, b) => b.age / b.seconds - a.age / a.seconds).slice(0, 3);
      gl.uniform4fv(grade.at("uThreat"), [0, 1, 2].flatMap((i) => {
        const b = threats[i];
        if (!b) return [0, 0, 0, 0];
        const { x, y } = seen([b.p[0], b.p[1] + 0.15, b.p[2]]);
        return [x, 1 - y, Math.max(0.62 / (-b.p[2] * LENS), 0.035), 0.01 + b.age / b.seconds];
      }));
      gl.uniform1f(grade.at("uJump"), Math.floor(awake * 18) % 997);
      bind(0, film[0].t, grade.at("uImage"));
      bind(1, film[1].t, grade.at("uBloom"));
      bind(2, soft!.t, grade.at("uSoft"));
      lens(grade);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 7. Break it
      const copy = (from: Film, to: WebGLFramebuffer | null) => {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.target);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
        gl.blitFramebuffer(0, 0, from.w, from.h, 0, 0, from.w, from.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      };
      if (failing) {
        if (!rolling) copy(tape[0], tape[1].target);
        gl.useProgram(glitch.p);
        gl.bindFramebuffer(gl.FRAMEBUFFER, tape[2].target);
        gl.uniform2f(glitch.at("uRes"), canvas.width, canvas.height);
        gl.uniform1f(glitch.at("uJump"), Math.floor(awake * 20) % 997);
        gl.uniform1f(glitch.at("uMad"), mad);
        gl.uniform4fv(glitch.at("uZone"), [0, 1, 2].flatMap((i) => (f.zones[i] ? [f.zones[i].x, f.zones[i].y, f.zones[i].w, f.zones[i].h] : [0, 0, 1, 1])));
        gl.uniform3f(glitch.at("uZonePower"), f.zones[0]?.power ?? 0, f.zones[1]?.power ?? 0, f.zones[2]?.power ?? 0);
        bind(0, tape[0].t, glitch.at("uClean"));
        bind(1, tape[1].t, glitch.at("uPast"));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        copy(tape[2], null);
        tape = [tape[0], tape[2], tape[1]];
      }
      rolling = failing;
      discard();
    },
  };
}
export type Ocean = NonNullable<ReturnType<typeof createOcean>>;
