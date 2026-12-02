'use strict';
(() => {
  const params=new URLSearchParams(location.search);
  const portal=new URL('../lesgaft-seating/',location.href);
  const embedded=window.parent!==window&&params.has('embedded');
  if(window.parent===window&&!params.has('standalone')){
    const view=location.hash.slice(1);
    portal.hash=['program','vip','trips'].includes(view)?'transfers/'+view:'transfers';
    location.replace(portal.href);
    return;
  }
  window.mountTransferPortal=()=>{
    document.documentElement.classList.add('transfer-page');
    if(embedded)document.documentElement.classList.add('embedded');
    if(document.querySelector('.pin'))document.body.classList.add('transfer-gate');
    const style=document.createElement('link');
    style.rel='stylesheet';style.href=new URL('portal.css?v=1',portal).href;document.head.append(style);
    if(!embedded){
      const link=document.createElement('a');link.className='portal-return';
      link.href=portal.href+'#transfers';link.textContent='Концерт, банкет и трансферы';
      document.body.prepend(link);return;
    }
    let raf=0;
    const measure=()=>{
      cancelAnimationFrame(raf);
      raf=requestAnimationFrame(()=>{
        const h=Math.ceil(document.body.getBoundingClientRect().height);
        window.parent.postMessage({type:'congress-transfer-size',height:h},location.origin);
      });
    };
    if(window.ResizeObserver)new ResizeObserver(measure).observe(document.body);
    else new MutationObserver(measure).observe(document.body,{childList:true,subtree:true});
    window.addEventListener('resize',measure);
    const reportView=()=>{
      const view=location.hash.slice(1);
      window.parent.postMessage({type:'congress-transfer-route',view:['program','vip'].includes(view)?view:'trips'},location.origin);
    };
    window.addEventListener('hashchange',reportView);reportView();
    window.addEventListener('message',e=>{
      if(e.origin!==location.origin||e.source!==window.parent||e.data?.type!=='congress-transfer-view')return;
      if(['program','vip','trips'].includes(e.data.view)&&location.hash!=='#'+e.data.view)location.replace('#'+e.data.view);
    });
    style.addEventListener('load',measure);measure();
  };
  document.addEventListener('DOMContentLoaded',window.mountTransferPortal,{once:true});
})();
