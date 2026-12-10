'use strict';
(()=>{
  const main=document.querySelector('main'),root=document.documentElement,panel=document.getElementById('aiPanel');
  function read(key){try{const value=Number(localStorage.getItem(key));return Number.isFinite(value)&&value>=200?value:null;}catch{return null;}}
  const state={sidebar:read('clouddock.sidebar-width'),ai:read('clouddock.ai-panel-width')};
  function limits(kind){
    if(kind==='sidebar')return {min:262,max:Math.max(262,Math.min(460,main.clientWidth-580)),default:main.clientWidth<=1030?262:298};
    const available=Math.max(300,main.clientWidth-document.getElementById('serverSidebar').offsetWidth-8);
    return {min:Math.min(360,available),max:Math.min(880,available),default:Math.min(510,available)};
  }
  const clamp=(value,b)=>Math.max(b.min,Math.min(b.max,value));
  function apply(){
    const b=limits('sidebar'),width=clamp(state.sidebar??b.default,b);
    root.style.setProperty('--sidebar-width',width+'px');
    const a=limits('ai'),aiWidth=clamp(state.ai??a.default,a);panel.style.width=aiWidth+'px';
    const dock=!panel.hidden&&(main.clientWidth-width-8-aiWidth)>=360;
    root.style.setProperty('--ai-dock-width',dock?aiWidth+'px':'0px');
    document.body.classList.toggle('ai-docked',dock);
    for(const [kind,id,current,bounds]of [['sidebar','sidebarSplitter',width,b],['ai','aiPanelSplitter',aiWidth,a]]){
      const handle=document.getElementById(id);
      handle.setAttribute('aria-valuemin',String(bounds.min));handle.setAttribute('aria-valuemax',String(bounds.max));
      handle.setAttribute('aria-valuenow',String(Math.round(current)));handle.setAttribute('aria-valuetext',Math.round(current)+' 像素');
    }
  }
  window.dockSideResize={sync:apply};
  function persist(kind){try{if(state[kind]===null)localStorage.removeItem('clouddock.'+(kind==='ai'?'ai-panel':'sidebar')+'-width');else localStorage.setItem('clouddock.'+(kind==='ai'?'ai-panel':'sidebar')+'-width',String(state[kind]));}catch{}}
  for(const [kind,id]of [['sidebar','sidebarSplitter'],['ai','aiPanelSplitter']]){
    const handle=document.getElementById(id);let pointer=null;
    handle.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;e.preventDefault();pointer=e.pointerId;handle.setPointerCapture(pointer);handle.focus();document.body.classList.add('resizing-columns');
    });
    handle.addEventListener('pointermove',e=>{
      if(pointer!==e.pointerId)return;
      state[kind]=clamp(kind==='sidebar'?e.clientX-main.getBoundingClientRect().left-4:innerWidth-e.clientX,limits(kind));apply();persist(kind);
    });
    const finish=e=>{
      if(pointer!==e.pointerId)return;pointer=null;document.body.classList.remove('resizing-columns');persist(kind);
      if(handle.hasPointerCapture(e.pointerId))handle.releasePointerCapture(e.pointerId);
    };
    for(const event of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(event,finish);
    window.addEventListener('blur',()=>{pointer=null;document.body.classList.remove('resizing-columns');persist(kind);});
    handle.addEventListener('dblclick',()=>{state[kind]=null;apply();persist(kind);});
    handle.addEventListener('keydown',e=>{
      if(!['ArrowLeft','ArrowRight','Home','End','Enter'].includes(e.key))return;e.preventDefault();
      const b=limits(kind),current=Number(handle.getAttribute('aria-valuenow'));
      state[kind]=e.key==='Enter'?null:e.key==='Home'?b.min:e.key==='End'?b.max:
        clamp(current+(e.key==='ArrowRight'?1:-1)*(kind==='ai'?-1:1)*(e.shiftKey?40:10),b);
      apply();persist(kind);
    });
  }
  new ResizeObserver(apply).observe(main);apply();
})();
