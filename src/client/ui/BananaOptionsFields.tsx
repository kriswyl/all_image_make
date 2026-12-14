import type { BananaOptions } from "../../shared/gemini-image";
import { ParameterFields } from "./ParameterPanel";

export function BananaOptionsFields({ value = {}, onChange, disabled, textOnly }: {
  value?: BananaOptions;
  onChange: (value: BananaOptions) => void;
  disabled?: boolean;
  textOnly?: boolean;
}) {
  return <div className="parameter-panel" role="group" aria-label="Nano Banana 3 参数">
    <ParameterFields fields={[
      { kind: "switch", label: "透明背景", value: Boolean(value.transparent), disabled: disabled || Boolean(value.layers),
        onChange: transparent => onChange({ ...value, transparent }) },
      { kind: "switch", label: "联网生图", value: Boolean(value.googleSearch), disabled,
        onChange: googleSearch => onChange({ ...value, googleSearch }) },
    ]} />
    {!textOnly && <ParameterFields fields={[{
      kind: "select", label: "图层处理", value: value.layers ?? "", disabled,
      options: [{ value: "", label: "关闭" }, { value: "split", label: "图层拆分" }, { value: "svg", label: "分层 SVG" }],
      help: "需要参考图。图层拆分通过提示词生成独立图片，分层 SVG 支持 1K、2K。",
      onChange: layers => onChange({ ...value, transparent: false, layers: layers === "split" || layers === "svg" ? layers : undefined }),
    }]} />}
  </div>;
}
