import release from "../../../release.json" with {type:"json"};
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import os from "node:os";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import {ArticulateLocalService} from "../src/service.mjs";
import {LOCAL_ONLY_TOOLS,MCP_EXPOSED_TOOLS} from "../src/server.mjs";

test("real stdio JSON-RPC exposes reads and helpers but no approval-bearing mutations", {timeout:30000}, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "articulate-protocol-"));
  const trustedLocal = new ArticulateLocalService(directory);
  await trustedLocal.saveStyles({styles:[{
    name:"Notes", responseShape:"Verdict first, then the risks.", isDefault:true
  }],localStorageConsent:true,userApproved:true});
  await trustedLocal.exclusive(async () => {
    const profile = await trustedLocal.profileStore.load();
    await trustedLocal.profileStore.save({...profile,consent:{...profile.consent,sharePolicyWithAiProvider:true}});
  });
  const client = new Client({ name:"articulate-test-client",version:"0.1.0" });
  const serverFile = fileURLToPath(new URL("../src/server.mjs",import.meta.url));
  const transport = new StdioClientTransport({
    command:process.execPath,
    args:["--experimental-strip-types",serverFile],
    env:{...process.env,ARTICULATE_DATA_DIR:directory}
  });
  try {
    await client.connect(transport);
    const {tools}=await client.listTools();
    const names=tools.map(x=>x.name);
    assert.deepEqual([...names].sort(),[...MCP_EXPOSED_TOOLS].sort());
    for(const name of LOCAL_ONLY_TOOLS)assert(!names.includes(name),name+" must stay in the local CLI/UI");
    for(const name of ["articulate_status","articulate_get_policy","articulate_get_analysis",
      "articulate_present_answer","articulate_quality_cases","articulate_quality_check",
      "articulate_pilot_topics","articulate_pilot_plan","articulate_pattern_kit",
      "articulate_list_patterns","articulate_style_kit","articulate_list_styles",
      "articulate_list_modes","articulate_list_workflows","articulate_resolve_workflow",
      "articulate_update_analysis"])assert(names.includes(name),name+" should remain available");

    for(const name of LOCAL_ONLY_TOOLS){
      await assert.rejects(()=>client.callTool({name,arguments:{userApproved:true}}),/not found/);
    }
    const styled=await client.callTool({name:"articulate_get_policy",arguments:{task:"concept",styleName:"Notes"}});
    assert.match(JSON.parse(styled.content[0].text).instructionText,/Verdict first/);
    const listed=await client.callTool({name:"articulate_list_styles",arguments:{}});
    assert.equal(JSON.parse(listed.content[0].text).styles[0].name,"Notes");

    const presented=await client.callTool({name:'articulate_present_answer',arguments:{
      blocks:[{kind:'answer',content:'{"saved":false,"error":"E_TEST_19"}'}],
      layout:'labeled',constraints:{format:'exact'}
    }});
    const rendered=JSON.parse(presented.content[0].text);
    assert.equal(rendered.answer,'{"saved":false,"error":"E_TEST_19"}');
    assert.equal(rendered.verification.factualAccuracyVerified,false);
    const badPresentation=await client.callTool({name:'articulate_present_answer',arguments:{
      blocks:[{kind:'answer',content:'synthetic'}],layout:'labeled',constraints:{format:'free'},execute:true
    }});
    assert.equal(badPresentation.isError,true);

    const cases=await client.callTool({name:"articulate_quality_cases",arguments:{}});
    assert.equal(JSON.parse(cases.content[0].text).cases.length,5);
    const pilot=await client.callTool({name:"articulate_pilot_topics",arguments:{}});
    assert.equal(JSON.parse(pilot.content[0].text).pairs.length,2);
    const plan=await client.callTool({name:"articulate_pilot_plan",arguments:{participantSlot:1}});
    assert.equal(JSON.parse(plan.content[0].text).scoreSheets.length,4);
    const defect=await client.callTool({name:"articulate_quality_check",arguments:{
      caseId:"math-factorial",candidate:"factorial(4) = 12. The base case is factorial(1) = 1."
    }});
    assert.equal(JSON.parse(defect.content[0].text).guardPassed,false);

    const status=JSON.parse((await client.callTool({name:"articulate_status",arguments:{}})).content[0].text);
    assert.equal(status.hasProfile,true);
    assert.equal(status.bundleVersion,release.version);
    assert.equal(status.claimBar.positioning,"preferences_only");
  } finally {
    await client.close();
    await rm(directory,{force:true,recursive:true});
  }
});
