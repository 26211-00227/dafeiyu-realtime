import * as T from 'three';
import faceMap from './face.png';
import {
  economical,
  V,
  node,
  rigid,
  profile,
  grid,
  surface,
  oval,
  cord,
  strand,
  clamp,
  gauss,
  sin,
  cos,
  pi,
  tau,
  mix,
  smooth,
} from './form.js';

// Horizontal slices from chin to crown. Deliberately flatter across the cheeks
// than the spherical back of the skull. The mouth seam joins two movable grids.
const sections = [
  [0, 0.05, 6.2, 6.05],
  [0.42, 1.67, 6.97, 4.6],
  [1.2, 3.18, 7.2, 1.9],
  [2.3, 4.94, 7.12, -0.8],
  [3.8, 6.18, 7.47, -3.7],
  [5.7, 7.32, 7.6, -6.5],
  [7.8, 8.11, 7.79, -8.36],
  [9.1, 8.47, 7.87, -9.38],
  [11.25, 8.59, 7.81, -10.02],
  [13.5, 8.9, 8.02, -10.28],
  [16.2, 8.99, 7.98, -10.07],
  [18.7, 8.38, 7.46, -9.48],
  [21, 6.67, 5.91, -7.28],
  [22.8, 3.53, 3.38, -4.62],
  [23.42, 0.04, -0.58, -0.64],
];
const imageY = [
  [0, 1191],
  [0.5, 1170],
  [2, 1081],
  [4.55, 956],
  [6.65, 843],
  [8.4, 756],
  [11.04, 580],
  [13.3, 452],
  [16, 280],
  [20.8, 28],
  [23.42, 2],
];
function sculpt(theta, y) {
  const [rx, front, back] = profile(sections, y);
  const x = sin(theta) * rx,
    c = cos(theta);
  const shape = c < 0 ? c : 1 - Math.pow(1 - c, 1.45);
  let z = mix(back, front, 0.5 * (1 + shape));
  if (c > 0) {
    let X = Math.abs(x);
    // Bridge, tip, nostril wings and the valley above the upper lip.
    z += 0.8 * gauss(X, 0.82) * gauss(y - 8.6, 2.38) + 1.32 * gauss(X, 0.86) * gauss(y - 7.24, 0.75);
    z += 0.49 * gauss(X - 1, 0.44) * gauss(y - 6.86, 0.47) - 0.16 * gauss(X, 0.28) * gauss(y - 5.57, 0.53);
    z += 0.39 * gauss(X, 1.89) * gauss(y - 4.85, 0.29) + 0.42 * gauss(X, 1.51) * gauss(y - 4.1, 0.32);
    z += 0.26 * gauss(X, 2.74) * gauss(y - 4.51, 1.33);
    z += 0.21 * gauss(X - 4.29, 2.45) * gauss(y - 8.73, 1.7);
    z -= 0.38 * gauss(X - 4.09, 2.32) * gauss(y - 11.15, 1.33);
    z += 0.16 * gauss(X - 4.02, 2.89) * gauss(y - 12.64, 1);
  }
  return [x, y, z];
}
const vertex = `
uniform float mouth,smile,purse;
varying vec3 N,wp;
varying vec2 xy;
uniform float halfSign;
void main(){
 vec3 p=position;
 float x=abs(p.x);
 float lip=1.-smoothstep(.0,2.48,x);
 float zone=1.-smoothstep(.08,2.,abs(p.y-4.56));
 if(p.z>3.) {
    float corners=(1.-smoothstep(.12,1.9,abs(x-2.16)))*zone;
    p.y+=.42*smile*corners;
    p.y+=halfSign*mouth*lip*zone;
    p.y-=.38*mouth*(1.-smoothstep(3.96,5.08,p.y));
    p.z+=purse*.79*lip*zone;
    p.x*=1.-.37*purse*zone*(1.-smoothstep(2.,4.,x));
 }
 N=normalize(normalMatrix*normal);
 wp=p; xy=uv;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`;
const fragment = `
uniform sampler2D face;
uniform float blink,wink,smile,mouth,blush;
uniform vec2 look;
varying vec3 N,wp;
varying vec2 xy;
vec3 tex(vec2 point){return texture2D(face,vec2(point.x,1254.-point.y)/1254.).rgb;}
float ss(float l,float r,float s){return smoothstep(l,r,s);}
vec3 eyelids(vec2 pt,float side){
 float close=1.-(side>0.?blink:min(wink,blink));
 vec2 iris=vec2(side<0.?415.:839.,574.);
 vec2 q=pt-iris;
 float d=length(q/vec2(66.,55.));
 float window=(1.-ss(.61,1.,length(q/vec2(181.,113.))));
 float irisMask=(1.-ss(.66,1.13,d))*(1.-ss(24.,48.,abs(q.y)));
 vec2 uv=pt-look*vec2(15.,9.)*irisMask;
 uv-=q*vec2(.071,.143)*window;
 float brow=1.-ss(.42,1.,length((q-vec2(0.,-125.))/vec2(190.,52.)));
 uv.y+=brow*smile*9.;
 vec3 original=tex(uv);
 float violet=irisMask*(1.-ss(1.,1.35,d));
 original=mix(original,vec3(.55,.31,.81),.13*violet);
 float g=length(uv-iris-vec2(-15.,-14.));
 original+=vec3(.41,.37,.41)*(1.-ss(2.,7.2,g));
 if(close<.015||window<=0.)return original;
 float lateral=q.x*side;
 float arc=20.-.00235*lateral*lateral-.095*lateral;
 float line=q.y-arc;
 vec3 skin=mix(vec3(.853,.676,.74),vec3(.955,.82,.837),ss(-83.,44.,line));
 float lash=(1.-ss(2.,8.,abs(line)))*(1.-ss(90.,154.,abs(lateral)));
 lash=max(lash, (1.-ss(1.,4.,abs(line-6.-.29*(lateral-112.))))*ss(85.,125.,lateral)*(1.-ss(119.,148.,lateral)));
 skin=mix(skin,vec3(.217,.09,.176),lash);
 float fold=smoothstep(-.4,.85,close);
 float crease=line+33.+3.*sin(q.x*.03);
 skin*=1.-.065*(1.-ss(1.,6.,abs(crease)))*(1.-ss(60.,122.,abs(q.x)));
 vec2 sq=uv; sq.y=iris.y+arc+line/max(.02,1.-close);
 vec3 folded=tex(sq);
 float show=(1.-ss(40.,82.,abs(line)/max(.015,1.-close)))*(1.-ss(.79,.996,close));
 return mix(original,mix(skin,folded,show),window*ss(.0,.6,close));
}
void main(){
 vec3 n=normalize(N);
 vec3 base=vec3(1.,.898,.881);
 float bounds=mix(90.,362.,ss(-1.65,8.3,wp.y));
 float edge=ss(1.3,4.6,wp.z)*(1.-ss(bounds-45.,bounds+34.,abs(xy.x-627.)))*ss(180.,315.,xy.y)*(1.-ss(1141.,1192.,xy.y));
 vec3 portrait=eyelids(xy,sign(xy.x-627.));
 vec3 col=mix(base,portrait,edge);
 float cheek=length((vec2(abs(xy.x-627.),xy.y)-vec2(267.,736.))/vec2(164.,87.));
 col=mix(col,vec3(1.,.57,.63),.205*blush*edge*(1.-ss(.1,1.1,cheek)));
 float l=dot(n,normalize(vec3(-.4,.74,.79)));
 float ao=(1.-ss(1.,6.,wp.y))*(1.-ss(-.8,4.,wp.z));
 float fade=ss(11.4,15.8,wp.y)*ss(-1.,5.,wp.z);
 col*=1.-(.052+.032*fade)*(1.-ss(-.52,.53,l))-.18*ao-.042*fade;
 col+=vec3(.012,.004,.009)*ss(.36,.86,l);
 gl_FragColor=vec4(col,1.);
}`;
export function headShape(parent, mat) {
  const faceTex = new T.TextureLoader().load(faceMap);
  faceTex.anisotropy = 4;
  const uniforms = { face: { value: faceTex }, look: { value: new T.Vector2() } };
  for (const key of ['blink', 'wink', 'mouth', 'smile', 'purse', 'blush'])
    uniforms[key] = { value: key === 'blink' || key === 'wink' ? 1 : 0 };
  // A wrapped parametric skull, with more vertices placed around the lips/nose.
  function section(u, v, top) {
    const a = (u - 0.5) * tau;
    const seam = 4.55 + gauss(a, 0.54) * clamp(Math.pow(a * 3.15, 2), 0, 1.4) * 0.29;
    const y = top ? mix(seam, 23.42, v) : mix(0, seam, v);
    const p = sculpt(a, y);
    let X = 627 + p[0] * 50.4;
    let Y = profile(imageY, y)[0];
    return [...p, X, Y];
  }
  for (const top of [false, true]) {
    const shader = new T.ShaderMaterial({
      uniforms: { ...uniforms, halfSign: { value: top ? 0.29 : -0.76 } },
      vertexShader: vertex,
      fragmentShader: fragment,
    });
    surface(
      parent,
      shader,
      grid(
        economical ? 96 : 152,
        top ? (economical ? 52 : 85) : economical ? 19 : 25,
        (u, v) => section(u, v, top),
        false,
        true,
        true,
      ),
    );
  }
  // Dark cavity and lower lip interior remain inside the opening in profile.
  const cavity = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { mouth: uniforms.mouth, smile: uniforms.smile, purse: uniforms.purse },
    vertexShader: `
  varying vec2 q;uniform float mouth,smile,purse;
  void main(){
    q=uv;vec3 p=position;
    float x=abs(p.x);
    float lip=1.-smoothstep(.0,2.48,x);
    float zone=1.-smoothstep(.08,2.,abs(p.y-4.56));
    p.y+=.42*smile*(1.-smoothstep(.12,1.9,abs(x-2.16)))*zone;
    p.y+=mix(-.76,.29,q.y)*mouth*lip*zone;
    p.y-=.38*mouth*(1.-smoothstep(3.96,5.08,p.y));
    p.z+=purse*.79*lip*zone-.055-.14*mouth*lip*sin(q.y*3.14159);
    p.x*=1.-.37*purse*zone*(1.-smoothstep(2.,4.,x));
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  }`,
    fragmentShader: `varying vec2 q;uniform float mouth;void main(){
 vec3 c=mix(vec3(.83,.33,.444),vec3(.31,.072,.14),smoothstep(.34,.57,q.y));
 c=mix(c,vec3(1.,.894,.899),smoothstep(.65,.72,q.y)*smoothstep(.42,.72,mouth));
 gl_FragColor=vec4(c,1.);}`,
  });
  const lips = surface(
    parent,
    cavity,
    grid(28, 10, (u, v) => {
      return section(0.5 + (u - 0.5) * 0.178, v > 0.5 ? 0 : 1, v > 0.5).slice(0, 3);
    }),
  );
  lips.userData.dynamic = true;
  // Long, folded auricles each have an inner rim and two studs.
  for (const s of [-1, 1]) {
    const base = rigid(parent, '尖耳', s * 8.03, 9.54, 0.46);
    const coords = [
      [-0.48, -1, 0.04],
      [-0.52, 1.3, 0.15],
      [0.3, 1.79, 0.26],
      [2.4, 1.79, 0.22],
      [6.03, 2.58, -1.8],
      [3.37, 0.42, 0.34],
      [1.17, -1.65, 0.4],
      [0.2, -2, 0.28],
    ];
    const rim = coords.map(([x, y, z]) => [s * x, y, z]);
    const mid = [s * 1.39, 0.42, -0.35];
    for (const side of [-1, 1]) {
      surface(
        base,
        side === -1 ? mat.skin : mat.flush,
        grid(8, 6, (u, v, i) => {
          const p = rim[i % 8];
          return [
            mix(mid[0], p[0], v),
            mix(mid[1], p[1], v),
            mix(mid[2], p[2], v) - 0.45 * (1 - v) * (-side + 1),
          ];
        }),
      );
    }
    cord(base, mat.skin, rim, 0.19, 32, 7, true);
    cord(
      base,
      mat.skin,
      [
        [s * 0.24, -1.4, 0.51],
        [s * 1.2, 0.54, 0.1],
        [s * 3.05, 1.27, 0.18],
      ],
      0.12,
      16,
    );
    oval(base, mat.pearl, [s * 0.46, -1.61, 0.57], [0.39, 0.4, 0.33]);
  }
  return uniforms;
}
