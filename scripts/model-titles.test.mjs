import assert from "node:assert/strict";
import test from "node:test";
import { MODEL_TITLES, modelTitle, nextModelTitle } from "../lib/config.ts";
import { applyChange } from "../lib/optimistic.ts";

test("the five public titles retain their original unlock costs", () => {
  assert.deepEqual(MODEL_TITLES.map(title => title.name),
    ["Human", "Human Thinking", "Human Agent", "中国大学生", "群友猪猪"]);
  assert.deepEqual(MODEL_TITLES.map(title => title.price), [0, 50, 100, 200, 300]);
  for (const [level, title] of MODEL_TITLES.entries()) {
    assert.equal(title.level, level);
    assert.equal(modelTitle(level), title);
    assert.ok(title.description.length > 0);
    assert.equal(nextModelTitle(level), MODEL_TITLES[level + 1]);
  }
});

test("old tiers have access to all five titles and cannot buy an invisible upgrade", () => {
  for (const level of [4, 5, 6]) {
    const state = { device: { model_level: level, model_color: level, credits: 78 } };
    assert.equal(nextModelTitle(level), undefined);
    assert.equal(modelTitle(level).name, "群友猪猪");
    for (const title of MODEL_TITLES) {
      const updated = applyChange(state, {
        action: "set_model_color", payload: { color: title.level }, cost: 0,
      });
      assert.equal(modelTitle(updated.device.model_color), title);
      assert.equal(updated.device.model_level, level);
      assert.equal(updated.device.credits, 78);
    }
    assert.equal(state.device.model_color, level);
  }
});
