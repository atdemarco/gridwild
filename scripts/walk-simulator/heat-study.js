// Loaded by the local comparison iframe only. One uniform chooses the finish.
// Every material starts from the same premultiplied, lit lens paint.
(() => {
  if (!["localhost","127.0.0.1"].includes(location.hostname)) return;
  const names = ["current","illuminated","glass","bloom","tactical","wash"];
  const params = new URLSearchParams(location.search);
  const shader = `
    uniform int material;
    float grain(vec2 p) {
      vec3 q = fract(p.xyx * vec3(.1031,.1030,.0973));
      q += dot(q,q.yzx+33.33);
      return fract((q.x+q.y)*q.z);
    }
    vec4 sampleHeat(vec2 px, float intensity) {
      vec2 q = abs(uv-.5);
      float edge = min(px.x,px.y) / pixels;
      vec2 size = 1./max(fwidth(uv),vec2(.00001))/pixels;
      float detail = smoothstep(3.,13.,min(size.x,size.y));
      float a = fill.a;
      vec3 base = fill.rgb / max(a,.001);
      vec3 tint = clamp(mix(vec3(dot(base,vec3(.2126,.7152,.0722))),base,1.48),0.,1.);
      vec3 c = tint;
      float strength = clamp(intensity,0.,1.);
      float d = length(q);
      vec3 pearl = mix(tint,vec3(1.,1.,.94),.78);
      if (material == 1) {
        // A small rounded lip catches the light around a bright enamel tile.
        vec2 corner = q - .39;
        float rim = (.11-length(max(corner,0.))-min(max(corner.x,corner.y),0.))*min(size.x,size.y);
        a *= smoothstep(-.25,.6,rim);
        float light = .12 + .12*strength + .20*exp(-.48*max(rim,0.));
        c = mix(tint,pearl,light);
        c = mix(c,pearl,.74*(1.-smoothstep(.25,1.15,rim)));
        c += .09*(1.-smoothstep(.05,.5,d));
      } else if (material == 2) {
        // Dark lead seams and four bevels with opposite sunlit and shaded sides.
        float light = q.x>q.y ? sign(.5-uv.x) : sign(uv.y-.5);
        float pane = smoothstep(.27,.43,max(q.x,q.y));
        float glint = 1.-smoothstep(.01,.055,abs(uv.x-.58*uv.y-.06));
        c = tint*(.88+.19*(uv.y-uv.x));
        c = mix(c,light>0. ? pearl : tint*.32,pane*.58);
        c += .11*glint;
        c = mix(vec3(.095,.081,.12),c,smoothstep(.28,1.18,edge));
      } else if (material == 3) {
        // A luminous core and a pool of pigment, with a dark keyline at the edge.
        float glow = exp(-9.*d*d);
        float core = exp(-90.*d*d);
        c = mix(tint*.42,tint*1.12,glow);
        c += tint*.30*glow + pearl*(.18+.54*strength)*core;
        c += .24*tint*exp(-.68*edge);
        c *= .64+.36*smoothstep(.0,1.,edge);
      } else if (material == 4) {
        // Muted interior leaves the terrain legible. Pair a fine inset line
        // with high-contrast brackets at each corner.
        float arm = 1.-smoothstep(.19,.24,.5-min(q.x,q.y));
        float line = 1.-smoothstep(.15,.92,abs(edge-1.3));
        c = mix(tint*.62,pearl,line*(.38+.61*arm));
        a *= .44+.52*line+.04*strength;
      } else {
        // Pigment collects just inside the edge of each wash. Local UVs keep
        // the paper texture attached to the terrain as the camera moves.
        float tooth = grain(floor(uv*28.))-.5;
        float wobble = sin(19.*uv.x+3.*sin(7.*uv.y))*sin(16.*uv.y)*.026;
        float brush = pow(pow(q.x,3.)+pow(q.y,3.),1./3.) + wobble + .034*tooth;
        float pooling = smoothstep(.19,.36,brush);
        c = mix(tint,pearl,.23-.16*pooling) + .105*tooth;
        a *= (1.-smoothstep(.27,.52,brush))*(.85+.15*strength);
      }
      // Let distant tiles converge to the original lens paint.
      return mix(fill,vec4(clamp(c,0.,1.)*a,a),detail);
    }`;
  window.GridWildHeatStudy = {
    shader,
    index: Math.max(0,names.indexOf(params.get("heatStudy"))),
    choose(material) {
      const next = names.indexOf(material);
      if (next < 0 || next === this.index) return;
      this.index = next;
      window.GridWildHerePanel?.refresh();
    }
  };
})();
