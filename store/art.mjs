import {chromium} from "playwright-core";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
const browser=await chromium.launch({executablePath:process.env.CHROME});
const p=await browser.newPage();
const logo=readFileSync("store/logo.svg","utf8");
for(const size of [16,24,32,48,64,128]){
 await p.setViewportSize({width:size,height:size});
 await p.setContent('<body style="margin:0;padding:'+(size===128?16:0)+'px">'+logo);
 await p.screenshot({path:'extension/icons/'+size+'.png',omitBackground:true});
}
for(const [width,height,file] of [[440,280,"small"],[1400,560,"marquee"]]){
 await p.setViewportSize({width,height});
 await p.setContent(`<body style="margin:0;background:#192344;color:white;font:700 9vw system-ui;display:grid;place-content:center;text-align:center"><div style="width:18vw;margin:auto;background:#66efd1;border-radius:30%;line-height:0;padding:.6vw">${logo}</div><div style="letter-spacing:-.4vw">Авито MCP</div><div style="color:#66efd1;font:500 3.6vw system-ui">Поиск объявлений и чаты с ИИ</div>`);
 await p.screenshot({path:'store/'+file+'.png'});
}
const samples=[
 {recipient:"Алексей",text:"Здравствуйте! Камера ещё в продаже? Можно проверить её при встрече?",url:"https://www.avito.ru/profile/messenger/123"},
 {title:"Плёночный фотоаппарат",changes:[{field:"price",from:"12500",to:"11900"}],url:"https://www.avito.ru/items/edit/123456"},
 null
];
for(const [i,preview] of samples.entries()){
 const page=await browser.newPage({viewport:{width:640,height:400},deviceScaleFactor:2});
 await page.addInitScript(preview=>{window.chrome.runtime={sendMessage:async()=>preview?{connected:true,pending:{preview}}:{disabled:true}}},preview);
 await page.goto(pathToFileURL(resolve("extension/popup.html")).href);
 await page.waitForSelector(preview?'#yes':'#enable',{timeout:3000});
 const h=await page.locator("body").evaluate(b=>b.offsetHeight);
 await page.addStyleTag({content:`html{background:#dfe6f2;display:grid;place-items:center;height:100%}body{border-radius:16px;box-shadow:0 6px 20px #19234426;zoom:${Math.min(1,370/h)}}`});
 await page.screenshot({path:'store/screen-'+(i+1)+'.png'});
}
await browser.close();
