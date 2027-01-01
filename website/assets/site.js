(() => {
  // Queue events immediately. Keep analytics off the critical rendering path
  // and out of local and preview sessions.
  if (location.hostname === 'ghlutils.com') {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', 'G-46THDVJS48');
    window.addEventListener('load', () => {
      const tag = document.createElement('script');
      tag.src = 'https://www.googletagmanager.com/gtag/js?id=G-46THDVJS48';
      tag.async = true;
      document.head.append(tag);
    }, {once: true});
  }
  const year=document.getElementById('year');
  if (year) year.textContent=new Date().getFullYear();
  const menu=document.querySelector('.mobile-nav');
  menu?.addEventListener('click',e=>{if(e.target.closest('a'))menu.open=false;});
  document.addEventListener('click',e=>{
    if (menu?.open && !menu.contains(e.target)) menu.open=false;
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape' && menu?.open) {menu.open=false;menu.querySelector('summary').focus();}
  });
  document.querySelectorAll('[data-download]').forEach(link=>link.addEventListener('click',()=>{
    window.gtag?.('event','extension_download',{file_name:link.getAttribute('href')});
  }));
  document.querySelectorAll('a[href^="https://vendrato.com/crm/"]').forEach(link=>link.addEventListener('click',()=>{
    window.gtag?.('event','vendrato_crm_click',{page_path:location.pathname});
  }));
})();
