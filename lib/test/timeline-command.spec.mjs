import test from 'node:test'
import assert from 'node:assert/strict'

let seqNo = 0
const task = (id,status,extra={}) => ({id,parent:null,title:id,description:'brief',status,done:status==='done'?[1,1]:[0,1],timeShare:1,note:'note',details:'details',updatedAt:20,priority:null,history:['private'],...extra})
const active = {id:'now',title:'当前任务',description:'当前范围',createdAt:10,tasks:[task('worked','done',{history:[{at:2,note:'完成',progress:1,status:'done'}]}),task('next','active')]}
const previous = {id:'past',title:'以前任务',description:'',createdAt:1,tasks:[task('prior','done')]}
const report={id:'r',level:1,start:1,end:20,level:1,contextSeq:10,children:['private'],source:'model',toolCount:0,covered:0,policy:'p',summary:{progress:['已完成一步'],uncertainties:['考虑回落'],userActions:['检查结果'],extra:'private'},private:'hidden'}
const timeline = {trees:[previous,active],activeTreeId:'now',reports:[report],annotations:['now','past'].map(tree=>({target:{kind:'task',tree,task:'worked'},reply:{text:'已核对'}})),error:null}
async function harness(available=true, options={}) {
  let cmdFetch = null
  const conn = {fetch:{register:(r)=>{if(r.path==='/api/dsh-console/cmd')cmdFetch=r.fetch;return ()=>{}}}}
  const ctl = {
    projections: async () => ({asOfSeq:0,values:{goal:options.goal,title:'t',turnOutline:[],timeline:available?timeline:undefined,...(options.running?{turnBoundary:{openTurnStartSeq:1}}:{})}}),
    prompt: options.prompt,
    page: async () => ({records:[]}),
    list: async () => ({items:[]}),
  }
  const ctx = {get:(n)=>n==='agents'?{get:()=>options.agent}:n==='goals'?{get:()=>options.liveGoal}:n==='connection'?conn:n==='sessionController'?ctl:null,on:()=>()=>{},effect:()=>()=>{}, timeline: options.timeline}
  const mod=await import('../index.js?t='+(++seqNo)+'-'+Math.random())
  mod.apply(ctx,{port:0})
  assert.ok(cmdFetch)
  const call=async(op,payload)=>{
    const r=await cmdFetch(new Request('http://x',{method:'POST',body:JSON.stringify({op,payload})}))
    return r.json()
  }
  return {call}
}
test('目标目录读取新版嵌套目标、实时激活态和旧版扁平字段', async()=>{
  const goal={id:'g',revision:3,objective:'继续当前目标',phase:'active',maxGoalRounds:25}
  const projection={goal,roundsStarted:4}
  const query=async options=>{const {call}=await harness(true,options);return (await call('slashCatalog',{sessionId:'s'})).result}
  const live={session:{id:'s'}}
  const read=async (activation,revision=3)=>query({goal:projection,agent:live,liveGoal:{...goal,activation,revision}})
  assert.deepEqual((await read('disarmed')).goal,{objective:goal.objective,phase:'active',rounds:4,maxRounds:25,activation:'disarmed'})
  assert.equal((await read('armed')).goal.activation,'armed')
  assert.equal((await read('armed',2)).goal.activation,'')
  assert.equal((await query({goal:projection})).goal.activation,'disarmed')
  assert.equal((await query({goal:{...goal,activation:'armed'}})).goal.activation,'armed')
  assert.equal((await query({goal:null})).goal,null)
})
test('详情摘要与时间线命令来自桌面同一投影，详情不夹带历史', async()=>{
  const {call}=await harness()
  const d=await call('detail',{sessionId:'s'})
  assert.deepEqual(d.result.timeline,{id:'now',title:'当前任务',description:'当前范围',status:'active',progress:0.5,active:0.5,done:1,total:2,updatedAt:20})
  assert.ok(!JSON.stringify(d.result.timeline).includes('history'))
  const t=await call('timeline',{sessionId:'s'})
  assert.equal(t.result.available,true)
  assert.equal(t.result.selectedTree,'now')
  assert.deepEqual(t.result.trees.map(x=>x.id),['past','now'])
  assert.deepEqual(t.result.tasks.map(x=>x.id),['worked','next'])
  assert.equal(t.result.reports[0].end,20)
  assert.deepEqual(t.result.reports[0].summary,undefined)
  assert.deepEqual(t.result.reports[0].progress,['已完成一步'])
  assert.ok(!JSON.stringify(t.result).includes('private'))
})
test('查看历史树只改变选择的树，详情继续显示当前活动树', async()=>{
  const {call}=await harness()
  const t=await call('timeline',{sessionId:'s',timelineTree:'past'})
  assert.equal(t.result.selectedTree,'past')
  assert.deepEqual(t.result.tasks.map(x=>x.id),['prior'])
  assert.equal((await call('detail',{sessionId:'s'})).result.timeline.id,'now')
  const missing=await call('timeline',{sessionId:'s',timelineTree:'missing'})
  assert.equal(missing.result.selectedTree,'')
  assert.deepEqual(missing.result.tasks,[])
})
test('旧桌面没有时间线投影：详情不新增摘要，命令明确不可用', async()=>{
  const {call}=await harness(false)
  assert.equal((await call('detail',{sessionId:'s'})).result.timeline,null)
  const t=await call('timeline',{sessionId:'s'})
  assert.deepEqual(t.result,{available:false,selectedTree:'',trees:[],tasks:[],reports:[]})
})
test('缺少 sessionId 的命令报错且不访问投影', async()=>{
  const {call}=await harness()
  const t=await call('timeline',{sessionId:''})
  assert.equal(t.ok,false)
})
test('继续操作保存真实控制需求，带引用投递给运行中会话并回写送达', async()=>{
  const edits=[], prompts=[]
  const id='note-0123456789abcdef'
  const annotation={id,target:{kind:'tree',tree:'now'},text:'继续所选范围内的任务，保留进度。先检查阻塞依赖，再将可执行叶任务设为进行中。',control:{action:'resume',delivery:'sending',outcome:null}}
  const timelineSvc={edit:async input=>{edits.push(input); return input.action==='delivery'?{action:'delivery'}:{action:'control',annotation,dispatch:true,context:{target:annotation.target,treeTitle:'当前任务',taskTitle:null}}}}
  const {call}=await harness(true,{timeline:timelineSvc,running:true,prompt:async request=>{prompts.push(request);return {accepted:true}}})
  const r=await call('timeline-control',{sessionId:'s',timelineTree:'now',timelineAction:'resume'})
  assert.equal(r.ok,true); assert.equal(r.result.dispatched,true); assert.equal(r.result.delivery,'accepted')
  assert.equal(edits[0].action,'control'); assert.equal(edits[0].intent,'resume'); assert.deepEqual(edits[0].target,{kind:'tree',tree:'now'}); assert.match(edits[0].id,/^note-[0-9a-f]{16}$/)
  assert.equal(edits[1].action,'delivery'); assert.equal(edits[1].delivery,'accepted')
  assert.equal(prompts.length,1); assert.equal(prompts[0].mode,'steer'); assert.equal(prompts[0].sessionId,'s')
  const text=prompts[0].content[0].text; assert.match(text,/^时间线 · 工作控制\n\n计划: 当前任务 \(now\)\n回复引用: note-0123456789abcdef/); assert.ok(text.includes('timeline_reply'))
})
test('空闲时排队；投递失败只记unknown；已有待确认请求不二次发送', async()=>{
  const edits=[], prompts=[]
  const annotation={id:'note-0123456789abcdef',target:{kind:'tree',tree:'now'},text:'暂停请求',control:{action:'pause',delivery:'sending',outcome:null}}
  const timelineSvc={edit:async input=>{edits.push(input); return input.action==='delivery'?{action:'delivery'}:{action:'control',annotation,dispatch:true,context:{target:annotation.target}}}}
  const {call}=await harness(true,{timeline:timelineSvc,prompt:async request=>{prompts.push(request);throw new Error('admission uncertain')}})
  const r=await call('timeline-control',{sessionId:'s',timelineTree:'now',timelineAction:'pause'})
  assert.equal(r.ok,true); assert.equal(prompts[0].mode,'queue'); assert.equal(r.result.delivery,'unknown'); assert.equal(edits.at(-1).delivery,'unknown')
  const replay=[]
  const pending={edit:async input=>{replay.push(input);return {action:'control',annotation,dispatch:false,context:{target:annotation.target}}}}
  const again=await harness(true,{timeline:pending,prompt:async()=>{throw new Error('must not send')}})
  const second=await again.call('timeline-control',{sessionId:'s',timelineTree:'now',timelineAction:'pause'})
  assert.equal(second.result.dispatched,false); assert.equal(replay.length,1)
})
test('无效控制动作或树直接拒绝，不写时间线也不发送消息', async()=>{
  const edits=[]; let sent=0
  const {call}=await harness(true,{timeline:{edit:async x=>{edits.push(x);return x}},prompt:async()=>{sent++;return {accepted:true}}})
  assert.equal((await call('timeline-control',{sessionId:'s',timelineTree:'now',timelineAction:'delete'})).ok,false)
  assert.equal((await call('timeline-control',{sessionId:'s',timelineTree:'',timelineAction:'resume'})).ok,false)
  assert.equal(edits.length,0); assert.equal(sent,0)
})

test('单项已完成仍可查，历史与讨论只属于选定树的任务',async()=>{
  const {call}=await harness(); const ref={sessionId:'s',timelineTree:'now',taskId:'worked'}
  const d=(await call('timeline-task',ref)).result
  assert.equal(d.task.status,'done');assert.equal(d.steps,'1 / 1');assert.equal(d.weight,1)
  assert.deepEqual(d.discussions.map(x=>x.reply),['已核对']);assert.equal(d.history[0].note,'完成')
  assert.equal((await call('timeline-task',{...ref,timelineTree:'past'})).ok,false)
  assert.equal((await call('timeline-task',{...ref,taskId:''})).ok,false)
})
test('任务优先级、讨论和控制仅针对指定任务',async()=>{
  const edits=[],messages=[]; const {call}=await harness(true,{timeline:{edit:async e=>{edits.push(e);return {action:e.action,annotation:{...e,control:{action:e.intent}},dispatch:true}}},prompt:async req=>{messages.push(req.content[0].text);return {accepted:true}}})
  const ref={sessionId:'s',timelineTree:'now',taskId:'next'}
  for(const [timelineAction,text] of [['priority','P1'],['annotate','检查结果'],['pause','']]) assert.equal((await call('timeline-task',{...ref,timelineAction,text})).result.delivery,'accepted')
  assert.equal(edits[0].task,'next');assert.equal(edits[0].priority,'P1');assert.equal(messages.length,2)
  for(const e of edits.slice(1,3))assert.deepEqual(e.target,{kind:'task',tree:'now',task:'next'})
  assert.ok(messages.every(t=>t.includes('任务: next')&&t.includes('timeline_reply')))
})
