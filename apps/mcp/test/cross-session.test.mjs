import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { ArticulateLocalService } from "../src/service.mjs";
import { createConsentWindow } from "../src/permission-ui.mjs";

const serverFile=fileURLToPath(new URL("../src/server.mjs",import.meta.url));

async function connect(directory, operation) {
  const client=new Client({name:"articulate-restart-test",version:"0.1.0"});
  const transport=new StdioClientTransport({
    command:process.execPath,
    args:["--experimental-strip-types",serverFile],
    env:{...process.env,ARTICULATE_DATA_DIR:directory}
  });
  try {
    await client.connect(transport);
    return await operation(client);
  } finally { await client.close(); }
}

async function tool(client, name, args={}) {
  const response=await client.callTool({name,arguments:args});
  return {error:!!response.isError, data: (()=>{try{return JSON.parse(response.content[0].text);}catch{return response.content[0].text;}})()};
}
async function choose(service, action, agree) {
  const window=await createConsentWindow(service);
  try {
    const answer=await fetch(window.url,{
      method:"POST",headers:{Origin:new URL(window.url).origin,"Content-Type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({action,...(agree?{agree:"yes"}:{})})
    });
    assert.equal(answer.status,200);
    await window.done;
  } finally {await window.close();}
}

test("locally edited device profile survives read-only MCP host connections and revocation", {timeout:50000},async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),"articulate-cross-chat-"));
  try {
    const service=new ArticulateLocalService(dir);
    const first=await service.start({localStorageConsent:true});
    assert.equal(first.question.id,"background");
    await service.answer({sessionId:first.sessionId,questionId:"background",answer:"Exploring linear algebra"});
    for(let i=0;i<5;i++){
      const current=await service.next();
      const next=await service.answer({sessionId:current.sessionId,questionId:current.question.id,skip:true,userRequestedSkip:true});
      if(i===4)assert.equal(next.completed,true);
    }
    // Physical device approval remains an independent, short-lived browser window.
    await choose(service,"enable",true);
    const review=await service.review();
    assert.equal(review.confirmed,false);
    assert.equal(review.dimensions.overview_first.provisionalScore,50);
    const confirmed=await service.confirm({userApproved:true,confirmationPhrase:"CONFIRM ARTICULATE PROFILE"});
    assert.equal(confirmed.confirmed,true);

    // Connected hosts can read approved state but cannot supply approval for edits.
    await connect(dir,async client=>{
      const names=(await client.listTools()).tools.map(item=>item.name);
      for(const name of ["articulate_start","articulate_answer","articulate_confirm_profile","articulate_delete_local_data"])
        assert(!names.includes(name));
      const status=await tool(client,"articulate_status");
      assert.equal(status.data.confirmed,true);
      assert.equal(status.data.policySharingEnabled,true);
      const policy=await tool(client,"articulate_get_policy",{task:"concept"});
      assert.equal(policy.error,false);
      await assert.rejects(()=>tool(client,"articulate_confirm_profile",{userApproved:true,confirmationPhrase:"CONFIRM ARTICULATE PROFILE"}),/not found/);
    });

    // Device revocation takes effect for later calls with the same host storage.
    await choose(service,"disable");
    await connect(dir,async client=>{
      const denied=await tool(client,"articulate_get_policy",{task:"concept"});
      assert.equal(denied.error,true);
      assert.match(String(denied.data),/disabled/);
    });
  }finally{await rm(dir,{recursive:true,force:true});}
});
