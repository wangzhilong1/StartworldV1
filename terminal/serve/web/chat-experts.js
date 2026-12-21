/* chat-experts.js — 从 chat.js 拆分出的模块（经典 script，保持全局作用域，按 index.html 顺序加载） */
/* ---------- 专家召唤（读取本机 WorkBuddy 专家包，静态数据 experts-data.js） ----------
   用户点工具栏「🎭 召唤专家」，从已安装的专家包里选一位，其提示词作为角色设定注入
   每次请求的 system 消息最前面。专家随会话持久化；可随时取消回到默认助手。 */
const EXPERT_KEY = "ps_custom_experts_v1";            // 用户自定义专家（localStorage）
let EXPERT_LIST = [];                                 // 内置专家（来自 STARTWORLD_EXPERTS）
let CUSTOM_EXPERTS = [];                              // 自定义专家
let ACTIVE_EXPERT = null;                             // 当前召唤的专家 {id,name,profession,prompt,...}
try{ EXPERT_LIST = (window.STARTWORLD_EXPERTS && window.STARTWORLD_EXPERTS.experts) || []; }catch{}
try{ CUSTOM_EXPERTS = JSON.parse(localStorage.getItem(EXPERT_KEY) || "[]"); }catch{ CUSTOM_EXPERTS = []; }
function saveCustomExperts(){ try{ localStorage.setItem(EXPERT_KEY, JSON.stringify(CUSTOM_EXPERTS)); }catch{} }
function allExperts(){ return EXPERT_LIST.concat(CUSTOM_EXPERTS); }
function findExpert(id){ return allExperts().find(e => e.id === id) || null; }
const EXP_CATS = ["全部","产品","技术","运营","内容","法务","其他"];
function expCat(e){
  const s = [e.name, e.displayName, e.displayNameEn, e.profession, e.description].join(" ").toLowerCase();
  if(/专利|patent|法律|law|知产|知识产权|合规/.test(s)) return "法务";
  if(/产品|product|\bpm\b|创业|startup|opc|司南|知识/.test(s)) return "产品";
  if(/技术|engineer|开发|code|c\+\+|cpp|python|rag|全栈|架构|\bdev\b|programming|light/.test(s)) return "技术";
  if(/运营|operation|market|营销|增长|抖音|douyin|电商|ecommerce|seo|投放|短视频/.test(s)) return "运营";
  if(/内容|content|文案|写作|write|短剧|drama|storyboard|剧本|创作/.test(s)) return "内容";
  return "其他";
}
function expTitle(e){
  const d = (e.displayName || "").trim(), n = (e.name || "").trim();
  if(d && d !== n && !/^[a-z0-9_-]+$/i.test(d)) return d;
  const en = (e.displayNameEn || "").trim();
  if(en && !/^[a-z0-9_-]+$/i.test(en)) return en;
  const base = /[\u4e00-\u9fa5]/.test(d) ? d : (n || d);
  return base.replace(/[-_]+/g, " ").replace(/\b\w/g, c => c.toUpperCase()).trim() || n;
}
function expMark(e){
  const t = expTitle(e);
  return /[\u4e00-\u9fa5]/.test(t) ? t.slice(0, 1) : t.slice(0, 2).toUpperCase();
}
function expertBadgeText(){ return ACTIVE_EXPERT ? expTitle(ACTIVE_EXPERT) : ""; }
function setActiveExpert(id, persist){
  ACTIVE_EXPERT = id ? findExpert(id) : null;
  const b = document.getElementById("expert-btn");
  if(b){
    b.textContent = ACTIVE_EXPERT ? "◈ " + expertBadgeText() : "◇ 召唤专家";
    b.className = ACTIVE_EXPERT ? "expert-on" : "";
    b.title = ACTIVE_EXPERT ? `当前专家：${expertBadgeText()}（${ACTIVE_EXPERT.profession}）— 点击更换或取消` : "从本机已安装的专家包中召唤一位专家协助";
  }
  // 同步工作模式：composer「技能」按钮 + 上下文条专家徽章
  document.querySelectorAll('[data-wf="expert"]').forEach(x=>{
    x.classList.toggle("expert-on", !!ACTIVE_EXPERT);
    if(ACTIVE_EXPERT){
      x.textContent = "✧ " + expertBadgeText();
      x.title = "当前专家：" + expertBadgeText() + "（" + (ACTIVE_EXPERT.profession || "") + "）— 点击更换或取消";
    }else{
      x.textContent = "✧ 技能";
      x.title = "召唤专家";
    }
  });
  const chip = document.getElementById("wv-ctx-expert");
  if(chip){
    chip.hidden = !ACTIVE_EXPERT;
    const cn = chip.querySelector("#wv-ctx-expert-name");
    if(cn) cn.textContent = ACTIVE_EXPERT ? expertBadgeText() : "";
  }
  if(persist !== false) saveSession();
  if(typeof renderSummary === "function") renderSummary();
  if(typeof syncWorkContext === "function" && document.getElementById("wv-context")) syncWorkContext();
}

/* ---------- 自动命中专家：按本轮消息内容动态选对口专家 ----------
   规则：手动召唤（ACTIVE_EXPERT）始终优先；只有未手动召唤时才用自动命中。
   自动命中只写 AUTO_EXPERT，作用于本轮 system 提示词，不写会话、不改 ACTIVE_EXPERT。
   开关存 localStorage，默认开；用户可在专家面板关闭。 */
const AUTO_EXPERT_KEY = "ps_auto_expert_v1";
let AUTO_EXPERT_ON = true;
try{ const _v = localStorage.getItem(AUTO_EXPERT_KEY); if(_v !== null) AUTO_EXPERT_ON = (_v !== "0"); }catch{}
let AUTO_EXPERT = null;                                  // 本轮自动命中的专家（每轮 send() 重算）

/* 关键词表：命中数最多者胜出，平局取靠前规则（更具体/更通用按序）。
   注意 "前后端" 同时含 "前端"/"后端" 子串，故全栈规则排最前，平局时优先。 */
const AUTO_EXPERT_RULES = [
  {id:"fullstack-e2e-expert", kw:["前后端","全栈","端到端","联调","完整项目","从零搭","整个系统","一整套项目"]},
  {id:"java-arch-expert", kw:["java","spring","springboot","spring boot","maven","gradle","mybatis","jvm","springcloud","spring cloud","@restcontroller"]},
  {id:"python-fullstack-engineer", kw:["python","django","flask","fastapi","pandas","numpy","爬虫","pip install"]},
  {id:"c-cpp-expert", kw:["c++","cpp","c语言","qt","嵌入式","cmake","指针"]},
  {id:"frontend-engine-expert", kw:["前端","vue","react","angular","html","css","javascript","typescript","页面","样式","组件","ui","界面","布局","交互","浏览器","webpack","vite","tailwind","sass","less","dom"]},
  {id:"yj-fullstack-delivery-team", kw:["后端","api","接口","数据库","sql","服务端","微服务","redis","mq","rabbitmq","kafka","中间件"]},
  {id:"fullstack-dev-engineer", kw:["写代码","开发","重构","代码","debug","调试","功能","技术方案","实现","报错"]}
];
function autoPickExpert(text){
  if(!AUTO_EXPERT_ON || !text) return null;
  const s = String(text).toLowerCase();
  let best = null, bestN = 0;
  for(const r of AUTO_EXPERT_RULES){
    let n = 0;
    for(const k of r.kw) if(s.indexOf(k) >= 0) n++;
    if(n > bestN){ bestN = n; best = r.id; }
  }
  return best ? findExpert(best) : null;
}
/* 每轮发送前调用：手动召唤优先；否则按本轮文本算自动命中。返回本轮生效的专家（供 UI 提示）。 */
function setAutoExpertFor(text){
  if(ACTIVE_EXPERT){ AUTO_EXPERT = null; return null; }   // 手动召唤优先，自动让位
  AUTO_EXPERT = autoPickExpert(text);
  return AUTO_EXPERT;
}
function setAutoExpertOn(on){
  AUTO_EXPERT_ON = !!on;
  try{ localStorage.setItem(AUTO_EXPERT_KEY, AUTO_EXPERT_ON ? "1" : "0"); }catch{}
  if(!AUTO_EXPERT_ON) AUTO_EXPERT = null;
}

