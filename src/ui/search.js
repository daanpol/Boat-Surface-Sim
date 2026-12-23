// One way to look things up by name, for every list of the interface.
const norm=s=>s.toLowerCase().replace(/[^a-z0-9% ]+/g,' ').replace(/\s+/g,' ').trim();
// entries: {name, where, terms}. Every word must occur. Names that begin with
// the text come first, then names that contain it, then the rest in order.
export function search(entries,text){
  const q=norm(text),words=q.split(' ').filter(Boolean);
  const score=e=>{const n=norm(e.name);return n.startsWith(q)?0:n.includes(q)?1:2};
  return entries.filter(e=>{const t=norm(e.name+' '+(e.where??'')+' '+(e.terms??''));return words.every(w=>t.includes(w))})
    .map((e,i)=>[score(e),i,e]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]).map(x=>x[2]);
}
