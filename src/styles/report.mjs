// Render only computed numbers, measured swatches and generated shape paths.
// No external URLs, scripts, input filenames or embedded reference frames.
function mark({props:p,box:{x,y,w,h}}) {
  if (p.kind === "rect") return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${p.fill}"/>`;
  if (p.kind === "ellipse") return `<ellipse cx="${x+w/2}" cy="${y+h/2}" rx="${w/2}" ry="${h/2}" fill="${p.fill}"/>`;
  return `<path d="${p.d}" fill="${p.fill}" stroke="${p.fill}" stroke-width="${p.stroke.width}"/>`;
}

export function studyCard({profile,frames}, scene) {
  const {palette,source,drawing:d,motion:m} = profile;
  const pct = x => x == null ? "—" : Math.round(x*100)+"%";
  const label = (x,y,t,size=16,color="#c3cfe3") =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${color}">${t}</text>`;
  const width = 896/palette.length;
  const max = Math.max(.00001,...frames.map(f => f.travel || 0));
  const {width:w,height:h} = scene.meta;
  const graph = frames.map((f,i) => {
    const x = 32+i*896/frames.length;
    if (f.cut) return `<path d="M${x} 524v-90" stroke="#ff8064" stroke-width="3"/>`;
    if (!f.tracks) return "";
    return `<path d="M${x} 524v-${Math.max(1,86*f.travel/max)}" stroke="#58dfcb" stroke-width="${896/frames.length}"/>`;
  }).join("");
  const facts = [
    [d.regions+" interior regions",source.samples+" sampled frames"],
    ["Median aspect",d.median.aspect?.toFixed(2) ?? "—"],
    ["Circularity",pct(d.median.circularity)],
    ["Flat pixels",pct(d.flatFraction)],
    ["Luma spread",pct(d.contrast)],
    ["Thin mark width",d.lineHeightFraction ? (100*d.lineHeightFraction).toFixed(2)+"% of height" : "—"],
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="590" font-family="system-ui,sans-serif" viewBox="0 0 960 590">
  <rect width="960" height="590" rx="18" fill="#111930"/>
  ${label(32,44,"Headless Motion   /   Style Lab",24,"#ffffff")}
  ${label(650,44,source.frames+" frames    ·    "+source.width+" × "+source.height)}
  ${palette.map((p,i) => `<rect x="${32+i*width}" y="70" width="${width+.2}" height="46" fill="${p.hex}"/>`+label(32+i*width,138,p.hex,13)).join("")}
  <svg x="32" y="158" width="392" height="220" viewBox="0 0 ${w} ${h}">
    <rect width="100%" height="100%" fill="${palette[0].hex}"/>
    ${scene.nodes.slice(1).map(mark).join("")}
  </svg>
  ${facts.map(([name,val],i)=>label(462,188+i*34,name)+label(717,188+i*34,val,16,"#ffffff")).join("")}
  ${label(32,408,scene.nodes.length+" shapes   /   first frame reconstruction",15)}
  ${m ? graph+label(32,559,"Travel per frame   ·   "+m.shots.length+(m.shots.length === 1 ? " shot" : " shots")+"   ·   "+pct(m.holdFraction)+" tracked holds   ·   coral marks indicate cuts")
    : label(32,500,"Single frame. Timing and movement are unobserved.",19)}
  </svg>\n`;
}
