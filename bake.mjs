import {chromium} from 'playwright-core';
import {writeFile} from 'node:fs/promises';
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
const page=await browser.newPage();
page.on('pageerror',console.error);
await page.goto(new URL('./bake.html',import.meta.url).href);
const data=await page.evaluate(()=>window.bake('cumulus',18));
await writeFile('src/clouds.png',Buffer.from(data.split(',')[1],'base64'));
await browser.close();
