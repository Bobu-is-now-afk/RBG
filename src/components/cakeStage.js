// Orthographic projection. Model space is centred on the foil rim, Z points up.
// A rounded rectangle and a circle share the same swept, tapered wall profile.
const tau = Math.PI * 2;
const clamp = x => Math.max(0, Math.min(1, x));
export function ease(x) {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
}

function outline(small) {
  const points = [];
  const width = 196, depth = small ? 131 : 196, corners = small ? 44 : 196;
  for (let k = 0; k < 4; k++) {
    const sx = k === 0 || k === 3 ? 1 : -1;
    const sy = k < 2 ? 1 : -1;
    for (let i = 0; i <= 24; i++) {
      const a = (k + i / 24) * tau / 4;
      points.push([sx * (width - corners) + corners * Math.cos(a), sy * (depth - corners) + corners * Math.sin(a)]);
    }
  }
  return points;
}

const shapes = [outline(false), outline(true)];
function tin(ctx, photo, small, x, y, scale, angle, elevation) {
  if (scale < .01) return;
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const tilt = Math.sin(elevation), height = Math.cos(elevation);
  const contour = shapes[Number(small)];
  const project = ([u,v], radius, z) => [
    radius * (u * cos - v * sin), radius * (u * sin + v * cos) * tilt - height * z,
  ];
  const wall = small ? 94 : 84;
  const top = contour.map(p => project(p, .97, 0));
  const bottom = contour.map(p => project(p, .86, -wall));
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Visible faces, with fluting spaced along the perimeter and moving highlights.
  let distance = 0;
  top.forEach(([ax,ay], i) => {
    const j = (i + 1) % top.length;
    const [bx,by] = top[j], [cx,cy] = bottom[i], [dx,dy] = bottom[j];
    const length = Math.hypot(ax-bx,(ay-by)/tilt);
    const count = Math.ceil(length / 3);
    if ((bx-ax)*(cy-ay) < (by-ay)*(cx-ax)) {
      for (let n = 0; n < count; n++) {
        const f = n / count, g = (n+1) / count;
        const u = ax + (bx-ax)*f, v = ay + (by-ay)*f;
        const ripple = Math.sin((distance + f * length) * .32);
        const light = 39 + 14*Math.cos(u*.028) + 10*ripple + 26*Math.max(0,ripple)**6 + u*.038;
        ctx.fillStyle = ctx.strokeStyle = `hsl(39 62% ${light}%)`;
        ctx.beginPath();
        ctx.moveTo(u,v);
        ctx.lineTo(ax+(bx-ax)*g,ay+(by-ay)*g);
        ctx.lineTo(cx+(dx-cx)*g,cy+(dy-cy)*g);
        ctx.lineTo(cx+(dx-cx)*f,cy+(dy-cy)*f);
        ctx.closePath();
        ctx.stroke();
        ctx.fill();
      }
    }
    distance += length;
  });
  // Project the whole food photograph onto the horizontal face of the solid.
  ctx.transform(cos, sin*tilt, -sin, cos*tilt, 0, 0);
  const depth = small ? 131 : 196;
  const lip = ctx.createLinearGradient(-190,-60,180,120);
  ['#927e5f','#fffbec','#b2b7ba','#fdf8eb','#97928c','#ffefc5'].forEach((c,i) => lip.addColorStop(i/5,c));
  ctx.beginPath();
  ctx.roundRect(-196,-depth,392,2*depth,small ? 44 : 196);
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#b37b31';
  ctx.stroke();
  ctx.fillStyle = lip;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#ffe197';
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(-183,-depth+12,366,depth*2-24,small ? 36 : 183);
  ctx.clip();
  ctx.fillStyle = '#dcc499';
  ctx.fillRect(-190,-depth,380,depth*2);
  ctx.drawImage(photo,-189,-depth+5,378,depth*2-10);
  const sheen = ctx.createLinearGradient(-170, -depth, 120, depth);
  sheen.addColorStop(0,'#ffe7b84a');
  sheen.addColorStop(.4,'#ffb9710a');
  sheen.addColorStop(1,'#63300230');
  ctx.fillStyle = sheen;
  ctx.fillRect(-190,-depth,380,2*depth);
  ctx.restore();
}

export function cakeStage(canvas, schedule) {
  const ctx = canvas.getContext('2d');
  if (!ctx || !ctx.roundRect) return { paint() {}, dispose() {} };
  const photos = ['round','small'].map(kind => {
    const image = new Image();
    image.onload = schedule;
    image.src = '/cake-' + kind + '-top.webp';
    return image;
  });
  return {
    paint(progress, pointerX, pointerY) {
      if (!photos.every(p => p.complete && p.naturalWidth)) return;
      const pixels = Math.min(1320, Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 2)));
      if (!pixels) return;
      if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
      const split = ease((progress - .07) / .24);
      const turn = ease(progress / .53);
      ctx.setTransform(pixels / 500,0,0,pixels / 500,0,0);
      ctx.clearRect(0,0,500,500);
      const elevation = .64 + .40 * Math.sin(turn * Math.PI) + pointerY * .25;
      tin(ctx,photos[0],false,250 - 54*split,225 - 78*split,1.02 - .34*split,
        -.20 + turn*2.35 + pointerX*.38,elevation);
      if (split) {
        ctx.save();
        ctx.globalAlpha = split;
        tin(ctx,photos[1],true,530 - 225*split,390 - 76*split,.71*split,
          -.9 + .66*split + pointerX*.47 + turn*.42, .69 + pointerY*.2);
        ctx.restore();
      }
      canvas.dataset.ready = 'true';
    },
    dispose() { photos.forEach(photo => { photo.onload = null; }); },
  };
}
