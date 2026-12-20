// Run with CHROME=/path/to/chromium after rebuilding Keel.html.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
const sizes=[
  [1366,768],[1024,500],[390,844],[360,800],[320,588],[844,390],
  [780,360],[720,320],[667,375],[640,360],[568,320],[320,320]
];
try{
  const page=await browser.newPage({viewport:{width:1366,height:768},deviceScaleFactor:.35,hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,600))});
  page.setDefaultTimeout(20000);
  // Draw the launch frame normally. Avoid continuously rendering the ocean
  // on software GL while testing button layout and native click/tap events.
  await page.addInitScript(()=>{
    const request=window.requestAnimationFrame.bind(window);
    let launched=false;
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){
        if(launched)return 0;
        launched=true;
      }
      return request(fn);
    };
  });
  await page.goto(new URL('../Keel.html#classic',import.meta.url).href,{timeout:90000});
  await page.locator('#startup').waitFor({state:'hidden',timeout:60000});
  const menu=page.locator('#pop');
  const camera=page.locator('#camera');
  const selected=page.locator('#cameraName');
  const flyby=page.locator('#flyby');
  const wake=page.locator('#wakeView');
  const checks=[];
  // Inspect before interacting. Playwright would otherwise scroll clipped
  // items into view automatically and conceal the original landscape bug.
  async function check(button,label,name,size){
    const result=await button.evaluate(el=>{
      const {x,y,right,bottom,width,height}=el.getBoundingClientRect();
      const visible=width>0&&height>0&&x>=0&&y>=0&&right<=innerWidth+.01&&bottom<=innerHeight+.01;
      const clear=[y+2,y+height/2,bottom-2].every(v=>el.contains(document.elementFromPoint(x+width/2,v)));
      return {text:el.innerText.trim(),tag:el.tagName,visible,clear,x,y,right,bottom};
    });
    if(result.tag!=='BUTTON'||!result.visible||!result.clear||!label.test(result.text))
      checks.push({size,name,...result});
  }
  for(const [width,height] of sizes){
    const size=width+'×'+height;
    await page.setViewportSize({width,height});
    const press=button=>width>=1024?button.click():button.tap();
    assert.equal(await selected.textContent(),'Orbit camera',size);
    await check(page.locator('#scenery'),/^Islands$/i,'Island shortcut',size);
    await check(flyby,/^Flyby$/i,'Flyby shortcut',size);
    await check(wake,/^Wake(?:\s+view)?$/i,'Wake shortcut',size);
    const gauge=page.locator('#quickBow');
    await check(gauge,/^Bow wave/i,'Bow camera shortcut',size);
    await press(gauge);
    assert.equal(await selected.textContent(),'Bow view',size);
    await press(gauge);
    assert.equal(await selected.textContent(),'Orbit camera',size);
    await press(flyby);
    assert.equal(await selected.textContent(),'Flyby',size);
    await press(camera);
    assert.equal(await menu.locator('button').count(),12,size);
    await check(menu.getByRole('button',{name:'Flyby',exact:true}),/^Flyby$/,'Flyby menu item',size);
    const bow=menu.getByRole('button',{name:'Bow view',exact:true});
    await check(bow,/^Bow view$/,'Bow view menu item',size);
    await check(menu.getByRole('button',{name:'Stern view',exact:true}),/^Stern view$/,'Stern view menu item',size);
    await check(menu.getByRole('button',{name:'Eye-level flyby',exact:true}),/^Eye-level flyby$/,'Eye-level flyby',size);
    await check(menu.getByRole('button',{name:'Helicopter',exact:true}),/^Helicopter$/,'Helicopter',size);
    await press(bow);
    assert.equal(await selected.textContent(),'Bow view',size);
    await press(camera);
    await press(menu.getByRole('button',{name:'Orbit camera',exact:true}));
    assert.equal(await selected.textContent(),'Orbit camera',size);
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(checks,[]);
  console.log('Flyby and Wake shortcuts, Bow view, camera menu visibility and click/tap selection passed at '+sizes.length+' viewport sizes.');
} finally {
  await browser.close();
}
