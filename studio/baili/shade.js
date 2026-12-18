import * as T from 'three';
import { economical } from './form.js';
export const baseVertex = `
 varying vec3 N,P,L;
 varying vec2 st;
 uniform float clock;
 uniform vec3 stride,knee;
 void main(){
  vec3 src=position;
  st=uv;
  #ifdef HAIR
   float fall=smoothstep(.08,1.,uv.y)*(1.-smoothstep(-33.,7.,position.y));
   src.x+=fall*(.76*sin(clock*1.36+position.z*.24-uv.y*2.)+.38*cos(clock*2.1+position.x*.15));
   src.z+=fall*.75*sin(clock*1.78-uv.y*2.+position.x*.17);
  #endif
  #ifdef SKIRT
   float f=1.-uv.y;
   src.x+=f*f*(.78*sin(clock*1.6+uv.x*9.)-stride.y*5.84);
   float hem=smoothstep(0.,11.,position.z)*(1.-smoothstep(57.,93.,position.y));
   src.z+=max(0.,stride.x*(-sign(position.x)))*11.61*hem;
   src.z+=5.82*hem*abs(stride.x)*smoothstep(.0,5.,position.x);
   src.z+=f*f*.88*sin(clock*1.4+uv.x*12.);
   if(position.y>0.&&position.z>0.&&position.x>-4.){
     vec2 q=(position.xy-knee.xy)/vec2(11.,28.);
     float dr=max(0.,knee.z+7.65-src.z);
     src.z+=dr*exp(-dot(q,q))*smoothstep(1.,10.,position.z);
   }
  #endif
  vec4 mv=modelViewMatrix*vec4(src,1.);
  L=position;N=normalize(normalMatrix*normal);P=-mv.xyz;
  gl_Position=projectionMatrix*mv;
 }`;
const common = `
 varying vec3 N,P,L;
 varying vec2 st;
 uniform vec3 lightColor,shadowColor,accent;
 uniform float clock,spark,alpha;
 float sat(float x){return clamp(x,0.,1.);}
 float lineAt(float x,float w){return 1.-smoothstep(w*.4,w,abs(x));}
 float hash(vec2 p){return fract(sin(dot(p,vec2(41.41,99.31)))*7341.27);}
 void main(){
  vec3 n=normalize(N);
  vec3 view=normalize(P);
  n=faceforward(n,-view,n);
  vec3 key=normalize(vec3(-.44,.76,.69));
  float d=dot(n,key),f=sat(dot(n,view));
  float grad=.31*smoothstep(-.8,1.,d)+.39*smoothstep(-.16,.18,d)+.30*smoothstep(-.26,.81,d);
  float fresnel=pow(1.-f,2.0);
  float gleam=pow(max(0.,dot(normalize(view+key),n)),24.);
  vec3 col=mix(shadowColor,lightColor,grad);
  float rim=smoothstep(.2,.88,dot(n,normalize(vec3(.8,.44,-.4))));
  #ifdef HAIR
   float u=st.x*6.28318;
   float r=1.-smoothstep(.08,.44,fwidth(u));
   #ifdef LITE
   float stroke=0.,fiber=0.;
   #else
   float stroke=sin(32.*u+L.y*.15+.8*sin(3.*u+L.y*.1));
   float fiber=pow(sat(.5+.5*sin(u*11.+L.y*.022+sin(u*7.))),7.);
   #endif
   float glint=sin(L.y*.42+L.x*.12+.14*sin(u*11.));
   float silk=pow(sat(.5+.5*glint),10.)*(.5+.5*stroke);
   col=mix(col,vec3(.69,.62,.86),.44*st.y);
   col+=r*vec3(.044*fiber+.017*stroke)+vec3(.118,.1,.08)*silk;
   col+=gleam*.073+vec3(.097,.11,.15)*rim;
   col*=1.-.22*pow(1.-f,5.);
  #endif
  #ifdef METAL
   float reflection=cos(dot(n,vec3(-1.3,5.1,1.85))+.3);
   col=mix(shadowColor,lightColor,.27+.64*smoothstep(-.6,.64,reflection)+.1*d);
   col+=.3*gleam+pow(fresnel,2.)*.22+rim*.18;
  #endif
  #ifdef SKIN
   col=mix(shadowColor,lightColor,.16+.53*smoothstep(-.56,.65,d)+.31*smoothstep(-.09,.18,d));
   col=mix(col,vec3(1.,.66,.72),.12*pow(1.-f,1.5));
   col+=gleam*.025+rim*vec3(.06,.08,.12);
  #endif
  #ifdef CLOTH
   float sheen=pow(sat(.55+.45*d),6.)*.036;
   col+=sheen+gleam*.029+rim*vec3(.068,.09,.138);
   col*=1.-.058*(1.-f);
   #ifdef SKIRT
    col=mix(col,shadowColor,.196*(1.-st.y)+.12*pow(1.-st.y,4.));
    float lobe=sin(6.2831853*st.x*20.);
    float trim=lineAt(st.y-.06-.018*lobe,.003);
    col=mix(col,vec3(.69,.59,.8),trim*.54);
   #endif
   col*=accent;
  #endif
  #ifdef GEM
   col=mix(shadowColor,lightColor,sat(grad+.32*sin(dot(n,vec3(10.,14.,9.)))));
   col+=vec3(.57,.44,.66)*pow(fresnel,.5)+gleam*.8;
  #endif
  #ifdef SCALE
   vec2 q=st*vec2(17.,51.);
   q.x+=.5*mod(floor(q.y),2.);
   float x=fract(q.x)-.5;
   float arc=fract(q.y)-(.26+2.74*x*x);
   col*=1.-.155*lineAt(arc,.085);
   col+=.14*lineAt(arc+.12,.06)+.13*gleam;
   col=mix(col,shadowColor,.25*st.y);
  #endif
  #ifdef WING
   float glow=pow(sin(st.x*3.14159),2.);
   col=mix(lightColor,shadowColor,.15+.56*st.y+.14*glow);
   col+=.05*sin(33.*st.x+3.*st.y)*glow+.13*rim;
   col+=vec3(.2)*smoothstep(.986,.993,st.y);
   col+=.2*step(.986,hash(floor(st*82.)));
  #endif
  col=mix(col,vec3(.41,.29,.54),.22*pow(1.-f,5.));
  #ifdef SKIN
    col*=1.-.078*pow(1.-f,2.);
  #endif
  gl_FragColor=vec4(col+spark*(gleam+.13*rim)*.12,alpha);
 }`;
const rgb = (s) => new T.Color(s).convertLinearToSRGB();
export function palette() {
  const knee = { value: new T.Vector3() },
    stride = { value: new T.Vector3() },
    clock = { value: 0 },
    accent = { value: new T.Vector3(1, 1, 1) },
    spark = { value: 0 };
  function mat(top, base, flags = '', alpha = 1) {
    const defines = Object.fromEntries(
      flags
        .split(' ')
        .filter(Boolean)
        .map((f) => [f, 1]),
    );
    if (economical) defines.LITE = 1;
    const shader = new T.ShaderMaterial({
      uniforms: {
        clock,
        accent,
        stride,
        knee,
        spark,
        lightColor: { value: rgb(top) },
        shadowColor: { value: rgb(base) },
        alpha: { value: alpha },
      },
      defines,
      vertexShader: baseVertex,
      fragmentShader: common,
      side: T.DoubleSide,
      transparent: alpha < 1,
      depthWrite: alpha === 1,
    });
    shader.forceSinglePass = true;
    return shader;
  }
  const m = {
    clock,
    accent,
    spark,
    mat,
    stride,
    knee,
    skin: mat('#ffefe9', '#d495a4', 'SKIN'),
    flush: mat('#ffdcd9', '#c77f91', 'SKIN'),
    pearl: mat('#fffdfb', '#b996be', 'METAL'),
    old: mat('#ffefd5', '#a56a82', 'METAL'),
    edge: mat('#faf6ff', '#74698f', 'METAL'),
    dark: mat('#91839d', '#514163', 'METAL'),
    hair: mat('#f6f0fe', '#9082b2', 'HAIR'),
    hairLow: mat('#e9defb', '#84709f', 'HAIR'),
    hairHi: mat('#fffaff', '#afa1d8', 'HAIR'),
    fringe: mat('#f7f3ff', '#ada0cc', 'HAIR'),
    scalp: mat('#fff8ff', '#9b8bb4'),
    silver: mat('#fffdfc', '#ad9abe', 'CLOTH'),
    bone: mat('#fffefa', '#b19ac0'),
    scale: mat('#fff9ff', '#9c86c1', 'SCALE'),
    deep: mat('#9984bc', '#50416d', 'CLOTH'),
    lav: mat('#ede3ff', '#9383b3', 'CLOTH'),
    white: mat('#faf6fd', '#b7a4cc', 'CLOTH'),
    fabric: mat('#faf3fe', '#9d8bb7', 'CLOTH'),
    satin: mat('#f3ebfa', '#9b86c1', 'SKIRT CLOTH'),
    shade: mat('#cebaef', '#80659f', 'SKIRT CLOTH'),
    mist: mat('#fff9ff', '#a795d2', 'CLOTH', 0.62),
    silk: mat('#f8edff', '#8066be', 'WING', 0.8),
    jewel: mat('#d8adff', '#4d2589', 'GEM'),
    sparkle: mat('#fff', '#fdf1ff'),
    ink: mat('#614360', '#4b354e'),
    rose: mat('#ffd2db', '#d482a0', 'SKIN'),
  };
  m.paint = (tone, finish) => {
    accent.value.set(
      ...({ lilac: [0.95, 0.86, 1.03], peach: [1.05, 0.9, 0.85], jade: [0.81, 1, 0.99] }[tone] || [1, 1, 1]),
    );
    spark.value = finish === 'gloss' ? 1 : finish === 'flat' ? -0.4 : 0;
  };
  return m;
}
