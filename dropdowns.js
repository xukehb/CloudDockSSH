'use strict';
// Keep native selects as the form/state source, replace only their presentation.
(()=>{
  const controls=[],selectControls=new Map();let opened=null,seq=0;
  const make=(tag,cls)=>{const node=document.createElement(tag);node.className=cls;return node;};
  function close(){
    if(!opened)return;const c=opened;opened=null;
    c.panel.hidePopover();c.anchor.setAttribute('aria-expanded','false');c.anchor.removeAttribute('aria-activedescendant');
  }
  function position(c){
    const r=c.wrap.getBoundingClientRect(),gap=6,pad=12;
    const vw=document.documentElement.clientWidth||innerWidth,vh=innerHeight;
    const width=Math.min(Math.max(150,r.width),vw-pad*2);
    const anchorTop=Math.max(pad,Math.min(vh-pad,r.top));
    const anchorBottom=Math.max(pad,Math.min(vh-pad,r.bottom));
    const below=Math.max(0,vh-anchorBottom-gap-pad),above=Math.max(0,anchorTop-gap-pad);
    const up=below<190&&above>below;
    c.panel.style.width=width+'px';
    c.panel.style.left=Math.max(pad,Math.min(r.left,vw-width-pad))+'px';
    c.panel.style.maxHeight=Math.min(310,Math.max(above,below),vh-pad*2)+'px';
    c.panel.style.bottom='auto';c.panel.style.top=pad+'px';
    const height=c.panel.getBoundingClientRect().height;
    const wanted=up?anchorTop-gap-height:anchorBottom+gap;
    c.panel.style.top=Math.max(pad,Math.min(wanted,vh-height-pad))+'px';
    // Chromium can reflow a long option after moving the top-layer popup. Clamp
    // against its final height, not only the pre-placement measurement.
    const placed=c.panel.getBoundingClientRect();
    if(placed.bottom>innerHeight-pad)c.panel.style.top=Math.max(pad,placed.top-(placed.bottom-innerHeight+pad))+'px';
  }
  function highlight(c,index){
    c.active=index;
    c.items.forEach((item,i)=>{item.classList.toggle('highlighted',i===index);});
    const item=c.items[index];
    if(item){c.anchor.setAttribute('aria-activedescendant',item.id);item.scrollIntoView({block:'nearest'});}
    else c.anchor.removeAttribute('aria-activedescendant');
  }
  function choose(c,index){
    const value=c.filtered[index];if(!value||value.disabled)return;
    if(c.select){c.select.value=value.value;c.select.dispatchEvent(new Event('input',{bubbles:true}));c.select.dispatchEvent(new Event('change',{bubbles:true}));c.sync();}
    else{c.anchor.value=value.value;c.anchor.dispatchEvent(new Event('change',{bubbles:true}));}
    close();c.anchor.focus();
  }
  function render(c,filter=''){
    const values=c.values(),query=filter.trim().toLocaleLowerCase();
    c.filtered=values.filter(x=>!query||x.label.toLocaleLowerCase().includes(query));
    c.list.replaceChildren();c.items=[];
    c.note.textContent=c.select?'选择一项':`${values.length} 个模型 · 输入筛选，也可手动填写 ID`;
    for(const [index,value] of c.filtered.entries()){
      const option=make('div','dropdown-option');option.id=c.id+'-'+index;option.role='option';
      option.setAttribute('aria-selected',String(value.value===(c.select?c.select.value:c.anchor.value)));
      option.setAttribute('aria-disabled',String(!!value.disabled));
      const text=make('span','dropdown-option-text'),check=make('span','dropdown-check');
      text.textContent=value.label;text.title=value.label;check.textContent=value.value===(c.select?c.select.value:c.anchor.value)?'✓':'';
      option.append(text,check);option.onpointerdown=e=>e.preventDefault();
      option.onclick=()=>choose(c,index);option.onpointermove=()=>{if(!value.disabled)highlight(c,index);};
      c.list.append(option);c.items.push(option);
    }
    if(!c.items.length){const empty=make('div','dropdown-empty');empty.textContent=values.length?'没有匹配模型，可继续手动填写。':'尚未获取模型，请先点击「获取模型」，或手动填写 ID。';c.list.append(empty);}
    let index=c.filtered.findIndex(x=>!x.disabled&&x.value===(c.select?c.select.value:c.anchor.value));
    if(index<0&&query)index=c.filtered.findIndex(x=>!x.disabled);
    highlight(c,index);
  }
  function open(c){
    if(c.anchor.disabled)return;
    if(opened&&opened!==c)close();
    opened=c;render(c);c.panel.showPopover();position(c);c.anchor.setAttribute('aria-expanded','true');
    if(c.active>=0)highlight(c,c.active);
  }
  function setup(wrap,anchor,values,select){
    const id='dock-dropdown-'+(++seq),panel=make('div','dropdown-menu'),note=make('div','dropdown-note'),list=make('div','dropdown-list');
    panel.popover='manual';list.id=id;list.role='listbox';panel.append(note,list);wrap.append(panel);
    anchor.setAttribute('role','combobox');anchor.setAttribute('aria-haspopup','listbox');anchor.setAttribute('aria-controls',id);anchor.setAttribute('aria-expanded','false');
    const c={id,wrap,anchor,panel,note,list,values,select,items:[],filtered:[],active:-1};controls.push(c);
    new ResizeObserver(()=>{if(opened===c)position(c);}).observe(panel);
    anchor.addEventListener('keydown',e=>{
      if(e.isComposing)return;
      const isOpen=opened===c;
      if(e.key==='Escape'&&isOpen){e.preventDefault();e.stopPropagation();close();return;}
      if(e.key==='Tab'){if(isOpen)close();return;}
      if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)&&(select||isOpen||e.key.startsWith('Arrow'))){
        e.preventDefault();if(!isOpen)open(c);
        const valid=c.filtered.map((x,i)=>x.disabled?-1:i).filter(i=>i>=0);if(!valid.length)return;
        let at=valid.indexOf(c.active);
        at=e.key==='Home'?0:e.key==='End'?valid.length-1:e.key==='ArrowDown'?(at+1)%valid.length:(at<0?valid.length-1:(at+valid.length-1)%valid.length);
        highlight(c,valid[at]);return;
      }
      if(e.key==='Enter'||select&&e.key===' '){
        if(!isOpen&&select){e.preventDefault();open(c);}
        else if(isOpen){e.preventDefault();if(c.active>=0)choose(c,c.active);else close();}
        return;
      }
      if(select&&e.key.length===1&&!e.metaKey&&!e.ctrlKey&&!e.altKey){
        e.preventDefault();if(!isOpen)open(c);
        c.typed=(Date.now()-(c.typedAt||0)<700?c.typed||'':'')+e.key.toLocaleLowerCase();c.typedAt=Date.now();
        highlight(c,c.filtered.findIndex(x=>!x.disabled&&x.label.toLocaleLowerCase().startsWith(c.typed)));
      }
    });
    return c;
  }
  for(const select of document.querySelectorAll('select')){
    const wrap=make('div','dock-dropdown'),anchor=make('button','dropdown-trigger');anchor.type='button';
    const text=make('span','dropdown-value'),arrow=make('span','dropdown-arrow');arrow.setAttribute('aria-hidden','true');
    select.before(wrap);wrap.append(select,anchor);anchor.append(text,arrow);
    select.classList.add('dropdown-native');select.tabIndex=-1;select.setAttribute('aria-hidden','true');
    const label=select.closest('label');anchor.setAttribute('aria-label',label?.firstChild?.textContent?.trim()||'选择');
    const c=setup(wrap,anchor,()=>Array.from(select.options).map(x=>({value:x.value,label:x.textContent,disabled:x.disabled})),select);
    c.sync=()=>{text.textContent=select.selectedOptions[0]?.textContent||'请选择';anchor.disabled=select.disabled;anchor.title=text.textContent;if(opened===c){if(select.disabled)close();else render(c);}};
    anchor.onclick=()=>opened===c?close():open(c);select.addEventListener('change',c.sync);
    new MutationObserver(c.sync).observe(select,{attributes:true,childList:true,subtree:true});c.sync();selectControls.set(select,c);
  }
  const input=document.getElementById('aiModel'),options=document.getElementById('aiModelOptions');
  if(input&&options){
    const wrap=make('div','dock-dropdown model-dropdown'),button=make('button','model-dropdown-toggle'),arrow=make('span','dropdown-arrow');
    button.type='button';button.title='浏览全部模型';button.setAttribute('aria-label','浏览全部模型');arrow.setAttribute('aria-hidden','true');button.append(arrow);
    input.before(wrap);wrap.append(input,button);input.removeAttribute('list');input.autocomplete='off';input.spellcheck=false;input.setAttribute('aria-autocomplete','list');
    const c=setup(wrap,input,()=>Array.from(options.children).map(x=>({value:x.value,label:x.value})));c.sync=()=>{button.disabled=input.disabled;if(input.disabled&&opened===c)close();};
    input.onclick=()=>{if(opened!==c)open(c);};input.oninput=()=>{if(opened!==c)open(c);render(c,input.value);position(c);};
    button.onclick=()=>{if(opened===c){close();input.focus();}else{input.focus();open(c);}};
    new MutationObserver(()=>{if(opened===c)render(c);}).observe(options,{childList:true});
    new MutationObserver(c.sync).observe(input,{attributes:true,attributeFilter:['disabled']});c.sync();
  }
  document.addEventListener('pointerdown',e=>{if(opened&&!opened.wrap.contains(e.target))close();},true);
  document.addEventListener('focusin',e=>{if(opened&&!opened.wrap.contains(e.target))close();});
  document.addEventListener('scroll',e=>{if(opened&&!opened.panel.contains(e.target))position(opened);},true);
  window.addEventListener('resize',()=>{if(opened)position(opened);});
  for(const dialog of document.querySelectorAll('dialog')){
    dialog.addEventListener('close',close);
    dialog.addEventListener('cancel',e=>{if(opened){e.preventDefault();close();}});
  }
  window.dockDropdowns={refresh:()=>{for(const c of selectControls.values())c.sync();},close};
})();
