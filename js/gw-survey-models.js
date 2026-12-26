// Small world-space station models. Positions and dimensions are in model units.
// Use the same faces for the library swatches and the terrain overlay.
(function () {
  const wood = "#a46f44",
    trim = "#e2bf7b",
    dark = "#453a2d",
    green = "#46664d",
    glass = "#90dbe1";
  const post = [0, 0, 0, 2, 2, 10, wood];
  const models = {
    other: ["Marker post", "📍", [post, [0, 0, 9, 3, 3, 2], [1, 0, 6, 7, 2.5, 2, trim]]],
    light_trap: [
      "Light trap",
      "💡",
      [
        post,
        [0, 0, 6, 7, 7, 1, dark],
        [0, 0, 7, 5, 5, 1],
        [0, 0, 8, 3, 3, 4, "#fff3a0"],
        [0, 0, 12, 6, 6, 1, green],
        [0, 0, 13, 3, 3, 1, green]
      ]
    ],
    feeder: [
      "Feeder",
      "🐦",
      [
        post,
        [0, 0, 6, 8, 6, 1, wood],
        [0, 0, 7, 4, 4, 4, trim],
        [0, -2, 7, 2, 1, 2, dark],
        [0, 0, 11, 8, 6, 1.4, "#ac4a33"],
        [0, 0, 12.4, 5, 6, 1.3, "#cc6842"],
        [0, 0, 13.7, 2, 6, 1]
      ]
    ],
    watchpoint: [
      "Watchpoint",
      "🐦",
      [
        ...[-3, 3].flatMap((x) => [-2, 2].map((y) => [x, y, 0, 1, 1, 13, wood])),
        [0, 0, 5, 9, 7, 1, wood],
        [0, 0, 6, 8, 6, 2, trim],
        [0, 0, 13, 10, 8, 1, green],
        [0, 0, 14, 7, 5, 1]
      ]
    ],
    stream_access: [
      "Stream access",
      "🥾",
      [
        [0, -2, 0, 11, 5, 0.5, glass],
        ...[-3, -1, 1, 3].map((y, i) => [0, y, 0.5, 7, 1.9, 1.2 + i, trim]),
        [3, 2, 4, 1, 1, 5, wood],
        [-3, 2, 4, 1, 1, 5, wood],
        [0, 2, 9, 8, 1, 1]
      ]
    ],
    camera_trap: [
      "Camera trap",
      "📷",
      [
        post,
        [0, 0, 7, 6, 4, 6, green],
        [0, -2, 8, 4, 1, 4, dark],
        [0, -3, 9, 2, 1, 2, glass],
        [1.5, -2, 12, 1, 1, 1, "#ff925e"],
        [0, 0, 13, 7, 5, 1]
      ]
    ]
  };
  function model(type, accent, project) {
    const parts = (Object.hasOwn(models, type) ? models[type] : models.other)[2];
    const faces = [];
    for (const [x, y, z, w, d, h, color = accent] of parts) {
      const corners = [];
      for (let i = 0; i < 8; i++)
        corners.push(
          project(x + (i & 1 ? w : -w) / 2, y + (i & 2 ? d : -d) / 2, z + (i & 4 ? h : 0))
        );
      for (const [indices, shade] of [
        [[4, 5, 7, 6], 0],
        [[0, 1, 5, 4], 0.13],
        [[1, 3, 7, 5], 0.3],
        [[3, 2, 6, 7], 0.13],
        [[2, 0, 4, 6], 0.3]
      ]) {
        const points = indices.map((i) => corners[i]);
        const [a, b, c] = points;
        if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) >= 0) continue;
        const p = points.map((v) => v.x.toFixed(1) + "," + v.y.toFixed(1)).join(" ");
        faces.push({
          depth: points.reduce((sum, v) => sum + v.depth, 0),
          svg:
            `<polygon points="${p}" fill="${color}" stroke="#271e19" stroke-width=".4" stroke-linejoin="round"/>` +
            (shade ? `<polygon points="${p}" fill="#221911" opacity="${shade}"/>` : "")
        });
      }
    }
    return faces
      .sort((a, b) => b.depth - a.depth)
      .map((f) => f.svg)
      .join("");
  }
  function station(row, base, project, z) {
    const { ix, iy } = row.point;
    const scale = Math.min(0.36, Math.max(0.035, 2.5 / base.scale));
    const body = model(row.type, row.stroke, (x, y, h) =>
      project(ix + x * scale, iy + y * scale, z + h * scale * 2.45)
    );
    return `<circle cx="${base.x}" cy="${base.y}" r="11" fill="transparent"/>
      <ellipse cx="${base.x}" cy="${base.y}" rx="7" ry="3" fill="#23160988" stroke="${row.stroke}"/>${body}`;
  }
  const library = Object.entries(models).map(([type, [name, icon]]) => ({
    type,
    name,
    icon,
    thumbnail:
      '<svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">' +
      model(type, "#efbe59", (x, y, z) => ({
        x: 18 + 1.75 * x - 0.98 * y,
        y: 29 - 0.5 * x - 0.95 * y - 1.55 * z,
        depth: x + 1.7 * y - z
      })) +
      "</svg>"
  }));
  window.GridWildSurveyModels = { library, station };
})();
