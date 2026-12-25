import { test } from "node:test";
import assert from "node:assert/strict";
import { modelOfferedInWebui, modelSupportsFastMode, resolveModel } from "../../../../src/model/pi-models.ts";
import { ADMIN_RESOURCES } from "../../../../src/api/routes/admin-resources.ts";

const ORG_DEFAULT_MODEL = "claude-opus-5-5";
const WEBUI_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5"];

test("every model the production settings name still exists and is offered in the web UI", () => {
  for (const id of WEBUI_MODELS) {
    assert.ok(resolveModel(id), `${id} is no longer a known model; the saved webui-models list would be refused`);
    assert.ok(modelOfferedInWebui(id), `${id} is no longer offered in the web UI`);
  }
  assert.ok(WEBUI_MODELS.includes(ORG_DEFAULT_MODEL));
});

test("the org default model keeps fast mode", () => {
  assert.ok(modelSupportsFastMode(ORG_DEFAULT_MODEL), `${ORG_DEFAULT_MODEL} lost fast mode`);
});

test("the admin settings that hold the model choice still exist under the same ids and keys", () => {
  const byId = new Map(ADMIN_RESOURCES.map((resource) => [resource.id, resource.readKey]));
  assert.equal(byId.get("runtime"), "runtime");
  assert.equal(byId.get("webui-models"), "webuiModels");
  assert.equal(byId.get("interactive-fast-mode"), "interactiveFastMode");
});
