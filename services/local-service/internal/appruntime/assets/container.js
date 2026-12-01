"use strict";
const frame=document.querySelector("iframe");
addEventListener("message",event=>{
 if(!event.data||event.data.namespace!=="cove-spike")return;
 if(event.source===frame.contentWindow&&event.data.type!=="loaded")parent.postMessage(event.data,location.origin);
 else if(event.source===parent)frame.contentWindow.postMessage(event.data,"*");
});
frame.addEventListener("load",()=>parent.postMessage({namespace:"cove-spike",type:"loaded"},location.origin));
