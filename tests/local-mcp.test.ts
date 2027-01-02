import { afterEach, beforeEach, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { createApp } from "../src/server/app";
import { defaultMcpPolicy } from "../src/shared/local-mcp";
import { buildCapabilityAliases } from "../src/server/capabilities";

let dir: string, root: string, app: ReturnType<typeof createApp>["app"], ctx: ReturnType<typeof createApp>["context"];
let token = "";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");
const settings = (body:object) => request(app).post("/api/local-mcp/settings").set("Authorization","Bearer test-admin").send(body);
const rpc = (method:string,params:object={}) => request(app).post("/mcp").set("Authorization","Bearer "+token)
  .send({jsonrpc:"2.0",id:1,method,params});
const call = async (name:string,args:object={}) => (await rpc("tools/call",{name,arguments:args}).expect(200)).body.result;
const data = (r:any) => {expect(r?.isError,r?.content?.[0]?.text).toBeFalsy();return JSON.parse(r.content[0].text);};
async function enable(patch:object={}) {
  const res = await settings({update:{...defaultMcpPolicy,enabled:true,...patch}}).expect(200);
  token = res.body.data.token;
}
beforeEach(async()=>{
  vi.stubEnv("CHATCANVAS_MCP_ADMIN","test-admin");
  dir=await fs.mkdtemp(path.join(os.tmpdir(),"cc-mcp-"));
  root=await fs.realpath(await fs.mkdtemp(path.join(dir,"media-")));
  ({app,context:ctx}=createApp({dataDir:dir}));
});
afterEach(async()=>{vi.unstubAllEnvs();ctx.db.close();await fs.rm(dir,{recursive:true,force:true});});

it("默认关闭，管理密钥与调用密钥隔离，拒绝网页来源和旧令牌",async()=>{
  await rpc("ping").expect(404);
  await request(app).post("/api/local-mcp/settings").send({}).expect(403);
  await enable();
  await request(app).post("/mcp").send({}).expect(401);
  await rpc("ping").set("Origin","https://example.org").expect(403);
  await rpc("ping").set("Host","example.org").expect(403);
  await request(app).post("/api/local-mcp/settings").set("Authorization","Bearer "+token).send({}).expect(403);
  expect((await rpc("initialize")).body.result.protocolVersion).toBe("2025-11-25");
  await request(app).post("/mcp").set("Authorization","Bearer "+token).send({jsonrpc:"2.0",method:"notifications/initialized"}).expect(202);
  expect((await rpc("tools/list")).body.result.tools.some((t:any)=>t.name.startsWith("generate_"))).toBe(false);
  await settings({rotate:true}).expect(200);
  await rpc("ping").expect(401);
});

it("从授权目录导入、返回预览、禁止越界和覆盖，密钥轮换后隔离旧素材",async()=>{
  await enable({files:true,directory:root,background:true});
  await fs.writeFile(path.join(root,"test.png"),png);
  expect((await call("asset_import",{path:"../test.png"})).isError).toBe(true);
  const {assetId}=data(await call("asset_import",{path:"test.png"}));
  const preview=await call("asset_get",{assetId});
  expect(preview.content[1].type).toBe("image");
  expect(data(await call("asset_search"))[0].assetId).toBe(assetId);
  const exported=data(await call("asset_export",{assetId}));
  expect(await fs.readFile(exported.path)).toEqual(png);
  expect((await call("asset_export",{assetId})).isError).toBe(true);
  token=(await settings({rotate:true})).body.data.token;
  expect((await call("asset_get",{assetId})).isError).toBe(true);
  await enable({library:true});
  expect(data(await call("asset_search"))[0].assetId).toBe(assetId);
  await expect(fs.stat(path.join(dir,"mcp-background"))).rejects.toThrow();
});

it("四类生成共享模型别名与任务系统，保留首帧并隔离任务取消",async()=>{
  await enable({image:true,video:true,music:true,speech:true,files:true,directory:root});
  expect((await rpc("tools/list")).body.result.tools).toHaveLength(14);
  await fs.writeFile(path.join(root,"test.png"),png);
  const {assetId}=data(await call("asset_import",{path:"test.png"}));
  const create=vi.spyOn(ctx.runner,"create").mockImplementation(async(input,_uploads,_mask,_library,_owner,scope,id)=>{
    ctx.db.createTask({id:id!,model:input.model,prompt:input.prompt,input:{},channelId:input.channelId,agentOperationId:scope,status:"succeeded"});
    return ctx.db.getTaskView(id!)!;
  });
  for (const [kind,adapterType,model] of [["video","seedance-video","sd-2.5"],["image","openai-images","gpt-image-2"],["music","suno-music","suno_damobi_music"],["speech","gemini-tts","gemini-tts"]] as const) {
    await request(app).post("/api/channels").send({name:kind,baseUrl:"http://127.0.0.1:1",adapterType,authType:"none",
      authHeaderName:"",secretEnv:"",endpoint:"/mock",models:[model],enabled:true,allowPrivateNetwork:true}).expect(201);
    const alias=buildCapabilityAliases(ctx.db.listChannels()).find(a=>a.model===model)!.alias;
    const args={model:alias,prompt:"测试",requestId:randomUUID(),...(kind==="video" && {
      parameters:{seedanceVideoMode:"first-frame"},references:[{assetId,role:"first_frame"}]})};
    const before = create.mock.calls.length;
    expect((await call("generate_"+kind,{...args, model:alias+"-999",requestId:randomUUID()})).isError).toBe(true);
    expect(create).toHaveBeenCalledTimes(before);
    const state=data(await call("generate_"+kind,args));
    expect(state.status).toBe("succeeded");
    expect(data(await call("generate_"+kind,args)).taskId).toBe(state.taskId);
    expect((await call("generate_"+kind,{...args,prompt:"不同"})).isError).toBe(true);
    expect(ctx.db.getTaskView(state.taskId)?.viaMcp).toBe(true);
  }
  expect(create).toHaveBeenCalledTimes(4);
  const init = (await rpc("initialize")).body.result;
  expect(init.instructions).toContain("generate_image");
  const spec = (await rpc("tools/list")).body.result.tools.find((t:any)=>t.name==="generate_image");
  expect(spec.description).toContain("海报");
  expect(spec.inputSchema.required).not.toContain("model");
  await request(app).post("/api/channels").send({name:"other",baseUrl:"http://127.0.0.1:1",adapterType:"openai-images",authType:"none",
    authHeaderName:"",secretEnv:"",endpoint:"/mock",models:["gpt-image-1"],enabled:true,allowPrivateNetwork:true}).expect(201);
  const simple = {prompt:"画一只猫",requestId:randomUUID()};
  expect((await call("generate_image",simple)).isError).toBe(true);
  expect(create).toHaveBeenCalledTimes(4);
  const preferred = buildCapabilityAliases(ctx.db.listChannels()).find(a=>a.model==="gpt-image-1")!;
  ctx.db.setSetting("agentDefaultImageAlias",preferred.alias);
  expect(data(await call("generate_image",simple)).model).toBe("gpt-image-1");
  await request(app).post("/api/channels").send({name:"mj",baseUrl:"http://127.0.0.1:1",adapterType:"midjourney",authType:"none",
    authHeaderName:"",secretEnv:"",endpoint:"/mj/submit/imagine",models:["mj_imagine"],enabled:true,allowPrivateNetwork:true}).expect(201);
  const mj = buildCapabilityAliases(ctx.db.listChannels()).find(a=>a.model==="mj_imagine")!;
  const generate = (model: string, version: string) => call("generate_image", {prompt:"MJ", model, requestId:randomUUID(),
    parameters:{midjourneyVersion:version}});
  expect((await generate(preferred.alias, "9")).isError).toBe(true);
  expect((await generate(mj.alias, "999")).isError).toBe(true);
  expect(data(await generate(mj.alias, "9")).status).toBe("succeeded");
  expect(create.mock.calls.at(-1)?.[0].midjourneyVersion).toBe("9");
  await enable({video:true});
  expect((await rpc("initialize")).body.result.instructions).toBeUndefined();
  expect((await rpc("tools/call",{name:"generate_image",arguments:simple})).body.error.code).toBe(-32602);
  expect(create.mock.calls[0]![0].seedanceVideoMedia?.[0]?.role).toBe("first_frame");
  expect((await call("task_cancel",{taskId:randomUUID()})).isError).toBe(true);
});

it("本地模拟上游只接收一次生图，超时等待后可继续取回图片",async()=>{
  let hits=0;
  const server=http.createServer((req,res)=>{
    hits++; req.resume();
    setTimeout(()=>{res.setHeader("Content-Type","application/json");res.end(JSON.stringify({data:[{b64_json:png.toString("base64")}]}));},1300);
  });
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  try {
    const address=server.address() as {port:number};
    await enable({image:true,concurrency:1});
    await request(app).post("/api/channels").send({name:"image",baseUrl:"http://127.0.0.1:"+address.port,adapterType:"openai-images",authType:"none",
      authHeaderName:"",secretEnv:"",endpoint:"/v1/images/generations",models:["gpt-image-2"],enabled:true,allowPrivateNetwork:true}).expect(201);
    const args={prompt:"测试",requestId:randomUUID()};
    const {taskId}=data(await call("generate_image",args));
    expect(data(await call("generate_image",args)).taskId).toBe(taskId);
    expect((await call("generate_image",{...args,requestId:randomUUID()})).isError).toBe(true);
    expect(data(await call("task_wait",{taskId,seconds:1})).status).not.toBe("succeeded");
    const done=data(await call("task_wait",{taskId,seconds:5}));
    expect(done.status).toBe("succeeded");
    expect(done.assets[0].path).toBeTruthy();
    expect(hits).toBe(1);
  } finally {server.close();}
},15000);

it("Agent 配置指令不含明文密钥，重置后旧凭据文件失效",async()=>{
  const { agentSetupPrompt } = await import("../src/shared/local-mcp");
  await enable();
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const info = (await request(server).post("/api/local-mcp/settings").set("Authorization","Bearer test-admin").send({agent:true}).expect(200)).body.data;
    const prompt = agentSetupPrompt(info);
    const json = JSON.parse(prompt.slice(prompt.indexOf("{"), prompt.lastIndexOf("}") + 1));
    const entry = json.mcpServers["studio_" + new URL(info.address).port];
    const bridge = spawn(entry.command, entry.args, {timeout: 5000});
    let output = "";
    bridge.stdout.on("data", chunk => { output += chunk; });
    bridge.stdin.end(JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list"}) + "\n");
    const [code] = await once(bridge,"close");
    expect(code).toBe(0);
    expect(JSON.parse(output).result.tools).toContainEqual(expect.objectContaining({name:"model_search"}));
    expect(prompt).not.toContain(token);
    expect(prompt).toContain(JSON.stringify(info.agentFile));
    expect(prompt).toContain("model_search");
    expect(JSON.parse(await fs.readFile(info.agentFile,"utf8")).token).toBe(token);
    await settings({rotate:true}).expect(200);
    await expect(fs.stat(info.agentFile)).rejects.toThrow();
  } finally { server.close(); }
});
