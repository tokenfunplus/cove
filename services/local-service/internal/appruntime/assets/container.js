"use strict";
const frame=document.querySelector("iframe");
const parentOrigin=document.documentElement.dataset.parentOrigin || location.origin;
addEventListener("message",event=>{
 if(!event.data||event.data.namespace!=="cove-spike")return;
 if(event.source===frame.contentWindow&&event.data.type!=="loaded")parent.postMessage(event.data,parentOrigin);
 else if(event.source===parent&&event.origin===parentOrigin)frame.contentWindow.postMessage(event.data,"*");
});
frame.addEventListener("load",()=>parent.postMessage({namespace:"cove-spike",type:"loaded"},parentOrigin));
