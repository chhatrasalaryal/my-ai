'use strict';
/* Talks to the AI providers. Holds no keys: the caller passes them in. */
const Engine=(()=>{
const G='https://generativelanguage.googleapis.com/v1beta';
const BASE={openrouter:'https://openrouter.ai/api/v1',groq:'https://api.groq.com/openai/v1'};
// Characters of history each provider's free plan can take comfortably.
const BUDGET={gemini:400000,openrouter:160000,groq:14000};
const PREFER={
  gemini:['gemini-4-hydrogen','gemini-3.8-flash','gemini-3.6-flash','gemini-3.5-flash-lite','gemini-3.1-flash-lite','gemini-2.5-flash-lite'],
  openrouter:['glm','deepseek','kimi','qwen','nemotron','gpt-oss','gemma'],
  groq:['openai/gpt-oss-120b','qwen','openai/gpt-oss-20b']};
const TOOLS=[
 {name:'web_search',description:'Search the web for current facts, news, prices, or anything that may have changed. Returns a summary and source links.',parameters:{type:'object',properties:{query:{type:'string'}},required:['query']}},
 {name:'read_page',description:'Read the text of a web page. Only works for links the user gave or that a search returned.',parameters:{type:'object',properties:{url:{type:'string'}},required:['url']}},
 {name:'run_javascript',description:'Run JavaScript for exact arithmetic, dates, statistics or data processing. No network. Use console.log or return for the result.',parameters:{type:'object',properties:{code:{type:'string'}},required:['code']}},
 {name:'save_memory',description:'Remember one lasting fact about the user, only when they ask you to remember it. Never save passwords, card, account or ID numbers.',parameters:{type:'object',properties:{fact:{type:'string'}},required:['fact']}}];
class ApiError extends Error{constructor(status,msg){super(msg);this.status=status}}
async function check(r){
  if(r.ok)return r;
  let m='';try{const j=await r.json();const e=Array.isArray(j)?j[0].error:j.error;m=(e&&(e.message||e))||''}catch{}
  throw new ApiError(r.status,String(m||'Request failed').slice(0,300));
}
const gHead=k=>({'Content-Type':'application/json','x-goog-api-key':k});
const oHead=k=>({'Content-Type':'application/json',Authorization:'Bearer '+k});

async function listModels(p,key){
  if(p==='gemini'){
    const j=await(await check(await fetch(G+'/models?pageSize=1000',{headers:gHead(key)}))).json();
    const ids=(j.models||[]).filter(m=>(m.supportedGenerationMethods||[]).includes('generateContent')).map(m=>m.name.replace('models/',''))
      .filter(i=>/^gemini-/.test(i)&&!/image|tts|audio|live|embed|robot|computer|decision|pro|carbon|neon|argon|latest/.test(i));
    return rank(p,ids);
  }
  if(p==='openrouter'){
    // The model list is public, so check the key separately.
    await check(await fetch(BASE.openrouter+'/key',{headers:oHead(key)}));
    const j=await(await check(await fetch(BASE.openrouter+'/models'))).json();
    return rank(p,j.data.filter(m=>m.id.endsWith(':free')&&(m.supported_parameters||[]).includes('tools')).map(m=>m.id));
  }
  const j=await(await check(await fetch(BASE.groq+'/models',{headers:oHead(key)}))).json();
  return rank(p,j.data.map(m=>m.id).filter(i=>/gpt-oss-\d|qwen|llama-[34]|kimi|glm|deepseek/.test(i)&&!/guard|safeguard/.test(i)));
}
function rank(p,ids){
  const s=i=>{const n=PREFER[p].findIndex(x=>p==='gemini'?i===x:i.includes(x));return n<0?99:n};
  return [...ids].sort((a,b)=>s(a)-s(b)||a.localeCompare(b));
}
async function* sse(r){
  const rd=r.body.getReader(),d=new TextDecoder();let b='';
  for(;;){
    const{done,value}=await rd.read();
    b+=done?d.decode()+'\n':d.decode(value,{stream:true});
    let i;while((i=b.indexOf('\n'))>=0){const l=b.slice(0,i).trim();b=b.slice(i+1);
      if(l.startsWith('data:')){const t=l.slice(5).trim();if(t==='[DONE]')return;if(t){let j;try{j=JSON.parse(t)}catch{continue}yield j}}}
    if(done)return;
  }
}
/* Keep the newest messages that fit; always keep the last one. */
function trim(msgs,p){
  let left=BUDGET[p];const out=[];
  for(let i=msgs.length-1;i>=0;i--){
    const m=msgs[i];let text=m.text||'';
    for(const f of m.files||[])if(f.text)text+=`\n\n<file name="${f.name}">\n${f.text}\n</file>`;
    if(text.length>left){if(out.length)break;text=text.slice(0,left)+'\n[cut to fit this model]'}
    left-=text.length;out.unshift({role:m.role,text,files:(m.files||[]).filter(f=>f.data)});
  }
  while(out.length>1&&out[0].role==='assistant')out.shift();
  return out;
}
async function gemini(o){
  const contents=trim(o.messages,'gemini').map(m=>({role:m.role==='assistant'?'model':'user',
    parts:[...m.files.map(f=>({inlineData:{mimeType:f.mime,data:f.data}})),{text:m.text||' '}]}));
  let think=o.think;
  for(let step=0;step<8;step++){
    const body={systemInstruction:{parts:[{text:o.system}]},contents};
    if(step<7&&o.tools.length)body.tools=[{functionDeclarations:o.tools}];
    if(think)body.generationConfig={thinkingConfig:/^gemini-2/.test(o.model)?{thinkingBudget:16000}:{thinkingLevel:'high'}};
    let r;
    try{r=await check(await fetch(`${G}/models/${o.model}:streamGenerateContent?alt=sse`,{method:'POST',headers:gHead(o.key),body:JSON.stringify(body),signal:o.signal}))}
    catch(e){if(e.status===400&&think&&/think/i.test(e.message)){think=false;step--;continue}throw e}
    const parts=[];let why='';
    for await(const j of sse(r)){
      if(j.error)throw new ApiError(j.error.code||500,j.error.message);
      if(j.promptFeedback?.blockReason)throw new ApiError(422,'The model declined this request.');
      const c=j.candidates?.[0];if(c?.finishReason)why=c.finishReason;
      for(const x of c?.content?.parts||[]){parts.push(x);if(x.text&&!x.thought)o.onText(x.text)}
    }
    const calls=parts.filter(x=>x.functionCall).map(x=>x.functionCall);
    if(!calls.length){if(!parts.some(x=>x.text&&!x.thought))throw new ApiError(502,'Empty answer'+(why?` (${why})`:''));return}
    // Return the parts untouched: newer models need their thought signatures back.
    contents.push({role:'model',parts});
    const back=[];
    for(const c of calls){const res=await o.runTool(c.name,c.args||{});
      back.push({functionResponse:{...(c.id?{id:c.id}:{}),name:c.name,response:{result:res.slice(0,30000)}}})}
    contents.push({role:'user',parts:back});
  }
}
async function openai(o){
  const p=o.provider;
  const msgs=[{role:'system',content:o.system},...trim(o.messages,p).map((m,i,all)=>{
    // An older attachment this provider cannot open should not block a new question.
    if(i<all.length-1){const ok=m.files.filter(f=>p==='openrouter'&&f.mime.startsWith('image/'));
      if(ok.length<m.files.length)m={...m,files:ok,text:m.text+'\n[An earlier attachment is not visible to this model]'}}
    if(!m.files.length)return{role:m.role,content:m.text};
    if(m.files.some(f=>!f.mime.startsWith('image/')))throw new ApiError(415,'PDFs need a Gemini model.');
    if(p==='groq')throw new ApiError(415,'Pictures need a Gemini or OpenRouter model.');
    return{role:m.role,content:[{type:'text',text:m.text||' '},...m.files.map(f=>({type:'image_url',image_url:{url:`data:${f.mime};base64,${f.data}`}}))]};
  })];
  let think=o.think;
  for(let step=0;step<8;step++){
    const body={model:o.model,messages:msgs,stream:true};
    if(step<7&&o.tools.length)body.tools=o.tools.map(t=>({type:'function',function:t}));
    if(think){if(p==='openrouter')body.reasoning={effort:'high'};else body.reasoning_effort='high'}
    let r;
    try{r=await check(await fetch(BASE[p]+'/chat/completions',{method:'POST',headers:oHead(o.key),body:JSON.stringify(body),signal:o.signal}))}
    catch(e){if(e.status===400&&think&&/reason/i.test(e.message)){think=false;step--;continue}throw e}
    let text='';const calls=[];const details=[];
    for await(const j of sse(r)){
      if(j.error)throw new ApiError(+j.error.code||500,j.error.message||'Provider error');
      const d=j.choices?.[0]?.delta;if(!d)continue;
      if(d.content){text+=d.content;o.onText(d.content)}
      if(d.reasoning_details)details.push(...d.reasoning_details);
      for(const c of d.tool_calls||[]){const t=calls[c.index??0]??={id:'',type:'function',function:{name:'',arguments:''}};
        if(c.id)t.id=c.id;if(c.function?.name)t.function.name=c.function.name;if(c.function?.arguments)t.function.arguments+=c.function.arguments}
    }
    const list=calls.filter(Boolean);
    if(!list.length){if(!text)throw new ApiError(502,'Empty answer');return}
    msgs.push({role:'assistant',content:text||null,tool_calls:list,...(details.length?{reasoning_details:details}:{})});
    for(const c of list){let a={};try{a=JSON.parse(c.function.arguments||'{}')}catch{}
      const res=await o.runTool(c.function.name,a);
      msgs.push({role:'tool',tool_call_id:c.id,content:res.slice(0,p==='groq'?5000:20000)})}
  }
}
const chat=o=>o.provider==='gemini'?gemini(o):openai(o);

/* Google search through a free Gemini model, then Wikipedia as a backup. */
async function search(query,key,signal){
  if(key)for(const m of ['gemini-2.5-flash-lite','gemini-2.5-flash']){
    try{
      const j=await(await check(await fetch(`${G}/models/${m}:generateContent`,{method:'POST',headers:gHead(key),signal,
        body:JSON.stringify({contents:[{role:'user',parts:[{text:'Search the web and report the facts found, with dates and figures: '+query}]}],tools:[{google_search:{}}]})}))).json();
      const c=j.candidates?.[0],text=(c?.content?.parts||[]).filter(x=>!x.thought).map(x=>x.text||'').join('');
      const sources=(c?.groundingMetadata?.groundingChunks||[]).filter(x=>x.web).map(x=>({title:x.web.title||'Source',url:x.web.uri}));
      if(text&&sources.length)return{text,sources,via:'Google'};
    }catch(e){if(e.name==='AbortError')throw e}
  }
  const u='https://en.wikipedia.org/w/api.php?'+new URLSearchParams({action:'query',generator:'search',gsrsearch:query,gsrlimit:4,prop:'extracts|info',exintro:1,explaintext:1,inprop:'url',format:'json',origin:'*'});
  const j=await(await check(await fetch(u,{signal}))).json();
  const pages=Object.values(j.query?.pages||{}).sort((a,b)=>a.index-b.index);
  return{via:'Wikipedia',text:pages.map(x=>`${x.title}: ${(x.extract||'').slice(0,1500)}`).join('\n\n')||'Nothing found.',sources:pages.map(x=>({title:x.title+' (Wikipedia)',url:x.fullurl}))};
}
async function readPage(url,signal){
  const r=await check(await fetch('https://r.jina.ai/'+url,{signal}));
  return(await r.text()).slice(0,30000);
}
return{listModels,chat,search,readPage,TOOLS,ApiError};
})();
