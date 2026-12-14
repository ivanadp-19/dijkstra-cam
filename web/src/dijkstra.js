import { director } from "./gestures.js";
import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const white = 0xfff9ef, gray = 0x554f50, ink = 0x281f26, rose = 0xef9691;
const smooth = T.MathUtils.smoothstep;

function group(parent, x=0, y=0, z=0) {
  const obj = new T.Group();
  parent.add(obj);
  obj.position.set(x,y,z);
  return obj;
}

function mesh(parent, geo, color, x,y,z) {
  const mat = color.isMaterial ? color : new T.MeshStandardMaterial({color});
  const obj = new T.Mesh(geo, mat);
  obj.castShadow = obj.receiveShadow = true;
  parent.add(obj);
  obj.position.set(x,y,z);
  return obj;
}

function oval(parent,color,x,y,z,w,h,d,pattern) {
  const geo = new T.SphereGeometry(1,pattern ? 144 : 32,pattern ? 96 : 20);
  if (pattern) {
    const p = geo.attributes.position, colors = [];
    for (let i=0;i<p.count;i++) {
      const a=p.getX(i), b=p.getY(i), c=p.getZ(i);
      const stripe = Math.sin(a*43 + b*8 + 2*Math.sin(c*10));
      const tabby = new T.Color(gray).multiplyScalar(1 + .27*stripe);
      const blend = pattern(a,b,c, stripe*.025);
      colors.push(...new T.Color(color).lerp(tabby,blend).toArray());
    }
    geo.setAttribute("color",new T.Float32BufferAttribute(colors,3));
    color = new T.MeshStandardMaterial({vertexColors:true});
  }
  const obj = mesh(parent,geo,color,x,y,z);
  obj.scale.set(w,h,d);
  return obj;
}

function curve(parent,color,r,points) {
  const path = new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
  return mesh(parent,new T.TubeGeometry(path,32,r,10,false),color,0,0,0);
}

function createHead(parent) {
  const head = group(parent);
  oval(head,white,0,0,0,1.13,.96,.91,(x,y,z,noise)=>
    smooth(y + noise + .39*Math.abs(x) - .36*Math.exp(-70*x*x),.75,.82));
  const eyes=[], ears=[];
  for (const s of [-1,1]) {
    const ear = group(head,s*.71,.55,0);
    ears.push(ear);
    // Rounded, tapering ears with a recessed pink center.
    for (const inner of [false,true]) {
      const geo = new T.SphereGeometry(1,36,32);
      const p = geo.attributes.position;
      for(let i=0;i<p.count;i++){
        const y=p.getY(i), taper=1-.67*y;
        p.setXYZ(i,p.getX(i)*taper,y,p.getZ(i)*taper);
      }
      geo.computeVertexNormals();
      const part=mesh(ear,geo,inner?rose:gray,0,.29,inner?.125:-.04);
      part.scale.set(...(inner?[.258,.525,.16]:[.421,.66,.31]));
    }
    const socket=group(head,s*.466,.062,.827);
    socket.rotation.y=s*.37;
    const lid=curve(socket,ink,.024,[[-.205,.02,0],[0,-.042,.032],[.205,.02,0]]);
    const eye=group(socket);
    oval(eye,ink,0,0,0,.203,.206,.066);
    oval(eye,0xbabb72,0,-.006,.022,.177,.176,.065);
    oval(eye,ink,-s*.022,.015,.07,.108,.164,.047);
    oval(eye,new T.MeshBasicMaterial({color:0xffffff}),-.053,.09,.117,.043,.043,.018);
    oval(eye,white,.05,-.06,.116,.018,.018,.01);
    socket.userData.action="wink";
    eyes.push({eye,lid});
    oval(head,white,s*.165,-.26,.816,.294,.216,.16);
    curve(head,0x6a4240,.014,[[0,-.245,.972],[s*.08,-.312,.976],[s*.165,-.305,.972]]);
    for(let j=0;j<3;j++){
      const whisker=curve(head,0xfff6dc,.008,[
        [s*.36,-.21-j*.058,.94],[s*.83,-.15-j*.113,1],[s*(1.39-.05*j),-.135-j*.19,.96]]);
      whisker.castShadow=false;
    }
  }
  oval(head,rose,0,-.171,.974,.127,.082,.071).userData.action="nose";
  oval(head,rose,0,-.21,.983,.075,.06,.055).userData.action="nose";
  const mouth=oval(head,0x562936,0,-.41,.905,.192,.28,.107);
  const tongue=oval(head,0xf18593,0,-.36,1.032,.106,.14,.049);
  head.userData.action="pet";
  ears.forEach(ear=>ear.userData.action="listen");
  return {head,eyes,ears,mouth,tongue};
}

// Build each leg as one continuous tapered surface along a quadratic spine.
// Only the ring vertices change when the wrist moves.
function leg(cat, root, elbow, width) {
  const a=new T.Vector3(...root), b=new T.Vector3(...elbow);
  const rings=20, sides=20;
  const geo=new T.BufferGeometry();
  const positions=new T.BufferAttribute(new Float32Array((rings+1)*sides*3),3);
  positions.setUsage(T.DynamicDrawUsage);
  geo.setAttribute("position",positions);
  const indices=[];
  for(let i=0;i<rings;i++) for(let j=0;j<sides;j++){
    const u=i*sides+j, v=i*sides+(j+1)%sides;
    indices.push(u,v,u+sides,v,v+sides,u+sides);
  }
  geo.setIndex(indices);
  const limb=mesh(cat,geo,white,0,0,0);
  limb.userData.action="five";
  const paw=group(cat);
  paw.userData.action="five";
  paw.scale.setScalar(width);
  oval(paw,white,0,0,0,.34,.244,.39);
  const pad=0xf39c9c;
  oval(paw,pad,0,-.225,-.05,.156,.045,.125);
  for(const side of [-1,1]) oval(paw,pad,side*.099,-.206,-.104,.088,.043,.079);
  const toes=[];
  for(const k of [-1.5,-.5,.5,1.5]){
    const toe=group(paw,k*.15,-.04,.344-.052*k*k);
    toe.rotation.y=.14*k;
    oval(toe,white,0,0,0,.121,.172,.18);
    oval(toe,pad,0,-.148,.036,.069,.038,.083);
    toes.push(toe);
  }
  const spine=new T.QuadraticBezierCurve3(a,b,paw.position);
  const center=new T.Vector3(), axis=new T.Vector3(), side=new T.Vector3(), normal=new T.Vector3();
  const vertical=new T.Vector3(0,1,0);
  return (x,y,z,pitch,yaw,spread=0)=>{
    paw.position.set(x,y,z);
    paw.rotation.set(pitch,yaw,0,"YXZ");
    toes.forEach((toe,i)=>toe.position.x=(i-1.5)*(.15+.026*spread));
    b.y=elbow[1]+.33*(y-.26);
    for(let i=0;i<=rings;i++){
      const t=i/rings;
      spine.getPoint(t,center);
      spine.getTangent(t,axis);
      side.crossVectors(vertical,axis).normalize();
      normal.crossVectors(axis,side);
      const r=width*(.397-.197*smooth(t,0,.93))*Math.sqrt(smooth(t,0,.16));
      for(let j=0;j<sides;j++){
        const angle=j*2*Math.PI/sides;
        const u=r*Math.cos(angle),v=r*Math.sin(angle);
        positions.setXYZ(i*sides+j,center.x+u*side.x+v*normal.x,
          center.y+u*side.y+v*normal.y,center.z+u*side.z+v*normal.z);
      }
    }
    positions.needsUpdate=true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  };
}

function effects(scene) {
  const ball=group(scene);
  ball.userData.action="play";
  oval(ball,0xeb5733,0,0,0,.266,.266,.266);
  for(const angle of [-.8,-.4,0,.4,.8]){
    const strand=mesh(ball,new T.TorusGeometry(.265,.012,6,32),0xffbd73,0,0,0);
    strand.rotation.y=angle;
  }
  const marks=["♥","♥","♥","♪","♫","♪"].map((symbol,i)=>{
    const canvas=document.createElement("canvas");
    canvas.width=canvas.height=128;
    const ctx=canvas.getContext("2d");
    ctx.textAlign="center";
    ctx.font="bold 104px Georgia, serif";
    ctx.fillStyle=i<3?"#ff817f":"#ffce69";
    ctx.fillText(symbol,64,98);
    const map=new T.CanvasTexture(canvas);
    map.colorSpace=T.SRGBColorSpace;
    const sprite=new T.Sprite(new T.SpriteMaterial({map,depthWrite:false}));
    scene.add(sprite);
    return sprite;
  });
  return (t,p)=>{
    ball.visible=p.ball>.02;
    ball.scale.setScalar(p.ball);
    ball.position.set(.35+1.82*p.ballX,-.36+.83*p.ballY,2.87);
    ball.rotation.z=t*4;
    marks.forEach((obj,i)=>{
      const f=(t*.63+i/3)%1;
      const size=(i<3?p.love:p.dance)*.47*Math.sin(f*Math.PI);
      obj.visible=size>.01;
      obj.scale.setScalar(size);
      obj.position.set(-.5-(i%3)*.65+.16*Math.sin(f*7),2.1+f*1.46,.48);
    });
  };
}

export function model(scene) {
  const cat=group(scene);
  // +Z faces the viewer. The oval marking belongs only to the near flank.
  const torso=oval(cat,white,-.92,1,0,2.31,1.04,1.15,(x,y,z,noise)=>{
    if(z<=0) return 0;
    const radius=((x+.31)/.273)**2 + ((y-.61+x*.07)/.288)**2;
    return 1-smooth(radius+noise*3,.84,1.11);
  });
  oval(cat,white,-2.29,.57,.48,.86,.55,.69);
  cat.userData.action="pet";
  const hind=leg(cat,[-2.52,.62,.56],[-2.46,.29,1.26],.92);
  const back=leg(cat,[-2.75,.57,.1],[-2.39,.29,.65],.86);
  const tail=group(cat,-3,.54,0);
  tail.userData.action="tail";
  curve(tail,gray,.217,[[0,0,0],[-.36,-.16,.55],[-.24,-.26,1.21],[.47,-.28,1.61],[.86,-.28,1.64],[1.23,-.25,1.79]]);
  oval(tail,gray,1.23,-.25,1.79,.226,.216,.216);
  oval(cat,white,.82,.85,0,.98,.86,.91);
  const near=leg(cat,[-.12,.94,.61],[.32,.27,1.56],1);
  const far=leg(cat,[.68,.71,-.17],[1.61,.23,.19],.97);
  const neck=group(cat);
  oval(neck,white,0,0,0,.79,.85,.764);
  const collar=mesh(neck,new T.TorusGeometry(.76,.097,16,70),0x293139,0,0,0);
  collar.rotation.y=1.06;
  collar.rotation.x=-.51;
  const tag=group(neck,-.43,-.27,.78);
  tag.userData.action="music";
  oval(tag,0x333644,0,0,0,.254,.254,.08);
  oval(tag,0xdad9cb,0,0,.046,.183,.183,.06);
  oval(tag,gray,0,-.042,.105,.074,.058,.012);
  for(const n of [-1,0,1]) oval(tag,gray,n*.076,.073-Math.abs(n)*.032,.103,.027,.035,.012);
  const {head,eyes,ears,mouth,tongue}=createHead(cat);
  const animateEffects=effects(scene);
  return (t,p)=>{
    const breathe=Math.sin(t*1.65);
    const {up,reach,wave,stretch,lick,bat}=p;
    torso.scale.y=1.04+.027*breathe+.06*stretch;
    torso.position.y=torso.scale.y-.04;
    tail.rotation.y=.043*Math.sin(t*1.25)+.065*up;
    tail.rotation.x=-p.tail;
    neck.position.set(1.12,.86+.51*up+p.nod*.5,.26);
    head.position.set(1.99-.29*up-.23*lick,1.01+.89*up+.013*breathe+p.nod,.81-.42*up+.28*p.sniff);
    head.rotation.set(-.19+.09*up+p.pitch,.14+p.yaw,-.54+.57*up+p.roll);
    mouth.visible=p.mouth>.06;
    mouth.scale.y=.28*p.mouth;
    tongue.visible=p.tongue+p.mouth>.08;
    tongue.position.y=-.365+.208*p.tongue-.148*p.mouth;
    tongue.scale.y=.124*Math.max(p.tongue,p.mouth);
    eyes.forEach(({eye,lid},i)=>{
      const open=p.eyes*(i?1:1-p.wink);
      eye.visible=open>.21;
      eye.scale.y=Math.max(.01,open);
      lid.visible=!eye.visible;
      ears[i].rotation.z=(i?-1:1)*(.31+p.twitch*(i?.6:1)+.18*p.love);
    });
    hind(-1.41+.16*p.dream,.25+.17*p.dream,1.41,-.5*p.dream,.81);
    back(-1.86,.24,1.15,0,.74);
    far(2.54+.38*stretch,.27+.33*p.right,.67+.57*stretch+.46*p.right,-.33*p.right,1.12-.39*stretch);
    near(.32-.47*reach+.24*wave+.57*lick+.73*stretch+.45*p.ballX,
      .239+1.45*reach+.10*wave+.82*lick+.34*p.left+.36*bat-.23*stretch,
      2.14-.41*reach-.61*lick+.49*stretch+.28*p.left+.52*bat,
      .08-1.51*reach-1.18*lick-.46*p.left+.24*stretch-.72*bat,
      -.14+.38*stretch+.34*lick+.2*wave,reach+p.left+bat);
    animateEffects(t,p);
  };
}

function stereo(scene) {
  const box=(color,x,y,z,w,h,d)=>mesh(scene,new RoundedBoxGeometry(w,h,d,2,.055),color,x,y,z);
  box(0x34303a,0,-.82,0,8,1.64,3.8);
  box(0x211f29,0,-.85,1.91,7.92,1.52,.08);
  box(0x0c1019,0,-.65,1.96,4,.77,.035);
  const amber=new T.MeshBasicMaterial({color:0xffb04b});
  for(let i=0;i<23;i++){
    const h=i%5===1?.16:.07;
    box(amber,(i-11)*.14,-.63+h/2,1.99,.024,h,.02);
  }
  box(amber,0,-.72,1.99,3.16,.019,.02);
  box(0xf75124,.51,-.61,2,.047,.47,.02);
  for(const s of [-1,1]){
    const dial=mesh(scene,new T.CylinderGeometry(.51,.56,.245,64),0x615960,s*3,-.67,2.01);
    dial.rotation.x=Math.PI/2;
    oval(scene,0x33313a,s*3,-.67,2.134,.48,.48,.051);
    box(amber,s*3,-.295,2.18,.043,.12,.021);
  }
}

export function mount(canvas, angle=0) {
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true});
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFShadowMap;
  const scene=new T.Scene();
  const camera=new T.OrthographicCamera(-4.35,4.35,2.72,-2.72,.1,40);
  camera.position.set(14*Math.sin(angle),4.7,14*Math.cos(angle));
  camera.lookAt(0,1,0);
  scene.add(new T.HemisphereLight(0xfff6ed,0xe7b8be,1.65));
  const key=new T.DirectionalLight(0xfff2de,2.05);
  key.position.set(-4,7,4);
  key.castShadow=true;
  key.shadow.mapSize.set(1024,1024);
  key.shadow.normalBias=.022;
  key.shadow.radius=4;
  scene.add(key);
  const rim=new T.DirectionalLight(0xffbb76,2.6);
  rim.position.set(2,4,-5);
  scene.add(rim);
  const radio=group(scene);
  radio.userData.action="music";
  stereo(radio);
  const pose=model(scene);
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  let visible=true;
  const clock=director();
  const epoch=performance.now();
  const seconds=()=> (performance.now()-epoch)/1000;
  let last=-Infinity, frame, timer;
  function draw(now) {
    cancelAnimationFrame(frame);
    if(visible && !reduced.matches) frame=requestAnimationFrame(draw);
    if(now-last<32) return;
    last=now;
    const t=(now-epoch)/1000;
    pose(reduced.matches?0:t,clock.sample(t,reduced.matches));
    renderer.render(scene,camera);
  }
  let ballUntil=0;
  function play(name){
    ballUntil=name==="play" ? seconds()+7 : 0;
    clock.play(name,seconds());
    clearTimeout(timer);
    if(reduced.matches) timer=setTimeout(playRest,2200);
    refresh();
  }
  function playRest(){
    clearTimeout(timer);
    clock.play("sleep",seconds());
    refresh();
  }
  const ray=new T.Raycaster(), pointer=new T.Vector2();
  function point(event){
    const rect=canvas.getBoundingClientRect();
    pointer.set(2*(event.clientX-rect.left)/rect.width-1,1-2*(event.clientY-rect.top)/rect.height);
    clock.track(pointer.x,pointer.y,seconds());
  }
  function touch(event){
    point(event);
    ray.setFromCamera(pointer,camera);
    const hit=ray.intersectObjects(scene.children).find(item=>{
      for(let o=item.object;o;o=o.parent) if(!o.visible) return false;
      return true;
    });
    for(let o=hit?.object;o;o=o.parent){
      if(o.userData.action) return play(o.userData.action);
    }
    play("look");
  }
  let stroke=0;
  function move(event){
    point(event);
    if(event.buttons===1 && !reduced.matches && seconds()>ballUntil){
      stroke+=Math.hypot(event.movementX,event.movementY);
      if(stroke>22){play("pet");stroke=0;}
    }
  }
  function down(event){
    if(!event.isPrimary || event.button!==0) return;
    stroke=0;
    touch(event);
  }
  canvas.addEventListener("pointerdown",down);
  canvas.addEventListener("pointermove",move);
  function refresh(){
    last=-Infinity;
    draw(performance.now());
  }
  const resize=new ResizeObserver(()=>{
    const w=Math.min(1200,Math.round(canvas.clientWidth*Math.min(devicePixelRatio,2)));
    renderer.setSize(w,Math.round(w/1.6),false);
    refresh();
  });
  const visibility=new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    if(visible) refresh();
    else cancelAnimationFrame(frame);
  });
  visibility.observe(canvas);
  resize.observe(canvas);
  reduced.addEventListener("change",playRest);
  return {
    rotate(angle){
      camera.position.set(14*Math.sin(angle),4.7,14*Math.cos(angle));
      camera.lookAt(0,1,0);
      refresh();
    },
    play,
    dispose(){
      canvas.removeEventListener("pointerdown",down);
      canvas.removeEventListener("pointermove",move);
      visibility.disconnect();
      resize.disconnect();
      reduced.removeEventListener("change",playRest);
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      scene.traverse(obj=>{
        obj.geometry?.dispose();
        obj.material?.map?.dispose();
        obj.material?.dispose();
        obj.shadow?.dispose();
      });
      renderer.dispose();
    }
  };
}
