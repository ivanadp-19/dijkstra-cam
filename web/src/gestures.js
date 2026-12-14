// Short actions share the same pose channels so interruptions blend naturally.
export const actions = {
  five: "Choca esos cinco", pet: "Caricias", play: "Pelota", knead: "Amasar",
  music: "Bailar", groom: "Asearse", yawn: "Bostezar", stretch: "Estirarse",
  wink: "Guiñar", nose: "Nariz", listen: "Escuchar", dream: "Soñar",
  tail: "Cola", look: "Curiosear", sleep: "Dormir",
};
const lengths = {five:4,pet:5,play:7,knead:6,music:6,groom:5,yawn:5,stretch:5,
  wink:3.5,nose:3,listen:4,dream:5,tail:4,look:6,sleep:8};
const idle = ["look","yawn","stretch","groom","knead","listen","dream","tail","wink"];
const ease = x => x<=0 ? 0 : x>=1 ? 1 : x*x*(3-2*x);
const pulse = (t,center,width) => Math.exp(-(((t-center)/width)**2));

export function director() {
  let action="sleep", start=-6, last=0, bag=[], previous;
  let gazeX=0, gazeY=0, until=0;
  const pose={};
  function play(name,t) {
    if (!Object.hasOwn(lengths,name)) return;
    action=name;
    start=t;
  }
  function next(t) {
    if (action!=="sleep") {
      play("sleep",t);
      start-=Math.random()*4;
      return;
    }
    if (!bag.length) bag=idle.slice();
    let index=Math.floor(Math.random()*bag.length);
    if (bag[index]===previous) index=(index+1)%bag.length;
    previous=bag.splice(index,1)[0];
    play(previous,t);
  }
  function sample(t,still=false) {
    if(!still && t-start>=lengths[action]) next(t);
    const s=still ? (action==="five"?1.5:lengths[action]*.48) : t-start;
    const is=name=>Number(action===name);
    const beat=Math.sin(s*7);
    const awake=1-is("sleep")-is("dream");
    const window=(a,b,c,d)=>ease((s-a)/(b-a))*ease((d-s)/(d-c));
    const up=awake*window(0,.75,lengths[action]-.85,lengths[action]);
    const lick=is("groom")*window(.6,1.2,3.5,4);
    const purr=is("pet")*up;
    const dance=is("music")*up;
    const chase=is("play")*up;
    const reach=is("five")*window(.4,1.1,2.7,3.45);
    const yawn=is("yawn")*window(.85,1.67,2.7,3.66);
    const nose=is("nose")*pulse(s,1.34,.34);
    const stretch=is("stretch")*window(.5,1.5,3.35,4.4);
    const knead=is("knead")*window(.45,1,4.65,5.4);
    const dream=is("dream")*(pulse(s,1,.14)+pulse(s,1.4,.14)+pulse(s,3,.25));
    const swish=is("tail")*up;
    const attentive=is("listen")*up;
    const curious=is("look")*up;
    const tracking=t<until && !still && (curious || chase);
    const x=tracking ? gazeX : Math.sin(s*2.55);
    const y=tracking ? gazeY : Math.cos(s*2.25);
    const blink=pulse(s,2.1,.094)+pulse(s,4.15,.12);
    const target={
      up:up*(1-.55*stretch-.41*swish),
      eyes:Math.max(0,up*(1-blink-.98*yawn-purr-nose-.79*lick-.5*knead-.81*stretch)),
      wink:is("wink")*window(.8,1.1,1.85,2.2),
      yaw:(curious*.53+chase*.56)*x-.67*swish-.48*lick-.27*reach+.23*attentive*Math.sin(s*3),
      pitch:.28*lick+.14*chase-.31*yawn-.22*purr-.17*curious*y+.1*dance*beat,
      roll:.19*dance*beat+.21*purr*Math.sin(4*s)+.3*attentive*Math.sin(2*s)+.17*is("wink")*up,
      nod:.095*dance*Math.cos(7*s)-.22*lick-.14*knead+.11*purr+.08*nose,
      twitch:(.25+attentive*.46)*(pulse(s,.7,.14)+pulse(s,1.13,.14))+.23*dream,
      tail:.09*up+(.32*swish+.095*dance+.088*purr)*(.55+.45*beat)+.11*dream,
      mouth:yawn, tongue:Math.max(nose,lick*(1+beat)/2),
      reach, wave:reach*Math.sin(6*s), stretch, lick, dream,
      left:knead*(1+beat)/2, right:knead*(1-beat)/2,
      ball:chase, ballX:x*chase, ballY:chase*(tracking?(y+1)*.5:Math.abs(Math.sin(5.1*s))),
      bat:chase*pulse(Math.sin(2.55*s),0,.37),
      love:purr, dance, sniff:nose,
    };
    const weight=still ? 1 : 1-Math.exp(-Math.max(0,t-last)*17);
    for(const key in target) pose[key]=(pose[key]??0)*(1-weight)+target[key]*weight;
    last=t;
    return pose;
  }
  return {play,sample,track(x,y,t){
    gazeX=x; gazeY=y; until=t+1.35;
  }};
}
