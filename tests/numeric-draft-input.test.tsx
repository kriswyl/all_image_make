// @vitest-environment jsdom
/**
 * NumericDraftInput 共用数字草稿输入组件与各典型场景回归测试。
 */
import React, { act, useState } from "react";

(globalThis as unknown as Record<string, boolean>).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NumericDraftInput } from "../src/client/ui/NumericDraftInput";
import { ParameterFields } from "../src/client/ui/ParameterPanel";
import { SeedreamOptionsFields } from "../src/client/ui/SeedreamOptionsFields";

let host: HTMLDivElement;
let root: Root;
const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function fireInput(input: HTMLInputElement, value: string) {
  act(() => {
    nativeValueSetter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function ControlledHarness({ initial, min, max, step, allowEmpty, onSpy }: {
  initial?: number; min: number; max: number; step?: number; allowEmpty?: boolean; onSpy: (v: number | undefined) => void;
}) {
  const [value, setValue] = useState<number | undefined>(initial);
  return <NumericDraftInput
    aria-label="测试数值"
    value={value} min={min} max={max} step={step} allowEmpty={allowEmpty}
    onChange={(next) => { setValue(next); onSpy(next); }}
  />;
}

function mount(opts: { initial?: number; min: number; max: number; step?: number; allowEmpty?: boolean }) {
  const onSpy = vi.fn();
  act(() => { root.render(<ControlledHarness {...opts} onSpy={onSpy} />); });
  const input = host.querySelector("input")!;
  return { input, onSpy };
}

describe("典型上下限输入陷阱回归", () => {
  it("min=10 画布超时（留空走默认）：空框逐字敲 10 得到 10，绝不会变 100", () => {
    const { input, onSpy } = mount({ min: 10, max: 1800, allowEmpty: true });
    expect(input.value).toBe("");
    act(() => input.focus());

    fireInput(input, "1");
    expect(input.value).toBe("1");
    fireInput(input, "10");
    expect(input.value).toBe("10");
    expect(onSpy).toHaveBeenLastCalledWith(10);
    expect(onSpy).not.toHaveBeenCalledWith(100);
  });

  it("min=60 视频生成超时：从 900 清空逐字敲 120 得到 120，不会变 62 / 620", () => {
    const { input, onSpy } = mount({ initial: 900, min: 60, max: 1800 });
    act(() => input.focus());
    fireInput(input, "");
    expect(input.value).toBe("");
    fireInput(input, "1");
    expect(input.value).toBe("1");
    fireInput(input, "12");
    expect(input.value).toBe("12");
    fireInput(input, "120");
    expect(input.value).toBe("120");
    expect(onSpy).toHaveBeenLastCalledWith(120);
  });

  it("min=40 GIF 每帧时长：从 200 清空逐字敲 80 得到 80，不会变 40 / 400", () => {
    const { input, onSpy } = mount({ initial: 200, min: 40, max: 2000 });
    act(() => input.focus());
    fireInput(input, "");
    fireInput(input, "8");
    expect(input.value).toBe("8");
    fireInput(input, "80");
    expect(input.value).toBe("80");
    expect(onSpy).toHaveBeenLastCalledWith(80);
  });

  it("非 allowEmpty 字段清空后失焦恢复原值；方向键按 step 步进并受边界约束", () => {
    const { input, onSpy } = mount({ initial: 20, min: 0, max: 300, step: 5 });
    act(() => input.focus());
    fireInput(input, "");
    act(() => input.blur());
    expect(input.value).toBe("20");

    act(() => input.focus());
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })));
    expect(input.value).toBe("25");
    expect(onSpy).toHaveBeenLastCalledWith(25);
  });
});

describe("ParameterFields 间接路径（通用数字行）", () => {
  it("数字型 value（如图片等待时长）清空不弹默认值，逐字敲 10 最终提交 10 而非 100", () => {
    function PanelHost({ onValue }: { onValue: (v: number) => void }) {
      const [t, setT] = useState(300);
      return <ParameterFields fields={[{
        kind: "number", label: "等待时长（秒）", value: t, min: 10, max: 1800, step: 10,
        onChange: (v) => { if (v !== undefined) { setT(v); onValue(v); } },
      }]} />;
    }
    const onValue = vi.fn();
    act(() => { root.render(<PanelHost onValue={onValue} />); });
    const input = host.querySelector("input")!;
    act(() => input.focus());
    fireInput(input, "");
    expect(input.value).toBe(""); // 编辑中不弹回 300
    fireInput(input, "1");
    expect(input.value).toBe("1"); // 不被 min=10 改写成 10
    fireInput(input, "10");
    expect(input.value).toBe("10");
    act(() => input.blur());
    expect(input.value).toBe("10");
    expect(onValue).toHaveBeenLastCalledWith(10);
    expect(onValue).not.toHaveBeenCalledWith(100);
  });
});

it("小数步长不会取整，ESC 恢复聚焦时的值", () => {
  const { input, onSpy } = mount({ initial: 0.8, min: 0, max: 2, step: 0.1 });
  act(() => input.focus());
  fireInput(input, "1.2");
  expect(onSpy).toHaveBeenLastCalledWith(1.2);
  act(() => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(input.value).toBe("0.8");
  expect(onSpy).toHaveBeenLastCalledWith(0.8);
});

describe("可选字段显式允许留空：填过值后仍能清空回默认", () => {
  it("分镜超时这类字符串状态字段：清空即提交 undefined，失焦后不再弹回旧值", () => {
    const onValue = vi.fn();
    function Host() {
      const [v, setV] = useState("600");
      return <ParameterFields fields={[{
        kind: "number", label: "超时时间（秒）", min: 10, max: 1800, allowEmpty: true, value: v,
        onChange: (next) => { onValue(next); setV(next === undefined ? "" : String(next)); },
      }]} />;
    }
    act(() => { root.render(<Host />); });
    const input = host.querySelector("input")!;
    act(() => input.focus());
    fireInput(input, "");
    expect(onValue).toHaveBeenLastCalledWith(undefined);
    act(() => input.blur());
    expect(input.value).toBe("");
    expect(onValue).toHaveBeenLastCalledWith(undefined);
  });

  it("图片等待时长：清空立刻回到默认值，编辑中不被默认值改写，仍可逐字输入新值", () => {
    function Host() {
      const [t, setT] = useState(600);
      return <ParameterFields fields={[{
        kind: "number", label: "等待时长（秒）", value: t, min: 10, max: 1800, step: 10, allowEmpty: true,
        onChange: (v) => setT(v ?? 300),
      }]} />;
    }
    act(() => { root.render(<Host />); });
    const input = host.querySelector("input")!;
    act(() => input.focus());
    fireInput(input, "");
    expect(input.value).toBe("");
    act(() => input.blur());
    expect(input.value).toBe("300");
    act(() => input.focus());
    fireInput(input, "");
    fireInput(input, "6");
    fireInput(input, "60");
    expect(input.value).toBe("60");
    act(() => input.blur());
    expect(input.value).toBe("60");
  });

  it("Seedream 图层分解张数上限：清空后提交 undefined，回落到默认 30", () => {
    const onChange = vi.fn();
    act(() => {
      root.render(<SeedreamOptionsFields model="doubao-seedream-5-5"
        value={{ layerDecomposition: true, maxLayerImages: 10 }}
        onChange={onChange} watermark={false} onWatermarkChange={() => {}} />);
    });
    const input = host.querySelector<HTMLInputElement>('input[type="number"]')!;
    expect(input.value).toBe("10");
    act(() => input.focus());
    fireInput(input, "");
    expect(input.value).toBe("");
    act(() => input.blur());
    expect(onChange).toHaveBeenLastCalledWith({ layerDecomposition: true, maxLayerImages: undefined });
  });
});
