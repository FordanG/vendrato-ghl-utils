(() => {
  const finder = document.querySelector('.finder');
  const input = finder.querySelector('input');
  const rows = [...document.querySelectorAll('#command-list tr')];
  const count = finder.querySelector('#count');
  const empty = document.querySelector('#no-match');
  const normalize = text => text.toLowerCase().trim().replace(/\s+/g, ' ');
  const entries = rows.map(row => {
    const code = row.querySelector('code');
    const keys = row.querySelector('small');
    const task = keys.previousSibling.textContent;
    return {row, text: normalize([code.textContent, task, keys.textContent].join(' '))};
  });
  function filter() {
    const query = normalize(input.value);
    let total = 0;
    for (const {row, text} of entries) {
      const match = text.includes(query);
      row.hidden = !match;
      if (match) total++;
    }
    empty.hidden = total > 0;
    count.textContent = total + (total === 1 ? ' command' : ' commands');
  }
  input.addEventListener('input', filter);
  empty.querySelector('button').onclick = () => {
    input.value = '';
    filter();
    input.focus();
  };
  window.addEventListener('pageshow', filter);
  filter();
  finder.hidden = false;
})();
