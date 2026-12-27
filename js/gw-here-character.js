// Voxel coordinates in a 64³ volume. X runs across the face, +Y points out
// of the nose and Z starts at the soles. No map, camera or DOM dependencies.
/* global module, require */
(function () {
  const portrait =
    typeof module !== "undefined" && module.exports
      ? require("./gw-field-portrait")
      : window.GridWildFieldPortrait;

  const gait = typeof module !== "undefined" && module.exports
    ? require("./gw-here-gait") : window.GridWildHereGait;

  function build(player, step = 0, frame = 0) {
    const { archetype, animal, colors, patch } = portrait.characterArt(
      player.archetype,
      player.color,
      player.icon
    );
    const hat = player.equipment?.hat;
    const pose = gait?.pose(frame, archetype);
    const rise = pose?.rise || 0;
    // Integer offsets keep adjoining parts on the original voxel lattice.
    let shiftX = 0, shiftY = 0, shiftZ = 0;
    const voxels = new Uint8Array(64 ** 3);
    const palette = [0];
    const ids = {};
    for (const [key, value] of Object.entries(colors)) {
      ids[key] = palette.length;
      palette.push(parseInt(value, 16));
    }
    const index = (x, y, z) => x + 32 + (y + 32) * 64 + z * 4096;
    function box(x, y, z, w, d, h, key) {
      for (let k = z; k < z + h; k++)
        for (let j = y; j < y + d; j++) {
          const start = index(x+shiftX, j+shiftY, k+shiftZ);
          voxels.fill(ids[key], start, start + w);
        }
    }
    // Horizontal courses with chamfered corners, centered on the trunk.
    function course(z, h, w, d, cut, key) {
      for (let x = -w; x < w; x++) {
        const radius = d - Math.max(0, Math.abs(x + (x < 0 ? 1 : 0)) - w + cut + 1);
        box(x, -radius, z, 1, 2 * radius, h, key);
      }
    }
    const fox = archetype === "naturalist";
    const frog = archetype === "bug_hunter";
    const mouse = archetype === "fungus_friend";
    const bird = archetype === "birder";
    const bat = archetype === "night_moth_seeker";
    const raccoon = archetype === "urban_ranger";

    // Boots, rolled cuffs, jacket and scarf.
    for (const s of [-1, 1]) {
      const x = 6 * s;
      const stride = step * s;
      const foot = pose?.feet[s<0 ? 0 : 1];
      const lift = foot ? foot.z : stride < 0 ? 3 : 0;
      const boot = foot ? foot.y : stride * 4;
      box(x - 4, boot - 4, lift, 8, 12, 2, "d");
      box(x - 4, boot - 4, lift + 2, 8, 12, 3, "B");
      box(x - 4, boot - 4, lift + 5, 8, 9, 4, "b");
      box(x - 3, boot + 5, lift + 6, 6, 1, 1, "w");
      const cuff = Math.round(boot/2)-4;
      box(x - 4, cuff, 9, 8, 8, 5+rise, "d");
      box(x - 4, cuff, 10+Math.round(lift/2), 8, 8, 2, "s");
    }
    for (const s of [-1,1]) {
      shiftY = pose ? (s<0 ? pose.hand.y : -Math.round(pose.feet[1].y*.64)) : 0;
      shiftZ = rise + (pose && s<0 ? pose.hand.z : 0);
      // The sleeve stays at the shoulder as the forearm lifts the field tool.
      if (pose && shiftZ>rise+1) {
        shiftY = Math.round(shiftY/2);
        shiftZ = rise;
      }
      box(12 * s - 3, -3, 15, 6, 8, 11, "T");
      box(12 * s - 3, -2, 17, 6, 7, 8, "t");
      if (pose && s<0) {
        shiftY = pose.hand.y;
        shiftZ = rise+pose.hand.z;
      }
      box(12 * s - 3, -1, 15, 6, 7, 2, "L");
      box(12 * s - 2, 0, 12, 5, 6, 3, "w");
    }
    shiftY = 0;
    shiftZ = rise;
    course(12, 2, 10, 6, 2, "D");
    course(14, 10, 10, 6, 2, "T");
    course(24, 4, 10, 6, 2, "t");
    box(-1, 6, 14, 2, 1, 12, "D");
    for (const z of [16, 20, 24]) box(0, 7, z, 1, 1, 1, "Y");
    for (const x of [-8, 6]) box(x, -7, 17, 2, 14, 11, "B");
    course(27, 3, 11, 7, 3, "R");
    course(29, 1, 11, 7, 3, "y");
    box(-8, 6, 22, 4, 2, 6, "R");
    box(-8, 6, 22, 4, 2, 1, "y");

    if (fox || raccoon) {
      // Bushy, upturned tail, with a pale tip or rings.
      for (let i = 0; i < 24; i++) {
        const r = i < 4 || i > 20 ? 3 : 5;
        const color = raccoon ? (Math.floor(i / 4) % 2 ? "d" : "H") : i > 16 ? "W" : "A";
        box(
          3 + i,
          -8 - Math.min(8, i) - r,
          9 + Math.floor((i * i) / 36) - r + Math.round((pose?.tail || 0)*i*i/529),
          1,
          2 * r,
          2 * r,
          color
        );
      }
    }
    if (mouse)
      for (let i = 0; i < 18; i++)
        box(4 + i, -8 - Math.min(i, 8), 8 + Math.round(Math.sin(i / 3) * 3 + (pose?.tail || 0)*i/17), 2, 2, 2, "p");
    if (bird)
      for (let i=0;i<11;i++) box(-4,-6-i,9+Math.round((pose?.tail || 0)*i/10),8,1,3,"a");
    if (bat)
      for (const s of [-1, 1])
        for (let i = 0; i < 17; i++) {
          const spread = Math.round((pose?.wings || 0)*i/16);
          const top = 26 + Math.floor(i / 2) + spread;
          const start = 15 + Math.round(3 * Math.sin(i * 0.9)) + spread;
          box(s * (8 + i), -7, start, 1, 3, top - start, i % 7 ? "v" : "a");
          box(s * (8 + i), -7, top, 1, 3, 1, "V");
        }

    // Field tools are held away from the coat so the silhouette still reads
    // from the trail camera. A light shaft joins each tool to the right paw.
    shiftY = pose?.hand.y || 0;
    shiftZ = rise + (pose?.hand.z || 0);
    box(-18, 3, 13, 6, 4, 4, "A");
    box(-21, 4, 13, 5, 2, 2, "b");
    if (fox || frog) {
      const net = !fox;
      box(-21, 4, 10, 2, 2, 13, "i");
      const r = net ? 8 : 6;
      for (let x = -r; x <= r; x++)
        for (let z = -r; z <= r; z++) {
          const radius = Math.hypot(x, z);
          if (radius > r + 0.3) continue;
          const rim = radius > r - 1.3;
          if (net && !rim && (x + z) % 3 && (x - z) % 3) continue;
          box(
            -21 + x,
            4,
            21 + r + z,
            1,
            rim ? 3 : 2,
            1,
            rim ? (net ? "W" : "Y") : net ? "w" : x + z > 0 ? "C" : "r"
          );
        }
    } else if (mouse) {
      box(-22, 4, 11, 4, 4, 11, "W");
      for (let k = 0; k < 6; k++) {
        const r = 8 - Math.floor((k * k) / 6);
        box(-20 - r, 6 - r, 21 + k, r * 2, r * 2, 1, k === 0 ? "B" : "R");
      }
      for (const side of [-1, 1]) {
        box(-25, 6 + side * 6, 23, 2, 2, 2, "W");
        box(-19, 5 + side * 5, 24, 2, 2, 2, "W");
      }
    } else if (bird) {
      box(-24, 5, 15, 10, 5, 3, "Y");
      for (const x of [-25, -19]) {
        box(x, 3, 14, 5, 9, 6, "d");
        box(x + 1, 12, 15, 3, 1, 4, "C");
        box(x + 1, 2, 15, 3, 1, 4, "r");
      }
    } else if (raccoon) {
      for (let k = 0; k < 3; k++) {
        const x = -27 + 5 * k;
        box(x, 6 + (k % 2), 12, 5, 2, 11, k === 1 ? "w" : "W");
        box(x, 5 + (k % 2), 15 + 2 * k, 5, 4, 2, "r");
        box(x + 1, 5 + (k % 2), 19 - 3 * k, 3, 4, 2, "g");
      }
    } else if (bat) {
      box(-23, 4, 10, 7, 2, 6, "B");
      box(-23, 2, 3, 7, 7, 8, "Y");
      box(-22, 1, 4, 5, 9, 6, "W");
      for (const z of [2, 11]) box(-24, 1, z, 9, 9, 2, "B");
    }
    shiftY = 0;
    shiftZ = rise;
    if (hat === "spring_ephemeral_cape") {
      for (let z = 8; z < 28; z++) {
        const width = 21 - Math.floor((z - 8) / 3);
        box(
          -width,
          -14 + Math.floor((z - 8) / 3),
          z,
          width * 2,
          3,
          1,
          z === 9 ? "W" : z < 13 ? "P" : "p"
        );
      }
      for (const s of [-1, 1]) box(12 * s - 4, -8, 23, 8, 15, 5, "p");
      box(-7, 7, 23, 5, 2, 5, "W");
      box(-6, 9, 24, 3, 1, 3, "Y");
    }
    // Leather pack, flap and the player's enamel satchel design.
    box(-8, -13, 13, 16, 7, 14, "B");
    box(-7, -14, 14, 14, 2, 12, "b");
    box(-8, -15, 24, 16, 2, 3, "i");
    box(-5, -15, 14, 10, 2, 10, "w");
    box(-9, -13, 26, 18, 6, 3, "D");
    box(-8, -14, 27, 16, 6, 2, "L");
    for (const x of [-6, 5]) box(x, -15, 24, 2, 7, 6, "B");
    patch.split(" ").forEach((row, j) =>
      [...row].forEach((c, i) => {
        if (c !== ".") box(3 - i, -16, 22 - j, 1, 1, 1, c);
      })
    );

    // Sculpt the cranium, ears, cheeks and muzzle in depth using the same
    // mirrored facial markings as the Me sheet. Keep the ears thin at the tips.
    shiftX = pose?.look || 0;
    const rows = animal.head.trim().split(/\s+/);
    rows.forEach((row, j) => {
      const z = 54 - j;
      for (let i = 0; i < 16; i++) {
        const mark = row[i];
        if (mark === ".") continue;
        const edge = 15 - i;
        const ear = j < 10 && edge >= 6 && !bird && !frog;
        const radius = Math.max(3, 12 - Math.max(0, edge - 9) - Math.max(0, 9 - j, j - 20));
        const back = ear ? 5 : radius;
        const nose = j >= 17 && j <= 22 && edge <= 5 && (fox || mouse || raccoon);
        const front = ear ? 1 : radius + (nose ? Math.min(5, 6 - edge, j - 15, 24 - j) : 0);
        const fur = j >= 22 ? "w" : j >= 20 ? "a" : j < 10 ? "H" : "A";
        for (const x of [i - 16, 15 - i]) {
          const flick = ear && x>0 ? Math.round((pose?.ears || 0)*(10-j)/10) : 0;
          box(x, -back, z, 1, back + front, 1+flick, fur);
          box(x, front - 2, z, 1, 2, 1+flick, mark);
          if (j > 11 && j < 19 && edge >= 13) box(x, -back, z, 1, back, 1, raccoon ? "a" : "A");
        }
      }
    });
    if (bird) {
      box(-2, 11, 35, 4, 4, 3, "y");
      box(-1, 14, 36, 2, 3, 2, "Y");
    }
    if (hat === "explorer_cap" || hat === "rain_hat" || hat === "professor_hat") {
      const cap = hat === "explorer_cap";
      const rain = hat === "rain_hat";
      course(47, 6, 14, 13, 4, cap ? "t" : rain ? "Y" : "d");
      course(53, 2, 11, 10, 4, cap ? "L" : rain ? "W" : "s");
      course(47, 2, 15, 14, 4, cap ? "D" : rain ? "b" : "s");
      if (cap) {
        box(-13, 8, 46, 26, 9, 2, "T");
        box(-2, 13, 49, 4, 1, 4, "Y");
      } else if (rain) course(45, 3, 18, 16, 5, "y");
      else {
        box(-17, -16, 54, 34, 32, 2, "d");
        box(17, 5, 43, 1, 1, 13, "Y");
        box(16, 4, 41, 3, 3, 3, "Y");
      }
    } else if (hat === "fern_crown") {
      course(46, 2, 16, 13, 4, "g");
      for (let i = -14; i <= 14; i += 4)
        for (const side of [-1, 1]) {
          const y = side * (12 - Math.max(0, Math.abs(i) - 10));
          box(i, y, 48, 3, 2, 4, "g");
          box(i + 1, y, 51, 2, 2, 3 + Math.abs(i % 3), "G");
        }
      box(-2, 13, 46, 4, 2, 3, "Y");
    } else if (hat === "moth_hood") {
      course(46, 7, 17, 14, 5, "v");
      course(53, 2, 13, 11, 4, "V");
      box(-15, -14, 32, 30, 10, 14, "v");
      for (const s of [-1, 1]) {
        box(s * 16 - 1, -9, 32, 3, 15, 15, "v");
        box(s * 8, 0, 54, 2, 2, 5, "v");
        box(s * 8 - 1, -1, 58, 4, 4, 3, "V");
        box(-2, 14 * s - (s < 0 ? 1 : 0), 48, 4, 1, 4, "Y");
      }
    }
    return { name: animal.name, voxels, palette, feet:pose?.feet };
  }

  // Orthographic camera for the small figure. Walk the voxel grid from near
  // to far and shade the first exposed face. No triangle sorting or WebGL.
  function project(model, yaw, pitch) {
    const { voxels, palette } = model;
    const angle = (yaw * Math.PI) / 180;
    const tilt = (pitch * Math.PI) / 180;
    const c = Math.cos(angle),
      s = Math.sin(angle),
      up = Math.sin(tilt),
      flat = Math.cos(tilt);
    const dx = -s * flat,
      dy = -c * flat,
      dz = -up;
    const sx = dx < 0 ? -1 : 1,
      sy = dy < 0 ? -1 : 1;
    const tx = 1 / Math.max(Math.abs(dx), 1e-9),
      ty = 1 / Math.max(Math.abs(dy), 1e-9),
      tz = 1 / up;
    const size = 80;
    const pixels = new Uint8Array(size * size);
    const depth = new Float32Array(size * size);
    depth.fill(Infinity);
    for (let row = 1; row < size - 1; row++) {
      const v = 64 - row - 0.5;
      for (let col = 1; col < size - 1; col++) {
        const u = col - 40 + 0.5;
        // Cast from a plane just outside the volume, skipping empty space.
        const x0 = 32 + c * u - s * up * v - 80 * dx;
        const y0 = 32 - s * u - c * up * v - 80 * dy;
        const z0 = flat * v - 80 * dz;
        const start =
          Math.max(
            0,
            (sx === 1 ? -x0 : x0 - 64) * tx,
            (sy === 1 ? -y0 : y0 - 64) * ty,
            (z0 - 64) * tz
          ) + 1e-6;
        const x = x0 + start * dx,
          y = y0 + start * dy,
          z = z0 + start * dz;
        let i = Math.floor(x),
          j = Math.floor(y),
          k = Math.floor(z);
        let ax = (sx > 0 ? i + 1 - x : x - i) * tx;
        let ay = (sy > 0 ? j + 1 - y : y - j) * ty;
        let az = (z - k) * tz;
        let face = 0,
          t = 0;
        while (i >= 0 && j >= 0 && k >= 0 && i < 64 && j < 64 && k < 64) {
          const id = voxels[i + 64 * j + 4096 * k];
          if (id) {
            const at = row * size + col;
            pixels[at] = id * 3 + face;
            depth[at] = start + t;
            break;
          }
          if (ax < ay && ax < az) {
            i += sx;
            t = ax;
            ax += tx;
            face = 0;
          } else if (ay < az) {
            j += sy;
            t = ay;
            ay += ty;
            face = 1;
          } else {
            k--;
            t = az;
            az += tz;
            face = 2;
          }
        }
      }
    }
    const shade = [0.72 + 0.28 * Math.abs(s), 0.72 + 0.28 * Math.abs(c), 1.12];
    function color(code) {
      if (code === 1) return "201923";
      const rgb = palette[Math.floor(code / 3)];
      const factor = shade[code % 3];
      return [16, 8, 0]
        .map((shift) =>
          Math.min(255, Math.round(((rgb >> shift) & 255) * factor))
            .toString(16)
            .padStart(2, "0")
        )
        .join("");
    }
    // Ink the silhouette and sharp depth breaks. Batch the horizontal runs
    // by color to keep the SVG element count independent of the voxel count.
    const paths = new Map();
    for (let row = 0; row < size; row++) {
      let last = 0,
        begin = 0;
      for (let col = 0; col <= size; col++) {
        const at = row * size + col;
        let code = col < size ? pixels[at] : 0;
        if (
          col < size &&
          depth[at] >
            Math.min(
              depth[at - 1] ?? Infinity,
              depth[at + 1] ?? Infinity,
              depth[at - size] ?? Infinity,
              depth[at + size] ?? Infinity
            ) +
              6
        )
          code = 1;
        if (code === last) continue;
        if (last)
          paths.set(last, (paths.get(last) || "") + "M" + begin + " " + row + "h" + (col - begin));
        last = code;
        begin = col;
      }
    }
    let out = "";
    for (const [code, d] of paths) out += '<path stroke="#' + color(code) + '" d="' + d + '"/>';
    return out;
  }

  // Keep only the current outfit and recent angles. Moving the camera and
  // receiving map data can otherwise rebuild the same pose many times.
  const poses = new Map();
  const models = new Map();
  let activeKey;
  // Keep walking zoom at native size. Scale the cached pose about its feet,
  // with a readable minimum in overview and less growth above walking zoom.
  function zoomScale(zoom, depthRatio = 1) {
    const size = zoom < 0.5 ? 0.45 + (zoom - 0.32) * (0.15 / 0.18)
      : zoom < 1 ? 0.6 + (zoom - 0.5) * 0.8
      : 1 + (zoom - 1) * 0.4;
    return Math.min(1.4, Math.max(0.45, size * Math.sqrt(depthRatio)));
  }

  function sprite(player, yaw, pitch, step, frame) {
    const key = JSON.stringify([
      player.archetype,
      player.color,
      player.icon,
      player.equipment?.hat
    ]);
    if (key !== activeKey) {
      models.clear();
      activeKey = key;
      poses.clear();
    }
    const id = frame ? "g"+frame : step;
    if (!models.has(id)) models.set(id, build(player, step, frame));
    const model = models.get(id);
    const pose = yaw + ":" + pitch + ":" + id;
    if (!poses.has(pose)) {
      if (poses.size >= 48) poses.delete(poses.keys().next().value);
      poses.set(pose, project(model, yaw, pitch));
    }
    return {model, paths:poses.get(pose)};
  }

  function render(player, view, ground, large, shade) {
    if (!portrait?.characterArt) return "";
    // Zero is a real north reading. With no compass start turned slightly
    // toward the explorer's left, then let the camera orbit normally.
    const facing = Number.isFinite(player.heading) ? player.heading : 150;
    const delta = facing - view.headingDeg - 180;
    const yaw = (((Math.round(delta / 5) * 5) % 360) + 360) % 360;
    const pitch = Math.max(5, Math.min(40, Math.round((view.pitchDeg * 0.45) / 5) * 5));
    const step = view.walk?.step || 0;
    const frame = view.walk?.gait;
    const {model,paths} = sprite(player,yaw,pitch,step,frame);
    const scale = ((large ? 42 : 23) / 55) * zoomScale(view.zoom);
    const x = ground.x.toFixed(2),
      y = ground.y.toFixed(2);
    const stride = view.walk ? ` data-step="${step}"` : "";
    return `<g aria-label="Avatar in viewport" data-character="${model.name}" data-yaw="${yaw}"${stride}
        transform="translate(${x} ${y}) scale(${scale.toFixed(3)})" pointer-events="none">
      <title>${model.name} explorer</title>
      ${shade ? shade.explorer(yaw,pitch,step,model.feet) : '<ellipse rx="17" ry="5" fill="#100d19" opacity="0.48"/>'}
      <g${frame == null ? "" : ` data-gait="${frame}" data-pitch="${pitch}"`} transform="translate(-40 -64)" fill="none" stroke-width="1.12" shape-rendering="crispEdges">${paths}</g>
    </g>`;
  }

  function gesture(host, player, frame) {
    const body = host?.querySelector('[data-character][data-step="0"] > [data-gait]');
    if (!body || !player || Number(body.dataset.gait)>0) return false;
    const yaw = Number(body.parentElement.dataset.yaw);
    body.innerHTML = sprite(player,yaw,Number(body.dataset.pitch),0,frame).paths;
    body.dataset.gait = frame;
    return true;
  }

  // Nearby explorers use small standing sprites, without evicting the walking
  // player's current model or its cached poses.
  function standingSprite(player, yaw) {
    if (!portrait?.characterArt) return "";
    return project(build(player), yaw, 20);
  }
  const api = { build, render, gesture, standingSprite, zoomScale };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereCharacter = api;
})();
