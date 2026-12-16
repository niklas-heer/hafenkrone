// Column-major transforms for the WebGPU upload buffers. The right operand
// may alias the destination, which lets us walk a chain of parent transforms.
export function product(out, a, b, offset = 0, start = 0) {
  for (let j = 0; j < 16; j += 4) {
    const i = start + j;
    const x = b[i], y = b[i+1], z = b[i+2], w = b[i+3];
    for (let row = 0; row < 4; row++) {
      out[offset+j+row] = a[row]*x + a[row+4]*y + a[row+8]*z + a[row+12]*w;
    }
  }
  return out;
}

export function identity() {
  return Float64Array.of(1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1);
}

export function worldSphere(out, bounds, m) {
  const {x,y,z} = bounds.center;
  out.center.x = m[0]*x + m[4]*y + m[8]*z + m[12];
  out.center.y = m[1]*x + m[5]*y + m[9]*z + m[13];
  out.center.z = m[2]*x + m[6]*y + m[10]*z + m[14];
  out.radius = bounds.radius * Math.sqrt(Math.max(
    m[0]**2 + m[1]**2 + m[2]**2, m[4]**2 + m[5]**2 + m[6]**2, m[8]**2 + m[9]**2 + m[10]**2));
}

export function sphereInPlanes(planes, x, y, z, negRadius) {
  for (let p = 0; p < 6; p++) {
    const pl = planes[p];
    const n = pl.normal;
    if (n.x * x + n.y * y + n.z * z + pl.constant < negRadius) return false;
  }
  return true;
}

// The sun looks down its negative Z axis, with world Y up. Snap the
// island centre to whole shadow texels without moving the scene's lights.
export function shadowView(out, sun, mapWidth, mapHeight, resolution) {
  const {position: eye, target: {position: at}, shadow: {camera: sc}} = sun;
  let zx = eye.x-at.x, zy = eye.y-at.y, zz = eye.z-at.z;
  if (!zx && !zy && !zz) zz = 1;
  if (!zx && !zz) zz = Math.abs(zy)*.0001;
  const length = Math.hypot(zx,zy,zz);
  zx /= length;
  zy /= length;
  zz /= length;
  const span = Math.hypot(zx,zz);
  const xx = zz/span, xz = -zx/span;
  const yx = zy*xz, yy = span, yz = -zy*xx;
  out[0] = xx; out[4] = 0; out[8] = xz;
  out[1] = yx; out[5] = yy; out[9] = yz;
  out[2] = zx; out[6] = zy; out[10] = zz;
  const dx = (sc.right-sc.left)/resolution, dy = (sc.top-sc.bottom)/resolution;
  const u = (mapWidth*xx + mapHeight*xz)*.5;
  const v = (mapWidth*yx + mapHeight*yz)*.5;
  out[12] = -u - Math.round((eye.x*xx + eye.z*xz - u)/dx)*dx;
  out[13] = -v - Math.round((eye.x*yx + eye.y*yy + eye.z*yz - v)/dy)*dy;
  out[14] = -(eye.x*zx + eye.y*zy + eye.z*zz);
  return dx;
}
