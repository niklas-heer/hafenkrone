/** Moves the sea and the clouds of the launch painting. It runs in a worker, so
 * the water keeps flowing while the main thread builds the island. */

interface Start {
  canvas: OffscreenCanvas;
  painting: ImageBitmap;
  tall: boolean;
}

// Outlines in pixels of the two paintings. The masks are drawn very small, so
// scaling them up leaves a wide soft edge and the shores stay still.
const WIDE = {
  size: [1672, 941], horizon: 686, sun: [827, 669],
  sea: [650, 712, 700, 690, 1240, 690, 1180, 728, 1235, 748, 1310, 764, 1400, 770, 1450, 766, 1480, 778, 1560, 784, 1672, 786,
    1672, 941, 0, 941, 0, 884, 40, 876, 130, 872, 175, 842, 250, 842, 330, 820, 330, 784, 430, 778, 440, 742, 560, 735],
  sky: [0, 0, 1672, 0, 1672, 500, 1530, 500, 1470, 580, 1470, 380, 1310, 380, 1310, 600, 1120, 600, 990, 650, 760, 650, 640, 620,
    570, 570, 530, 540, 450, 520, 425, 490, 425, 430, 370, 430, 360, 480, 315, 470, 310, 320, 150, 320, 135, 400, 105, 350, 0, 335],
};
const TALL = {
  size: [1024, 1536], horizon: 1014, sun: [506, 1002],
  sea: [430, 1034, 460, 1020, 640, 1020, 640, 1054, 690, 1068, 800, 1078, 890, 1088, 1024, 1092,
    1024, 1536, 0, 1536, 0, 1160, 90, 1152, 160, 1128, 235, 1112, 235, 1084, 300, 1074, 385, 1050],
  sky: [0, 0, 1024, 0, 1024, 860, 890, 870, 860, 930, 860, 770, 735, 770, 735, 950, 660, 950, 420, 970, 330, 910, 310, 800, 260, 800,
    250, 850, 228, 840, 228, 730, 110, 730, 100, 770, 0, 740],
};
const MASK_SCALE = 1 / 22;

const VERTEX = `#version 300 es
out vec2 at;
void main() {
  vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.;
  at = p;
  gl_Position = vec4(p.x * 2. - 1., 1. - p.y * 2., 0., 1.);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 at;
out vec4 colour;
uniform sampler2D painting, masks;
uniform vec2 size, sun;
uniform float horizon, t;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

void main() {
  vec2 px = at * size;
  vec2 mask = texture(masks, at).rg;
  float sea = smoothstep(.45, 1., mask.r), sky = smoothstep(.3, 1., mask.g);

  // Swells roll towards the shore. Rows further out are closer together.
  float near = clamp((px.y - horizon) / (size.y - horizon), 0., 1.);
  float far = 1. / (near * 5. + .3);
  vec2 water = vec2((px.x - sun.x) * far * .012, far * 9.);
  float a = water.x * .9 + water.y * 1.7 + t * 1.25;
  float b = water.x * -1.5 + water.y * 2.9 + t * 1.75;
  float c = water.x * 3.1 + water.y * 4.7 + t * 2.6;
  float lift = sin(a) + .55 * sin(b) + .3 * sin(c);
  float reach = sea * (.35 + 7.5 * near);
  vec2 shift = vec2(cos(a) * .8 + cos(b) * .5, lift) * reach;

  // Clouds pass slowly, and their inner shapes billow a little.
  vec2 drift = vec2(-9. * sin(t * .045), 0.) +
    vec2(sin(px.y * .021 + t * .32), cos(px.x * .017 + t * .27)) * 1.6;
  vec3 paint = texture(painting, (px + shift + drift * sky) / size).rgb;

  paint *= 1. + sea * (.05 + .07 * near) * lift * .55;

  // The evening light dances on the painted reflections and spreads a little around them.
  float warm = smoothstep(.04, .5, paint.r - paint.b * .8) * sea;
  float flicker = noise(vec2(px.x * .045, px.y * .16) + vec2(t * .5, -t * 1.9)) * .6 +
    noise(vec2(px.x * .13, px.y * .4) - vec2(t * .9, t * 2.7)) * .4;
  paint += warm * (flicker - .42) * vec3(1.05, .78, .36);
  float path = exp(-pow((px.x - sun.x) / (16. + 150. * near), 2.)) * sea;
  float glint = smoothstep(.62, .98, noise(vec2(px.x * (.12 - .085 * near), px.y * (.5 - .36 * near)) + vec2(sin(t * .7), -t * 1.7)));
  paint += path * glint * vec3(1., .66, .28) * (.5 - .3 * near);

  // The sun breathes behind the haze.
  float halo = length((px - sun) * vec2(1., 1.5));
  paint += vec3(1., .55, .22) * (.16 + .05 * sin(t * .9)) * exp(-halo / 120.) * (1. - sea * .5);
  colour = vec4(paint, 1.);
}`;

function masks({ size, sea, sky }: typeof WIDE): OffscreenCanvas {
  const canvas = new OffscreenCanvas(Math.round(size[0]! * MASK_SCALE), Math.round(size[1]! * MASK_SCALE));
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.scale(canvas.width / size[0]!, canvas.height / size[1]!);
  for (const [outline, colour] of [[sea, "#f00"], [sky, "#0f0"]] as const) {
    g.fillStyle = colour;
    g.beginPath();
    for (let i = 0; i < outline.length; i += 2) g.lineTo(outline[i]!, outline[i + 1]!);
    g.fill();
  }
  return canvas;
}

function start({ canvas, painting, tall }: Start) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "low-power" });
  if (!gl) return;
  const scene = tall ? TALL : WIDE;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  // The still painting stays visible below when anything here is unsupported.
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  for (const [unit, source] of [painting, masks(scene)].entries()) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
  }
  painting.close();
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  gl.uniform1i(uniform("masks"), 1);
  gl.uniform2f(uniform("size"), scene.size[0]!, scene.size[1]!);
  gl.uniform2f(uniform("sun"), scene.sun[0]!, scene.sun[1]!);
  gl.uniform1f(uniform("horizon"), scene.horizon);
  gl.viewport(0, 0, canvas.width, canvas.height);
  const time = uniform("t");
  const begun = performance.now();
  let shown = false;
  const draw = () => {
    gl.uniform1f(time, (performance.now() - begun) / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!shown) postMessage("ready");
    shown = true;
    requestAnimationFrame(draw);
  };
  draw();
}

addEventListener("message", (event: MessageEvent<Start>) => start(event.data));
