// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { ModelPicker } from "../src/client/chat/ModelPicker";
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = undefined; host = undefined; });
it("retains same-model options from distinct channels and visibly labels standard and -c variants", () => {
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  act(() => root!.render(<ModelPicker value="" onChange={() => {}} options={[
    { value: "24549a::gemini-nano-banana-3", model: "gemini-nano-banana-3", channelName: "同名渠道 · 24549a" },
    { value: "5813f1::gemini-nano-banana-3", model: "gemini-nano-banana-3", channelName: "同名渠道 · 5813f1" },
    { value: "24549a::gemini-nano-banana-3-c", model: "gemini-nano-banana-3-c", channelName: "同名渠道 · 24549a" },
  ]} />));
  act(() => host!.querySelector("button")!.click());
  const entries = [...document.body.querySelectorAll("[role=\"option\"]")];
  expect(entries).toHaveLength(3);
  expect(entries.map(entry => entry.querySelector(".model-picker-option-name")?.textContent)).toEqual([
    "gemini-nano-banana-3", "gemini-nano-banana-3", "gemini-nano-banana-3-c",
  ]);
  expect(entries.map((entry) => entry.textContent).join(" | " )).toContain("24549a");
  expect(entries.map((entry) => entry.textContent).join(" | " )).toContain("5813f1");
});
