import { useState } from "react";
import { createPortal } from "react-dom";
import { Cable, X, Image, Video, Music, Mic, Library, Folder, Copy, ShieldCheck, Plug } from "lucide-react";
import { agentSetupPrompt, imagePreference, mcpPermissions, type McpPolicy, type McpSettings } from "../../shared/local-mcp";
import { BRAND } from "../../shared/brand.generated";
import { api } from "../api";

import "./LocalMcp.css";

const icons = { image: Image, video: Video, music: Music, speech: Mic, library: Library, files: Folder };

function configs({address, token, command, script}: McpSettings) {
  const name = "studio_" + BRAND.backendPort;
  const headers = { Authorization: "Bearer " + token };
  const bridge = JSON.stringify({ mcpServers: { [name]: { command, args: [script, address], env: { CHATCANVAS_MCP_TOKEN: token } } } }, null, 2);
  return {
    Codex: '[mcp_servers.' + name + ']\nurl = "' + address + '"\nhttp_headers = { Authorization = "Bearer ' + token + '" }',
    WorkBuddy: bridge,
    "Cherry Studio": bridge,
    "Claude Desktop / stdio": bridge,
    OpenCode: JSON.stringify({mcp:{[name]:{type:"remote",url:address,headers}}},null,2),
    "通用 HTTP": JSON.stringify({mcpServers:{[name]:{type:"http",url:address,headers}}}, null, 2),
    "仅密钥": token,
  };
}

export function LocalMcp() {
  const [connect, setConnect] = useState(false);
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<McpSettings>();
  const [draft, setDraft] = useState<McpPolicy>();
  const [message, setMessage] = useState("");
  const [doubao, setDoubao] = useState(false);
  function copy(name: string, value: string) {
    void navigator.clipboard.writeText(value).then(() => setMessage("已复制 " + name), () => setMessage("无法写入剪贴板"));
  }
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(saved?.policy) !== JSON.stringify(draft);
  async function load(update?: McpPolicy, rotate = false) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const data = await api.localMcp(update,rotate);
      setSaved(data);
      setDraft(data.policy);
      if (update || rotate) setMessage(rotate ? "旧密钥已失效，请更新客户端配置" : "设置已保存");
    } catch (e) { setMessage(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  async function copyAgentSetup() {
    setBusy(true);
    try {
      const connection = await api.localMcp(undefined, false, true);
      await navigator.clipboard.writeText(agentSetupPrompt(connection));
      setMessage("已复制配置指令，粘贴给本机 Agent 即可");
    } catch { setMessage("复制失败，请确认服务已开启且剪贴板可用"); }
    finally { setBusy(false); }
  }
  const close = () => { if (!busy) { setOpen(false); setConnect(false); setDoubao(false); setDraft(undefined); setSaved(undefined); } };
  return <>
    <button className="secondary-button" onClick={() => {setOpen(true); void load();}}><Cable size={16}/>本地 MCP</button>
    {open && createPortal(<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget) close();}}
      onKeyDown={e=>{if(e.key==="Escape") close();}}>
      <div className="modal mcp-panel" role="dialog" aria-modal="true" aria-label="本地 MCP">
        <header className="modal-header"><strong><Cable size={18}/>本地 MCP 服务</strong>{saved && <small data-on={saved.policy.enabled}>{saved.policy.enabled ? "已开启" : "已关闭"}</small>}
          <button autoFocus className="icon-button" aria-label="关闭" onClick={close}><X size={17}/></button></header>
        <div className="mcp-content">
          {draft && saved && <>
            <nav aria-label="MCP 设置">
              <button aria-pressed={!connect} onClick={()=>setConnect(false)}><ShieldCheck size={15}/>服务与权限</button>
              <button aria-pressed={connect} onClick={()=>setConnect(true)}><Plug size={15}/>客户端接入</button>
            </nav>
            <section key={String(connect)}>
            {!connect ? <>
            <label className="mcp-row"><strong>允许本机 AI 客户端连接</strong>
              <button role="switch" aria-label="允许本机 AI 客户端连接" aria-checked={draft.enabled} onClick={()=>setDraft({...draft,enabled:!draft.enabled})}><span/></button>
            </label>
            <p>开启后可查询模型。持有密钥的客户端共享权限和任务记录，生成会消耗渠道额度。关闭服务不会撤销已提交的任务。</p>
            <h4>授权能力</h4>
            <div className="mcp-grid">
              {(Object.keys(mcpPermissions) as (keyof typeof mcpPermissions)[]).map(k=>{
                const Icon = icons[k];
                return <label key={k}><Icon size={16}/>{mcpPermissions[k]}<input type="checkbox" checked={draft[k]} onChange={e=>setDraft({...draft,[k]:e.target.checked})}/></label>;
              })}
            </div>
            {draft.files && <div><button className="secondary-button" onClick={async()=>{
              const directory = await api.pickDirectory("授权 MCP 导入和导出的目录");
              if (directory) setDraft({...draft,directory});
            }}>选择目录</button> <span style={{overflowWrap:"anywhere"}}>{draft.directory || "尚未选择"}</span>
              <p className="modal-lead">可导入此目录和子目录下的媒体文件，导出仅写入根目录。建议使用独立素材文件夹。</p></div>}
            <label className="mcp-row mcp-limit">最大并发任务数<select value={draft.concurrency} onChange={e=>setDraft({...draft,concurrency:Number(e.target.value)})}>
              {[1,2,3,4,5,6,7,8].map(n=><option key={n}>{n}</option>)}</select></label>
            {import.meta.env.DEV ? <p className="modal-lead">开发版服务随开发进程运行，关闭窗口后不驻留托盘。</p> :
              <label className="mcp-row"><input type="checkbox" checked={draft.background} onChange={e=>setDraft({...draft,background:e.target.checked})}/> 服务开启时关闭窗口后驻留托盘</label>}
            </> : !saved.policy.enabled || dirty ? <div className="mcp-empty"><Plug size={24}/><strong>{dirty ? "请先保存设置" : "请先开启本地服务"}</strong><button className="secondary-button" onClick={()=>setConnect(false)}>返回服务与权限</button></div> : <>
              <strong>通过 Agent 快速配置</strong><div className="mcp-actions">
                <button type="button" className="primary-button" disabled={busy} onClick={() => void copyAgentSetup()}><Copy size={14}/>复制配置指令</button>
                {saved.policy.image && <button className="secondary-button" onClick={() => copy("生图偏好，粘贴给已连接的 Agent 即可", imagePreference(saved.address))}>复制生图偏好</button>}
              </div>
              <p>仅发给有本机配置权限的可信 Agent。指令含本机路径，桥接程序从本地文件读取密钥。关闭服务或重置密钥后需重新复制。</p>
              <h4>手动接入 · 点击复制对应配置</h4>
              <button className="mcp-address" onClick={()=>copy("服务地址", saved.address)}><code>{saved.address}</code><Copy size={14}/></button>
              <div className="mcp-grid">
                {Object.entries(configs(saved)).map(([name,value])=><button className="secondary-button" key={name}
                  onClick={() => copy(name, value)}>{name}<Copy size={13}/></button>)}
                <button className="secondary-button" aria-expanded={doubao} onClick={() => setDoubao(!doubao)}>豆包工作</button>
              </div>
              {doubao && <div className="settings-section">
                <strong>豆包工作 · 自定义连接器</strong>
                <p className="modal-lead">选择 STDIO，命令、参数和环境变量分别粘贴。参数每行一项，环境变量名为 CHATCANVAS_MCP_TOKEN，值用「仅密钥」。需要支持本地连接器的桌面版本。</p>
                <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                  <button className="secondary-button" onClick={() => copy("命令", saved.command)}>复制命令</button>
                  <button className="secondary-button" onClick={() => copy("参数", [saved.script, saved.address].join("\n"))}>复制参数</button>
                  <button className="secondary-button" onClick={() => copy("环境变量", "CHATCANVAS_MCP_TOKEN=" + saved.token)}>复制环境变量</button>
                </div>
              </div>}
              <p className="modal-lead">配置包含本地密钥，请勿公开。修改权限后重新连接客户端。关闭服务不会撤销已提交的任务。</p>
              <button className="mcp-reset" disabled={busy} onClick={()=>{if(window.confirm("重置将断开全部客户端。原任务仍在语布中保留，新密钥不会继承任务查询权限。继续吗？")) void load(undefined,true);}}>重置密钥</button>
            </>}
            </section>
          </>}
          {!saved && !busy && <button className="secondary-button" onClick={()=>void load()}>重新读取设置</button>}
        </div>
        <footer className="modal-footer"><div role="status">{busy ? "正在处理…" : message || (dirty ? "有未保存的更改" : "")}</div><button className="secondary-button" onClick={close}>关闭</button>
          {!connect && <button className="primary-button" disabled={!dirty || busy || (draft?.files && !draft.directory)}
            onClick={()=>void load(draft)}>保存设置</button>}</footer>
      </div>
    </div>,document.body)}
  </>;
}
