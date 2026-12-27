// Optional full-screen Atlas illustration. All geometry stays on the existing
// walls, roofs and mapped walkways. Nothing here is a place or a new target.
(() => {
  "use strict";
  const materials = {
    walls: [[218,202,172],[190,141,116],[178,183,169],[206,177,141],
      [188,177,161],[208,161,135],[221,211,187],[172,176,179]],
    roofs: [[109,119,125],[124,111,101],[112,126,121],[159,110,89],
      [125,126,126],[113,105,99],[146,133,116],[102,118,129]]
  };
  const xy = p => p.x.toFixed(1)+" "+p.y.toFixed(1);
  const span = (a,b) => Math.hypot(b.ix-a.ix,b.iy-a.iy);
  const mutedPaint = [[55,105,100],[127,68,56],[62,81,103],[105,91,62]];

  function frame(art, view, focus, moving) {
    if (view.zoom <= .55 || view.reduceDecoration) return null;
    const {stone,outline,glass} = art.facade;
    const detail = !moving && view.zoom >= .8;
    let bays = 16, roofs = moving ? 10 : 24, joints = 64, trials = 144;

    // Ground-floor bays use an existing window slot. No interpretation of
    // real entrances or building use is needed. Keep a stable column on orbit.
    function bay(building, cols, rows, width, height, visibility, uv, rect) {
      if (!bays || cols < 2 || width < 19 || width/cols < 5 ||
          height/rows < 6 || visibility < .22 || building.raisedPart) return null;
      bays--;
      const {seed} = building;
      const col = Math.floor((cols-1)/2) + (cols%2 ? 0 : (seed & 1));
      const step = .84/cols;
      const x = .08 + (col+.5)*step;
      const half = Math.min(.33*step, .12);
      const l = x-half, r = x+half;
      const top = 1-.74/rows;
      const accent = art.color(mutedPaint[(seed>>>3)%mutedPaint.length]);
      const pane = rect(l+.18*half,r-.18*half,top+.1/rows,top+.38/rows);
      const arch = (seed%3 === 0 && width/cols>8);
      const frame = arch
        ? "M"+uv(l,.97)+"L"+uv(l,top+.15/rows)+"Q"+uv(x,top-.12/rows)+" "+uv(r,top+.15/rows)+"L"+uv(r,.97)+"Z"
        : rect(l,r,top,.97);
      const cap = arch ? "" : rect(l-half*.28,r+half*.28,top-.07/rows,top+.03/rows);
      const trim = detail ? `<path d="${cap}M${uv(x,top+.09/rows)}L${uv(x,.96)}" fill="${stone}" stroke="${stone}" stroke-width=".4" opacity=".76"/>` : "";
      return { col, svg:`<g data-bay="" opacity="${(.89*visibility).toFixed(2)}" pointer-events="none">
        <path d="${frame}" fill="${accent}" stroke="${stone}" stroke-width=".7"/>
        <path d="${pane}" fill="${art.daylight<.45 && seed%3!==1 ? art.facade.glow : glass}"/>${trim}</g>` };
    }

    // For long four-sided hips, run the existing peak along the long axis.
    // The caller has already ruled out flat roofs and non-convex outlines.
    function ridge(building, project, z) {
      const {ring,roofShape} = building;
      if (roofShape && !["hipped","gabled"].includes(roofShape)) return null;
      const a = span(ring[0],ring[1])+span(ring[2],ring[3]);
      const b = span(ring[1],ring[2])+span(ring[3],ring[0]);
      const stretch = Math.min(.74, 1-Math.min(a,b)/Math.max(a,b));
      if (stretch < .18) return null;
      const end = i => {
        const p = ring[i], q = ring[(i+1)%4], c = building.center;
        return project(c.ix+((p.ix+q.ix)/2-c.ix)*stretch,c.iy+((p.iy+q.iy)/2-c.iy)*stretch,z);
      };
      const i = a>b ? 1 : 0;
      const p = end(i), q = end(i+2);
      // Each roof corner meets the ridge end on the same short side.
      return i ? [q,p,p,q] : [p,p,q,q];
    }

    // Trace actual edges, including on recessed roofs. Never shrink a concave
    // ring toward its centroid, which could bridge a courtyard.
    function eaves({ring,winding}, roof, ridge, width, height) {
      if (!roofs || width<16 || height<9) return "";
      roofs--;
      let lit = "", dark = "";
      for (let i=0; i<roof.length; i++) {
        const j=(i+1)%roof.length;
        const p=roof[i], q=roof[j];
        if (Math.abs(p.x-q.x)+Math.abs(p.y-q.y)<2) continue;
        // The edge facing the sun or moon stays bright throughout an orbit.
        const dx=ring[j].ix-ring[i].ix, dy=ring[j].iy-ring[i].iy;
        if (winding*(dy*art.lx-dx*art.ly)>0) lit+="M"+xy(p)+"L"+xy(q);
        else if (detail) dark+="M"+xy(p)+"L"+xy(q);
      }
      if (ridge) lit+="M"+xy(ridge[0])+"L"+xy(ridge[2]);
      const stroke = (d,c,alpha) => d ? `<path data-eaves="" d="${d}" fill="none" stroke="${c}" stroke-width=".94" opacity="${alpha}" pointer-events="none"/>` : "";
      return stroke(lit,stone,.62) + stroke(dark,outline,.56);
    }

    // Project shallow joints onto the existing sidewalk strip. Spacing uses
    // world metres along the line so a reclip cannot slide the pattern.
    function paving(parts, project, radius, meters, lift) {
      if (!detail || !joints || !trials) return "";
      const step=2.1/meters, reach=10;
      let d="";
      for (const {a,b} of parts) {
        const length=span(a,b);
        if (length < step*.7) continue;
        const dx=(b.ix-a.ix)/length, dy=(b.iy-a.iy)/length;
        const x=focus.ix-a.ix, y=focus.iy-a.iy;
        if (Math.abs(x*dy-y*dx)>reach) continue;
        const along=x*dx+y*dy;
        const start=Math.max(step*.28,along-reach), stop=Math.min(length-step*.28,along+reach);
        const origin=a.ix*dx+a.iy*dy;
        for (let t=Math.ceil((origin+start)/step)*step-origin;t<stop;t+=step) {
          if (!trials || !joints) return d;
          trials--;
          const ix=a.ix+t*dx, iy=a.iy+t*dy;
          const rx=-dy*radius*.79, ry=dx*radius*.79;
          const p=project({ix:ix-rx,iy:iy-ry},lift);
          if (p.x< -10 || p.x>view.w+10 || p.y< -10 || p.y>view.h+10 || p.scale*step<7) continue;
          const q=project({ix:ix+rx,iy:iy+ry},lift);
          if (Math.hypot(q.x-p.x,q.y-p.y)<2.6) continue;
          d+="M"+xy(p)+"L"+xy(q);
          joints--;
        }
      }
      return d;
    }
    return {bay,ridge,eaves,paving};
  }
  const api = {materials,frame};
  if (typeof module !== "undefined" && module.exports) module.exports=api;
  else window.GridWildHereStreetscape=api;
})();
