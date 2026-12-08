'use strict';
(()=>{
  const panels=document.getElementById('sessionPanels');
  const splitter=document.getElementById('panelSplitter');
  const key='clouddock.terminal-height-ratio';
  let ratio=.5, pointer=null;
  try {const saved=Number(localStorage.getItem(key));if(saved>0&&saved<1)ratio=saved;}catch{}
  const bounds=()=>{
    const available=Math.max(1,panels.clientHeight-splitter.offsetHeight);
    // Keep both panes usable, including at the application's minimum window size.
    return {available,min:available>=250?100:available*.4,max:available-(available>=250?150:available*.6)};
  };
  const apply=()=>{
    const {available,min,max}=bounds();
    const height=Math.max(min,Math.min(max,available*ratio));
    panels.style.gridTemplateRows=`${height}px 12px minmax(0,1fr)`;
    splitter.setAttribute('aria-valuemin',String(Math.round(min/available*100)));
    splitter.setAttribute('aria-valuemax',String(Math.round(max/available*100)));
    splitter.setAttribute('aria-valuenow',String(Math.round(height/available*100)));
    splitter.setAttribute('aria-valuetext',`终端占 ${Math.round(height/available*100)}%`);
  };
  const persist=()=>{try{localStorage.setItem(key,String(ratio));}catch{}};
  const move=y=>{
    const {available,min,max}=bounds();
    ratio=Math.max(min,Math.min(max,y-panels.getBoundingClientRect().top-splitter.offsetHeight/2))/available;
    apply();persist();
  };
  splitter.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    e.preventDefault();pointer=e.pointerId;
    splitter.setPointerCapture(pointer);document.body.classList.add('resizing-panels');
  });
  splitter.addEventListener('pointermove',e=>{if(pointer===e.pointerId)move(e.clientY);});
  const finish=e=>{
    if(e.pointerId!==pointer)return;
    pointer=null;document.body.classList.remove('resizing-panels');persist();
    if(splitter.hasPointerCapture(e.pointerId))splitter.releasePointerCapture(e.pointerId);
  };
  for(const name of ['pointerup','pointercancel','lostpointercapture'])splitter.addEventListener(name,finish);
  window.addEventListener('blur',()=>{pointer=null;document.body.classList.remove('resizing-panels');persist();});
  splitter.addEventListener('dblclick',()=>{ratio=.5;apply();persist();});
  splitter.addEventListener('keydown',e=>{
    if(!['ArrowUp','ArrowDown','Home','End','Enter'].includes(e.key))return;
    e.preventDefault();
    const {available,min,max}=bounds();
    const current=Number(splitter.getAttribute('aria-valuenow'))/100;
    ratio=e.key==='Home'?min/available:e.key==='End'?max/available:e.key==='Enter'?.5:
      Math.max(min/available,Math.min(max/available,current+(e.key==='ArrowDown'?1:-1)*(e.shiftKey?.1:.02)));
    apply();persist();
  });
  new ResizeObserver(apply).observe(panels);
  apply();
})();
