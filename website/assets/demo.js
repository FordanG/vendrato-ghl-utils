(() => {
  // The demo uses only these fictional records. Never send a query to an API.
  const samples = [
    ['w','Welcome new leads','Workflow','When someone submits a form, add the lead tag and send a welcome email.'],
    ['w','Welcome email series','Workflow','Send an introduction, wait two days and check whether the contact has booked a call.'],
    ['w','Welcome back offer','Workflow','When a customer returns, remove the inactive tag and send a thank-you message.'],
    ['c','Alex Rivera','Contact','Source · Website form. Tags · New lead. Latest workflow · Welcome new leads.'],
    ['c','Alex Reyes','Contact','Source · Referral. Tags · Repeat client. Latest workflow · Welcome back offer.'],
    ['c','Alex Park','Contact','Source · Open house. Tags · New lead. Latest workflow · Welcome email series.'],
    ['a','Alex Rivera','Audit log','10:02 Form submitted. 10:03 Welcome new leads started. 10:04 Email delivered.'],
    ['a','Alex Reyes','Audit log','14:05 Customer returned. 14:06 Welcome back offer started. 14:07 Inactive tag removed.'],
    ['a','Alex Park','Audit log','09:15 Contact added. 09:16 Welcome email series started. 09:17 Introduction sent.']
  ];
  const input = document.querySelector('#command-input'), list=document.querySelector('#preview');
  const examples=[...document.querySelectorAll('[data-example]')];
  let rows=[], selected=0;
  const icon = name=> {
    const node = document.createElementNS('http://www.w3.org/2000/svg','svg');
    const use = document.createElementNS(node.namespaceURI,'use');
    use.setAttribute('href','#icon-'+name);
    node.setAttribute('aria-hidden','true');node.append(use);return node;
  };
  const element = (name,text)=>{const node=document.createElement(name);node.textContent=text;return node;};
  function update() {
    input.setAttribute('aria-expanded',String(!!rows.length));
    input.removeAttribute('aria-activedescendant');
    if (!rows.length) return;
    [...list.children].forEach((row,i)=>row.setAttribute('aria-selected',String(i===selected)));
    input.setAttribute('aria-activedescendant','choice-'+selected);
  }
  function setQuery(value) {
    input.value=value;render();input.focus({preventScroll:true});input.setSelectionRange(value.length,value.length);
  }
  function result(title,text,back) {
    rows=[];update();
    list.removeAttribute('role');
    const block=element('div','');block.className='result';
    const heading=element('h3',title), action=element('button',back?'Back to results':'Try /w welcome');
    block.append(heading,element('p',text),action);
    action.onclick=()=>setQuery(back?input.value:'/w welcome');
    list.replaceChildren(block);
    if (back) action.focus({preventScroll:true});
  }
  function choose(i) {
    const row=rows[i];
    if (!row) return;
    if (row.length===2) return setQuery(row[1]);
    result(row[0]==='a'?row[1]+' · Audit log':row[1],row[3],true);
  }
  function render() {
    selected=0;
    const [cmd,...rest]=input.value.trim().toLowerCase().replace(/^\//,'').split(/\s+/);
    const type=({workflow:'w',contact:'c',audit:'a'})[cmd] || cmd;
    const term=rest.join(' ').replace(/^"([^"]+)"$/, '$1');
    examples.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.example.startsWith('/'+type+' '))));
    rows=type ? samples.filter(r=>r[0]===type && r[1].toLowerCase().includes(term))
      .sort((a,b)=>Number(!a[1].toLowerCase().startsWith(term))-Number(!b[1].toLowerCase().startsWith(term))) :
      [['Search workflows','/w welcome'],['Find contacts','/c alex'],['View audit logs','/a alex']];
    if (!rows.length) return result('No sample matches','Try /c alex for contacts or /a alex for audit logs.',false);
    list.setAttribute('role','listbox');list.replaceChildren();
    rows.forEach((r,i)=>{
      const row=element('div','');row.setAttribute('role','option');row.id='choice-'+i;
      const arrow=icon('return');arrow.classList.add('return');
      row.append(icon(r.length===2?'w':r[0]),element('span',r.length===2?r[0]:r[1]),element('small',r.length===2?r[1]:r[2]),arrow);
      row.onclick=()=>choose(i);row.onpointermove=()=>{if(selected!==i){selected=i;update();}};
      list.append(row);
    });
    update();
  }
  list.addEventListener('keydown',e=>{
    if (e.key==='Escape') {e.preventDefault();setQuery('/');}
  });
  input.addEventListener('input',render);
  input.addEventListener('keydown',e=>{
    if (e.isComposing) return;
    if (e.key==='Escape') {e.preventDefault();setQuery('/');}
    if (!rows.length) return;
    if (['ArrowDown','ArrowUp'].includes(e.key)) {
      e.preventDefault();selected=(selected+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length;update();
    }
    if(e.key==='Enter') {e.preventDefault();choose(selected);}
  });
  document.querySelector('#clear').onclick=()=>setQuery('/');
  examples.forEach(button=>button.onclick=()=>setQuery(button.dataset.example));
  const copy=document.querySelector('#copy-install');
  copy.hidden=false;
  copy.onclick=async()=>{
    try {await navigator.clipboard.writeText('https://ghlutils.com/install');copy.textContent='Installation link copied';}
    catch {
      const link=element('a','Open install instructions');
      link.href='/install';
      copy.replaceWith(link);
      link.focus();
    }
  };
  const options=document.querySelectorAll('[data-location]');
  options.forEach(btn=>btn.addEventListener('click',()=>{
    options.forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
    document.querySelector('#destination').textContent=btn.dataset.location==='North'?'Welcome new leads':'New client intake';
  }));
  render();
})();
